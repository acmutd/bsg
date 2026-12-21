package services

import (
	"context"
	"fmt"
	"log"
	"math/rand"
	"net/http"
	"strings"
	"time"

	"github.com/acmutd/bsg/central-service/constants"
	"github.com/acmutd/bsg/central-service/models"
	"github.com/acmutd/bsg/rtc-service/requests"
	"github.com/google/uuid"
	"github.com/madflojo/tasks"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
)

const shortCodeChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

func generateShortCode() string {
	b := make([]byte, 6)
	for i := range b {
		b[i] = shortCodeChars[rand.Intn(len(shortCodeChars))]
	}
	return string(b)
}

type RoomService struct {
	db                  *gorm.DB
	rdb                 *redis.Client
	roundService        *RoundService
	rtcClient           *RTCClient
	userService         *UserService
	roomScheduler       *tasks.Scheduler
	MaxNumRoundsPerRoom int
	ttlTaskIDs          map[string]string // roomID -> scheduler task ID
}

func InitializeRoomService(db *gorm.DB, rdb *redis.Client, roundService *RoundService, rtcClient *RTCClient, userService *UserService, roomScheduler *tasks.Scheduler, maxNumRoundsPerRoom int) RoomService {
	return RoomService{db, rdb, roundService, rtcClient, userService, roomScheduler, maxNumRoundsPerRoom, make(map[string]string)}
}

type RoomDTO struct {
	Name string `json:"roomName"`
	TTL  int    `json:"ttl"` // TTL in minutes; 0 means no expiry
	// When true, rtc-service rejects chat messages containing profanity.
	ProfanityFilter bool `json:"profanityFilter"`
}

// Creates a room and persist
// adminID is the the user that will be assigned room leader
func (service *RoomService) CreateRoom(room *RoomDTO, adminID string) (*models.Room, error) {
	if err := validateRoomName(room.Name); err != nil {
		return nil, err
	}
	// generate a unique short code, retry on collision
	var shortCode string
	for {
		candidate := generateShortCode()
		var count int64
		service.db.Model(&models.Room{}).Where("short_code = ?", candidate).Count(&count)
		if count == 0 {
			shortCode = candidate
			break
		}
	}
	var expiresAt *time.Time
	if room.TTL > 0 {
		t := time.Now().Add(time.Duration(room.TTL) * time.Minute)
		expiresAt = &t
	}
	newRoom := models.Room{
		ID:        uuid.New(),
		ShortCode: shortCode,
		Name:      room.Name,
		Admin:     adminID,
		TTL:       room.TTL,
		ExpiresAt: expiresAt,
		Rounds:    []models.Round{},

		ProfanityFilter: room.ProfanityFilter,
	}
	result := service.db.Create(&newRoom)
	if result.Error != nil {
		return nil, result.Error
	}
	if room.TTL > 0 {
		service.scheduleRoomExpiry(&newRoom)
	}
	return &newRoom, nil
}

// cancelRoomExpiry cancels the TTL expiry task for a room if one exists.
func (service *RoomService) cancelRoomExpiry(roomID string) {
	if taskID, ok := service.ttlTaskIDs[roomID]; ok {
		service.roomScheduler.Del(taskID)
		delete(service.ttlTaskIDs, roomID)
	}
}

// scheduleRoomExpiry schedules a task to delete the room after its TTL expires.
func (service *RoomService) scheduleRoomExpiry(room *models.Room) {
	ttl := time.Duration(room.TTL) * time.Minute
	roomID := room.ID.String()
	taskID, err := service.roomScheduler.Add(&tasks.Task{
		Interval: ttl,
		RunOnce:  true,
		TaskFunc: func() error {
			log.Printf("RoomService: TTL expired for room %s, deleting", roomID)
			r, err := service.FindRoomByID(roomID)
			if err != nil {
				log.Printf("RoomService: room %s not found at TTL expiry: %v", roomID, err)
				return nil // already gone
			}
			if err := service.deleteRoom(*r); err != nil {
				log.Printf("RoomService: error deleting room %s: %v", roomID, err)
				return err
			}
			if service.rtcClient != nil {
				req := requests.RoomExpiredRequest{RoomID: roomID}
				if _, err := service.rtcClient.SendMessage("room-expired", req); err != nil {
					log.Printf("RoomService: error sending room-expired RTC message: %v", err)
				}
			}
			return nil
		},
		ErrFunc: func(e error) {
			log.Printf("RoomService: error in TTL expiry task for room %s: %v", roomID, e)
		},
	})
	if err != nil {
		log.Printf("RoomService: failed to schedule TTL expiry for room %s: %v", roomID, err)
	} else {
		service.ttlTaskIDs[roomID] = taskID
	}
}

// Deletes leaderboard and join time stamps from Redis
// Deletes room from Postgres
func (service *RoomService) deleteRoom(room models.Room) error {
	roomID := room.ID.String()
	if err := service.deleteJoinMembers(roomID); err != nil {
		return err
	}
	for _, round := range room.Rounds {
		if err := service.roundService.DeleteLeaderboard(round.ID); err != nil {
			log.Printf("Error deleting leaderboard for round %d: %v", round.ID, err)
		}
		// Delete round_submissions first (references round_participants and rounds)
		if err := service.db.Where("round_id = ?", round.ID).Delete(&models.RoundSubmission{}).Error; err != nil {
			log.Printf("Error deleting round submissions for round %d: %v", round.ID, err)
			return err
		}
		// Delete round_participants
		if err := service.db.Where("round_id = ?", round.ID).Delete(&models.RoundParticipant{}).Error; err != nil {
			log.Printf("Error deleting round participants for round %d: %v", round.ID, err)
			return err
		}
		// Delete round_problems join table entries
		if err := service.db.Exec("DELETE FROM round_problems WHERE round_id = ?", round.ID).Error; err != nil {
			log.Printf("Error deleting round_problems for round %d: %v", round.ID, err)
			return err
		}
		// Delete the round itself
		if err := service.db.Delete(&models.Round{}, round.ID).Error; err != nil {
			log.Printf("Error deleting round %d: %v", round.ID, err)
			return err
		}
	}
	if err := service.db.Delete(&room).Error; err != nil {
		log.Printf("Error deleting room %s: %v\n", roomID, err)
		return err
	}
	log.Printf("Deleted room %s\n", roomID)
	return nil
}

// Finds a room by id
// Returns a RoomServiceError if roomID could not be parsed or could not be found
func (service *RoomService) FindRoomByID(roomID string) (*models.Room, error) {
	var room models.Room
	uuid, err := uuid.Parse(roomID)
	if err != nil {
		return nil, BSGError{
			StatusCode: 400,
			Message:    "roomID could not be parsed",
		}
	}
	result := service.db.Preload("Rounds", func(db *gorm.DB) *gorm.DB {
		return db.Order("id ASC") // callers take Rounds[len-1] as the current round, so the order has to be guaranteed
	}).Where("ID = ?", uuid).Limit(1).Find(&room)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, BSGError{
			StatusCode: 404,
			Message:    "roomID could not be found",
		}
	}
	return &room, nil
}

// finds a room by its short code (e.g. "A3K9PQ")
func (service *RoomService) FindRoomByShortCode(code string) (*models.Room, error) {
	var room models.Room
	result := service.db.Preload("Rounds").Where("short_code = ?", code).Limit(1).Find(&room)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, BSGError{StatusCode: 404, Message: "room not found"}
	}
	return &room, nil
}

// Allows a user to join a room
// Adds user join timestamp and leaderboard entries into Redis
func (service *RoomService) JoinRoom(roomID string, userID string) (*models.Room, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		return nil, err
	}
	if err = service.addJoinMember(roomID, userID); err != nil {
		return nil, err
	}
	displayName := service.userDisplayName(userID)
	// RTCClient is nil in test cases
	if service.rtcClient != nil {
		// Announced here rather than suppressed so the room join is broadcast
		// before the round join below, keeping the two in chronological order.
		joinRoom := requests.JoinRoomRequest{
			UserHandle: userID,
			RoomID:     roomID,
			UserName:   displayName,
			// Resent on every join so rtc-service stays in sync, even after a restart.
			ProfanityFilter: &room.ProfanityFilter,
		}
		if _, err = service.rtcClient.SendMessage("join-room", joinRoom); err != nil {
			log.Printf("Error sending join-room message: %v", err)
			return nil, BSGError{
				StatusCode: 500,
				Message:    "Internal Server Error",
			}
		}
	}
	if len(room.Rounds) > 0 {
		round := room.Rounds[len(room.Rounds)-1]
		if round.Status == constants.ROUND_STARTED {
			if err := service.roundService.CreateRoundParticipant(userID, round.ID); err != nil {
				return nil, err
			}
			if service.rtcClient != nil {
				joinRound := requests.JoinRoundRequest{
					RoomID:   roomID,
					UserID:   userID,
					UserName: displayName,
				}
				if _, err = service.rtcClient.SendMessage("join-round", joinRound); err != nil {
					log.Printf("Error sending  message: %v", err)
					return nil, BSGError{
						StatusCode: 500,
						Message:    "Internal Server Error",
					}
				}

			}

		}
	}

	return room, nil
}

// Allows a user to leave a room
// If the departing user is the room leader, a new leader will be assigned
func (service *RoomService) LeaveRoom(roomID string, userID string) error {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		return err
	}
	if err := service.removeJoinMember(roomID, userID); err != nil {
		return err
	}
	// RTCClient is nil in test cases
	if service.rtcClient != nil {
		leaveRoom := requests.LeaveRoomRequest{
			UserHandle: userID,
			RoomID:     roomID,
			UserName:   service.userDisplayName(userID),
		}
		if _, err = service.rtcClient.SendMessage("leave-room", leaveRoom); err != nil {
			log.Printf("Error sending leave-room message: %v", err)
			return BSGError{
				StatusCode: 500,
				Message:    "Internal Server Error",
			}
		}
	}
	// Delete room if the room is now empty
	users, err := service.FindActiveUsers(roomID)
	if err != nil {
		return err
	}
	if len(users) == 0 {
		service.cancelRoomExpiry(roomID)
		return service.deleteRoom(*room)
	}
	// If the departing user was the admin, assign a new rightful admin and notify the room
	if room.Admin == userID {
		if result, err := service.FindRightfulRoomAdmin(roomID); err != nil {
			return err
		} else if err := service.db.Model(&room).Update("Admin", result).Error; err != nil {
			log.Printf("Error updating room admin in the database: %v\n", err)
			return err
		} else if service.rtcClient != nil {
			adminChange := requests.AdminChangeRequest{
				RoomID:    roomID,
				AdminID:   result,
				AdminName: service.userDisplayName(result),
			}
			// Non-fatal: the DB transfer already succeeded, so a broadcast failure
			// only means other clients refresh admin state on their next reload.
			if _, err := service.rtcClient.SendMessage("admin-change", adminChange); err != nil {
				log.Printf("Error sending admin-change message: %v", err)
			}
		}
	}
	return nil
}

// userDisplayName returns a human readable name for a user,
// falling back to their auth id if no user record is found.
func (service *RoomService) userDisplayName(userID string) string {
	if service.userService == nil {
		return userID
	}
	user, err := service.userService.FindUserByAuthID(userID)
	if err != nil || user == nil {
		return userID
	}
	name := user.Handle
	if name == "" {
		name = strings.TrimSpace(user.FirstName + " " + user.LastName)
	}
	if name == "" {
		name = user.Email
	}
	if name == "" {
		name = userID
	}
	return name
}

// Adds a user's join timestamp to the Redis cache
// If the user's entry already exists in the room, then it will throw a RoomServiceError
func (service *RoomService) addJoinMember(roomID string, userID string) error {
	joinKey := roomID + "_joinTimestamp"
	joinMember := redis.Z{
		Score:  float64(time.Now().Unix()),
		Member: userID,
	}
	result, err := service.rdb.ZAdd(context.Background(), joinKey, joinMember).Result()
	if err != nil {
		log.Printf("Error adding user join timestamp in redis instance: %v\n", err)
		return err
	}
	activeRoomKey := fmt.Sprintf("user:%s:active_room", userID)
	if err := service.rdb.Set(context.Background(), activeRoomKey, roomID, 0).Err(); err != nil {
		log.Printf("Error setting active room for user %s: %v", userID, err)
	}

	if result < 1 {
		return BSGError{
			StatusCode: 400,
			Message:    "Are you already in this room?",
		}
	}
	log.Printf("User joined room. Users in room %s:\n %v\n", roomID, service.rdb.ZRange(context.Background(), joinKey, 0, -1))
	return nil
}

// Removes a userr's join timestamp from the Redis cache
// If a user does not have a join entry, then it will throw a RoomServiceError
func (service *RoomService) removeJoinMember(roomID string, userID string) error {
	joinKey := roomID + "_joinTimestamp"
	result, err := service.rdb.ZRem(context.Background(), joinKey, userID).Result()
	if err != nil {
		log.Printf("Error removing user join timestamp in redis instance: %v\n", err)
		return err
	}
	// remove active room mapping for user
	activeRoomKey := fmt.Sprintf("user:%s:active_room", userID)
	if err := service.rdb.Del(context.Background(), activeRoomKey).Err(); err != nil {
		log.Printf("Error deleting active room for user %s: %v", userID, err)
	}

	if result < 1 {
		return BSGError{
			StatusCode: 400,
			Message:    "Are you in this room?",
		}
	}
	log.Printf("User left room. Users in room %s:\n %v\n", roomID, service.rdb.ZRange(context.Background(), joinKey, 0, -1))
	return nil
}

func (service *RoomService) GetActiveRoomForUser(userID string) (string, error) {
	activeRoomKey := fmt.Sprintf("user:%s:active_room", userID)
	roomID, err := service.rdb.Get(context.Background(), activeRoomKey).Result()
	if err != nil {
		if err == redis.Nil {
			return "", nil
		}
		return "", err
	}
	return roomID, nil
}

// Get all users in a room
func (service *RoomService) FindActiveUsers(roomID string) ([]string, error) {
	key := roomID + "_joinTimestamp"
	result, err := service.rdb.ZRange(context.Background(), key, 0, -1).Result()
	if err != nil {
		return nil, err
	}
	return result, nil
}

// Removes all user join timestamps for a given room in the Redis cache
// Also clears each user's active_room pointer so stale state doesn't persist after room deletion
func (service *RoomService) deleteJoinMembers(roomID string) error {
	joinKey := roomID + "_joinTimestamp"
	// First collect all members so we can clear their active_room keys
	members, _ := service.rdb.ZRange(context.Background(), joinKey, 0, -1).Result()
	if resultCmd := service.rdb.Del(context.Background(), joinKey); resultCmd.Err() != nil {
		log.Printf("Error deleting key %s: %v\n", joinKey, resultCmd.Err())
		return resultCmd.Err()
	}
	for _, userID := range members {
		activeRoomKey := fmt.Sprintf("user:%s:active_room", userID)
		service.rdb.Del(context.Background(), activeRoomKey)
	}
	return nil
}

// Returns auth id of new room admin
// Oldest session will be returned, ties are broken lexicographically
func (service *RoomService) FindRightfulRoomAdmin(roomID string) (string, error) {
	key := roomID + "_joinTimestamp"
	result, err := service.rdb.ZRange(context.Background(), key, 0, 0).Result()
	if err != nil {
		return "", err
	}
	if len(result) == 0 {
		return "", BSGError{
			StatusCode: 500,
			Message:    "Empty room",
		}
	}
	return result[0], nil
}

// Validates a room name
func validateRoomName(name string) error {
	if len(name) <= 0 {
		return BSGError{
			StatusCode: 400,
			Message:    "roomName missing",
		}
	}
	if len(name) < 4 {
		return BSGError{
			StatusCode: 400,
			Message:    "roomName must be at least 4 characters in length",
		}
	}
	if len(name) >= 32 {
		return BSGError{
			StatusCode: 400,
			Message:    "roomName must be under 32 characters in length",
		}
	}
	return nil
}

func (service *RoomService) CreateRound(params *RoundCreationParameters, roomID string) (*models.Round, bool, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		log.Printf("Error finding room by ID: %v\n", err)
		return nil, false, err
	}
	roundLimitExceeded, err := service.CheckRoundLimitExceeded(room)
	if err != nil {
		return nil, false, err
	}
	if roundLimitExceeded {
		return nil, false, &BSGError{
			StatusCode: 400,
			Message:    "Round limit exceeded",
		}
	}
	round, fallbackUsed, err := service.roundService.CreateRound(params, &room.ID)
	if err != nil {
		// If this was the room's first round, it's otherwise empty and useless without
		// one (the create-room flow creates the room, then immediately tries to create
		// its first round) - clean it up rather than leaving an orphaned, round-less
		// room behind. A room that already has other rounds is left alone, since a
		// later round attempt failing shouldn't destroy its existing history.
		if len(room.Rounds) == 0 {
			service.cancelRoomExpiry(roomID)
			if delErr := service.deleteRoom(*room); delErr != nil {
				log.Printf("Error cleaning up room %s after failed round creation: %v\n", roomID, delErr)
			}
		}
		return nil, false, err
	}
	if err := service.db.Model(&room).Association("Rounds").Append(round); err != nil {
		return nil, false, err
	}
	return round, fallbackUsed, nil
}

func (service *RoomService) CheckRoundLimitExceeded(room *models.Room) (bool, error) {
	var count int64
	if err := service.db.Model(&models.Round{}).
		Where("room_id = ? AND status != ?", room.ID, constants.ROUND_END).
		Count(&count).Error; err != nil {
		log.Printf("Error checking round limit: %v\n", err)
		return true, err
	}
	return count >= int64(service.MaxNumRoundsPerRoom), nil
}

func (service *RoomService) StartRoundByRoomID(roomID string, userID string) (*time.Time, []models.Problem, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		log.Printf("Error finding room by ID: %v\n", err)
		return nil, nil, err
	}
	if room.Admin != userID { // check if user is room admin
		return nil, nil, BSGError{http.StatusUnauthorized, "User is not room admin. This functionality is reserved for room admin..."}
	}
	var round *models.Round
	for i := range room.Rounds {
		if room.Rounds[i].Status == constants.ROUND_CREATED {
			round = &room.Rounds[i]
			break
		}
	}
	if round == nil {
		log.Printf("Error initiating round start: no round in CREATED state")
		return nil, nil, BSGError{http.StatusNotFound, "No round ready to start. Create a round first."}
	}
	activeUsers, err := service.FindActiveUsers(roomID)
	if err != nil {
		log.Printf("Error initiating round start: %v\n", err)
		return nil, nil, err
	}
	roundStartTime, problems, err := service.roundService.InitiateRoundStart(round, activeUsers)

	if err != nil {
		log.Printf("Error initiating round start: %v\n", err)
		return nil, nil, err
	}

	// Everyone in the room joins the round the moment it starts. Users who arrive
	// later get their join-round from JoinRoom instead. Failures are logged rather
	// than returned: a missing chat line should not fail the round start.
	if service.rtcClient != nil {
		for _, participantID := range activeUsers {
			joinRound := requests.JoinRoundRequest{
				RoomID:   roomID,
				UserID:   participantID,
				UserName: service.userDisplayName(participantID),
			}
			if _, err := service.rtcClient.SendMessage("join-round", joinRound); err != nil {
				log.Printf("Error sending join-round message: %v", err)
			}
		}
	}

	return roundStartTime, problems, nil
}

// SetRoundDurationByRoomID updates the duration of the room's not-yet-started round.
// Reserved for the room admin, and only valid while a round is in the CREATED state.
func (service *RoomService) SetRoundDurationByRoomID(roomID string, userID string, duration int) (int, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		return 0, err
	}
	if room.Admin != userID { // check if user is room admin
		return 0, BSGError{http.StatusUnauthorized, "User is not room admin. This functionality is reserved for room admin..."}
	}
	var round *models.Round
	for i := range room.Rounds {
		if room.Rounds[i].Status == constants.ROUND_CREATED {
			round = &room.Rounds[i]
			break
		}
	}
	if round == nil {
		return 0, BSGError{http.StatusNotFound, "No round to edit. The timer can only be changed before the round starts."}
	}
	return service.roundService.UpdateRoundDuration(round, duration)
}

// LeaderboardEntry is the enriched leaderboard row sent to the frontend.
type LeaderboardEntry struct {
	UserAuthID  string `json:"userAuthID"`
	Handle      string `json:"handle"`
	PhotoURL    string `json:"photoURL"`
	Score       uint64 `json:"score"`
	Rank        int    `json:"rank"`
	SolvedCount uint   `json:"solvedCount"`
}

func (service *RoomService) GetLeaderboard(roomID string) ([]LeaderboardEntry, error) {
	redisEntries, roundID, err := service.roundService.GetLeaderboardByRoomID(roomID)
	if err != nil {
		return nil, err
	}

	// Collect all authIDs from the Redis result
	authIDs := make([]string, 0, len(redisEntries))
	for _, z := range redisEntries {
		if authID, ok := z.Member.(string); ok {
			authIDs = append(authIDs, authID)
		}
	}

	// Batch-fetch user records from Postgres so we can show names/photos
	var users []models.User
	if len(authIDs) > 0 {
		if err := service.db.Where("auth_id IN ?", authIDs).Find(&users).Error; err != nil {
			log.Printf("Error fetching users for leaderboard enrichment in room %s: %v", roomID, err)
			// Non-fatal: we'll fall back to showing the authID as the handle
		}
	}

	// Batch-fetch round participants for solved counts
	solvedMap := make(map[string]uint)
	if roundID > 0 {
		var participants []models.RoundParticipant
		if err := service.db.Where("round_id = ?", roundID).Find(&participants).Error; err != nil {
			log.Printf("Error fetching round participants for room %s: %v", roomID, err)
		} else {
			for _, p := range participants {
				solvedMap[p.ParticipantAuthID] = p.SolvedProblemCount
			}
		}
	}

	// Build authID → User lookup map
	userMap := make(map[string]models.User, len(users))
	for _, u := range users {
		userMap[u.AuthID] = u
	}

	entries := make([]LeaderboardEntry, 0, len(redisEntries))
	for i, z := range redisEntries {
		authID, ok := z.Member.(string)
		if !ok {
			continue // Skip corrupted or invalid entries
		}

		decodedScore := DecompressScore(z.Score)

		handle := authID // fallback
		photoURL := ""
		if u, ok := userMap[authID]; ok {
			if u.Handle != "" {
				handle = u.Handle
			}
			photoURL = u.PhotoURL
		}

		entries = append(entries, LeaderboardEntry{
			UserAuthID:  authID,
			Handle:      handle,
			PhotoURL:    photoURL,
			Score:       decodedScore,
			Rank:        i + 1,
			SolvedCount: solvedMap[authID],
		})
	}
	return entries, nil
}

func (service *RoomService) CreateRoomSubmission(roomID string, params RoundSubmissionParameters, userID string) (*models.RoundSubmission, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		log.Printf("Error finding room by ID: %v\n", err)
		return nil, err
	}
	if len(room.Rounds) <= 0 {
		log.Printf("Error creating room submission: Round has not been created")
		return nil, BSGError{http.StatusNotFound, "Round not found. Has not been created?"}
	}
	round := room.Rounds[len(room.Rounds)-1]
	params.RoundID = round.ID

	result, err := service.roundService.CreateRoundSubmission(params, userID)
	if err != nil {
		log.Printf("Error initiating creating round submission start: %v\n", err)
		return nil, err
	}
	return result, nil
}

// EndRoundByRoomID forces the current round in the room to end.
// can be called by admin or triggered by timer expiry.
func (service *RoomService) EndRoundByRoomID(roomID string, userID string) error {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		return err
	}
	if room.Admin != userID {
		return BSGError{http.StatusUnauthorized, "only the room admin can end the round"}
	}
	var round *models.Round
	for i := range room.Rounds {
		if room.Rounds[i].Status == constants.ROUND_STARTED {
			round = &room.Rounds[i]
			break
		}
	}
	if round == nil {
		return nil // no active round — idempotent
	}
	if err := service.db.Model(round).Updates(models.Round{Status: constants.ROUND_END}).Error; err != nil {
		return err
	}
	// notify clients via RTC
	if service.rtcClient != nil {
		req := requests.RoundEndRequest{RoomID: roomID}
		if _, err := service.rtcClient.SendMessage("round-end", req); err != nil {
			log.Printf("Error sending round-end message: %v", err)
		}
	}
	return nil
}

// ─── Round Details (for Statistics display) ──────────────────────────────────

// ProblemDetail is a lightweight problem representation for the round-details response.
type ProblemDetail struct {
	ID         uint   `json:"id"`
	Name       string `json:"name"`
	Slug       string `json:"slug"`
	Difficulty string `json:"difficulty"`
}

// SolvedProblemInfo contains the problem ID and the timestamp it was solved.
type SolvedProblemInfo struct {
	ProblemID uint      `json:"problemId"`
	Timestamp time.Time `json:"timestamp"`
}

// RoundDetailsResponse contains the current round's problems and per-user solved status.
type RoundDetailsResponse struct {
	RoundID        uint                           `json:"roundId"`
	Status         string                         `json:"status"`
	RoundStartTime time.Time                      `json:"roundStartTime"`
	Problems       []ProblemDetail                `json:"problems"`
	SolvedProblems map[string][]SolvedProblemInfo `json:"solvedProblems"` // authID → list of solved problem info
}

func (service *RoomService) GetRoundDetails(roomID string) (*RoundDetailsResponse, error) {
	room, err := service.FindRoomByID(roomID)
	if err != nil {
		return nil, err
	}
	if len(room.Rounds) == 0 {
		return nil, BSGError{StatusCode: 404, Message: "No rounds in this room"}
	}

	// Use the most recent round
	round := room.Rounds[len(room.Rounds)-1]

	// Load the problem set for this round
	var problems []models.Problem
	if err := service.db.Model(&round).Association("ProblemSet").Find(&problems); err != nil {
		return nil, err
	}

	problemDetails := make([]ProblemDetail, 0, len(problems))
	for _, p := range problems {
		problemDetails = append(problemDetails, ProblemDetail{
			ID:         p.ID,
			Name:       p.Name,
			Slug:       p.Slug,
			Difficulty: p.Difficulty,
		})
	}

	// Find which problems each participant has solved (accepted) in this round
	type solvedRow struct {
		ParticipantAuthID   string
		ProblemID           uint
		SubmissionTimestamp time.Time
	}
	var solvedRows []solvedRow
	result := service.db.Raw(`
		SELECT rp.participant_auth_id, s.problem_id, MIN(s.submission_timestamp) as submission_timestamp
		FROM round_submissions rs
		JOIN submissions s 
			ON rs.id = s.submission_owner_id 
			AND s.submission_owner_type = 'round_submissions'
		JOIN round_participants rp
			ON rs.round_participant_id = rp.id
		WHERE rs.round_id = ?
			AND s.verdict = ?
		GROUP BY rp.participant_auth_id, s.problem_id
	`, round.ID, constants.SUBMISSION_STATUS_ACCEPTED).Scan(&solvedRows)

	if result.Error != nil {
		return nil, result.Error
	}

	solvedMap := make(map[string][]SolvedProblemInfo)
	for _, row := range solvedRows {
		solvedMap[row.ParticipantAuthID] = append(solvedMap[row.ParticipantAuthID], SolvedProblemInfo{
			ProblemID: row.ProblemID,
			Timestamp: row.SubmissionTimestamp,
		})
	}

	return &RoundDetailsResponse{
		RoundID:        round.ID,
		Status:         round.Status,
		RoundStartTime: round.LastUpdatedTime, // or the actual start time if different
		Problems:       problemDetails,
		SolvedProblems: solvedMap,
	}, nil
}

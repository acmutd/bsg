package services

import (
	"context"
	"fmt"
	"log"
	"strconv"
	"time"

	"github.com/acmutd/bsg/central-service/constants"
	"github.com/acmutd/bsg/central-service/models"
	"github.com/acmutd/bsg/rtc-service/requests"
	"github.com/google/uuid"
	"github.com/madflojo/tasks"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
)

type RoundService struct {
	db              *gorm.DB
	rdb             *redis.Client
	roundScheduler  *tasks.Scheduler
	problemAccessor *ProblemAccessor
	submissionQueue *SubmissionIngressQueueService
	rtcClient       *RTCClient
}

type RoundCreationParameters struct {
	Duration          int      `json:"duration"` // Duration in minutes
	NumEasyProblems   int      `json:"numEasyProblems"`
	NumMediumProblems int      `json:"numMediumProblems"`
	NumHardProblems   int      `json:"numHardProblems"`
	Tags              []string `json:"tags"`
	Companies         []string `json:"companies"`
	Blind75           bool     `json:"blind75"`
	NeetCode150       bool     `json:"neetcode150"`
	RecentlyAsked     bool     `json:"recentlyAsked"`
	// ExcludePaid drops premium/paid problems from the pool. Off by default, so
	// paid problems are eligible unless the user ticks the create-room checkbox.
	ExcludePaid bool `json:"excludePaid"`
	// AnyDifficulty, when true, ignores NumEasy/Medium/HardProblems entirely and picks
	// NumAnyDifficultyProblems problems regardless of difficulty.
	AnyDifficulty            bool `json:"anyDifficulty"`
	NumAnyDifficultyProblems int  `json:"numAnyDifficultyProblems"`
	// ProblemIDs, when non-empty, bypasses filter-based generation entirely and
	// queues exactly these problems - the create-room "Choose" tab, where the user
	// hand-picks problems instead of describing them with filters.
	ProblemIDs []uint `json:"problemIds"`
}

// MaxHandPickedProblems caps how many problems a "Choose" round can queue,
// matching the limit the picker enforces client-side.
const MaxHandPickedProblems = 10

type RoundSubmissionParameters struct {
	RoundID       uint   `json:"roundID"`
	ProblemID     uint   `json:"problemID"`
	Code          string `json:"code"`
	Language      string `json:"language"`
	Verdict       string `json:"verdict"`
	ExecutionTime uint   `json:"runtime"`
}

func InitializeRoundService(db *gorm.DB, rdb *redis.Client, roundScheduler *tasks.Scheduler, problemAccessor *ProblemAccessor, submissionQueue *SubmissionIngressQueueService, rtcClient *RTCClient) RoundService {
	return RoundService{
		db:              db,
		rdb:             rdb,
		roundScheduler:  roundScheduler,
		problemAccessor: problemAccessor,
		submissionQueue: submissionQueue,
		rtcClient:       rtcClient,
	}
}

func (service *RoundService) SetDBConnection(db *gorm.DB) {
	service.db = db
}

func (service *RoundService) CreateRound(params *RoundCreationParameters, roomID *uuid.UUID) (*models.Round, bool, error) {
	log.Printf("CreateRound room=%s easy=%d medium=%d hard=%d tags=%v", roomID.String(), params.NumEasyProblems, params.NumMediumProblems, params.NumHardProblems, params.Tags)
	newRound := models.Round{
		Duration:        params.Duration,
		RoomID:          *roomID,
		LastUpdatedTime: time.Now(),
		Status:          constants.ROUND_CREATED,
	}
	result := service.db.Create(&newRound)
	if result.Error != nil {
		log.Printf("Error creating new round: %v\n", result.Error)
		return nil, false, result.Error
	}
	// TODO: Add logic for problem generation
	var problemSet []models.Problem
	var fallbackUsed bool
	var err error
	if len(params.ProblemIDs) > 0 {
		if len(params.ProblemIDs) > MaxHandPickedProblems {
			return nil, false, BSGError{
				StatusCode: 400,
				Message: fmt.Sprintf(
					"Too many problems selected. max=%d selected=%d",
					MaxHandPickedProblems, len(params.ProblemIDs),
				),
			}
		}
		problemSet, err = service.problemAccessor.GetProblemAccessor().FindProblemsByIDs(params.ProblemIDs)
		if err == nil && len(problemSet) == 0 {
			err = BSGError{
				StatusCode: 400,
				Message:    "None of the selected problems could be found.",
			}
		}
	} else if params.AnyDifficulty {
		problemSet, fallbackUsed, err = service.problemAccessor.GetProblemAccessor().GenerateProblemsetAnyDifficulty(
			params.NumAnyDifficultyProblems,
			params.Tags,
			params.Companies,
			params.Blind75,
			params.NeetCode150,
			params.RecentlyAsked,
			params.ExcludePaid,
		)
	} else {
		problemSet, fallbackUsed, err = service.problemAccessor.GetProblemAccessor().GenerateProblemsetByDifficultyParameters(DifficultyParameter{
			NumEasyProblems:   params.NumEasyProblems,
			NumMediumProblems: params.NumMediumProblems,
			NumHardProblems:   params.NumHardProblems,
			Tags:              params.Tags,
			Companies:         params.Companies,
			Blind75:           params.Blind75,
			NeetCode150:       params.NeetCode150,
			RecentlyAsked:     params.RecentlyAsked,
			ExcludePaid:       params.ExcludePaid,
		})
	}
	if err != nil {
		return nil, false, err
	}
	for _, problem := range problemSet {
		log.Printf("CreateRound selected slug=%s difficulty=%s tags=%v", problem.Slug, problem.Difficulty, problem.Tags)
	}
	err = service.db.Model(&newRound).Association("ProblemSet").Append(problemSet)
	if err != nil {
		return nil, false, err
	}
	redisKey := fmt.Sprintf("%s_mostRecentRound", roomID)
	_, err = service.rdb.Set(context.Background(), redisKey, strconv.FormatUint(uint64(newRound.ID), 10), 0).Result()
	if err != nil {
		log.Printf("Error setting value in redis instance: %v\n", err)
		return nil, false, err
	}
	newRound.ProblemSet = []models.Problem{}
	return &newRound, fallbackUsed, nil
}

func (service *RoundService) FindRoundByID(roundID uint) (*models.Round, error) {
	var round models.Round
	result := service.db.Where("ID = ?", roundID).Limit(1).Find(&round)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	if (round.Status == constants.ROUND_STARTED || round.Status == constants.ROUND_END) && round.LastUpdatedTime.Before(time.Now()) {
		service.db.Model(&round).Association("ProblemSet").Find(&round.ProblemSet)
	}
	return &round, nil
}

func (service *RoundService) CreateRoundParticipant(participantAuthID string, roundID uint) error {
	newParticipantEntry := models.RoundParticipant{
		ParticipantAuthID:  participantAuthID,
		RoundID:            roundID,
		SolvedProblemCount: 0,
		Score:              0,
	}
	result := service.db.Create(&newParticipantEntry)
	return result.Error
}

func (service *RoundService) InitiateRoundStart(round *models.Round, activeRoomParticipants []string) (*time.Time, []models.Problem, error) {
	if round == nil {
		return nil, nil, &BSGError{
			Message:    "Round not found",
			StatusCode: 404,
		}
	}
	if round.Status != constants.ROUND_CREATED {
		return nil, nil, &BSGError{
			Message:    "Round is either started or ended",
			StatusCode: 400,
		}
	}
	// fetch problems before starting
	if err := service.db.Model(round).Association("ProblemSet").Find(&round.ProblemSet); err != nil {
		return nil, nil, err
	}
	if len(round.ProblemSet) == 0 {
		return nil, nil, BSGError{
			StatusCode: 400,
			Message:    "Cannot start round: no problems were generated. Try fewer constraints or different tags.",
		}
	}

	roundStartTime := time.Now()
	result := service.db.Model(round).Updates(models.Round{
		LastUpdatedTime: roundStartTime,
		Status:          constants.ROUND_STARTED,
	})
	if result.Error != nil {
		return nil, nil, result.Error
	}
	// RTCClient is nil in test cases
	if service.rtcClient != nil {
		problemList := make([]string, 0, len(round.ProblemSet))
		for _, problem := range round.ProblemSet {
			problemList = append(problemList, problem.Slug)
		}
		var roundStart = requests.RoundStartRequest{
			RoomID:      round.RoomID.String(),
			ProblemList: problemList,
			StartTime:   roundStartTime.Unix(),
			Duration:    round.Duration,
		}
		if _, err := service.rtcClient.SendMessage("round-start", roundStart); err != nil {
			log.Printf("Error sending round-start message: %v (continuing with participant creation)", err)
		}
	} // This closing brace was missing
	err := service.db.Transaction(func(tx *gorm.DB) error {
		oldDBConnection := service.db
		service.SetDBConnection(tx)
		for _, participantAuthID := range activeRoomParticipants {
			if err := service.CreateRoundParticipant(participantAuthID, round.ID); err != nil {
				service.SetDBConnection(oldDBConnection)
				return err
			}
			if err := service.addLeaderboardMember(round.ID, participantAuthID); err != nil {
				service.SetDBConnection(oldDBConnection)
				return err
			}
		}
		service.SetDBConnection(oldDBConnection)
		return nil
	})
	if err != nil {
		return nil, nil, err
	}

	ctx := context.Background()
	ctx = context.WithValue(ctx, constants.ROUND_SERVICE, service)
	// Schedule task to change round state to ended
	_, err = service.roundScheduler.Add(&tasks.Task{
		// Set an extra buffer time in case of submission at the end of the round
		Interval:    time.Duration(time.Minute*time.Duration(round.Duration)) + time.Duration(time.Duration(constants.ROUND_DURATION_BUFFER)*time.Second),
		RunOnce:     true,
		TaskContext: tasks.TaskContext{Context: ctx},
		FuncWithTaskContext: func(tc tasks.TaskContext) error {
			roundService, isValidType := tc.Context.Value(constants.ROUND_SERVICE).(*RoundService)
			if !isValidType {
				return &BSGError{
					Message:    "Error get round service from context",
					StatusCode: 500,
				}
			}
			if roundService == nil {
				return &BSGError{
					Message:    "Round service is nil",
					StatusCode: 500,
				}
			}
			result := roundService.db.Model(round).Updates(models.Round{
				Status: constants.ROUND_END,
			})
			if result.Error != nil {
				return &BSGError{
					Message:    "Error ending round",
					StatusCode: 500,
				}
			}
			// RTCClient is nil in test cases
			if service.rtcClient != nil {
				var roundEnd = requests.RoundEndRequest{
					RoomID: round.RoomID.String(),
				}
				if _, err := service.rtcClient.SendMessage("round-end", roundEnd); err != nil {
					log.Printf("Error sending round-end message: %v", err)
					return BSGError{
						StatusCode: 500,
						Message:    "Internal Server Error",
					}
				}
			}
			return nil
		},
		ErrFunc: func(e error) {
			log.Printf("Error while attempting to scheduling round with id %d - %s", round.ID, e)
		},
	})
	if err != nil {
		return nil, nil, err
	}
	return &roundStartTime, round.ProblemSet, nil
}

// Allowed round duration range (minutes), matching the create-round Slider in the UI.
const (
	MIN_ROUND_DURATION = 5
	MAX_ROUND_DURATION = 120
)

// UpdateRoundDuration sets the duration (in minutes) of a round that has not started yet.
// The timer only begins on round start, so before then this is a plain column update that
// the eventual InitiateRoundStart will read — nothing needs to be rescheduled or broadcast.
func (service *RoundService) UpdateRoundDuration(round *models.Round, newDuration int) (int, error) {
	if round == nil {
		return 0, &BSGError{
			Message:    "Round not found",
			StatusCode: 404,
		}
	}
	if round.Status != constants.ROUND_CREATED {
		return 0, &BSGError{
			Message:    "Timer can only be edited before the round starts",
			StatusCode: 400,
		}
	}
	if newDuration < MIN_ROUND_DURATION || newDuration > MAX_ROUND_DURATION {
		return 0, &BSGError{
			Message:    fmt.Sprintf("Duration must be between %d and %d minutes", MIN_ROUND_DURATION, MAX_ROUND_DURATION),
			StatusCode: 400,
		}
	}
	// Explicit column update: GORM's Updates(struct) skips zero values, Update does not.
	if err := service.db.Model(round).Update("duration", newDuration).Error; err != nil {
		return 0, err
	}
	round.Duration = newDuration
	return newDuration, nil
}

// Adds a user to a round leaderboard
// Member values are a compression of the user's score and last submission timestamp
// User's initial score will be 0 with the current timestamp
func (service *RoundService) addLeaderboardMember(roundID uint, userID string) error {
	leaderboardKey := fmt.Sprintf("%d_leaderboard", roundID)
	score := float64(compressScoreAndTimeStamp(0, time.Now()))
	leaderboardMember := redis.Z{
		Score:  score,
		Member: userID,
	}
	if err := service.rdb.ZAdd(context.Background(), leaderboardKey, leaderboardMember).Err(); err != nil {
		log.Printf("Error adding user leaderboard score in redis instance: %v\n", err)
		return err
	}
	return nil
}

// Removes the given round's leaderboard from the Redis cache
func (service *RoundService) DeleteLeaderboard(roundID uint) error {
	leaderboardKey := fmt.Sprintf("%d_leaderboard", roundID)
	if resultCmd := service.rdb.Del(context.Background(), leaderboardKey); resultCmd.Err() != nil {
		log.Printf("Error deleting key %s: %v\n", leaderboardKey, resultCmd.Err())
		return resultCmd.Err()
	}
	return nil
}

// Get leaderboard of a round
func (service *RoundService) getLeaderboardByRoundID(roundID uint) ([]redis.Z, error) {
	key := fmt.Sprintf("%d_leaderboard", roundID)
	result, err := service.rdb.ZRevRangeWithScores(context.Background(), key, 0, -1).Result()
	if err != nil {
		return nil, err
	}
	return result, nil
}

// Get leaderboard of a round (also returns the round ID for downstream enrichment)
func (service *RoundService) GetLeaderboardByRoomID(roomID string) ([]redis.Z, uint, error) {
	key := fmt.Sprintf("%s_mostRecentRound", roomID)
	roundIDStr, err := service.rdb.Get(context.Background(), key).Result()
	if err != nil {
		if err, ok := err.(redis.Error); ok && err.Error() == "redis: nil" {
			return nil, 0, BSGError{StatusCode: 404, Message: "No recent round"}
		}
		return nil, 0, err
	}
	roundID, err := strconv.ParseUint(roundIDStr, 10, 64)
	if err != nil {
		return nil, 0, err
	}
	entries, err := service.getLeaderboardByRoundID(uint(roundID))
	return entries, uint(roundID), err
}

// First 10 bits will represent the user score and the remaining 43 bits represent the user's submission timestamp
// The total length is 53 bits to safely fit into Redis's float64 mantissa without precision loss.
func compressScoreAndTimeStamp(score uint64, timestamp time.Time) uint64 {
	const scoreBits = 10
	const totalBits = 53
	const timeBits = totalBits - scoreBits

	score <<= timeBits
	time := timestamp.Unix()

	// Invert time bits for reverse chronological sorting
	invTime := uint64(^time)

	// Mask out the top bits of invTime so it doesn't bleed into the score
	invTime &= (1 << timeBits) - 1

	return score | invTime
}

// DecompressScore extracts the raw point value from the Redis-stored compressed score.
// The top 10 bits hold the score; the lower 43 bits are the inverted timestamp.
func DecompressScore(compressedScore float64) uint64 {
	// compressedScore is stored as float64 in Redis ZSet
	val := uint64(compressedScore)
	const scoreBits = 10
	const totalBits = 53
	const timeBits = totalBits - scoreBits
	return val >> timeBits
}

func (service *RoundService) UpdateLeaderboardScore(roundID uint, userID string, scoreToAdd uint) error {
	leaderboardKey := fmt.Sprintf("%d_leaderboard", roundID)

	currentScore, err := service.rdb.ZScore(context.Background(), leaderboardKey, userID).Result()
	if err != nil {
		if err == redis.Nil {
			// user not in leaderboard yet, treat as 0
			currentScore = float64(compressScoreAndTimeStamp(0, time.Now()))
		} else {
			return err
		}
	}

	points := DecompressScore(currentScore)
	newPoints := points + uint64(scoreToAdd)
	newCompressedScore := float64(compressScoreAndTimeStamp(newPoints, time.Now()))

	leaderboardMember := redis.Z{
		Score:  newCompressedScore,
		Member: userID,
	}

	if err := service.rdb.ZAdd(context.Background(), leaderboardKey, leaderboardMember).Err(); err != nil {
		log.Printf("Error updating user leaderboard score in redis: %v\n", err)
		return err
	}
	return nil
}

func (service *RoundService) FindParticipantByRoundAndUserID(RoundID uint, UserAuthID string) (*models.RoundParticipant, error) {
	var participant models.RoundParticipant
	result := service.db.Limit(1).Where("participant_auth_id = ? AND round_id = ?", UserAuthID, RoundID).Find(&participant)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &participant, nil
}

func (service *RoundService) CheckIfRoundContainsProblem(round *models.Round, problem *models.Problem) (bool, int, error) {
	var problemset []models.Problem
	err := service.db.Model(round).Association("ProblemSet").Find(&problemset)
	if err != nil {
		return false, -1, err
	}
	for i, roundProblem := range problemset {
		if roundProblem.ID == problem.ID {
			return true, i, nil
		}
	}
	return false, -1, nil
}

func (service *RoundService) DetermineScoreDeltaForUserBySubmission(
	problem *models.Problem,
	participant *models.RoundParticipant,
	round *models.Round,
) (uint, error) {
	var numACSubmissions uint
	// Ensure table names are plural and strings use single quotes
	result := service.db.Raw(`
		SELECT 
			count(*)
		FROM 
			submissions 
		INNER JOIN round_submissions 
			ON submissions.submission_owner_id = round_submissions.id
		LEFT JOIN round_participants
			ON round_submissions.round_participant_id = round_participants.id
		WHERE 
			submissions.verdict = ?
			AND submissions.problem_id = ?
			AND round_participants.participant_auth_id = ?
			AND submissions.submission_owner_type = 'round_submissions'
	`, constants.SUBMISSION_STATUS_ACCEPTED, problem.ID, participant.ParticipantAuthID).Scan(&numACSubmissions)

	if result.Error != nil {
		return 0, result.Error
	}
	// If user already AC this problem, then no score delta for that user
	if numACSubmissions > 0 {
		return 0, nil
	}
	return service.problemAccessor.GetProblemAccessor().DetermineScoreForProblem(problem), nil
}

func (service *RoundService) CreateRoundSubmission(
	submissionParams RoundSubmissionParameters,
	submissionAuthor string,
) (*models.RoundSubmission, error) {
	// get round object
	round, err := service.FindRoundByID(submissionParams.RoundID)
	if err != nil {
		return nil, err
	}

	if round.Status == constants.ROUND_CREATED {
		return nil, &BSGError{Message: "Round haven't started yet", StatusCode: 400}
	}

	if round.Status == constants.ROUND_END {
		return nil, &BSGError{Message: "Round already ended", StatusCode: 400}
	}

	// get problem object
	problem, err := service.problemAccessor.GetProblemAccessor().FindProblemByProblemID(submissionParams.ProblemID)
	if err != nil {
		return nil, err
	}

	// check if problem is in round's problemset
	problemInRoundProblemset, problemIndex, err := service.CheckIfRoundContainsProblem(round, problem)
	if err != nil {
		return nil, err
	}
	if !problemInRoundProblemset {
		return nil, &BSGError{Message: "Invalid problem.", StatusCode: 400}
	}

	// find participant object with matching round id and user auth id
	participant, err := service.FindParticipantByRoundAndUserID(submissionParams.RoundID, submissionAuthor)
	if err != nil {
		return nil, err
	}

	if participant == nil {
		return nil, &BSGError{Message: "User haven't joined round...", StatusCode: 400}
	}

	problemScore, err := service.DetermineScoreDeltaForUserBySubmission(problem, participant, round)
	if err != nil {
		return nil, err
	}

	// create submission object
	newSubmission := models.RoundSubmission{
		RoundID:            round.ID,
		RoundParticipantID: participant.ID,
		Submission: models.Submission{
			Code:                submissionParams.Code,
			Language:            submissionParams.Language,
			ProblemID:           problem.ID,
			ExecutionTime:       submissionParams.ExecutionTime,
			Verdict:             submissionParams.Verdict,
			SubmissionTimestamp: time.Now(),
		},
		Score: problemScore,
	}
	if err := service.db.Create(&newSubmission).Error; err != nil {
		return nil, err
	}

	// establish relationship with round
	if err := service.db.Model(round).Association("RoundSubmissions").Append(&newSubmission); err != nil {
		return nil, err
	}

	// establish relationship with round participant
	if err := service.db.Model(participant).Association("RoundSubmissions").Append(&newSubmission); err != nil {
		return nil, err
	}

	// skip submission queue in unit tests
	if service.submissionQueue != nil {
		if err := service.submissionQueue.AddSubmissionToQueue(problem, &newSubmission); err != nil {
			log.Printf("failed to queue submission: %v", err)
		}
	}

	if service.rtcClient != nil {
		var userHandle string
		var user models.User
		if err := service.db.Where("auth_id = ?", submissionAuthor).First(&user).Error; err == nil && user.Handle != "" {
			userHandle = user.Handle
		} else {
			userHandle = submissionAuthor
		}
		newSubmissionReq := requests.NewSubmissionRequest{
			UserHandle: userHandle,
			RoomID:     round.RoomID.String(),
			ProblemID:  problem.Slug,
			Verdict:    submissionParams.Verdict,
		}
		if _, err := service.rtcClient.SendMessage("new-submission", newSubmissionReq); err != nil {
			log.Printf("Error sending new-submission message: %v", err)
		}
	}

	problemCount := service.db.Model(round).Association("ProblemSet").Count()

	if submissionParams.Verdict == constants.SUBMISSION_STATUS_ACCEPTED {
		// Increment solved count on first-time AC (problemScore > 0 means not previously solved)
		if problemScore > 0 {
			service.db.Model(participant).Update("solved_problem_count", gorm.Expr("solved_problem_count + ?", 1))

			points, err := CalculateScore(submissionParams.ExecutionTime, problem.Difficulty) // runtime-based formula, only on first-time AC so repeat accepts add nothing
			if err != nil {
				log.Printf("Error calculating statistics score: %v", err)
			} else if err := AddRoundScore(service.db, participant.ParticipantAuthID, round.RoomID.String(), round.ID, points); err != nil {
				log.Printf("Error saving statistics score: %v", err) // non-fatal: the submission itself is already saved
			}
		}

		if problemIndex == int(problemCount)-1 {
			// user solved their last problem, round keeps running for others
			log.Printf("User %s finished all problems in round %d", participant.ParticipantAuthID, round.ID)
		} else {
			// not the last problem, send next-problem event to this user only
			var problemset []models.Problem
			service.db.Model(round).Association("ProblemSet").Find(&problemset)

			if problemIndex+1 < len(problemset) {
				nextProblem := problemset[problemIndex+1]
				if service.rtcClient != nil {
					req := requests.NextProblemRequest{
						RoomID:      round.RoomID.String(),
						NextProblem: nextProblem.Slug,
						UserHandle:  participant.ParticipantAuthID,
					}
					if _, err := service.rtcClient.SendMessage("next-problem", req); err != nil {
						log.Printf("Error sending next-problem message: %v", err)
					}
				}
			}
		}
	}

	return &newSubmission, nil
}

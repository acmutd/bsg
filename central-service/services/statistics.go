package services

import (
	"math"
	"strings"

	"github.com/acmutd/bsg/central-service/models"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Statistics struct {
	db        *gorm.DB
	rdb       *redis.Client
	rtcClient *RTCClient
}

func InitializeStatisticService(db *gorm.DB, rdb *redis.Client, rtcClient *RTCClient) Statistics {
	return Statistics{db, rdb, rtcClient}
}

type UserStatistics struct {
	TotalScore float64 `json:"score"`
}

type RoomScoreEntry struct {
	UserAuthID string  `json:"userAuthID"`
	Score      float64 `json:"score"`
}

// Points for one accepted problem: base * e^(-0.001 * runtime in ms), rounded
func CalculateScore(runtime uint, difficulty string) (float64, error) {
	difficultString := strings.ToLower(difficulty)

	var score float64

	if difficultString == "easy" {
		score = 100 * math.Exp(-0.001*float64(runtime))

	} else if difficultString == "medium" {
		score = 200 * math.Exp(-0.001*float64(runtime))

	} else if difficultString == "hard" {
		score = 300 * math.Exp(-0.001*float64(runtime))

	} else {
		return 0, BSGError{422, "Invalid difficulty string"}
	}

	return math.Round(score), nil
}

// Adds points to the user's row for this round, creating it on first solve; single upsert so concurrent submissions can't lose an update
func AddRoundScore(db *gorm.DB, userID string, roomID string, roundID uint, points float64) error {
	row := models.Statistics{UserID: userID, RoomID: roomID, RoundID: roundID, Score: points}
	return db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}, {Name: "room_id"}, {Name: "round_id"}},
		DoUpdates: clause.Assignments(map[string]interface{}{"score": gorm.Expr("statistics.score + EXCLUDED.score")}),
	}).Create(&row).Error
}

// Room score for one user = sum of their round scores in this room
func (service *Statistics) GetRoomScore(userID string, roomID string) (UserStatistics, error) {
	var total float64
	result := service.db.Model(&models.Statistics{}).
		Select("COALESCE(SUM(score), 0)").
		Where("user_id = ? AND room_id = ?", userID, roomID).
		Scan(&total)
	if result.Error != nil {
		return UserStatistics{}, result.Error
	}
	return UserStatistics{total}, nil
}

// Room score for every user in the room, highest first
func (service *Statistics) GetRoomScores(roomID string) ([]RoomScoreEntry, error) {
	entries := []RoomScoreEntry{}
	result := service.db.Model(&models.Statistics{}).
		Select("user_id AS user_auth_id, SUM(score) AS score").
		Where("room_id = ?", roomID).
		Group("user_id").
		Order("score DESC").
		Scan(&entries)
	if result.Error != nil {
		return nil, result.Error
	}
	return entries, nil
}

package models

// One row per user per round; a user's room score is the SUM of their rows for that room
type Statistics struct {
	UserID  string  `gorm:"primaryKey;type:text" json:"user_id"`
	RoomID  string  `gorm:"primaryKey;type:text" json:"room_id"`
	RoundID uint    `gorm:"primaryKey;autoIncrement:false" json:"round_id"` // rounds.id, not a per-room 1/2/3 counter
	Score   float64 `gorm:"not null;default:0" json:"score"`
}

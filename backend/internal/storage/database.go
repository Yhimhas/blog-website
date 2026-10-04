package storage

import (
	"context"
	"errors"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"time"
)

// Open never migrates implicitly and never logs SQL or credentials.
func Open(dsn string) (*gorm.DB, error) {
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{DisableAutomaticPing: true, TranslateError: true, Logger: logger.Default.LogMode(logger.Silent), NowFunc: func() time.Time { return time.Now().UTC() }})
	if err != nil {
		return nil, errors.New("database configuration invalid")
	}
	pool, err := db.DB()
	if err != nil {
		return nil, err
	}
	pool.SetMaxOpenConns(10)
	pool.SetMaxIdleConns(5)
	pool.SetConnMaxLifetime(30 * time.Minute)
	return db, nil
}
func Ready(ctx context.Context, db *gorm.DB) error {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	// Check required tables as well as connectivity: an unmigrated database is not ready.
	if err := db.WithContext(ctx).Exec("SELECT admin_users.role, music_items.public_media_kind,music_sources.config_version,daily_recommendations.status,music_items.candidate_next_check_at FROM posts, post_revisions, post_revision_tags, sessions, music_sources, daily_recommendations, admin_users, music_items, music_playback_checks, music_playback_control,music_library_state LIMIT 0").Error; err != nil {
		return err
	}
	var revision int64
	return db.WithContext(ctx).Raw("SELECT revision FROM seo_publication WHERE singleton = true").Row().Scan(&revision)
}

package storage_test

import (
	"blog-website/backend/internal/auth"
	"blog-website/backend/migrations"
	"fmt"
	"gorm.io/gorm"
	"testing"
)

func TestMusicMigrationPreservesLegacyDataAndInterruptedHistory(t *testing.T) {
	db := testDB(t)
	schema := "music_legacy_" + auth.Token()[:16]
	if e := db.Exec("CREATE SCHEMA " + schema).Error; e != nil {
		t.Fatal(e)
	}
	t.Log("Retained legacy migration schema:", schema)
	e := db.Transaction(func(tx *gorm.DB) error {
		if e := tx.Exec("SET LOCAL search_path TO " + schema).Error; e != nil {
			return e
		}
		names := []string{"000001_initial.up.sql", "000002_user_roles.up.sql", "000003_music_playback.up.sql", "000004_music_public_playback.up.sql", "000005_post_revisions.up.sql", "000006_seo_publication.up.sql"}
		for _, name := range names {
			body, e := migrations.Files.ReadFile(name)
			if e != nil {
				return e
			}
			if e = tx.Exec(string(body)).Error; e != nil {
				return e
			}
		}
		if e := tx.Exec(`INSERT INTO admin_users(id,username,password_hash,role,created_at) VALUES ('legacy-admin','legacy-admin','unchanged-fixture-hash','admin',now());
   INSERT INTO music_items(id,provider,external_id,title,source_url,availability) VALUES ('netease:1','netease','1','legacy song','https://music.163.com/song?id=1','unknown');
   INSERT INTO source_items(source_id,item_id,position) VALUES ('netease:595975585','netease:1',0);
   UPDATE music_sources SET sync_status='running',snapshot_hash='legacy-hash',synced_at=now();
   INSERT INTO netease_sync_runs(id,source_id,status,started_at,request_id) VALUES ('old-one','netease:595975585','running',now(),'legacy'),('old-two','netease:595975585','running',now(),'legacy');
   INSERT INTO daily_recommendations(date,timezone,algorithm) VALUES ('2026-10-03','Asia/Shanghai','legacy'),('2026-10-04','Asia/Shanghai','legacy');
   INSERT INTO daily_recommendation_items(date,position,item_id,snapshot) VALUES ('2026-10-03',0,'netease:1','{"title":"immutable legacy snapshot"}'::jsonb)`).Error; e != nil {
			return e
		}
		for _, name := range []string{"000007_music_sync_jobs.up.sql", "000008_recommendation_readiness.up.sql"} {
			body, e := migrations.Files.ReadFile(name)
			if e != nil {
				return e
			}
			if e = tx.Exec(string(body)).Error; e != nil {
				return e
			}
		}
		var intact bool
		if e := tx.Raw(`SELECT (SELECT count(*) FROM music_items)=1 AND (SELECT count(*) FROM source_items WHERE active)=1
   AND (SELECT password_hash FROM admin_users WHERE id='legacy-admin')='unchanged-fixture-hash'
   AND (SELECT snapshot_hash FROM music_sources WHERE id='netease:595975585')='legacy-hash'
   AND (SELECT count(*) FROM netease_sync_runs WHERE status='failed' AND outcome='interrupted')=2
   AND (SELECT status FROM daily_recommendations WHERE date='2026-10-04')='ready'
   AND (SELECT snapshot->>'title' FROM daily_recommendation_items WHERE date='2026-10-03')='immutable legacy snapshot'
   AND (SELECT revision FROM music_library_state WHERE id=1)=1`).Scan(&intact).Error; e != nil {
			return e
		}
		if !intact {
			return fmt.Errorf("legacy migration changed business data or deleted history")
		}
		return nil
	})
	if e != nil {
		t.Fatal(e)
	}
}

// Explicit local administration. No public account creation or implicit migration.
package main

import (
	"blog-website/backend/internal/auth"
	"blog-website/backend/internal/music"
	"blog-website/backend/internal/music/provider"
	"blog-website/backend/internal/music/provider/bilibili"
	"blog-website/backend/internal/music/provider/netease"
	"blog-website/backend/internal/storage"
	"blog-website/backend/migrations"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	migrate "github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/postgres"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"io"
	"os"
	"time"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run() error {
	if len(os.Args) < 2 {
		return errors.New("usage: go run ./cmd/manage migrate|create-admin|create-user|import-music <file.json>|import-bilibili <file.json>|sync-music <sourceId>")
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	switch os.Args[1] {
	case "sync-music":
		if len(os.Args) != 3 {
			return errors.New("sync-music requires sourceId")
		}
		db, err := storage.Open(dsn)
		if err != nil {
			return err
		}
		pool, _ := db.DB()
		defer pool.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 110*time.Second)
		defer cancel()
		s := music.New(db, provider.Registry{"netease": netease.New(), "bilibili": bilibili.NewMetadata()}, ctx)
		defer s.Stop()
		r, err := s.StartSync(ctx, os.Args[2], "manage")
		if err != nil {
			return err
		}
		tick := time.NewTicker(time.Second)
		defer tick.Stop()
		for r.Status == "running" {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-tick.C:
			}
			r, err = s.GetRun(ctx, r.ID)
			if err != nil {
				return err
			}
		}
		b, _ := json.Marshal(r)
		fmt.Println(string(b))
		if r.Status == "failed" {
			return errors.New("sync failed; previous snapshot preserved")
		}
		return nil
	case "import-bilibili":
		if len(os.Args) != 3 {
			return errors.New("import-bilibili requires snapshot JSON")
		}
		file, err := os.Open(os.Args[2])
		if err != nil {
			return err
		}
		defer file.Close()
		source, items, err := music.DecodeBilibiliSnapshot(file)
		if err != nil {
			return err
		}
		db, err := storage.Open(dsn)
		if err != nil {
			return err
		}
		pool, _ := db.DB()
		defer pool.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var ambiguous int64
		if err := db.WithContext(ctx).Table("music_items").Where("provider='bilibili' AND part_key <> '1'").Count(&ambiguous).Error; err != nil {
			return err
		}
		if ambiguous > 0 {
			return errors.New("existing non-P1 IDs require manual mapping before import")
		}
		if err := music.Import(ctx, db, source, items); err != nil {
			return err
		}
		fmt.Printf("imported source=%s tracks=%d availability=unknown\n", source.ID, len(items))
		return nil
	case "import-music":
		if len(os.Args) != 3 {
			return errors.New("import-music requires a JSON file")
		}
		file, err := os.Open(os.Args[2])
		if err != nil {
			return errors.New("cannot read import file")
		}
		defer file.Close()
		var payload struct {
			Source struct {
				ID         string  `json:"id"`
				Provider   string  `json:"provider"`
				ExternalID string  `json:"externalId"`
				Title      string  `json:"title"`
				SourceURL  string  `json:"sourceUrl"`
				EmbedURL   *string `json:"embedUrl"`
			} `json:"source"`
			Tracks []provider.Track `json:"tracks"`
		}
		decoder := json.NewDecoder(io.LimitReader(file, 4*1024*1024+1))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&payload) != nil || decoder.Decode(new(any)) != io.EOF || payload.Tracks == nil {
			return errors.New("invalid import JSON (source and explicit tracks array required)")
		}
		db, err := storage.Open(dsn)
		if err != nil {
			return err
		}
		pool, _ := db.DB()
		defer pool.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		v := payload.Source
		if err := music.Import(ctx, db, music.Source{ID: v.ID, Provider: v.Provider, ExternalID: v.ExternalID, Title: v.Title, SourceURL: v.SourceURL, EmbedURL: v.EmbedURL}, payload.Tracks); err != nil {
			return errors.New("import failed; validate source, tracks, migration and active sync status")
		}
		fmt.Println("music snapshot imported")
		return nil
	case "migrate":
		source, err := iofs.New(migrations.Files, ".")
		if err != nil {
			return err
		}
		m, err := migrate.NewWithSourceInstance("iofs", source, dsn)
		if err != nil {
			return errors.New("migration connection failed; verify DATABASE_URL")
		}
		defer m.Close()
		if err = m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
			return errors.New("migration failed; inspect schema_migrations dirty/version before retrying")
		}
		fmt.Println("migrations applied")
		return nil
	case "create-admin", "create-user":
		username, password := os.Getenv("ADMIN_USERNAME"), os.Getenv("ADMIN_PASSWORD")
		os.Unsetenv("ADMIN_PASSWORD")
		role := "admin"
		if os.Args[1] == "create-user" {
			role = "user"
			username, password = os.Getenv("USER_USERNAME"), os.Getenv("USER_PASSWORD")
			os.Unsetenv("USER_PASSWORD")
		}
		db, err := storage.Open(dsn)
		if err != nil {
			return err
		}
		pool, _ := db.DB()
		defer pool.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := auth.CreateAccount(ctx, db, username, password, role); err != nil {
			return errors.New("account creation failed: use a unique username (1–100 characters), a 12–72 byte password, and migrate first")
		}
		fmt.Println(role + " account created")
		return nil
	default:
		return errors.New("unknown command")
	}
}

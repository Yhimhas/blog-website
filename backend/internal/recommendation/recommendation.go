package recommendation

import (
	"blog-website/backend/internal/auth"
	"blog-website/backend/internal/blog"
	"blog-website/backend/internal/music"
	"blog-website/backend/internal/music/provider"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"gorm.io/gorm"
	"math/rand/v2"
	"sort"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"
)

var Shanghai = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		panic(err)
	}
	return loc
}()

func Date(now time.Time) string { return now.In(Shanghai).Format("2006-01-02") }

type Result struct {
	Date        string           `json:"date"`
	Timezone    string           `json:"timezone"`
	Status      string           `json:"status"`
	Items       []provider.Track `json:"items"`
	PublishedAt *time.Time       `json:"publishedAt"`
}
type Service struct{ DB *gorm.DB }

var ErrNoCandidates = fmt.Errorf("no qualified recommendation candidates: %w", blog.ErrConflict)
var ErrAlreadyPublished = fmt.Errorf("recommendation already published: %w", blog.ErrConflict)

// Select favors never-recently-played tracks, then progressively relaxes the window.
// Randomness is injected; candidates are sorted so input order cannot bias selection.
func Select(candidates []provider.Track, recent map[string]int, count int, rng *rand.Rand) []provider.Track {
	pool := append([]provider.Track{}, candidates...)
	sort.Slice(pool, func(i, j int) bool { return pool[i].ID < pool[j].ID })
	rng.Shuffle(len(pool), func(i, j int) { pool[i], pool[j] = pool[j], pool[i] })
	out := []provider.Track{}
	used := map[string]bool{}
	lastAuthor := ""
	for window := 7; window >= 0 && len(out) < count; window-- {
		for len(out) < count {
			best := -1
			for i, t := range pool {
				if used[t.ID] || t.Availability != "available" {
					continue
				}
				if days, ok := recent[t.ID]; ok && days <= window {
					continue
				}
				if best < 0 {
					best = i
				}
				if t.Author == nil || *t.Author != lastAuthor {
					best = i
					break
				}
			}
			if best < 0 {
				break
			}
			v := pool[best]
			used[v.ID] = true
			out = append(out, v)
			lastAuthor = ""
			if v.Author != nil {
				lastAuthor = *v.Author
			}
		}
	}
	return out
}
func (s Service) Get(ctx context.Context, date string) (Result, error) {
	var out Result
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error { var e error; out, e = (Service{DB: tx}).get(ctx, date); return e }, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return out, err
}
func (s Service) get(ctx context.Context, date string) (Result, error) {
	result := Result{Date: date, Timezone: "Asia/Shanghai", Status: "ready", Items: []provider.Track{}}
	var record struct {
		Date        string
		Status      string
		PublishedAt *time.Time
	}
	if err := s.DB.WithContext(ctx).Table("daily_recommendations").Where("date=?", date).Take(&record).Error; err != nil {
		return result, err
	}
	result.Status = record.Status
	result.PublishedAt = record.PublishedAt
	if result.PublishedAt != nil {
		v := result.PublishedAt.UTC()
		result.PublishedAt = &v
	}
	var rows []struct{ Snapshot []byte }
	if err := s.DB.WithContext(ctx).Table("daily_recommendation_items").Where("date=?", date).Order("position").Find(&rows).Error; err != nil {
		return result, err
	}
	for _, row := range rows {
		var t provider.Track
		if err := json.Unmarshal(row.Snapshot, &t); err != nil {
			return result, err
		}
		if err := provider.Validate([]provider.Track{t}, t.Provider); err != nil {
			return result, err
		}
		result.Items = append(result.Items, t)
	}
	return result, nil
}
func (s Service) Generate(ctx context.Context, now time.Time) error {
	return s.generate(ctx, now, false, "", "")
}
func (s Service) FillEmpty(ctx context.Context, now time.Time, requestID, reason string) error {
	if strings.TrimSpace(reason) == "" || !utf8.ValidString(reason) || utf8.RuneCountInString(reason) > 300 {
		return blog.ErrInvalid
	}
	return s.generate(ctx, now, true, requestID, reason)
}
func (s Service) generate(ctx context.Context, now time.Time, fill bool, requestID, reason string) error {
	date := Date(now)
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?))", "recommendation:"+date).Error; err != nil {
			return err
		}
		var records []struct {
			Status      string
			PublishedAt *time.Time
		}
		if err := tx.Table("daily_recommendations").Where("date=?", date).Find(&records).Error; err != nil {
			return err
		}
		if len(records) > 0 {
			var count int64
			if err := tx.Table("daily_recommendation_items").Where("date=?", date).Count(&count).Error; err != nil {
				return err
			}
			if count > 0 {
				if fill {
					return ErrAlreadyPublished
				}
				return nil
			}
			if records[0].Status == "ready" && !fill {
				return nil
			}
		} else if fill {
			return gorm.ErrRecordNotFound
		}
		tracks, err := music.ReadTracks(tx.Table("music_items m").Select("DISTINCT ON (m.id) m.*,si.source_id AS playlist_id").Joins("JOIN source_items si ON si.item_id=m.id AND si.active JOIN music_sources s ON s.id=si.source_id AND s.enabled").Where("m.availability='available' AND (m.playback_error_code IS NULL OR m.playback_error_code='') AND m.public_playback_scope='public' AND m.public_media_kind<>'preview' AND m.playback_checked_at>=? AND s.synced_at IS NOT NULL", now.Add(-24*time.Hour)).Order("m.id,si.source_id"))
		if err != nil {
			return err
		}
		var history []struct {
			ItemID string
			Days   int
		}
		if err := tx.Raw("SELECT item_id, min(?::date-date) AS days FROM daily_recommendation_items WHERE date >= ?::date - 7 AND date < ?::date GROUP BY item_id", date, date, date).Scan(&history).Error; err != nil {
			return err
		}
		recent := map[string]int{}
		for _, v := range history {
			recent[v.ItemID] = v.Days
		}
		picked := Select(tracks, recent, 3, rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64())))
		if fill && len(picked) == 0 {
			return ErrNoCandidates
		}
		if err := tx.Exec("INSERT INTO daily_recommendations(date,timezone,algorithm,status) VALUES (?,'Asia/Shanghai','recent7-author-v1','waiting_candidates') ON CONFLICT(date) DO NOTHING", date).Error; err != nil {
			return err
		}
		for i, t := range picked {
			snapshot, err := json.Marshal(t)
			if err != nil {
				return err
			}
			if err := tx.Exec("INSERT INTO daily_recommendation_items(date,position,item_id,snapshot) VALUES (?,?,?,?::jsonb)", date, i, t.ID, string(snapshot)).Error; err != nil {
				return err
			}
		}
		if len(picked) > 0 {
			if err := tx.Exec("UPDATE daily_recommendations SET status='ready',published_at=now() WHERE date=?", date).Error; err != nil {
				return err
			}
		}
		if fill {
			return tx.Exec("INSERT INTO recommendation_admin_actions(id,date,request_id,reason) VALUES (?,?,?,?)", auth.Token(), date, requestID, reason).Error
		}
		return nil
	})
}

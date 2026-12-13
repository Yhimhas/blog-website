package music

import (
	"blog-website/backend/internal/music/provider"
	"context"
	"errors"
	"fmt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"time"
	"unicode/utf8"
)

type AdminSource struct {
	Source
	Enabled             bool       `json:"enabled"`
	ConfigVersion       int64      `json:"version"`
	AutoSyncEnabled     bool       `json:"autoSyncEnabled"`
	SyncIntervalSeconds int        `json:"syncIntervalSeconds"`
	NextSyncAt          *time.Time `json:"nextSyncAt"`
	CooldownUntil       *time.Time `json:"cooldownUntil"`
	ConsecutiveFailures int        `json:"consecutiveFailures"`
	DisplayName         *string    `json:"displayName"`
	RemoteTitle         *string    `json:"remoteTitle"`
	RunID               *string    `json:"runId"`
}

var ErrSourceExists = fmt.Errorf("music source already exists: %w", gorm.ErrDuplicatedKey)

func (s *Service) AdminSources(ctx context.Context) ([]AdminSource, error) {
	sources, e := playlists(s.DB.WithContext(ctx), true)
	if e != nil {
		return nil, e
	}
	out := []AdminSource{}
	var runs []Run
	if e = s.DB.WithContext(ctx).Where("status='running'").Find(&runs).Error; e != nil {
		return nil, e
	}
	bySource := map[string]string{}
	for _, r := range runs {
		bySource[r.SourceID] = r.ID
	}
	for _, v := range sources {
		a := AdminSource{Source: v, Enabled: v.Enabled, ConfigVersion: v.ConfigVersion, AutoSyncEnabled: v.AutoSyncEnabled, SyncIntervalSeconds: v.SyncIntervalSeconds, NextSyncAt: v.NextSyncAt, CooldownUntil: v.CooldownUntil, ConsecutiveFailures: v.ConsecutiveFailures, DisplayName: v.DisplayName, RemoteTitle: v.RemoteTitle}
		if id := bySource[v.ID]; id != "" {
			a.RunID = &id
		}
		out = append(out, a)
	}
	return out, nil
}
func validateDisplayName(v *string) error {
	if v != nil && (!utf8.ValidString(*v) || utf8.RuneCountInString(*v) > 160 || strings.ContainsRune(*v, 0)) {
		return provider.InvalidPayload
	}
	return nil
}
func (s *Service) CreateSource(ctx context.Context, raw string, name *string) (Source, error) {
	ref, e := provider.ParseSource(raw)
	if e != nil {
		return Source{}, e
	}
	if e = validateDisplayName(name); e != nil {
		return Source{}, e
	}
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if trimmed == "" {
			name = nil
		} else {
			name = &trimmed
		}
	}
	v := Source{ID: ref.Provider + ":" + ref.ExternalID, Provider: ref.Provider, ExternalID: ref.ExternalID, Title: ref.Title, SourceURL: ref.SourceURL, Enabled: true, SyncStatus: "pending", ConfigVersion: 1, SyncIntervalSeconds: 1800, DisplayName: name}
	e = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockLibrary(tx); e != nil {
			return e
		}
		if e := tx.Create(&v).Error; e != nil {
			return e
		}
		return BumpLibrary(tx)
	})
	if errors.Is(e, gorm.ErrDuplicatedKey) {
		e = ErrSourceExists
	}
	return v, e
}

type SourcePatch struct {
	Version             int64   `json:"version"`
	DisplayName         *string `json:"displayName,omitempty"`
	Enabled             *bool   `json:"enabled,omitempty"`
	AutoSyncEnabled     *bool   `json:"autoSyncEnabled,omitempty"`
	SyncIntervalSeconds *int    `json:"syncIntervalSeconds,omitempty"`
}

func (s *Service) PatchSource(ctx context.Context, id string, p SourcePatch) error {
	if p.DisplayName == nil && p.Enabled == nil && p.AutoSyncEnabled == nil && p.SyncIntervalSeconds == nil {
		return provider.InvalidPayload
	}
	if p.Version < 1 || validateDisplayName(p.DisplayName) != nil || (p.SyncIntervalSeconds != nil && (*p.SyncIntervalSeconds < 300 || *p.SyncIntervalSeconds > 86400)) {
		return provider.InvalidPayload
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockLibrary(tx); e != nil {
			return e
		}
		var src Source
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&src).Error; e != nil {
			return e
		}
		if src.ConfigVersion != p.Version {
			return ErrConfigConflict
		}
		values := map[string]any{}
		publicChanged := false
		if p.DisplayName != nil {
			name := strings.TrimSpace(*p.DisplayName)
			oldName := ""
			if src.DisplayName != nil {
				oldName = *src.DisplayName
			}
			if oldName != name {
				values["display_name"] = nil
				if name != "" {
					values["display_name"] = name
				}
			}
			old := src.Title
			if src.DisplayName != nil {
				old = *src.DisplayName
			} else if src.RemoteTitle != nil {
				old = *src.RemoteTitle
			}
			newName := src.Title
			if name != "" {
				newName = name
			} else if src.RemoteTitle != nil {
				newName = *src.RemoteTitle
			}
			publicChanged = old != newName
		}
		if p.Enabled != nil && src.Enabled != *p.Enabled {
			values["enabled"] = *p.Enabled
			publicChanged = publicChanged || src.Enabled != *p.Enabled
		}
		if p.AutoSyncEnabled != nil && src.AutoSyncEnabled != *p.AutoSyncEnabled {
			values["auto_sync_enabled"] = *p.AutoSyncEnabled
			if *p.AutoSyncEnabled {
				values["next_sync_at"] = time.Now().UTC()
			}
		}
		if p.SyncIntervalSeconds != nil && src.SyncIntervalSeconds != *p.SyncIntervalSeconds {
			values["sync_interval_seconds"] = *p.SyncIntervalSeconds
			values["next_sync_at"] = time.Now().UTC().Add(time.Duration(*p.SyncIntervalSeconds) * time.Second)
		}
		if len(values) == 0 {
			return nil
		}
		if p.AutoSyncEnabled != nil && *p.AutoSyncEnabled && !src.AutoSyncEnabled {
			values["next_sync_at"] = time.Now().UTC()
		}
		if next, ok := values["next_sync_at"].(time.Time); ok && src.CooldownUntil != nil && src.CooldownUntil.After(next) {
			values["next_sync_at"] = src.CooldownUntil
		}
		values["config_version"] = src.ConfigVersion + 1
		values["updated_at"] = time.Now().UTC()
		if publicChanged {
			values["last_changed_at"] = time.Now().UTC()
		}
		if e := tx.Model(&Source{}).Where("id=?", id).Updates(values).Error; e != nil {
			return e
		}
		if publicChanged {
			return BumpLibrary(tx)
		}
		return nil
	})
}
func (s *Service) Runs(ctx context.Context, source string, page, size int) ([]Run, int64, error) {
	out := []Run{}
	var total int64
	q := s.DB.WithContext(ctx).Model(&Run{})
	if source != "" {
		q = q.Where("source_id=?", source)
	}
	if e := q.Count(&total).Error; e != nil {
		return nil, 0, e
	}
	e := q.Order("started_at DESC,id DESC").Offset((page - 1) * size).Limit(size).Find(&out).Error
	for i := range out {
		normalizeRun(&out[i])
	}
	return out, total, e
}

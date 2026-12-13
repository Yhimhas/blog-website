package music

import (
	"blog-website/backend/internal/auth"
	"blog-website/backend/internal/music/provider"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"log/slog"
	"reflect"
	"strconv"
	"sync"
	"time"
)

var ErrBusy = errors.New("sync in progress")
var ErrCapacity = errors.New("sync capacity exceeded")
var ErrCooldown = errors.New("sync cooling down")
var ErrLibraryChanged = errors.New("music library changed")
var ErrConfigConflict = errors.New("source config conflict")

type Source struct {
	publicChanged       bool
	ID                  string     `json:"id"`
	Provider            string     `json:"provider"`
	ExternalID          string     `json:"-"`
	Title               string     `json:"title"`
	SourceURL           string     `json:"sourceUrl"`
	EmbedURL            *string    `json:"embedUrl"`
	Enabled             bool       `json:"-"`
	SyncStatus          string     `json:"syncStatus"`
	SyncErrorCode       *string    `json:"syncErrorCode" gorm:"column:last_error_code"`
	SyncedAt            *time.Time `json:"syncedAt"`
	SnapshotHash        string     `json:"-"`
	TrackCount          int64      `json:"trackCount" gorm:"->"`
	ConfigVersion       int64      `json:"-"`
	AutoSyncEnabled     bool       `json:"-"`
	SyncIntervalSeconds int        `json:"-"`
	NextSyncAt          *time.Time `json:"-"`
	CooldownUntil       *time.Time `json:"-"`
	LastCheckedAt       *time.Time `json:"lastCheckedAt"`
	LastChangedAt       *time.Time `json:"lastChangedAt"`
	ConsecutiveFailures int        `json:"-"`
	RemoteTitle         *string    `json:"-"`
	DisplayName         *string    `json:"-"`
	OwnerExternalID     string     `json:"-"`
	EmptySnapshotHash   *string    `json:"-"`
	EmptyObservedAt     *time.Time `json:"-"`
}

func (Source) TableName() string { return "music_sources" }

type Run struct {
	ID             string     `json:"runId"`
	SourceID       string     `json:"sourceId"`
	Status         string     `json:"status"`
	StartedAt      time.Time  `json:"startedAt"`
	FinishedAt     *time.Time `json:"finishedAt"`
	CandidateCount int        `json:"candidateCount"`
	ErrorCode      *string    `json:"errorCode"`
	RequestID      string     `json:"requestId"`
	TriggerKind    string     `json:"triggerKind"`
	LeaseToken     string     `json:"-"`
	LeaseExpiresAt *time.Time `json:"-"`
	Outcome        *string    `json:"outcome"`
	AddedCount     int        `json:"addedCount"`
	RemovedCount   int        `json:"removedCount"`
	UpdatedCount   int        `json:"updatedCount"`
	SourceCount    int        `json:"sourceCount"`
	SkippedCount   int        `json:"skippedCount"`
}

func (Run) TableName() string { return "netease_sync_runs" }

type SyncOptions struct {
	Timeout     time.Duration
	Concurrency int
}
type Service struct {
	DB           *gorm.DB
	Adapter      provider.Adapter
	Context      context.Context
	Timeout      time.Duration
	cancel       context.CancelFunc
	mu           sync.Mutex
	stopping     bool
	workers      sync.WaitGroup
	slots        chan struct{}
	platformNext map[string]time.Time
}

func New(db *gorm.DB, a provider.Adapter, ctx context.Context) *Service {
	return NewWithOptions(db, a, ctx, SyncOptions{})
}
func NewWithOptions(db *gorm.DB, a provider.Adapter, ctx context.Context, o SyncOptions) *Service {
	if o.Timeout == 0 {
		o.Timeout = 90 * time.Second
	}
	if o.Concurrency == 0 {
		o.Concurrency = 2
	}
	ctx, cancel := context.WithCancel(ctx)
	return &Service{DB: db, Adapter: a, Context: ctx, cancel: cancel, Timeout: o.Timeout, slots: make(chan struct{}, o.Concurrency), platformNext: map[string]time.Time{}}
}
func (s *Service) Stop() { s.mu.Lock(); s.stopping = true; s.cancel(); s.mu.Unlock(); s.workers.Wait() }
func displaySources(out []Source) error {
	for i := range out {
		v := &out[i]
		v.SyncedAt = utcTime(v.SyncedAt)
		v.LastCheckedAt = utcTime(v.LastCheckedAt)
		v.LastChangedAt = utcTime(v.LastChangedAt)
		v.NextSyncAt = utcTime(v.NextSyncAt)
		v.CooldownUntil = utcTime(v.CooldownUntil)
		if v.DisplayName != nil && *v.DisplayName != "" {
			v.Title = *v.DisplayName
		} else if v.RemoteTitle != nil && *v.RemoteTitle != "" {
			v.Title = *v.RemoteTitle
		}
		if !provider.SourceURL(v.SourceURL, v.Provider) || (v.EmbedURL != nil && !provider.OfficialURL(*v.EmbedURL, v.Provider, true)) {
			return provider.InvalidSource
		}
	}
	return nil
}
func playlists(db *gorm.DB, all bool) ([]Source, error) {
	out := []Source{}
	q := db.Table("music_sources s").Select("s.*, (SELECT count(*) FROM source_items si WHERE si.source_id=s.id AND si.active) AS track_count")
	if !all {
		q = q.Where("s.enabled")
	}
	e := q.Order("s.title,s.id").Scan(&out).Error
	if e == nil {
		e = displaySources(out)
	}
	return out, e
}
func (s *Service) Playlists(ctx context.Context) ([]Source, error) {
	return playlists(s.DB.WithContext(ctx), false)
}
func LibraryVersion(tx *gorm.DB) (string, error) {
	var n int64
	e := tx.Table("music_library_state").Select("revision").Where("id=1").Scan(&n).Error
	return strconv.FormatInt(n, 10), e
}
func LockLibrary(tx *gorm.DB) error {
	var row struct{ Revision int64 }
	return tx.Table("music_library_state").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=1").Take(&row).Error
}
func BumpLibrary(tx *gorm.DB) error {
	return tx.Exec("UPDATE music_library_state SET revision=revision+1 WHERE id=1").Error
}
func (s *Service) Library(ctx context.Context) ([]Source, string, error) {
	var out []Source
	var version string
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var e error
		version, e = LibraryVersion(tx)
		if e != nil {
			return e
		}
		out, e = playlists(tx, false)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return out, version, e
}

type trackRow struct {
	provider.Track
	PartKey string
}

func ReadTracks(db *gorm.DB) ([]provider.Track, error) {
	rows := []trackRow{}
	if e := db.Scan(&rows).Error; e != nil {
		return nil, e
	}
	out := []provider.Track{}
	for _, r := range rows {
		v := r.Track
		if r.PartKey != "" {
			p := r.PartKey
			v.PartID = &p
		}
		if e := provider.Validate([]provider.Track{v}, v.Provider); e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	return out, nil
}
func (s *Service) Tracks(ctx context.Context, id string, page, size int) ([]provider.Track, int64, error) {
	out, n, _, e := s.TracksVersion(ctx, id, page, size, "")
	return out, n, e
}
func (s *Service) TracksVersion(ctx context.Context, id string, page, size int, expected string) ([]provider.Track, int64, string, error) {
	out := []provider.Track{}
	var total int64
	var version string
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var e error
		version, e = LibraryVersion(tx)
		if e != nil {
			return e
		}
		if expected != "" && expected != version {
			return ErrLibraryChanged
		}
		var src Source
		if e = tx.Where("id=? AND enabled", id).Take(&src).Error; e != nil {
			return e
		}
		q := tx.Table("music_items m").Joins("JOIN source_items si ON si.item_id=m.id").Where("si.source_id=? AND si.active", id)
		if e = q.Count(&total).Error; e != nil {
			return e
		}
		if total == 0 || int64(page-1) > (total-1)/int64(size) {
			return nil
		}
		out, e = ReadTracks(q.Select("m.*").Order("si.position,m.id").Offset((page - 1) * size).Limit(size))
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return out, total, version, e
}
func (s *Service) GetRun(ctx context.Context, id string) (Run, error) {
	var r Run
	e := s.DB.WithContext(ctx).Where("id=?", id).Take(&r).Error
	normalizeRun(&r)
	return r, e
}
func utcTime(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := t.UTC()
	return &v
}
func normalizeRun(r *Run) { r.StartedAt = r.StartedAt.UTC(); r.FinishedAt = utcTime(r.FinishedAt) }
func (s *Service) StartSync(ctx context.Context, id, requestID string) (Run, error) {
	return s.claim(ctx, id, requestID, "manual", false)
}
func (s *Service) claim(ctx context.Context, id, requestID, trigger string, due bool) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stopping || s.Context.Err() != nil {
		return Run{}, ErrCapacity
	}
	select {
	case s.slots <- struct{}{}:
	default:
		return Run{}, ErrCapacity
	}
	now := time.Now().UTC()
	expires := now.Add(s.Timeout + 15*time.Second)
	run := Run{ID: auth.Token(), SourceID: id, Status: "running", StartedAt: now, RequestID: requestID, TriggerKind: trigger, LeaseToken: auth.Token(), LeaseExpiresAt: &expires}
	var source Source
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		lock := clause.Locking{Strength: "UPDATE"}
		if due {
			lock.Options = "SKIP LOCKED"
		}
		q := tx.Clauses(lock).Where("id=? AND enabled", id)
		if due {
			q = q.Where("auto_sync_enabled AND (next_sync_at IS NULL OR next_sync_at<=?)", now)
		}
		if e := q.Take(&source).Error; e != nil {
			return e
		}
		if source.Provider != "netease" && source.Provider != "bilibili" {
			return provider.InvalidSource
		}
		if source.SyncStatus == "running" {
			var existing Run
			if e := tx.Where("source_id=? AND status='running'", id).Take(&existing).Error; e != nil {
				return e
			}
			run = existing
			normalizeRun(&run)
			return ErrBusy
		}
		if source.CooldownUntil != nil && source.CooldownUntil.After(now) {
			return ErrCooldown
		}
		if s.platformNext[source.Provider].After(now) {
			return ErrCapacity
		}
		if e := tx.Create(&run).Error; e != nil {
			return e
		}
		return tx.Model(&Source{}).Where("id=?", id).Updates(map[string]any{"sync_status": "running", "last_error_code": nil, "last_error_at": nil, "updated_at": now}).Error
	})
	if e != nil {
		<-s.slots
		return run, e
	}
	s.platformNext[source.Provider] = now.Add(time.Second)
	s.workers.Add(1)
	go func() { defer s.workers.Done(); defer func() { <-s.slots }(); s.execute(source, run) }()
	return run, nil
}
func (s *Service) DispatchDue(ctx context.Context) error {
	if e := s.Recover(ctx); e != nil {
		return e
	}
	var ids []string
	now := time.Now().UTC()
	if e := s.DB.WithContext(ctx).Model(&Source{}).Where("enabled AND auto_sync_enabled AND sync_status<>'running' AND (next_sync_at IS NULL OR next_sync_at<=?) AND (cooldown_until IS NULL OR cooldown_until<=?)", now, now).Order("next_sync_at NULLS FIRST,id").Limit(cap(s.slots)).Pluck("id", &ids).Error; e != nil {
		return e
	}
	for _, id := range ids {
		_, e := s.claim(ctx, id, "scheduler", "scheduled", true)
		if e != nil && !errors.Is(e, ErrBusy) && !errors.Is(e, ErrCapacity) && !errors.Is(e, ErrCooldown) && !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
	}
	return nil
}
func (s *Service) execute(source Source, run Run) {
	ctx, cancel := context.WithTimeout(s.Context, s.Timeout)
	defer cancel()
	log := slog.Default().With("sourceId", source.ID, "runId", run.ID, "requestId", run.RequestID)
	ctx = provider.WithSyncLogger(ctx, log)
	ref := provider.Ref{Provider: source.Provider, ExternalID: source.ExternalID, Title: source.Title, SourceURL: source.SourceURL, EmbedURL: source.EmbedURL}
	var snap provider.Snapshot
	var e error
	if a, ok := s.Adapter.(provider.MetadataAdapter); ok {
		snap, e = a.FetchSnapshot(ctx, ref)
	} else {
		snap.Tracks, e = s.Adapter.FetchPlaylist(ctx, ref)
		snap.RemoteCount = len(snap.Tracks)
		snap.ObservedCount = len(snap.Tracks)
		snap.EmptyConfirmed = len(snap.Tracks) == 0
	}
	if e == nil {
		e = snap.Validate(source.Provider)
	}
	if e == nil {
		e = s.commitSnapshot(ctx, source, run, snap)
	}
	if e != nil {
		code := provider.Code(e)
		if s.Context.Err() != nil {
			code = "SYNC_CANCELLED"
		}
		if errors.Is(e, ErrConfigConflict) {
			code = "SYNC_CANCELLED"
		}
		cleanup, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		var retry provider.RateLimit
		var delay time.Duration
		if errors.As(e, &retry) {
			delay = retry.RetryAfter
		}
		if e := s.failWithDelay(cleanup, run, code, delay); e != nil {
			log.Error("music sync terminal write failed")
		} else {
			log.Warn("music sync ended", "errorCode", code)
		}
	} else {
		log.Info("music sync completed", "count", len(snap.Tracks))
	}
}
func Backoff(failures int) time.Duration {
	delays := []time.Duration{5 * time.Minute, 15 * time.Minute, time.Hour, 6 * time.Hour}
	i := failures - 1
	if i < 0 {
		i = 0
	}
	if i >= len(delays) {
		i = len(delays) - 1
	}
	return delays[i]
}
func (s *Service) fail(ctx context.Context, r Run, code string) error {
	return s.failWithDelay(ctx, r, code, 0)
}
func (s *Service) failWithDelay(ctx context.Context, r Run, code string, retry time.Duration) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var src Source
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", r.SourceID).Take(&src).Error; e != nil {
			return e
		}
		now := time.Now().UTC()
		outcome := "failed"
		if code == "SYNC_CANCELLED" {
			outcome = "cancelled"
		}
		res := tx.Model(&Run{}).Where("id=? AND status='running' AND lease_token=?", r.ID, r.LeaseToken).Updates(map[string]any{"status": "failed", "outcome": outcome, "finished_at": now, "error_code": code})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return nil
		}
		changes := map[string]any{"sync_status": "failed", "last_error_code": code, "last_error_at": now, "last_checked_at": now, "updated_at": now}
		if outcome == "cancelled" {
			changes["sync_status"] = "pending"
			changes["last_error_code"] = nil
			changes["last_error_at"] = nil
		} else {
			n := src.ConsecutiveFailures + 1
			delay := Backoff(n)
			if retry > delay {
				delay = retry
			}
			next := now.Add(delay)
			changes["consecutive_failures"] = n
			changes["next_sync_at"] = next
			changes["cooldown_until"] = next
			if code == "UPSTREAM_ACCESS_RESTRICTED" || code == "UPSTREAM_UNAUTHORIZED" {
				changes["auto_sync_enabled"] = false
			}
		}
		return tx.Model(&Source{}).Where("id=?", src.ID).Updates(changes).Error
	})
}
func (s *Service) Recover(ctx context.Context) error {
	var runs []Run
	if e := s.DB.WithContext(ctx).Where("status='running' AND lease_expires_at<=?", time.Now().UTC()).Find(&runs).Error; e != nil {
		return e
	}
	for _, r := range runs {
		if e := s.fail(ctx, r, "SYNC_INTERRUPTED"); e != nil {
			return e
		}
	}
	return nil
}
func snapshotHash(snap provider.Snapshot) string {
	b, _ := json.Marshal(snap)
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
func (s *Service) ReplaceSnapshot(ctx context.Context, src Source, r Run, items []provider.Track) error {
	snap := provider.Snapshot{Tracks: items, RemoteCount: len(items), ObservedCount: len(items), EmptyConfirmed: len(items) == 0}
	return s.commitSnapshot(ctx, src, r, snap)
}
func nextSuccess(src Source, r Run, now time.Time) time.Time {
	interval := src.SyncIntervalSeconds
	if interval < 300 {
		interval = 1800
	}
	// Stable small jitter spreads sources and restarts without changing cadence materially.
	sum := sha256.Sum256([]byte(src.ID + r.ID))
	return now.Add(time.Duration(interval+int(sum[0])%31) * time.Second)
}
func (s *Service) commitSnapshot(ctx context.Context, src Source, r Run, snap provider.Snapshot) error {
	if e := snap.Validate(src.Provider); e != nil {
		return e
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := LockLibrary(tx); e != nil {
			return e
		}
		var current Source
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", src.ID).Take(&current).Error; e != nil {
			return e
		}
		var active Run
		q := tx.Where("id=? AND status='running' AND lease_token=?", r.ID, r.LeaseToken)
		if r.TriggerKind != "import" {
			q = q.Where("lease_expires_at>?", time.Now().UTC())
		}
		if e := q.Take(&active).Error; e != nil {
			return e
		}
		if !current.Enabled || current.ConfigVersion != src.ConfigVersion {
			return ErrConfigConflict
		}
		if snap.OwnerID != "" && current.OwnerExternalID != "" && current.OwnerExternalID != snap.OwnerID {
			return provider.InvalidSource
		}
		now := time.Now().UTC()
		hash := snapshotHash(snap)
		old, e := ReadTracks(tx.Table("music_items m").Select("m.*").Joins("JOIN source_items si ON si.item_id=m.id").Where("si.source_id=? AND si.active", src.ID).Order("si.position,m.id"))
		if e != nil {
			return e
		}
		if len(snap.Tracks) == 0 && len(old) > 0 && r.TriggerKind != "import" {
			if !snap.EmptyConfirmed || snap.RemoteCount != 0 || snap.OwnerID == "" {
				return provider.IncompletePlaylist
			}
			if current.EmptySnapshotHash == nil || *current.EmptySnapshotHash != hash || current.EmptyObservedAt == nil || now.Sub(*current.EmptyObservedAt) < time.Minute {
				next := now.Add(time.Minute)
				if e = tx.Model(&Source{}).Where("id=?", src.ID).Updates(map[string]any{"sync_status": "ready", "last_checked_at": now, "next_sync_at": next, "cooldown_until": next, "empty_snapshot_hash": hash, "empty_observed_at": now}).Error; e != nil {
					return e
				}
				return tx.Model(&Run{}).Where("id=?", r.ID).Updates(map[string]any{"status": "ready", "outcome": "waiting_empty_confirmation", "finished_at": now, "source_count": snap.RemoteCount, "skipped_count": snap.SkippedCount}).Error
			}
		}
		ids := []string{}
		for _, t := range snap.Tracks {
			ids = append(ids, t.ID)
		}
		stored := map[string]provider.Track{}
		if len(ids) > 0 {
			rows, e := ReadTracks(tx.Table("music_items").Where("id IN ?", ids))
			if e != nil {
				return e
			}
			for _, t := range rows {
				stored[t.ID] = t
			}
		}
		oldIndex := map[string]int{}
		for i, t := range old {
			oldIndex[t.ID] = i
		}
		incoming := map[string]bool{}
		added, removed, updated := 0, 0, 0
		changed := src.publicChanged
		for i, t := range snap.Tracks {
			incoming[t.ID] = true
			prev, exists := stored[t.ID]
			// Metadata cannot promote a private/account-only check to public availability.
			if exists {
				if t.Availability == "unknown" {
					t.Availability = prev.Availability
				}
				if t.Author == nil {
					t.Author = prev.Author
				}
				if t.DurationSeconds == nil {
					t.DurationSeconds = prev.DurationSeconds
				}
				if t.EmbedURL == nil {
					t.EmbedURL = prev.EmbedURL
				}
			}
			pos, was := oldIndex[t.ID]
			metadataChanged := !exists || !reflect.DeepEqual(prev, t)
			if !was {
				added++
			} else if metadataChanged || pos != i {
				updated++
			}
			if !was || pos != i || metadataChanged {
				changed = true
			}
			if metadataChanged {
				part := ""
				if t.PartID != nil {
					part = *t.PartID
				}
				if e := tx.Exec(`INSERT INTO music_items(id,provider,external_id,part_key,title,author,source_url,duration_seconds,availability,embed_url) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,author=EXCLUDED.author,source_url=EXCLUDED.source_url,duration_seconds=EXCLUDED.duration_seconds,availability=CASE WHEN music_items.playback_checked_at IS NOT NULL THEN music_items.availability ELSE EXCLUDED.availability END,embed_url=EXCLUDED.embed_url,updated_at=now()`, t.ID, t.Provider, t.ExternalID, part, t.Title, t.Author, t.SourceURL, t.DurationSeconds, t.Availability, t.EmbedURL).Error; e != nil {
					return e
				}
			}
			if !was || pos != i {
				if e := tx.Exec(`INSERT INTO source_items(source_id,item_id,position) VALUES (?,?,?) ON CONFLICT(source_id,item_id) DO UPDATE SET position=EXCLUDED.position,active=true,last_seen=now()`, src.ID, t.ID, i).Error; e != nil {
					return e
				}
			}
		}
		for _, t := range old {
			if !incoming[t.ID] {
				removed++
				changed = true
				if e := tx.Exec("UPDATE source_items SET active=false WHERE source_id=? AND item_id=?", src.ID, t.ID).Error; e != nil {
					return e
				}
			}
		}
		changes := map[string]any{"sync_status": "ready", "synced_at": now, "snapshot_hash": hash, "last_checked_at": now, "last_error_code": nil, "last_error_at": nil, "consecutive_failures": 0, "cooldown_until": nil, "empty_snapshot_hash": nil, "empty_observed_at": nil, "next_sync_at": nextSuccess(current, r, now), "updated_at": now}
		if snap.RemoteTitle != nil && *snap.RemoteTitle != "" {
			if e := validateDisplayName(snap.RemoteTitle); e != nil {
				return e
			}
			if !reflect.DeepEqual(current.RemoteTitle, snap.RemoteTitle) {
				if current.DisplayName == nil || *current.DisplayName == "" {
					changed = true
				}
				changes["remote_title"] = snap.RemoteTitle
			}
		}
		if snap.OwnerID != "" {
			changes["owner_external_id"] = snap.OwnerID
		}
		outcome := "unchanged"
		if changed {
			outcome = "changed"
			changes["last_changed_at"] = now
			if e := BumpLibrary(tx); e != nil {
				return e
			}
		}
		if e := tx.Model(&Source{}).Where("id=?", src.ID).Updates(changes).Error; e != nil {
			return e
		}
		return tx.Model(&Run{}).Where("id=?", r.ID).Updates(map[string]any{"status": "ready", "outcome": outcome, "finished_at": now, "candidate_count": len(snap.Tracks), "source_count": snap.RemoteCount, "skipped_count": snap.SkippedCount, "added_count": added, "removed_count": removed, "updated_count": updated}).Error
	})
}

package storage_test

import (
	"blog-website/backend/internal/auth"
	"blog-website/backend/internal/blog"
	"blog-website/backend/internal/music"
	"blog-website/backend/internal/music/playback"
	"blog-website/backend/internal/music/provider"
	"blog-website/backend/internal/platform"
	"blog-website/backend/internal/recommendation"
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type jobFixture struct {
	snapshot provider.Snapshot
	entered  chan struct{}
	release  chan struct{}
}
type dueFixture struct {
	entered chan string
	release chan struct{}
}

func (d *dueFixture) FetchPlaylist(ctx context.Context, r provider.Ref) ([]provider.Track, error) {
	s, e := d.FetchSnapshot(ctx, r)
	return s.Tracks, e
}
func (d *dueFixture) FetchSnapshot(ctx context.Context, r provider.Ref) (provider.Snapshot, error) {
	d.entered <- r.ExternalID
	select {
	case <-ctx.Done():
		return provider.Snapshot{}, ctx.Err()
	case <-d.release:
		return jobSnapshot(jobTrack("1", "one")), nil
	}
}

func TestDueMusicSchedulingAcrossTwoInstances(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	for _, id := range []string{"776", "777", "778"} {
		if e := music.Import(ctx, db, jobSource(id), []provider.Track{jobTrack("1", "one")}); e != nil {
			t.Fatal(e)
		}
		if e := db.Exec("UPDATE music_sources SET auto_sync_enabled=true,next_sync_at=now() WHERE id=?", "netease:"+id).Error; e != nil {
			t.Fatal(e)
		}
	}
	if e := db.Exec("UPDATE music_sources SET cooldown_until=now()+interval '1 hour' WHERE id='netease:776'").Error; e != nil {
		t.Fatal(e)
	}
	fixture := &dueFixture{entered: make(chan string, 4), release: make(chan struct{})}
	a, b := music.New(db, fixture, ctx), music.New(db, fixture, ctx)
	defer a.Stop()
	defer b.Stop()
	results := make(chan error, 2)
	go func() { results <- a.DispatchDue(ctx) }()
	go func() { results <- b.DispatchDue(ctx) }()
	for range 2 {
		if e := <-results; e != nil {
			t.Fatal(e)
		}
	}
	// A per-platform pacing gate may leave the second source for the next tick.
	select {
	case <-fixture.entered:
	case <-time.After(time.Second):
		t.Fatal("due source not claimed")
	}
	time.Sleep(1100 * time.Millisecond)
	if e := a.DispatchDue(ctx); e != nil {
		t.Fatal(e)
	}
	var running []music.Run
	if e := db.Where("status='running'").Find(&running).Error; e != nil {
		t.Fatal(e)
	}
	if len(running) != 2 {
		t.Fatal("due source missed", len(running))
	}
	seen := map[string]bool{}
	for _, r := range running {
		if seen[r.SourceID] || r.TriggerKind != "scheduled" || r.LeaseToken == "" || r.LeaseExpiresAt == nil {
			t.Fatal("invalid claim", r)
		}
		seen[r.SourceID] = true
	}
	close(fixture.release)
	for _, r := range running {
		done := waitJob(t, a, r.ID)
		if done.Status != "ready" {
			t.Fatal(done)
		}
	}
	if e := a.DispatchDue(ctx); e != nil {
		t.Fatal(e)
	}
	var count int64
	db.Where("status='running'").Model(&music.Run{}).Count(&count)
	if count != 0 {
		t.Fatal("completed sources immediately replayed")
	}
}

func (a *jobFixture) FetchPlaylist(ctx context.Context, r provider.Ref) ([]provider.Track, error) {
	s, e := a.FetchSnapshot(ctx, r)
	return s.Tracks, e
}
func (a *jobFixture) FetchSnapshot(ctx context.Context, _ provider.Ref) (provider.Snapshot, error) {
	if a.entered != nil {
		close(a.entered)
		select {
		case <-ctx.Done():
			return provider.Snapshot{}, ctx.Err()
		case <-a.release:
		}
	}
	return a.snapshot, nil
}
func jobTrack(id, title string) provider.Track {
	return provider.Track{ID: "netease:" + id, Provider: "netease", ExternalID: id, Title: title, SourceURL: "https://music.163.com/song?id=" + id, Availability: "unknown"}
}
func jobSource(id string) music.Source {
	return music.Source{ID: "netease:" + id, Provider: "netease", ExternalID: id, Title: "fixture", SourceURL: "https://music.163.com/playlist?id=" + id}
}
func jobSnapshot(tracks ...provider.Track) provider.Snapshot {
	title := "remote title"
	return provider.Snapshot{Tracks: tracks, RemoteTitle: &title, OwnerID: "1", RemoteCount: len(tracks), ObservedCount: len(tracks), EmptyConfirmed: len(tracks) == 0}
}
func waitJob(t *testing.T, s *music.Service, id string) music.Run {
	t.Helper()
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		r, e := s.GetRun(context.Background(), id)
		if e != nil {
			t.Fatal(e)
		}
		if r.Status != "running" {
			return r
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("job did not terminate")
	return music.Run{}
}
func syncFixture(t *testing.T, db *gorm.DB, source string, snapshot provider.Snapshot) music.Run {
	t.Helper()
	s := music.New(db, &jobFixture{snapshot: snapshot}, context.Background())
	defer s.Stop()
	r, e := s.StartSync(context.Background(), source, "fixture")
	if e != nil {
		t.Fatal(e)
	}
	return waitJob(t, s, r.ID)
}

func TestMusicVersionSharedMetadataAndEmptyConfirmation(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	src := jobSource("777")
	a, b := jobTrack("1", "one"), jobTrack("2", "two")
	if e := music.Import(ctx, db, src, []provider.Track{a, b}); e != nil {
		t.Fatal(e)
	}
	shared := jobSource("778")
	if e := music.Import(ctx, db, shared, []provider.Track{a}); e != nil {
		t.Fatal(e)
	}
	s := music.New(db, nil, ctx)
	defer s.Stop()
	_, before, e := s.Library(ctx)
	if e != nil {
		t.Fatal(e)
	}
	renamed := a
	renamed.Title = "renamed"
	r := syncFixture(t, db, src.ID, jobSnapshot(b, renamed))
	if r.Status != "ready" || r.UpdatedCount != 2 || r.Outcome == nil || *r.Outcome != "changed" {
		t.Fatal("rename/order", r)
	}
	_, version, e := s.Library(ctx)
	if e != nil || version == before {
		t.Fatal("same-count change lost revision", e)
	}
	if _, _, _, e = s.TracksVersion(ctx, src.ID, 1, 1, before); !errors.Is(e, music.ErrLibraryChanged) {
		t.Fatal("mixed pagination accepted", e)
	}
	tracks, _, e := s.Tracks(ctx, shared.ID, 1, 20)
	if e != nil || tracks[0].Title != "renamed" {
		t.Fatal("shared metadata stale", tracks, e)
	}
	r = syncFixture(t, db, src.ID, jobSnapshot(b, renamed))
	_, unchanged, _ := s.Library(ctx)
	if unchanged != version || r.Outcome == nil || *r.Outcome != "unchanged" {
		t.Fatal("unchanged bumped version", r)
	}
	r = syncFixture(t, db, src.ID, jobSnapshot())
	if r.Status != "ready" || r.Outcome == nil || *r.Outcome != "waiting_empty_confirmation" {
		t.Fatal("empty wasn't pending", r)
	}
	tracks, n, e := s.Tracks(ctx, src.ID, 1, 20)
	if e != nil || n != 2 {
		t.Fatal("first empty erased library", tracks, e)
	}
	if e = db.Exec("UPDATE music_sources SET empty_observed_at=now()-interval '61 seconds',cooldown_until=NULL WHERE id=?", src.ID).Error; e != nil {
		t.Fatal(e)
	}
	r = syncFixture(t, db, src.ID, jobSnapshot())
	if r.Status != "ready" || r.RemovedCount != 2 {
		t.Fatal("confirmed empty not committed", r)
	}
	_, n, e = s.Tracks(ctx, shared.ID, 1, 20)
	if e != nil || n != 1 {
		t.Fatal("other source was removed", e)
	}
	var items int64
	db.Table("music_items").Count(&items)
	if items != 2 {
		t.Fatal("historical items deleted")
	}
}
func TestMusicClaimsLeaseAndSourceDisable(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	src := jobSource("777")
	a := jobTrack("1", "one")
	if e := music.Import(ctx, db, src, []provider.Track{a}); e != nil {
		t.Fatal(e)
	}
	fixture := &jobFixture{snapshot: jobSnapshot(jobTrack("2", "new")), entered: make(chan struct{}), release: make(chan struct{})}
	first := music.New(db, fixture, ctx)
	second := music.New(db, &jobFixture{}, ctx)
	defer first.Stop()
	defer second.Stop()
	r, e := first.StartSync(ctx, src.ID, "first")
	if e != nil {
		t.Fatal(e)
	}
	select {
	case <-fixture.entered:
	case <-time.After(time.Second):
		t.Fatal("worker did not begin")
	}
	other, e := second.StartSync(ctx, src.ID, "second")
	if !errors.Is(e, music.ErrBusy) || other.ID != r.ID {
		t.Fatal("duplicate claim or lost runId", other, e)
	}
	var current music.Source
	if e = db.Where("id=?", src.ID).Take(&current).Error; e != nil {
		t.Fatal(e)
	}
	disabled := false
	if e = second.PatchSource(ctx, src.ID, music.SourcePatch{Version: current.ConfigVersion, Enabled: &disabled}); e != nil {
		t.Fatal(e)
	}
	close(fixture.release)
	finished := waitJob(t, first, r.ID)
	if finished.Outcome == nil || *finished.Outcome != "cancelled" {
		t.Fatal("disabled result committed", finished)
	}
	var active int64
	db.Table("source_items").Where("source_id=? AND active", src.ID).Count(&active)
	if active != 1 {
		t.Fatal("cancel changed snapshot")
	}
	var failures int
	db.Table("music_sources").Select("consecutive_failures").Where("id=?", src.ID).Scan(&failures)
	if failures != 0 {
		t.Fatal("cancel counted as upstream failure")
	}
	// An expired worker must not commit after recovery or touch a newly claimed run.
	if e = db.Exec("UPDATE music_sources SET enabled=true,sync_status='running' WHERE id=?", src.ID).Error; e != nil {
		t.Fatal(e)
	}
	past := time.Now().Add(-time.Second)
	stale := music.Run{ID: auth.Token(), SourceID: src.ID, Status: "running", StartedAt: past, RequestID: "lease", LeaseToken: "stale", LeaseExpiresAt: &past}
	if e = db.Create(&stale).Error; e != nil {
		t.Fatal(e)
	}
	if e = second.Recover(ctx); e != nil {
		t.Fatal(e)
	}
	db.Where("id=?", src.ID).Take(&current)
	if e = second.ReplaceSnapshot(ctx, current, stale, []provider.Track{jobTrack("3", "stale")}); e == nil {
		t.Fatal("stale lease committed")
	}
	db.Table("source_items").Where("source_id=? AND active", src.ID).Count(&active)
	if active != 1 {
		t.Fatal("stale worker replaced data")
	}
	if _, e = second.StartSync(ctx, src.ID, "manual"); !errors.Is(e, music.ErrCooldown) {
		t.Fatal("manual bypassed cooldown", e)
	}
}
func TestRecommendationWaitingFillAndImmutablePublication(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	src := jobSource("777")
	track := jobTrack("1", "one")
	if e := music.Import(ctx, db, src, []provider.Track{track}); e != nil {
		t.Fatal(e)
	}
	s := music.New(db, nil, ctx)
	defer s.Stop()
	r := recommendation.Service{DB: db}
	now := time.Now()
	if e := r.Generate(ctx, now); e != nil {
		t.Fatal(e)
	}
	waiting, e := r.Get(ctx, recommendation.Date(now))
	if e != nil || waiting.Status != "waiting_candidates" || len(waiting.Items) != 0 {
		t.Fatal("empty published", waiting, e)
	}
	s.RecordPlayback(ctx, track.ID, playback.PlaybackCheck{SourceMode: "account", Audience: "private", MediaKind: "full"})
	if e = r.Generate(ctx, now); e != nil {
		t.Fatal(e)
	}
	waiting, _ = r.Get(ctx, recommendation.Date(now))
	if len(waiting.Items) > 0 {
		t.Fatal("private became candidate")
	}
	s.RecordPlayback(ctx, track.ID, playback.PlaybackCheck{SourceMode: "public", Audience: "public", MediaKind: "unknown"})
	if e = r.Generate(ctx, now); e != nil {
		t.Fatal(e)
	}
	ready, e := r.Get(ctx, recommendation.Date(now))
	if e != nil || ready.Status != "ready" || ready.PublishedAt == nil || len(ready.Items) != 1 {
		t.Fatal("waiting never filled", ready, e)
	}
	if e = r.FillEmpty(ctx, now, "fixture", "cannot refill"); !errors.Is(e, blog.ErrConflict) {
		t.Fatal("nonempty re-picked", e)
	}
	// Legacy ready-empty is only fillable through the explicit audited operation.
	if e = db.Exec("INSERT INTO daily_recommendations(date,timezone,algorithm,status) VALUES (?,'Asia/Shanghai','legacy','ready')", recommendation.Date(now.AddDate(0, 0, 1))).Error; e != nil {
		t.Fatal(e)
	}
	tomorrow := now.AddDate(0, 0, 1)
	if e = r.Generate(ctx, tomorrow); e != nil {
		t.Fatal(e)
	}
	legacy, _ := r.Get(ctx, recommendation.Date(tomorrow))
	if len(legacy.Items) != 0 {
		t.Fatal("legacy empty silently changed")
	}
	// Test the date helper with an injected business clock; the HTTP endpoint only uses now.
	if e = r.FillEmpty(ctx, tomorrow, "fixture", "explicit fixture fill"); e != nil {
		t.Fatal(e)
	}
	var count int64
	db.Table("recommendation_admin_actions").Count(&count)
	if count != 1 {
		t.Fatal("fill wasn't audited")
	}
}
func TestMusicAdminPermissionsConfigAndVersionHTTP(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	s := music.New(db, &jobFixture{snapshot: jobSnapshot()}, ctx)
	defer s.Stop()
	cfg := platform.Config{Origin: "http://localhost:5173", SessionTTL: time.Hour}
	h := platform.NewDatabaseHandler(db, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), s)
	if e := auth.CreateAccount(ctx, db, "music-admin", "fixture-only-long-password", "admin"); e != nil {
		t.Fatal(e)
	}
	_, token, e := (auth.Service{DB: db, TTL: time.Hour}).Login(ctx, "music-admin", "fixture-only-long-password")
	if e != nil {
		t.Fatal(e)
	}
	call := func(method, path, body, cookie, origin, csrf string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		req.Header.Set("X-CSRF-Token", csrf)
		if cookie != "" {
			req.Header.Set("Cookie", "blog_session="+cookie)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		return w
	}
	if w := call("GET", "/api/v1/admin/music/playlists", "", "", "", ""); w.Code != 401 {
		t.Fatal("anonymous guard", w.Code)
	}
	if e = db.Model(&auth.User{}).Where("username='music-admin'").Update("role", "user").Error; e != nil {
		t.Fatal(e)
	}
	if w := call("GET", "/api/v1/admin/music/sync-runs", "", token, "", ""); w.Code != 403 {
		t.Fatal("reader guard", w.Code)
	}
	db.Model(&auth.User{}).Where("username='music-admin'").Update("role", "admin")
	body := `{"url":"https://music.163.com/#/playlist?id=777","displayName":"custom"}`
	if w := call("POST", "/api/v1/admin/music/playlists", body, token, cfg.Origin, ""); w.Code != 403 {
		t.Fatal("CSRF bypass", w.Code)
	}
	if w := call("POST", "/api/v1/admin/music/playlists", body, token, "https://evil.test", auth.CSRF(token)); w.Code != 403 {
		t.Fatal("Origin bypass", w.Code)
	}
	if w := call("POST", "/api/v1/admin/music/playlists", body, token, cfg.Origin, auth.CSRF(token)); w.Code != 201 {
		t.Fatal("source creation", w.Code, w.Body.String())
	}
	if w := call("POST", "/api/v1/admin/music/playlists", body, token, cfg.Origin, auth.CSRF(token)); w.Code != 409 {
		t.Fatal("duplicate source", w.Code, w.Body.String())
	}
	// Concurrent config writers using one version: one wins, one conflicts.
	enabled := true
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- s.PatchSource(ctx, "netease:777", music.SourcePatch{Version: 1, AutoSyncEnabled: &enabled})
		}()
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for e := range results {
		if e == nil {
			wins++
		} else if errors.Is(e, music.ErrConfigConflict) {
			conflicts++
		} else {
			t.Fatal(e)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatal("config writers", wins, conflicts)
	}
	if e = s.PatchSource(ctx, "netease:777", music.SourcePatch{Version: 2, AutoSyncEnabled: &enabled}); e != nil {
		t.Fatal(e)
	}
	var source music.Source
	db.Where("id='netease:777'").Take(&source)
	if source.ConfigVersion != 2 {
		t.Fatal("no-op config invalidates a running snapshot")
	}
	w := call("GET", "/api/v1/music/playlists", "", "", "", "")
	var payload struct {
		LibraryVersion string
		Data           []map[string]any
	}
	if json.Unmarshal(w.Body.Bytes(), &payload) != nil || payload.LibraryVersion == "" {
		t.Fatal("public version", w.Body.String())
	}
	for _, source := range payload.Data {
		if _, ok := source["leaseToken"]; ok {
			t.Fatal("token leaked")
		}
	}
	if w = call("GET", "/api/v1/music/playlists/netease%3A777/tracks?libraryVersion=99999", "", "", "", ""); w.Code != 409 || !strings.Contains(w.Body.String(), "MUSIC_LIBRARY_CHANGED") {
		t.Fatal("HTTP version conflict", w.Code, w.Body.String())
	}
}

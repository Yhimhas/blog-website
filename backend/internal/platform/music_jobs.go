package platform

import (
	"blog-website/backend/internal/music"
	"blog-website/backend/internal/music/playback"
	"context"
	"log/slog"
	"time"
)

func RunMusicJobs(ctx context.Context, m *music.Service, logger *slog.Logger, enabled bool) {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		job, done := context.WithTimeout(ctx, 10*time.Second)
		var e error
		if enabled {
			e = m.DispatchDue(job)
		} else {
			e = m.Recover(job)
		}
		done()
		if e != nil && ctx.Err() == nil {
			logger.Warn("music scheduler unavailable")
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func RunCandidateJobs(ctx context.Context, m *music.Service, p *playback.Service, logger *slog.Logger, enabled bool) {
	if !enabled || p == nil {
		return
	}
	tick := time.NewTicker(15 * time.Minute)
	defer tick.Stop()
	for {
		job, done := context.WithTimeout(ctx, 85*time.Second)
		if e := m.CheckCandidates(job, p); e != nil && ctx.Err() == nil {
			logger.Warn("recommendation candidate check unavailable")
		}
		done()
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

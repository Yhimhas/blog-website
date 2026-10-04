package platform

import (
	"blog-website/backend/internal/music"
	"blog-website/backend/internal/recommendation"
	"context"
	"log/slog"
	"time"
)

// Recommendation readiness is retried while candidates are pending. A published
// nonempty result remains immutable; source sync has its own independent clock.
func RunJobs(ctx context.Context, _ *music.Service, r recommendation.Service, logger *slog.Logger, _ bool) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	startup := true
	for {
		now := time.Now().In(recommendation.Shanghai)
		if startup || now.Hour() > 0 || now.Minute() >= 10 {
			job, done := context.WithTimeout(ctx, 20*time.Second)
			if e := r.Generate(job, now); e != nil && ctx.Err() == nil {
				logger.Warn("recommendation generation unavailable", "date", recommendation.Date(now))
			}
			done()
		}
		startup = false
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

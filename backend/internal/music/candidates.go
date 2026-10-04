package music

import (
	"blog-website/backend/internal/music/playback"
	"context"
	"gorm.io/gorm"
	"time"
)

func (s *Service) CheckCandidates(ctx context.Context, p *playback.Service) error {
	if p == nil {
		return nil
	}
	var ids []string
	// Claim a bounded batch with a short retry lease; row_number alternates sources.
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Raw(`WITH eligible AS (
 SELECT m.id,min(si.source_id) AS source_id,m.candidate_last_attempt_at
 FROM music_items m JOIN source_items si ON si.item_id=m.id AND si.active JOIN music_sources s ON s.id=si.source_id AND s.enabled
 WHERE s.synced_at IS NOT NULL AND (m.candidate_next_check_at IS NULL OR m.candidate_next_check_at<=now())
 AND (m.playback_checked_at IS NULL OR m.playback_checked_at<now()-interval '24 hours') GROUP BY m.id
 ), ranked AS (SELECT id,source_id,row_number() OVER(PARTITION BY source_id ORDER BY candidate_last_attempt_at NULLS FIRST,id) AS turn FROM eligible)
 SELECT m.id FROM music_items m JOIN ranked r ON r.id=m.id ORDER BY r.turn,r.source_id,m.id LIMIT 5 FOR UPDATE OF m SKIP LOCKED`).Scan(&ids)
		if q.Error != nil {
			return q.Error
		}
		if len(ids) == 0 {
			return nil
		}
		return tx.Exec("UPDATE music_items SET candidate_last_attempt_at=now(),candidate_next_check_at=now()+interval '10 minutes' WHERE id IN ?", ids).Error
	})
	if e != nil {
		return e
	}
	for _, id := range ids {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		e := p.Probe(ctx, id)
		delay := 24 * time.Hour
		if e != nil {
			switch playback.Code(e) {
			case playback.Busy, playback.BudgetExceeded:
				delay = 15 * time.Minute
			case playback.PublicNotAllowed, playback.Unsupported, playback.EntitlementRequired:
				delay = 24 * time.Hour
			default:
				delay = time.Hour
			}
		}
		if e := s.DB.WithContext(ctx).Exec("UPDATE music_items SET candidate_next_check_at=? WHERE id=?", time.Now().UTC().Add(delay), id).Error; e != nil {
			return e
		}
		if e == playback.Busy || e == playback.BudgetExceeded {
			break
		}
	}
	return nil
}

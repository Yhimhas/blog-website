package provider

import (
	"context"
	"sync"
	"time"
)

// Shared by an adapter instance so simultaneous sources use one request cadence.
type Pacer struct {
	Interval time.Duration
	mu       sync.Mutex
	next     time.Time
}

func (p *Pacer) Wait(ctx context.Context) error {
	if p.Interval <= 0 {
		return ctx.Err()
	}
	p.mu.Lock()
	at := p.next
	now := time.Now()
	if at.Before(now) {
		at = now
	}
	p.next = at.Add(p.Interval)
	p.mu.Unlock()
	timer := time.NewTimer(time.Until(at))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

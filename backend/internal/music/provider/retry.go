package provider

import (
	"net/http"
	"strconv"
	"time"
)

type RateLimit struct{ RetryAfter time.Duration }

func (e RateLimit) Error() string { return "UPSTREAM_RATE_LIMITED" }
func (e RateLimit) Unwrap() error { return Failure("UPSTREAM_RATE_LIMITED") }
func NewRateLimit(raw string) error {
	d := time.Duration(0)
	if n, e := strconv.Atoi(raw); e == nil && n > 0 {
		d = time.Duration(n) * time.Second
	} else if t, e := http.ParseTime(raw); e == nil {
		d = time.Until(t)
	}
	if d < 0 {
		d = 0
	}
	if d > 24*time.Hour {
		d = 24 * time.Hour
	}
	return RateLimit{d}
}

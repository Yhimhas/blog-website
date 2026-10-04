package playback

import (
	"blog-website/backend/internal/auth"
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
	"time"
)

// Probe shares resolution, policy, network validation, transcoding and egress
// controls with normal playback. It reads at most 512 KiB and never saves audio.
func (s *Service) Probe(ctx context.Context, id string) (err error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	s.mu.Lock()
	if s.ctx.Err() != nil || s.streaming > 0 || s.resolving > 0 || len(s.transcoders) > 0 {
		s.mu.Unlock()
		return Busy
	}
	s.resolving++
	s.workers.Add(1)
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.resolving--; s.mu.Unlock(); s.workers.Done() }()
	token := auth.Token()
	if s.options.Control != nil {
		if e := s.options.Control.Lease(ctx, "candidate", token, "", 1, 20*time.Second); e != nil {
			return Busy
		}
		defer s.releaseLease("candidate", token)
		if e := s.options.Control.Lease(ctx, "resolving", token, "", s.options.MaxResolving, 20*time.Second); e != nil {
			return Busy
		}
		defer s.releaseLease("resolving", token)
		if e := s.options.Control.Rate(ctx, "recommendation-probes", 20, time.Hour); e != nil {
			return Busy
		}
	}
	track, e := s.store.Find(ctx, id)
	if e != nil {
		return e
	}
	resolver := s.options.PublicResolver
	if resolver == nil {
		resolver = s.resolver
	}
	a, e := resolver.Resolve(ctx, track)
	a = normalizeAudio(a, track)
	defer func() {
		if err != Busy && err != BudgetExceeded {
			check, done := context.WithTimeout(s.ctx, 3*time.Second)
			defer done()
			s.record(check, id, a, CodeOrEmpty(err))
		}
	}()
	if e != nil {
		return e
	}
	if a.SourceMode != "public" || a.Audience != "public" || a.Capability.MediaKind == "preview" {
		return PublicNotAllowed
	}
	if e = s.options.Policy.Check(id, a); e != nil {
		return e
	}
	if !MediaURL(a.URL) {
		return Unsupported
	}
	if s.options.Control != nil {
		if e = s.options.Control.Lease(ctx, "streaming", token, "", s.options.MaxStreams, 20*time.Second); e != nil {
			return Busy
		}
		defer s.releaseLease("streaming", token)
	}
	if e = s.charge(ctx, &session{View: View{Attribution: track}, audio: a}, 512*1024); e != nil {
		return e
	}
	req, e := http.NewRequestWithContext(ctx, "GET", a.URL, nil)
	if e != nil {
		return Unsupported
	}
	for k, v := range a.Headers {
		if strings.EqualFold(k, "User-Agent") || strings.EqualFold(k, "Referer") {
			req.Header.Set(k, v)
		}
	}
	client := *s.client
	client.Jar = nil
	if a.RedirectPolicy != nil {
		client.CheckRedirect = func(r *http.Request, via []*http.Request) error {
			if len(via) > 3 || !MediaURL(r.URL.String()) {
				return Unsupported
			}
			return a.RedirectPolicy(r, via)
		}
	}
	resp, e := client.Do(req)
	if e != nil {
		return e
	}
	defer resp.Body.Close()
	if resp.StatusCode == 429 {
		return RateLimited
	}
	if resp.StatusCode != 200 {
		return Unavailable
	}
	limited := io.LimitReader(resp.Body, 512*1024)
	buf := make([]byte, 64*1024)
	n, e := io.ReadAtLeast(limited, buf, 12)
	if e != nil {
		return Unavailable
	}
	format := DetectFormat(buf[:n], resp.Header.Get("Content-Type"))
	if format == "" || (a.InputFormat != "" && format != a.InputFormat) {
		return Unsupported
	}
	if a.Transcode || s.options.ForceTranscode {
		input := struct {
			io.Reader
			io.Closer
		}{io.MultiReader(bytes.NewReader(buf[:n]), limited), resp.Body}
		converted, e := s.transcode(ctx, input, format)
		if e != nil {
			return e
		}
		defer converted.Close()
		n, e = io.ReadAtLeast(converted, buf, 12)
		if e != nil || DetectFormat(buf[:n], "audio/mpeg") != "mp3" {
			return TranscodeFailed
		}
	} else if format != "mp3" && format != "mov" {
		return Unsupported
	}
	return nil
}
func CodeOrEmpty(e error) Failure {
	if e == nil {
		return ""
	}
	return Code(e)
}

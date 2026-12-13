package playback

import (
	"blog-website/backend/internal/music/provider"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type probeStore struct{ checks []Failure }

func (p *probeStore) Find(context.Context, string) (provider.Track, error) {
	return provider.Track{ID: "netease:1", Provider: "netease", Title: "one"}, nil
}
func (p *probeStore) Checked(_ context.Context, _ string, f Failure) { p.checks = append(p.checks, f) }

type probeResolver struct{ audio Audio }

func (p probeResolver) Resolve(context.Context, provider.Track) (Audio, error) { return p.audio, nil }

type probeTransport func(*http.Request) (*http.Response, error)

func (p probeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return p(r) }
func TestCandidateProbeRequiresMediaBytesAndPreservesScope(t *testing.T) {
	for _, kind := range []string{"valid", "html", "preview", "private", "resolve-only"} {
		t.Run(kind, func(t *testing.T) {
			db := &probeStore{}
			a := Audio{URL: "https://example.test/audio", InputFormat: "mp3", MIME: "audio/mpeg"}
			if kind == "preview" {
				start, end := 0, 30
				a.Capability = Capability{MediaKind: "preview", PreviewStart: &start, PreviewEnd: &end}
			}
			if kind == "private" {
				a.SourceMode = "account"
				a.Audience = "private"
			}
			s := New(context.Background(), probeResolver{a}, db)
			defer s.Close()
			calls := 0
			s.client = &http.Client{Transport: probeTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				body := "ID3\x04" + strings.Repeat("\x00", 64)
				typ := "audio/mpeg"
				if kind == "html" {
					body = "<html>login</html>"
					typ = "text/html"
				}
				if kind == "resolve-only" {
					body = ""
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {typ}}, Body: io.NopCloser(strings.NewReader(body))}, nil
			})}
			e := s.Probe(context.Background(), "netease:1")
			if kind == "valid" {
				if e != nil || len(db.checks) != 1 || db.checks[0] != "" {
					t.Fatal("validated bytes not recorded", e, db.checks)
				}
			} else {
				if e == nil {
					t.Fatal("unverified audio accepted")
				}
				for _, f := range db.checks {
					if f == "" {
						t.Fatal("resolution became availability")
					}
				}
			}
			if (kind == "preview" || kind == "private") && calls != 0 {
				t.Fatal("nonpublic/preview downloaded")
			}
		})
	}
}

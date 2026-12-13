package provider

import (
	"context"
	"net/url"
	"strings"
)

// Snapshot counts cover every enumerated remote entry, including classified skips.
type Snapshot struct {
	RemoteTitle                              *string
	OwnerID                                  string
	Tracks                                   []Track
	RemoteCount, ObservedCount, SkippedCount int
	EmptyConfirmed                           bool
}
type MetadataAdapter interface {
	FetchSnapshot(context.Context, Ref) (Snapshot, error)
}
type Registry map[string]MetadataAdapter

func (r Registry) FetchSnapshot(ctx context.Context, ref Ref) (Snapshot, error) {
	a := r[ref.Provider]
	if a == nil {
		return Snapshot{}, InvalidSource
	}
	return a.FetchSnapshot(ctx, ref)
}
func (r Registry) FetchPlaylist(ctx context.Context, ref Ref) ([]Track, error) {
	s, e := r.FetchSnapshot(ctx, ref)
	return s.Tracks, e
}
func (s Snapshot) Validate(kind string) error {
	if s.RemoteCount < 0 || s.RemoteCount > 2000 || s.ObservedCount != s.RemoteCount || s.SkippedCount < 0 || len(s.Tracks)+s.SkippedCount != s.ObservedCount || (len(s.Tracks) == 0 && s.RemoteCount == 0 && !s.EmptyConfirmed) {
		return IncompletePlaylist
	}
	return Validate(s.Tracks, kind)
}

// ParseSource never accepts arbitrary upstream endpoints or short-link redirects.
func ParseSource(raw string) (Ref, error) {
	u, e := url.Parse(strings.TrimSpace(raw))
	if e != nil || u.User != nil || u.Port() != "" || u.Scheme != "https" {
		return Ref{}, InvalidSource
	}
	if u.Host == "music.163.com" && u.Path == "/" && strings.HasPrefix(u.Fragment, "/playlist?") {
		f, e := url.Parse(u.Fragment)
		if e != nil {
			return Ref{}, InvalidSource
		}
		u.Path = f.Path
		u.RawQuery = f.RawQuery
		u.Fragment = ""
	}
	kind := "netease"
	key := "id"
	title := "网易云歌单"
	if u.Host == "space.bilibili.com" {
		kind = "bilibili"
		key = "fid"
		title = "Bilibili 收藏夹"
	}
	if !SourceURL(u.String(), kind) {
		return Ref{}, InvalidSource
	}
	id := u.Query().Get(key)
	if kind == "netease" {
		u.Path = "/playlist"
		u.RawQuery = url.Values{"id": {id}}.Encode()
	} else {
		u.RawQuery = url.Values{"fid": {id}}.Encode()
	}
	u.Fragment = ""
	return Ref{Provider: kind, ExternalID: id, Title: title, SourceURL: u.String()}, nil
}

package bilibili

import (
	"blog-website/backend/internal/music/provider"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"time"
)

type MetadataClient struct {
	HTTP  *http.Client
	pacer provider.Pacer
}

func NewMetadata() *MetadataClient {
	return &MetadataClient{pacer: provider.Pacer{Interval: 200 * time.Millisecond}, HTTP: &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{Proxy: nil, ResponseHeaderTimeout: 10 * time.Second, TLSHandshakeTimeout: 5 * time.Second}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

type folderPage struct {
	Info *struct {
		ID    json.Number `json:"id"`
		Title string      `json:"title"`
		Count *int        `json:"media_count"`
		Upper *struct {
			MID json.Number `json:"mid"`
		} `json:"upper"`
	} `json:"info"`
	Medias *[]struct {
		ID        json.Number `json:"id"`
		Type      *int        `json:"type"`
		BVID      string      `json:"bvid"`
		BVIDAlias string      `json:"bv_id"`
		Title     string      `json:"title"`
		Attr      *int        `json:"attr"`
		Duration  *int        `json:"duration"`
		Upper     *struct {
			Name string `json:"name"`
		} `json:"upper"`
	} `json:"medias"`
	More *bool `json:"has_more"`
}

func (c *MetadataClient) page(ctx context.Context, id string, page int) (folderPage, error) {
	if e := c.pacer.Wait(ctx); e != nil {
		return folderPage{}, e
	}
	req, e := http.NewRequestWithContext(ctx, "GET", "https://api.bilibili.com/x/v3/fav/resource/list?"+url.Values{"media_id": {id}, "pn": {strconv.Itoa(page)}, "ps": {"20"}, "platform": {"web"}}.Encode(), nil)
	if e != nil {
		return folderPage{}, e
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "PersonalBlogMetadata/1.0")
	resp, e := c.HTTP.Do(req)
	if e != nil {
		if ctx.Err() != nil {
			return folderPage{}, ctx.Err()
		}
		var timeout net.Error
		if errors.As(e, &timeout) && timeout.Timeout() {
			return folderPage{}, provider.Failure("UPSTREAM_TIMEOUT")
		}
		return folderPage{}, provider.Failure("UPSTREAM_UNAVAILABLE")
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 || resp.StatusCode == 403 {
		return folderPage{}, provider.Failure("UPSTREAM_UNAUTHORIZED")
	}
	if resp.StatusCode == 429 {
		return folderPage{}, provider.NewRateLimit(resp.Header.Get("Retry-After"))
	}
	if resp.StatusCode != 200 {
		return folderPage{}, provider.Failure("UPSTREAM_HTTP")
	}
	typ, _, e := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if e != nil || (typ != "application/json" && typ != "text/plain") {
		return folderPage{}, provider.InvalidPayload
	}
	b, e := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024+1))
	if e != nil {
		return folderPage{}, e
	}
	if len(b) > 2*1024*1024 {
		return folderPage{}, provider.Failure("RESPONSE_TOO_LARGE")
	}
	var v struct {
		Code *int        `json:"code"`
		Data *folderPage `json:"data"`
	}
	if json.Unmarshal(b, &v) != nil || v.Code == nil {
		return folderPage{}, provider.InvalidPayload
	}
	if *v.Code == -412 || *v.Code == -509 {
		return folderPage{}, provider.Failure("UPSTREAM_RATE_LIMITED")
	}
	if *v.Code == -101 || *v.Code == -403 {
		return folderPage{}, provider.UpstreamAccessRestricted
	}
	if *v.Code != 0 {
		return folderPage{}, provider.UpstreamRejected
	}
	if v.Data == nil {
		return folderPage{}, provider.InvalidPayload
	}
	return *v.Data, nil
}
func (c *MetadataClient) enumerate(ctx context.Context, ref provider.Ref) (provider.Snapshot, []string, error) {
	out := provider.Snapshot{Tracks: []provider.Track{}}
	order := []string{}
	seen := map[string]bool{}
	u, _ := url.Parse(ref.SourceURL)
	owner := strings.Split(strings.Trim(u.Path, "/"), "/")[0]
	for page := 1; page <= 100; page++ {
		v, e := c.page(ctx, ref.ExternalID, page)
		if e != nil {
			return out, nil, e
		}
		if v.Info == nil || v.Info.Upper == nil || v.Info.ID.String() != ref.ExternalID || v.Info.Upper.MID.String() != owner {
			return out, nil, provider.InvalidSource
		}
		if v.Info.Count == nil || *v.Info.Count < 0 || *v.Info.Count > 2000 || v.More == nil {
			return out, nil, provider.InvalidPayload
		}
		if page == 1 {
			out.RemoteCount = *v.Info.Count
			out.OwnerID = owner
			title := v.Info.Title
			out.RemoteTitle = &title
		} else if *v.Info.Count != out.RemoteCount || v.Info.Title != *out.RemoteTitle {
			return out, nil, provider.IncompletePlaylist
		}
		// The official endpoint may represent a genuinely empty collection as null.
		if v.Medias == nil {
			if out.RemoteCount == 0 && !*v.More {
				empty := []struct {
					ID        json.Number `json:"id"`
					Type      *int        `json:"type"`
					BVID      string      `json:"bvid"`
					BVIDAlias string      `json:"bv_id"`
					Title     string      `json:"title"`
					Attr      *int        `json:"attr"`
					Duration  *int        `json:"duration"`
					Upper     *struct {
						Name string `json:"name"`
					} `json:"upper"`
				}{}
				v.Medias = &empty
			} else {
				return out, nil, provider.InvalidPayload
			}
		}
		if len(*v.Medias) > 20 {
			return out, nil, provider.InvalidPayload
		}
		for _, m := range *v.Medias {
			if m.Type == nil || !provider.Decimal.MatchString(m.ID.String()) {
				return out, nil, provider.InvalidPayload
			}
			key := strconv.Itoa(*m.Type) + ":" + m.ID.String()
			if seen[key] {
				return out, nil, provider.IncompletePlaylist
			}
			seen[key] = true
			order = append(order, key)
			out.ObservedCount++
			if *m.Type != 2 || m.Title == "已失效视频" || (m.Attr != nil && *m.Attr&1 != 0) {
				out.SkippedCount++
				continue
			}
			bv := m.BVID
			if bv == "" {
				bv = m.BVIDAlias
			}
			if !provider.BVID.MatchString(bv) {
				return out, nil, provider.InvalidPayload
			}
			part := "1"
			var author *string
			if m.Upper != nil {
				a := m.Upper.Name
				author = &a
			}
			out.Tracks = append(out.Tracks, provider.Track{ID: "bilibili:" + bv + ":1", Provider: "bilibili", ExternalID: bv, PartID: &part, Title: m.Title, Author: author, SourceURL: "https://www.bilibili.com/video/" + bv + "/", DurationSeconds: m.Duration, Availability: "unknown"})
		}
		if out.ObservedCount > out.RemoteCount {
			return out, nil, provider.IncompletePlaylist
		}
		if !*v.More {
			out.EmptyConfirmed = out.RemoteCount == 0
			return out, order, out.Validate("bilibili")
		}
		if len(*v.Medias) != 20 || out.ObservedCount >= out.RemoteCount {
			return out, nil, provider.IncompletePlaylist
		}
	}
	return out, nil, provider.IncompletePlaylist
}
func (c *MetadataClient) FetchSnapshot(ctx context.Context, ref provider.Ref) (provider.Snapshot, error) {
	if ref.Provider != "bilibili" || !provider.Decimal.MatchString(ref.ExternalID) || !provider.SourceURL(ref.SourceURL, ref.Provider) {
		return provider.Snapshot{}, provider.InvalidSource
	}
	u, _ := url.Parse(ref.SourceURL)
	if u.Query().Get("fid") != ref.ExternalID {
		return provider.Snapshot{}, provider.InvalidSource
	}
	a, order, e := c.enumerate(ctx, ref)
	if e != nil {
		return a, e
	}
	b, latest, e := c.enumerate(ctx, ref)
	if e != nil {
		return a, e
	}
	if a.RemoteCount != b.RemoteCount || a.OwnerID != b.OwnerID || !reflect.DeepEqual(order, latest) || !reflect.DeepEqual(a.Tracks, b.Tracks) || !reflect.DeepEqual(a.RemoteTitle, b.RemoteTitle) {
		return a, provider.IncompletePlaylist
	}
	return a, nil
}

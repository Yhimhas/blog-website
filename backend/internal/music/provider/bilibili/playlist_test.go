package bilibili

import (
	"blog-website/backend/internal/music/provider"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
)

type metadataTransport func(*http.Request) (*http.Response, error)

func (f metadataTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func folderFixture(total, page int) map[string]any {
	media := []any{}
	for i := (page - 1) * 20; i < page*20 && i < total; i++ {
		media = append(media, map[string]any{"id": i + 1, "type": 2, "bvid": fmt.Sprintf("BV%010d", i+1), "title": fmt.Sprintf("track %d", i+1), "upper": map[string]any{"name": "author"}})
	}
	return map[string]any{"code": 0, "data": map[string]any{"info": map[string]any{"id": 456, "title": "collection", "media_count": total, "upper": map[string]any{"mid": 123}}, "medias": media, "has_more": page*20 < total}}
}

var folderRef = provider.Ref{Provider: "bilibili", ExternalID: "456", SourceURL: "https://space.bilibili.com/123/favlist?fid=456"}

func fixtureClient(fn func(*http.Request) any) *MetadataClient {
	return &MetadataClient{HTTP: &http.Client{Transport: metadataTransport(func(r *http.Request) (*http.Response, error) {
		b, _ := json.Marshal(fn(r))
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
	})}}
}
func TestFolderCompleteEnumerationAndSkips(t *testing.T) {
	calls := 0
	c := fixtureClient(func(r *http.Request) any {
		calls++
		if r.URL.Host != "api.bilibili.com" || r.Header.Get("Cookie") != "" {
			t.Fatal("unsafe upstream")
		}
		page := 1
		if r.URL.Query().Get("pn") == "2" {
			page = 2
		}
		v := folderFixture(21, page)
		if page == 1 {
			media := v["data"].(map[string]any)["medias"].([]any)
			media[2].(map[string]any)["title"] = "已失效视频"
			media[4].(map[string]any)["type"] = 12
		}
		return v
	})
	s, e := c.FetchSnapshot(context.Background(), folderRef)
	if e != nil || calls != 4 || len(s.Tracks) != 19 || s.ObservedCount != 21 || s.SkippedCount != 2 || s.RemoteCount != 21 {
		t.Fatalf("incomplete evidence %+v %v calls=%d", s, e, calls)
	}
	if s.Tracks[0].ID != "bilibili:BV0000000001:1" || *s.Tracks[0].PartID != "1" {
		t.Fatal("P1 identity changed")
	}
}
func TestFolderRejectsMissingPageIdentityAndChangedSnapshot(t *testing.T) {
	for _, kind := range []string{"identity", "count", "missing-end", "duplicate", "changed", "malformed-video", "missing-media"} {
		t.Run(kind, func(t *testing.T) {
			calls := 0
			c := fixtureClient(func(r *http.Request) any {
				calls++
				v := folderFixture(2, 1)
				d := v["data"].(map[string]any)
				info := d["info"].(map[string]any)
				media := d["medias"].([]any)
				switch kind {
				case "identity":
					info["id"] = 999
				case "count":
					info["media_count"] = 3
				case "missing-end":
					delete(d, "has_more")
				case "duplicate":
					media[1] = media[0]
				case "changed":
					if calls > 1 {
						media[1].(map[string]any)["title"] = "changed"
					}
				case "malformed-video":
					media[1].(map[string]any)["bvid"] = "bad"
				case "missing-media":
					delete(d, "medias")
				}
				return v
			})
			if _, e := c.FetchSnapshot(context.Background(), folderRef); e == nil {
				t.Fatal("accepted unverified snapshot")
			}
		})
	}
}
func TestFolderEmptyAndFailures(t *testing.T) {
	c := fixtureClient(func(*http.Request) any { return folderFixture(0, 1) })
	s, e := c.FetchSnapshot(context.Background(), folderRef)
	if e != nil || !s.EmptyConfirmed || s.OwnerID != "123" || s.RemoteCount != 0 {
		t.Fatal("empty evidence", s, e)
	}
	for _, status := range []int{403, 429, 500} {
		c.HTTP.Transport = metadataTransport(func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(""))}, nil
		})
		if _, e := c.FetchSnapshot(context.Background(), folderRef); e == nil {
			t.Fatal("HTTP failure became empty")
		}
	}
	c.HTTP.Transport = metadataTransport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"text/html"}}, Body: io.NopCloser(strings.NewReader("<html>login</html>"))}, nil
	})
	if _, e := c.FetchSnapshot(context.Background(), folderRef); e == nil {
		t.Fatal("HTML became empty")
	}
	c.HTTP.Transport = metadataTransport(func(*http.Request) (*http.Response, error) { return nil, &net.DNSError{IsTimeout: true} })
	if _, e := c.FetchSnapshot(context.Background(), folderRef); provider.Code(e) != "UPSTREAM_TIMEOUT" {
		t.Fatal("timeout misclassified", e)
	}
}

package provider

import (
	"context"
	"testing"
)

type snapshotFixture struct{}

func (snapshotFixture) FetchSnapshot(context.Context, Ref) (Snapshot, error) {
	return Snapshot{Tracks: []Track{}, EmptyConfirmed: true}, nil
}
func TestRegistryAndSourceNormalization(t *testing.T) {
	r := Registry{"bilibili": snapshotFixture{}}
	if _, e := r.FetchSnapshot(context.Background(), Ref{Provider: "netease"}); e != InvalidSource {
		t.Fatal("unknown provider")
	}
	for _, raw := range []string{"https://music.163.com/#/playlist?id=123", "https://space.bilibili.com/123/favlist?fid=456&ftype=create"} {
		ref, e := ParseSource(raw)
		if e != nil || ref.ExternalID == "" || !SourceURL(ref.SourceURL, ref.Provider) {
			t.Fatal(raw, ref, e)
		}
	}
	for _, raw := range []string{"http://music.163.com/playlist?id=1", "https://evil.test/playlist?id=1", "https://user@music.163.com/playlist?id=1", "https://b23.tv/abc", "https://music.163.com:444/playlist?id=1"} {
		if _, e := ParseSource(raw); e == nil {
			t.Fatal("unsafe URL", raw)
		}
	}
	if e := (Snapshot{Tracks: []Track{}, RemoteCount: 20, ObservedCount: 0}).Validate("bilibili"); e == nil {
		t.Fatal("partial count accepted")
	}
}

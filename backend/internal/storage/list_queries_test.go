package storage_test

import (
	"blog-website/backend/internal/blog"
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

type queryCounter struct {
	logger.Interface
	count int
}

func (c *queryCounter) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	statement, _ := fc()
	if strings.HasPrefix(strings.TrimSpace(statement), "SELECT") {
		c.count++
	}
}

func TestListQueryBudget(t *testing.T) {
	db := testDB(t)
	if err := db.Exec(`INSERT INTO categories VALUES ('cat','all','All');
 INSERT INTO tags VALUES ('a','a','Z'),('b','b','A');
 INSERT INTO posts (id,slug,title,content_markdown,category_id,status,published_at,created_at,updated_at)
 SELECT 'p'||i,'p'||i,'public','body',CASE WHEN i%2=0 THEN 'cat' END,'published',now(),now(),now() FROM generate_series(1,50) i;
 INSERT INTO post_tags SELECT id,tag FROM posts CROSS JOIN (VALUES ('a'),('b')) v(tag) WHERE id<>'p1';
 INSERT INTO post_revisions (post_id,title,summary,content_markdown,updated_at) SELECT id,'draft','','private',now() FROM posts WHERE id<>'p1';
 INSERT INTO post_revision_tags SELECT post_id,'a' FROM post_revisions;`).Error; err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	original := blog.Repository{DB: db}
	counter := &queryCounter{Interface: logger.Default}
	repo := blog.Repository{DB: db.Session(&gorm.Session{Logger: counter})}
	for _, size := range []int{1, 20, 50} {
		for _, admin := range []bool{false, true} {
			limit := 4
			if admin {
				limit = 5
			}
			var durations []time.Duration
			var data []byte
			var public []blog.Summary
			var private []blog.Record
			for range 20 {
				var total int64
				var err error
				counter.count = 0
				start := time.Now()
				if admin {
					private, total, err = repo.ListAdmin(ctx, 1, size, "published")
					data, _ = json.Marshal(private)
				} else {
					public, total, err = repo.ListPublic(ctx, blog.Filter{Page: 1, PageSize: size})
					data, _ = json.Marshal(public)
				}
				durations = append(durations, time.Since(start))
				if err != nil || total != 50 || len(public)+len(private) != size {
					t.Fatal(err, total, size)
				}
			}
			slices.Sort(durations)
			t.Logf("admin=%t size=%d SELECT=%d P50=%s P95=%s bytes=%d", admin, size, counter.count, durations[9], durations[18], len(data))
			if counter.count > limit || counter.count == 0 {
				t.Errorf("query count %d outside 1..%d", counter.count, limit)
			}
			for i, item := range public {
				detail, err := original.FindPublic(ctx, item.Slug)
				if err != nil || !reflect.DeepEqual(item, detail.Summary) || i > 0 && public[i-1].ID <= item.ID {
					t.Fatal("public mismatch", item, err)
				}
			}
			for i, item := range private {
				detail, err := original.Get(ctx, item.ID)
				if err != nil || !reflect.DeepEqual(item, detail) || i > 0 && private[i-1].ID <= item.ID {
					t.Fatal("admin mismatch", item, err)
				}
			}
		}
	}
	filtered, total, err := repo.ListPublic(ctx, blog.Filter{Page: 1, PageSize: 50, Category: "all", Tag: "b", Q: "public"})
	if err != nil || len(filtered) != 25 || total != 25 {
		t.Fatal("filter mismatch", total, err)
	}
}

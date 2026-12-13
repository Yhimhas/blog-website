package platform

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func checkContract(doc map[string]any) []string {
	var issues []string
	prefix := doc["servers"].([]any)[0].(map[string]any)["url"].(string)
	paths := doc["paths"].(map[string]any)
	expected := map[string]bool{}
	for path, item := range paths {
		for method := range item.(map[string]any) {
			switch method {
			case "get", "post", "patch", "delete", "put", "head", "options", "trace":
				key := strings.ToUpper(method) + " " + prefix + path
				expected[key] = true
				if strings.HasPrefix(path, prefix+"/") {
					issues = append(issues, "duplicate prefix: "+key)
				}
			}
		}
	}
	router := NewDatabaseHandler(nil, Config{}, slog.Default(), nil).(*gin.Engine)
	param := regexp.MustCompile("/:(\\w+)")
	for _, r := range router.Routes() {
		key := r.Method + " " + param.ReplaceAllString(r.Path, "/{$1}")
		if !expected[key] {
			issues = append(issues, "missing operation: "+key)
		}
		delete(expected, key)
	}
	const stream = "GET /api/v1/music/streams/{id}"
	if !expected[stream] {
		issues = append(issues, "missing operation: "+stream)
	}
	delete(expected, stream)
	for key := range expected {
		issues = append(issues, "missing handler: "+key)
	}
	var refs func(any)
	refs = func(node any) {
		switch v := node.(type) {
		case []any:
			for _, child := range v {
				refs(child)
			}
		case map[string]any:
			for k, child := range v {
				if k == "$ref" {
					ref, _ := child.(string)
					var target any = doc
					for _, part := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
						m, _ := target.(map[string]any)
						target = m[strings.NewReplacer("~1", "/", "~0", "~").Replace(part)]
					}
					if !strings.HasPrefix(ref, "#/") || target == nil {
						issues = append(issues, fmt.Sprint("unresolved ref: ", child))
					}
				}
				refs(child)
			}
		}
	}
	refs(doc)
	return issues
}

func TestOpenAPIContract(t *testing.T) {
	raw, err := os.ReadFile("../../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err = json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	for _, issue := range checkContract(doc) {
		t.Error(issue)
	}
	paths := doc["paths"].(map[string]any)
	paths["/api/v1/health"] = paths["/health"]
	delete(paths, "/health")
	if !strings.Contains(strings.Join(checkContract(doc), "\n"), "duplicate prefix: GET /api/v1/api/v1/health") {
		t.Fatal("duplicate prefix not identified")
	}
}
func TestOpenAPIStreamRoute(t *testing.T) {
	handler := NewMusicStreamHandler(nil, Config{})
	for path, status := range map[string]int{"/api/v1/music/streams/missing": 410, "/api/v1/api/v1/music/streams/missing": 404} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != status {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
}

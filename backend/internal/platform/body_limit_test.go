package platform

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPostBodyLimit(t *testing.T) {
	for _, size := range []int{200 * 1024, 2 * 1024 * 1024} {
		raw, _ := json.Marshal(map[string]string{"contentMarkdown": strings.Repeat("\"\\", size/2)})
		if len(raw) <= 256*1024 {
			t.Fatal("fixture too small")
		}
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/api/v1/admin/posts", strings.NewReader(string(raw)))
		c.Request.Header.Set("Content-Type", "application/json")
		var out map[string]string
		ok := decode(c, &out)
		if size == 200*1024 && (!ok || len(out["contentMarkdown"]) != size) || size > 200*1024 && (ok || w.Code != 413) {
			t.Fatal(size, w.Code, ok)
		}
	}
}

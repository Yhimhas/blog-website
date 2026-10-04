package platform

import (
	"blog-website/backend/internal/music"
	"errors"
	"github.com/gin-gonic/gin"
	"runtime"
	"time"
)

func (a *databaseAPI) bindMusicAdmin(admin *gin.RouterGroup) {
	admin.GET("/music/status", func(c *gin.Context) {
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)
		data(c, 200, gin.H{"syncEnabled": a.config.MusicAutoSync, "timeoutSeconds": a.config.MusicSyncTimeout.Seconds(), "concurrency": a.config.MusicSyncConcurrency, "candidateChecksEnabled": a.config.MusicCandidateChecks, "heapBytes": mem.HeapAlloc, "goroutines": runtime.NumGoroutine()})
	})
	admin.GET("/music/playlists", func(c *gin.Context) {
		v, e := a.music.AdminSources(c.Request.Context())
		if !handleError(c, e, "PLAYLIST_NOT_FOUND") {
			data(c, 200, v)
		}
	})
	admin.POST("/music/playlists", a.requireWrite, func(c *gin.Context) {
		if !a.musicWriteAllowed(c) {
			return
		}
		var v struct {
			URL         string  `json:"url"`
			DisplayName *string `json:"displayName"`
		}
		if !decode(c, &v) {
			return
		}
		source, e := a.music.CreateSource(c.Request.Context(), v.URL, v.DisplayName)
		if !handleError(c, e, "PLAYLIST_NOT_FOUND") {
			data(c, 201, source)
		}
	})
	admin.PATCH("/music/playlists/:id", a.requireWrite, func(c *gin.Context) {
		if !a.musicWriteAllowed(c) {
			return
		}
		var p music.SourcePatch
		if !decode(c, &p) {
			return
		}
		if !handleError(c, a.music.PatchSource(c.Request.Context(), c.Param("id"), p), "PLAYLIST_NOT_FOUND") {
			c.Status(204)
		}
	})
	admin.POST("/music/playlists/:id/sync", a.requireWrite, func(c *gin.Context) {
		if !a.musicWriteAllowed(c) {
			return
		}
		run, e := a.music.StartSync(c.Request.Context(), c.Param("id"), c.GetString("requestId"))
		if errors.Is(e, music.ErrBusy) {
			c.Abort()
			c.JSON(409, gin.H{"error": gin.H{"code": "SYNC_IN_PROGRESS", "message": "同步正在进行", "requestId": c.GetString("requestId"), "runId": run.ID}})
			return
		}
		if !handleError(c, e, "PLAYLIST_NOT_FOUND") {
			data(c, 202, gin.H{"runId": run.ID, "status": run.Status})
		}
	})
	admin.GET("/music/sync-runs/:id", func(c *gin.Context) {
		v, e := a.music.GetRun(c.Request.Context(), c.Param("id"))
		if !handleError(c, e, "SYNC_RUN_NOT_FOUND") {
			data(c, 200, v)
		}
	})
	admin.GET("/music/sync-runs", func(c *gin.Context) {
		f, q, ok := readFilter(c)
		if !ok {
			return
		}
		v, n, e := a.music.Runs(c.Request.Context(), q.Get("sourceId"), f.Page, f.PageSize)
		if !handleError(c, e, "SYNC_RUN_NOT_FOUND") {
			list(c, v, n, f)
		}
	})
	admin.POST("/music/recommendations/today/fill-empty", a.requireWrite, func(c *gin.Context) {
		if !a.musicWriteAllowed(c) {
			return
		}
		var v struct {
			Reason string `json:"reason"`
		}
		if !decode(c, &v) {
			return
		}
		e := a.recommendation.FillEmpty(c.Request.Context(), time.Now(), c.GetString("requestId"), v.Reason)
		if !handleError(c, e, "RECOMMENDATION_NOT_FOUND") {
			c.Status(204)
		}
	})
}
func (a *databaseAPI) musicWriteAllowed(c *gin.Context) bool {
	if !a.syncLimit.Allow(time.Now()) {
		c.Header("Retry-After", "60")
		apiFail(c, 429, "RATE_LIMITED", "音乐管理操作过于频繁")
		return false
	}
	return true
}

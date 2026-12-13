package platform

import (
	"blog-website/backend/internal/music/playback"
	"errors"
	"net"
	"net/url"
	"os"
	"strconv"
	"time"
)

type Config struct {
	MediaAddr, YTDLP, FFmpeg                 string
	MusicForceTranscode                      bool
	MusicPlayback                            bool
	Addr, DatabaseURL, Origin, Env           string
	SessionTTL                               time.Duration
	SecureCookie, Demo, MusicAutoSync        bool
	NeteaseCookieFile, GrantsFile            string
	MusicWebRoot                             string
	AccountPerMinute, AccountRejectThreshold int
	AccountCooldown                          time.Duration
	PlaybackPolicy                           playback.Policy
	PlaybackOptions                          playback.Options
	MusicSyncTimeout                         time.Duration
	MusicSyncConcurrency                     int
	MusicCandidateChecks                     bool
	TrustedMusicProxies                      []*net.IPNet
}

func LoadConfig() (Config, error) {
	c := Config{Addr: os.Getenv("HTTP_ADDR"), DatabaseURL: os.Getenv("DATABASE_URL"), Origin: os.Getenv("ALLOWED_ORIGIN"), Env: os.Getenv("APP_ENV"), SessionTTL: 24 * time.Hour}
	if c.Addr == "" {
		c.Addr = "127.0.0.1:8081"
	}
	if c.Env == "" {
		c.Env = "development"
	}
	if c.Env != "development" && c.Env != "production" {
		return c, errors.New("APP_ENV must be development or production")
	}
	if c.Origin == "" {
		c.Origin = "http://localhost:5173"
	}
	u, err := url.Parse(c.Origin)
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "https" && u.Scheme != "http") {
		return c, errors.New("ALLOWED_ORIGIN must be an exact http(s) origin without a trailing slash")
	}
	if v := os.Getenv("SESSION_TTL"); v != "" {
		c.SessionTTL, err = time.ParseDuration(v)
		if err != nil || c.SessionTTL < time.Minute || c.SessionTTL > 30*24*time.Hour {
			return c, errors.New("SESSION_TTL must be between 1m and 720h")
		}
	}
	c.SecureCookie = c.Env == "production"
	c.MediaAddr = os.Getenv("MUSIC_MEDIA_ADDR")
	if c.MediaAddr == "" {
		c.MediaAddr = "127.0.0.1:8082"
	}
	host, _, addrErr := net.SplitHostPort(c.MediaAddr)
	if addrErr != nil || net.ParseIP(host) == nil || !net.ParseIP(host).IsLoopback() {
		return c, errors.New("MUSIC_MEDIA_ADDR must use a loopback IP")
	}
	c.YTDLP = os.Getenv("MUSIC_YTDLP")
	c.FFmpeg = os.Getenv("MUSIC_FFMPEG")
	if c.FFmpeg == "" {
		c.FFmpeg = "ffmpeg"
	}
	if v := os.Getenv("MUSIC_FORCE_TRANSCODE"); v != "" {
		c.MusicForceTranscode, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("MUSIC_FORCE_TRANSCODE must be boolean")
		}
	}
	if c.YTDLP == "" {
		c.YTDLP = "yt-dlp"
	}
	if v := os.Getenv("MUSIC_PLAYBACK_ENABLED"); v != "" {
		c.MusicPlayback, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("MUSIC_PLAYBACK_ENABLED must be boolean")
		}
	}
	if v := os.Getenv("COOKIE_SECURE"); v != "" {
		c.SecureCookie, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("COOKIE_SECURE must be boolean")
		}
	}
	if c.Env == "production" && (!c.SecureCookie || u.Scheme != "https") {
		return c, errors.New("production requires HTTPS origin and secure cookies")
	}
	if v := os.Getenv("DEMO_MODE"); v != "" {
		c.Demo, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("DEMO_MODE must be boolean")
		}
	}
	if c.Demo && c.Env == "production" {
		return c, errors.New("demo mode is development only")
	}
	if v := os.Getenv("MUSIC_AUTO_SYNC"); v != "" {
		c.MusicAutoSync, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("MUSIC_AUTO_SYNC must be boolean")
		}
	}
	if v := os.Getenv("MUSIC_SYNC_ENABLED"); v != "" {
		c.MusicAutoSync, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("MUSIC_SYNC_ENABLED must be boolean")
		}
	}
	c.MusicSyncTimeout = 90 * time.Second
	if v := os.Getenv("MUSIC_SYNC_TIMEOUT"); v != "" {
		c.MusicSyncTimeout, err = time.ParseDuration(v)
		if err != nil || c.MusicSyncTimeout < 15*time.Second || c.MusicSyncTimeout > 5*time.Minute {
			return c, errors.New("MUSIC_SYNC_TIMEOUT must be 15s–5m")
		}
	}
	c.MusicSyncConcurrency = 2
	if v := os.Getenv("MUSIC_SYNC_CONCURRENCY"); v != "" {
		c.MusicSyncConcurrency, err = strconv.Atoi(v)
		if err != nil || c.MusicSyncConcurrency < 1 || c.MusicSyncConcurrency > 4 {
			return c, errors.New("MUSIC_SYNC_CONCURRENCY must be 1–4")
		}
	}
	if v := os.Getenv("MUSIC_CANDIDATE_CHECKS_ENABLED"); v != "" {
		c.MusicCandidateChecks, err = strconv.ParseBool(v)
		if err != nil {
			return c, errors.New("MUSIC_CANDIDATE_CHECKS_ENABLED must be boolean")
		}
	}
	if !c.Demo && c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is required; use DEMO_MODE=true only for the original in-memory demo")
	}
	if err := c.loadMusic(); err != nil {
		return c, err
	}
	return c, nil
}

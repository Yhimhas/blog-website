package seo

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"time"
)

type Operations struct {
	ExpectedBuild   string   `json:"expectedBuild"`
	CurrentBuild    string   `json:"currentBuild"`
	CurrentRevision string   `json:"currentRevision"`
	Phase           string   `json:"phase"`
	Result          string   `json:"result"`
	Heartbeat       int64    `json:"heartbeat"`
	StartedAt       int64    `json:"startedAt"`
	FinishedAt      int64    `json:"finishedAt"`
	PendingSince    int64    `json:"pendingSince"`
	TimeoutMs       int64    `json:"timeoutMs"`
	Failures        int      `json:"failures"`
	Busy            int      `json:"busy"`
	Stale           int      `json:"stale"`
	Alerts          []string `json:"alerts"`
}

// Read only the private health projection. The public revision endpoint never
// reads these files and the API needs no access to backups or releases.
func ReadOperations(dir string, now time.Time) *Operations {
	if dir == "" {
		return nil
	}
	read := func(name string, v any) bool {
		data, err := os.ReadFile(filepath.Join(dir, name))
		return err == nil && json.Unmarshal(data, v) == nil
	}
	var state Operations
	if !read("worker.json", &state) || state.Heartbeat == 0 {
		state = Operations{Alerts: []string{"worker-missing"}}
	} else if state.Phase == "building" {
		if now.UnixMilli()-state.StartedAt > state.TimeoutMs+60000 {
			state.Alerts = append(state.Alerts, "build-timeout")
		}
	} else if now.UnixMilli()-state.Heartbeat > 90000 {
		state.Alerts = append(state.Alerts, "worker-stopped")
	}
	if state.Alerts == nil {
		state.Alerts = []string{}
	}
	var check struct {
		CheckedAt int64
		Alerts    []string
	}
	if !read("check.json", &check) || now.UnixMilli()-check.CheckedAt > 180000 {
		state.Alerts = append(state.Alerts, "monitor-stopped")
	} else {
		for _, code := range check.Alerts {
			if !slices.Contains(state.Alerts, code) {
				state.Alerts = append(state.Alerts, code)
			}
		}
	}
	return &state
}

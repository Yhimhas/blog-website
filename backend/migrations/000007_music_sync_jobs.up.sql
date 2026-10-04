ALTER TABLE music_sources
 ADD COLUMN config_version bigint NOT NULL DEFAULT 1 CHECK (config_version > 0),
 ADD COLUMN auto_sync_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN sync_interval_seconds integer NOT NULL DEFAULT 1800 CHECK (sync_interval_seconds BETWEEN 300 AND 86400),
 ADD COLUMN next_sync_at timestamptz,
 ADD COLUMN cooldown_until timestamptz,
 ADD COLUMN last_checked_at timestamptz,
 ADD COLUMN last_changed_at timestamptz,
 ADD COLUMN consecutive_failures integer NOT NULL DEFAULT 0,
 ADD COLUMN remote_title varchar(160),
 ADD COLUMN display_name varchar(160),
 ADD COLUMN owner_external_id text NOT NULL DEFAULT '',
 ADD COLUMN empty_snapshot_hash text,
 ADD COLUMN empty_observed_at timestamptz;
ALTER TABLE netease_sync_runs
 ADD COLUMN trigger_kind text NOT NULL DEFAULT 'manual',
 ADD COLUMN lease_token text NOT NULL DEFAULT '',
 ADD COLUMN lease_expires_at timestamptz,
 ADD COLUMN outcome text,
 ADD COLUMN added_count integer NOT NULL DEFAULT 0,
 ADD COLUMN removed_count integer NOT NULL DEFAULT 0,
 ADD COLUMN updated_count integer NOT NULL DEFAULT 0,
 ADD COLUMN source_count integer NOT NULL DEFAULT 0,
 ADD COLUMN skipped_count integer NOT NULL DEFAULT 0;
-- Preserve interrupted history before enforcing the running invariant.
UPDATE netease_sync_runs SET status='failed',outcome='interrupted',error_code='SYNC_INTERRUPTED',finished_at=now() WHERE status='running';
UPDATE music_sources SET sync_status='failed',last_error_code='SYNC_INTERRUPTED',last_error_at=now() WHERE sync_status='running';
CREATE UNIQUE INDEX music_sync_one_running ON netease_sync_runs(source_id) WHERE status='running';
CREATE INDEX music_sync_history ON netease_sync_runs(source_id,started_at DESC,id DESC);
CREATE INDEX music_sync_due ON music_sources(next_sync_at) WHERE enabled AND auto_sync_enabled;
CREATE TABLE music_library_state (id integer PRIMARY KEY CHECK(id=1), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0));
INSERT INTO music_library_state(id) VALUES(1);

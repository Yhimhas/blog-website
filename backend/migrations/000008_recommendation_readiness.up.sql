ALTER TABLE daily_recommendations ADD COLUMN status text NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','waiting_candidates')), ADD COLUMN published_at timestamptz;
UPDATE daily_recommendations SET published_at=created_at WHERE EXISTS(SELECT 1 FROM daily_recommendation_items i WHERE i.date=daily_recommendations.date);
CREATE TABLE recommendation_admin_actions(id text PRIMARY KEY,date date NOT NULL REFERENCES daily_recommendations(date),request_id text NOT NULL,reason varchar(300) NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE music_items ADD COLUMN candidate_next_check_at timestamptz, ADD COLUMN candidate_last_attempt_at timestamptz;
CREATE INDEX music_candidate_due ON music_items(candidate_next_check_at);

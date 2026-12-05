CREATE TABLE IF NOT EXISTS push_runtime_state (
  subscription_id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL DEFAULT '{}',
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS push_paper_events (
  subscription_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (subscription_id, event_id)
);

CREATE INDEX IF NOT EXISTS push_paper_events_queue
  ON push_paper_events(subscription_id, created_at);

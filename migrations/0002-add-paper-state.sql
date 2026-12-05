ALTER TABLE push_subscriptions ADD COLUMN auto_paper_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE push_subscriptions ADD COLUMN direction TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE push_subscriptions ADD COLUMN paper_state_json TEXT NOT NULL DEFAULT '{}';

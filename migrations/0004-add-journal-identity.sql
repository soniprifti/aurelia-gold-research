ALTER TABLE push_subscriptions ADD COLUMN journal_id TEXT;

CREATE INDEX IF NOT EXISTS paper_trades_updated
  ON paper_trades(journal_id, updated_at);

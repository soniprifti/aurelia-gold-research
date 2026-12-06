CREATE TABLE IF NOT EXISTS paper_trades (
  journal_id TEXT NOT NULL,
  trade_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  interval TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
  automatic INTEGER NOT NULL DEFAULT 0 CHECK (automatic IN (0, 1)),
  opened_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  trade_json TEXT NOT NULL,
  PRIMARY KEY (journal_id, trade_id)
);

CREATE INDEX IF NOT EXISTS paper_trades_journal
  ON paper_trades(journal_id, opened_at);

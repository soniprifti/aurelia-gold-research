CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  subscription_json TEXT NOT NULL,
  symbol TEXT NOT NULL,
  interval TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('trend', 'strict')),
  model_json TEXT NOT NULL,
  auto_paper_enabled INTEGER NOT NULL DEFAULT 0 CHECK (auto_paper_enabled IN (0, 1)),
  direction TEXT NOT NULL DEFAULT 'auto' CHECK (direction IN ('auto', 'long', 'short')),
  last_side TEXT NOT NULL DEFAULT 'none',
  last_bar_time INTEGER,
  paper_state_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  journal_id TEXT
);

CREATE INDEX IF NOT EXISTS push_subscriptions_market
  ON push_subscriptions(symbol, interval, mode);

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

CREATE INDEX IF NOT EXISTS paper_trades_updated
  ON paper_trades(journal_id, updated_at);

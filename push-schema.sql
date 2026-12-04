CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  subscription_json TEXT NOT NULL,
  symbol TEXT NOT NULL,
  interval TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('trend', 'strict')),
  model_json TEXT NOT NULL,
  last_side TEXT NOT NULL DEFAULT 'none',
  last_bar_time INTEGER,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS push_subscriptions_market
  ON push_subscriptions(symbol, interval, mode);

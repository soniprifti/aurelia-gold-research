-- Read-only aggregate inventory, no endpoint, journal identifier or token is returned.
-- Run on an authorized backup copy before any live migration.
SELECT COUNT(*) AS subscriptions_total,
       COALESCE(SUM(CASE WHEN journal_id IS NULL OR journal_id = '' OR journal_id = id THEN 1 ELSE 0 END),0) AS legacy_unbound,
       COALESCE(SUM(CASE WHEN journal_id IS NOT NULL AND journal_id <> '' AND journal_id <> id AND (length(journal_id) <> 43 OR journal_id GLOB '*[^A-Za-z0-9_-]*') THEN 1 ELSE 0 END),0) AS malformed_binding,
       COALESCE(SUM(CASE WHEN journal_id IS NOT NULL AND journal_id <> '' AND journal_id <> id AND length(journal_id) = 43 AND journal_id NOT GLOB '*[^A-Za-z0-9_-]*' THEN 1 ELSE 0 END),0) AS structurally_bound
FROM push_subscriptions;

SELECT COUNT(*) AS trades_total,
       COUNT(DISTINCT journal_id) AS distinct_journals,
       COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.id = paper_trades.journal_id AND (s.journal_id IS NULL OR s.journal_id = '' OR s.journal_id = s.id)) THEN 1 ELSE 0 END),0) AS legacy_endpoint_journal_trades
FROM paper_trades;

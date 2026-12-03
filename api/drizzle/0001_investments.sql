CREATE TABLE investment_reserve (
  id TEXT PRIMARY KEY CHECK (id = 'main'),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  contribution_cents INTEGER NOT NULL CHECK (contribution_cents >= 0),
  monthly_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (monthly_rate_bps BETWEEN -10000 AND 10000),
  months INTEGER NOT NULL DEFAULT 12 CHECK (months BETWEEN 1 AND 120),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  last_operation TEXT NOT NULL
);

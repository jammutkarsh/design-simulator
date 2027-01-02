-- Designs shared from the website to the MCP server, as a JSON blob.
-- Token is the share handle the agent passes to get_design.
CREATE TABLE IF NOT EXISTS designs (
  token TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_designs_created_at ON designs (created_at);

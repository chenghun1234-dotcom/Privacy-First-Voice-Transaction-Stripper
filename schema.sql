
CREATE TABLE IF NOT EXISTS analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    intent TEXT,
    item TEXT,
    quantity INTEGER,
    masked_address TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_intent ON analytics(intent);
CREATE INDEX IF NOT EXISTS idx_created_at ON analytics(created_at);

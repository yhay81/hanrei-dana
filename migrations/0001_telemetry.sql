CREATE TABLE product_events (
  session_hash TEXT NOT NULL,
  event_name TEXT NOT NULL CHECK(event_name IN ('visited', 'searched', 'no_result', 'case_opened', 'saved', 'copied', 'pdf_opened', 'returned')),
  case_id TEXT NOT NULL DEFAULT '',
  is_qa INTEGER NOT NULL DEFAULT 0 CHECK(is_qa IN (0, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(session_hash, event_name, case_id, created_at)
) WITHOUT ROWID;

CREATE INDEX product_events_created_idx ON product_events(created_at);
CREATE INDEX product_events_event_idx ON product_events(event_name, is_qa, created_at);


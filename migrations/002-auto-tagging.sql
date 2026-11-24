-- mission-tags: auto-tagging (phase 2).

-- Missions the plugin saw start, with their owner. The anonymous route an
-- agent calls (`POST /agent/feature`) only accepts a mission listed here and
-- not ended: it is the only proof of ownership that route has.
CREATE TABLE seen_missions (
  mission_id TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  agent      TEXT,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER
);
CREATE INDEX seen_missions_by_user ON seen_missions (user_id);

-- Kanban task → mission it launched. A row means the task's tags were already
-- passed to that mission: inheritance runs once per pair, not on every later
-- update of the task.
CREATE TABLE task_missions (
  user_id    TEXT NOT NULL,
  task_id    TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  linked_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, task_id, mission_id)
);
CREATE INDEX task_missions_by_mission ON task_missions (user_id, mission_id);

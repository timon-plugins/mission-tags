-- mission-tags: initial schema.
-- Every row belongs to one Timon account (`user_id`, from ctx.user().id).
-- Account ids are plain text: this database cannot reference Timon's tables.

CREATE TABLE tags (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL COLLATE NOCASE,
  color      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'manual'
             CHECK (kind IN ('manual', 'project', 'agent', 'feature')),
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE mission_tags (
  user_id    TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  tag_id     TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  source     TEXT NOT NULL CHECK (source IN ('user', 'rule', 'agent', 'inherited')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, mission_id, tag_id)
);
CREATE INDEX mission_tags_by_tag ON mission_tags (user_id, tag_id);

CREATE TABLE task_tags (
  user_id    TEXT NOT NULL,
  task_id    TEXT NOT NULL,
  tag_id     TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  source     TEXT NOT NULL CHECK (source IN ('user', 'rule', 'agent', 'inherited')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, task_id, tag_id)
);
CREATE INDEX task_tags_by_tag ON task_tags (user_id, tag_id);

CREATE TABLE archives (
  user_id     TEXT NOT NULL,
  mission_id  TEXT NOT NULL,
  archived_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, mission_id)
);

CREATE TABLE views (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL COLLATE NOCASE,
  filter_json TEXT NOT NULL,
  position    INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE rules (
  user_id TEXT NOT NULL,
  kind    TEXT NOT NULL CHECK (kind IN ('project', 'agent', 'feature')),
  color   TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  PRIMARY KEY (user_id, kind)
);

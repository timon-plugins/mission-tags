-- mission-tags: tags the user removed by hand from a mission or a task (decision D8).
-- An automatic source (rule, agent, inheritance) never puts such a tag back on that
-- target. Putting the tag back by hand deletes the row.
CREATE TABLE tag_exclusions (
  user_id     TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('mission', 'task')),
  target_id   TEXT NOT NULL,
  tag_id      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, target_kind, target_id, tag_id)
);
CREATE INDEX tag_exclusions_by_tag ON tag_exclusions (user_id, tag_id);

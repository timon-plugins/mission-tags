-- mission-tags: names a merged tag leaves behind (decision D17).
-- After `POST /tags/:id/merge`, the source tag's name points at the tag it was
-- merged into, so an automatic source that would create that name again (a
-- project prefix, an agent name, a feature label) reuses the target instead.
-- `name_lower` is the name in lower case (JavaScript `toLowerCase`). A real tag
-- of the same name wins over an alias; deleting the target deletes its aliases.
CREATE TABLE tag_aliases (
  user_id    TEXT NOT NULL,
  name_lower TEXT NOT NULL,
  tag_id     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, name_lower)
);
CREATE INDEX tag_aliases_by_tag ON tag_aliases (user_id, tag_id);

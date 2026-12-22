-- A completed draft write is not a publication and must not prevent a later
-- reviewed revision from creating a new site draft. Publication uniqueness is
-- unchanged; only completed draft_write intents leave the live set.
DROP INDEX action_intents_live_key;
CREATE UNIQUE INDEX action_intents_live_key ON action_intents (content_id, connection_id, action_type)
  WHERE state NOT IN ('denied', 'failed') AND (action_type <> 'draft_write' OR state <> 'succeeded');

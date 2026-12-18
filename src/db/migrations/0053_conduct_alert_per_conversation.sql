ALTER TABLE conversation_alerts ADD COLUMN moments integer[] NOT NULL DEFAULT '{}';

UPDATE conversation_alerts a SET moments = grouped.moments
FROM (
  SELECT conversation_id, kind, array_agg(at_second ORDER BY at_second) AS moments
  FROM conversation_alerts
  GROUP BY conversation_id, kind
) grouped
WHERE a.conversation_id = grouped.conversation_id AND a.kind = grouped.kind;

DELETE FROM conversation_alerts a
USING conversation_alerts b
WHERE a.conversation_id = b.conversation_id
  AND a.kind = b.kind
  AND (a.at_second, a.id) > (b.at_second, b.id);

CREATE UNIQUE INDEX conversation_alerts_conversation_kind_idx ON conversation_alerts (conversation_id, kind);

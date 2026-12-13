DELETE FROM social_likes
WHERE actor = 'hinata' AND post IN (
  SELECT social_items.id FROM social_items JOIN events USING (id)
  WHERE social_items.post IS NULL AND events.actor = 'hinata'
);
PRAGMA user_version=8;

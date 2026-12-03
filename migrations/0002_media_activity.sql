CREATE TABLE cover_media (
  id TEXT PRIMARY KEY, base64 TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX reading_metrics_chapter_day ON reading_metrics(chapter_id,day);
CREATE TABLE user_reading_days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,day,chapter_id)
);

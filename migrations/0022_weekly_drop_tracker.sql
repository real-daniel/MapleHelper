CREATE TABLE weekly_drop_tracker_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  character_profile_id INTEGER NOT NULL REFERENCES character_profiles(id) ON DELETE CASCADE,
  set_name TEXT NOT NULL CHECK(set_name IN ('Pitched Boss', 'Brilliant Boss')),
  item_name TEXT NOT NULL,
  weekly_reset TEXT NOT NULL CHECK(date(weekly_reset, '+0 days', 'weekday 4') IS weekly_reset),
  UNIQUE(character_profile_id, set_name, item_name, weekly_reset)
);

-- Keep one entry for each character, item and reset week, including old variant names.
WITH weekly_drops AS (
  SELECT id, app_user_id, character_profile_id, set_name,
    CASE
      WHEN set_name = 'Pitched Boss' AND item_name LIKE 'Cursed %Spellbook' THEN 'Cursed Spellbook'
      WHEN set_name = 'Pitched Boss' AND item_name LIKE 'Mitra''s Rage:%' THEN 'Mitra''s Rage'
      ELSE item_name
    END AS item_name,
    date(dropped_on, '-6 days', 'weekday 4') AS weekly_reset
  FROM drop_tracker_entries
)
INSERT INTO weekly_drop_tracker_entries (id, app_user_id, character_profile_id, set_name, item_name, weekly_reset)
SELECT MIN(id), app_user_id, character_profile_id, set_name, item_name, weekly_reset
FROM weekly_drops
GROUP BY app_user_id, character_profile_id, set_name, item_name, weekly_reset;

DROP TABLE drop_tracker_entries;
ALTER TABLE weekly_drop_tracker_entries RENAME TO drop_tracker_entries;

CREATE INDEX drop_tracker_account_reset_idx
  ON drop_tracker_entries(app_user_id, weekly_reset DESC, id DESC);

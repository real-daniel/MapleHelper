CREATE TABLE drop_tracker_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  character_profile_id INTEGER NOT NULL REFERENCES character_profiles(id) ON DELETE CASCADE,
  set_name TEXT NOT NULL CHECK(set_name IN ('Pitched Boss', 'Brilliant Boss')),
  item_name TEXT NOT NULL,
  dropped_on TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 999)
);

CREATE INDEX drop_tracker_account_date_idx
  ON drop_tracker_entries(app_user_id, dropped_on DESC, id DESC);

CREATE INDEX drop_tracker_character_idx ON drop_tracker_entries(character_profile_id);

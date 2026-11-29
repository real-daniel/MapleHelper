import { Hono } from "hono";
import { DROP_SETS, bossWeeklyReset, type DropCharacter, type DropEntry, type DropItem } from "../../shared/drop-tracker";
import { currentUser, requireAuth, requireCsrf } from "./auth";
import { asObject, HttpError, integerValue, stringValue } from "./http";
import type { AppBindings } from "./types";

export const dropTracker = new Hono<AppBindings>();

const catalogItems = `SELECT DISTINCT set_name AS setName,
    CASE
      WHEN set_name = 'Pitched Boss' AND slot = 'POCKET' AND name LIKE 'Cursed %Spellbook' THEN 'Cursed Spellbook'
      WHEN set_name = 'Pitched Boss' AND slot = 'EMBLEM' AND name LIKE 'Mitra''s Rage:%' THEN 'Mitra''s Rage'
      ELSE name
    END AS itemName
  FROM equipment_catalog_items WHERE set_name IN (?,?)`;
const entryFields = `id, character_profile_id AS characterProfileId, set_name AS setName,
  item_name AS itemName, weekly_reset AS weeklyReset`;
const ownsCharacter = "EXISTS (SELECT 1 FROM character_profiles WHERE id=? AND app_user_id=?)";
const weeklyEntryMatch = "character_profile_id=? AND set_name=? AND item_name=? AND weekly_reset=?";

dropTracker.use("*", requireAuth, requireCsrf);

dropTracker.get("/", async (c) => {
  const userId = currentUser(c).id;
  const [characters, items, entries] = await c.env.DB.batch<DropCharacter | DropItem | DropEntry>([
    c.env.DB.prepare(`SELECT id, name, world FROM character_profiles
      WHERE app_user_id=? ORDER BY sort_order, id`).bind(userId),
    c.env.DB.prepare(`${catalogItems} ORDER BY itemName COLLATE NOCASE`).bind(...DROP_SETS),
    c.env.DB.prepare(`SELECT ${entryFields} FROM drop_tracker_entries
      WHERE app_user_id=? ORDER BY weekly_reset DESC, id DESC`).bind(userId),
  ]);
  return c.json({ characters: characters.results, items: items.results, entries: entries.results });
});

dropTracker.post("/", async (c) => {
  const userId = currentUser(c).id;
  const entry = await parseEntry(c.env.DB, await c.req.json().catch(() => null));
  const { characterProfileId, setName, itemName, weeklyReset } = entry;
  const saved = await c.env.DB.prepare(`INSERT INTO drop_tracker_entries
    (app_user_id, character_profile_id, set_name, item_name, weekly_reset)
    SELECT ?,?,?,?,? WHERE ${ownsCharacter}
    ON CONFLICT(character_profile_id, set_name, item_name, weekly_reset) DO NOTHING
    RETURNING ${entryFields}`)
    .bind(userId, characterProfileId, setName, itemName, weeklyReset, characterProfileId, userId)
    .first<DropEntry>();
  if (!saved) return rejectUnsaved(c.env.DB, entry, userId);
  return c.json(saved, 201);
});

dropTracker.put("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const userId = currentUser(c).id;
  const current = await c.env.DB.prepare(`SELECT ${entryFields} FROM drop_tracker_entries WHERE id=? AND app_user_id=?`)
    .bind(id, userId).first<DropEntry>();
  if (!current) throw new HttpError(404, "Drop entry was not found.");
  const entry = await parseEntry(c.env.DB, await c.req.json().catch(() => null), current);
  const { characterProfileId, setName, itemName, weeklyReset } = entry;
  const saved = await c.env.DB.prepare(`UPDATE OR IGNORE drop_tracker_entries
    SET character_profile_id=?, set_name=?, item_name=?, weekly_reset=?
    WHERE id=? AND app_user_id=? AND ${ownsCharacter} RETURNING ${entryFields}`)
    .bind(characterProfileId, setName, itemName, weeklyReset, id, userId, characterProfileId, userId)
    .first<DropEntry>();
  if (!saved) return rejectUnsaved(c.env.DB, entry, userId);
  return c.json(saved);
});

dropTracker.delete("/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM drop_tracker_entries WHERE id=? AND app_user_id=?")
    .bind(parseId(c.req.param("id")), currentUser(c).id).run();
  if (!result.meta.changes) throw new HttpError(404, "Drop entry was not found.");
  return c.body(null, 204);
});

function parseId(value: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Invalid drop entry ID.");
  return id;
}

async function parseEntry(db: D1Database, value: unknown, current?: DropEntry) {
  const body = asObject(value);
  const characterProfileId = integerValue(body.characterProfileId, "Character", 1, Number.MAX_SAFE_INTEGER);
  const setName = DROP_SETS.find((set) => set === body.setName);
  const itemName = stringValue(body.itemName, "Item", 120, true);
  const weeklyReset = stringValue(body.weeklyReset, "Weekly reset", 10, true);
  if (characterProfileId == null) throw new HttpError(400, "Character is required.");
  if (!itemName) throw new HttpError(400, "Select an item.");
  if (!setName) throw new HttpError(400, "Select a Pitched or Brilliant Boss item.");

  const date = new Date(weeklyReset + "T00:00:00Z");
  if (!weeklyReset || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(weeklyReset) || Number.isNaN(date.valueOf()) ||
      bossWeeklyReset(date) !== weeklyReset || weeklyReset > bossWeeklyReset(new Date())) {
    throw new HttpError(400, "Select a current or past weekly boss reset.");
  }

  if (current?.setName !== setName || current.itemName !== itemName) {
    const item = await db.prepare(`SELECT 1 FROM (${catalogItems}) WHERE setName=? AND itemName=? LIMIT 1`)
      .bind(...DROP_SETS, setName, itemName).first();
    if (!item) throw new HttpError(400, "Select an item from the chosen boss set.");
  }
  return { characterProfileId, setName, itemName, weeklyReset };
}

async function rejectUnsaved(db: D1Database, entry: Omit<DropEntry, "id">, userId: number) {
  const { characterProfileId, setName, itemName, weeklyReset } = entry;
  const duplicate = await db.prepare(`SELECT id FROM drop_tracker_entries WHERE app_user_id=? AND ${weeklyEntryMatch}`)
    .bind(userId, characterProfileId, setName, itemName, weeklyReset).first();
  if (duplicate) throw new HttpError(409, "This character already has this item logged for that weekly reset.");
  throw new HttpError(404, "Drop entry or character profile was not found.");
}

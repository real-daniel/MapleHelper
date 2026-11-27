import { Hono } from "hono";
import { DROP_SETS, MAX_DROP_QUANTITY, type DropCharacter, type DropEntry, type DropItem } from "../../shared/drop-tracker";
import { currentUser, requireAuth, requireCsrf } from "./auth";
import { asObject, HttpError, integerValue, stringValue } from "./http";
import type { AppBindings } from "./types";

export const dropTracker = new Hono<AppBindings>();

const catalogItems = `SELECT DISTINCT set_name AS setName, name AS itemName
  FROM equipment_catalog_items WHERE set_name IN (?,?)`;
const entryFields = `id, character_profile_id AS characterProfileId, set_name AS setName,
  item_name AS itemName, dropped_on AS droppedOn, quantity`;
const ownsCharacter = "EXISTS (SELECT 1 FROM character_profiles WHERE id=? AND app_user_id=?)";

dropTracker.use("*", requireAuth, requireCsrf);

dropTracker.get("/", async (c) => {
  const userId = currentUser(c).id;
  const [characters, items, entries] = await c.env.DB.batch<DropCharacter | DropItem | DropEntry>([
    c.env.DB.prepare(`SELECT id, name, world FROM character_profiles
      WHERE app_user_id=? ORDER BY sort_order, id`).bind(userId),
    c.env.DB.prepare(`${catalogItems} ORDER BY itemName COLLATE NOCASE`).bind(...DROP_SETS),
    c.env.DB.prepare(`SELECT ${entryFields} FROM drop_tracker_entries
      WHERE app_user_id=? ORDER BY dropped_on DESC, id DESC`).bind(userId),
  ]);
  return c.json({ characters: characters.results, items: items.results, entries: entries.results });
});

dropTracker.post("/", async (c) => {
  const userId = currentUser(c).id;
  const entry = await parseEntry(c.env.DB, await c.req.json().catch(() => null));
  const { characterProfileId, setName, itemName, droppedOn, quantity } = entry;
  const saved = await c.env.DB.prepare(`INSERT INTO drop_tracker_entries
    (app_user_id, character_profile_id, set_name, item_name, dropped_on, quantity)
    SELECT ?,?,?,?,?,? WHERE ${ownsCharacter} RETURNING ${entryFields}`)
    .bind(userId, characterProfileId, setName, itemName, droppedOn, quantity, characterProfileId, userId)
    .first<DropEntry>();
  if (!saved) throw new HttpError(404, "Character profile was not found.");
  return c.json(saved, 201);
});

dropTracker.put("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const userId = currentUser(c).id;
  const current = await c.env.DB.prepare(`SELECT ${entryFields} FROM drop_tracker_entries WHERE id=? AND app_user_id=?`)
    .bind(id, userId).first<DropEntry>();
  if (!current) throw new HttpError(404, "Drop entry was not found.");
  const { characterProfileId, setName, itemName, droppedOn, quantity } =
    await parseEntry(c.env.DB, await c.req.json().catch(() => null), current);
  const saved = await c.env.DB.prepare(`UPDATE drop_tracker_entries
    SET character_profile_id=?, set_name=?, item_name=?, dropped_on=?, quantity=?
    WHERE id=? AND app_user_id=? AND ${ownsCharacter} RETURNING ${entryFields}`)
    .bind(characterProfileId, setName, itemName, droppedOn, quantity, id, userId, characterProfileId, userId)
    .first<DropEntry>();
  if (!saved) throw new HttpError(404, "Drop entry or character profile was not found.");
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
  const quantity = integerValue(body.quantity, "Quantity", 1, MAX_DROP_QUANTITY);
  const setName = DROP_SETS.find((set) => set === body.setName);
  const itemName = stringValue(body.itemName, "Item", 120, true)!;
  const droppedOn = stringValue(body.droppedOn, "Drop date", 10, true)!;
  if (characterProfileId == null || quantity == null) throw new HttpError(400, "Character and quantity are required.");
  if (!setName) throw new HttpError(400, "Select a Pitched or Brilliant Boss item.");

  const date = new Date(droppedOn + "T00:00:00Z");
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(droppedOn) || Number.isNaN(date.valueOf()) ||
      date.toISOString().slice(0, 10) !== droppedOn) {
    throw new HttpError(400, "Enter a valid drop date.");
  }

  if (current?.setName !== setName || current.itemName !== itemName) {
    const item = await db.prepare("SELECT 1 FROM equipment_catalog_items WHERE set_name=? AND name=? LIMIT 1")
      .bind(setName, itemName).first();
    if (!item) throw new HttpError(400, "Select an item from the chosen boss set.");
  }
  return { characterProfileId, setName, itemName, droppedOn, quantity };
}

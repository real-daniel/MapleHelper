import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import app from "../src/index";

const migrations = new URL("../../migrations/", import.meta.url);
const drop = {
  characterProfileId: 1, setName: "Pitched Boss", itemName: "Berserked", droppedOn: "2026-11-27", quantity: 2,
};
let database;
let env;

beforeEach(() => {
  database = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
    database.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  for (const user of [1, 2]) {
    database.prepare(`INSERT INTO app_users (id, discord_user_id, username, display_name, created_at, updated_at)
      VALUES (?, ?, 'user', 'User', 'now', 'now')`).run(user, String(user));
    const hash = createHash("sha256").update(`session-${user}`).digest("hex");
    database.prepare("INSERT INTO sessions VALUES (?, ?, '2099-01-01', 'now')").run(hash, user);
  }
  for (const [id, user] of [[1, 1], [2, 1], [3, 2]]) {
    database.prepare(`INSERT INTO character_profiles (id, app_user_id, name, world, job, region, source_url, retrieved_at, created_at, updated_at)
      VALUES (?, ?, ?, 'Kronos', 'Hero', 'NORTH_AMERICA', 'https://example.com', 'now', 'now', 'now')`).run(id, user, `Character${id}`);
  }
  env = {
    DB: {
      prepare(sql) {
        function statement(values = []) {
          return {
            bind: (...bound) => statement(bound),
            first: async () => database.prepare(sql).get(...values) ?? null,
            all: async () => ({ results: database.prepare(sql).all(...values) }),
            run: async () => ({ meta: database.prepare(sql).run(...values) }),
          };
        }
        return statement();
      },
      batch: async (statements) => Promise.all(statements.map((statement) => statement.all())),
    },
  };
});

afterEach(() => database.close());

function request(method = "GET", path = "", body, { user = 1, csrf = true } = {}) {
  return app.request(`/api/v1/drop-tracker${path}`, {
    method,
    headers: {
      ...(user && { Cookie: `MAPLEHELPER_SESSION=session-${user}; MAPLEHELPER_CSRF=test` }),
      ...(csrf && { "X-XSRF-TOKEN": "test" }),
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  }, env);
}

it("loads a deduplicated catalog and saves, edits, orders and deletes drops", async () => {
  const { characters, items } = await (await request()).json();
  expect(characters.map(({ id }) => id)).toEqual([1, 2]);
  expect(items.filter(({ itemName }) => itemName === "Endless Terror")).toEqual([
    { setName: "Pitched Boss", itemName: "Endless Terror" },
  ]);
  expect(items).toContainEqual({ setName: "Brilliant Boss", itemName: "Whisper of the Source" });

  const response = await request("POST", "", drop);
  expect(response.status).toBe(201);
  const saved = await response.json();
  expect(saved).toEqual({ ...drop, id: expect.any(Number) });
  const second = await (await request("POST", "", { ...drop, droppedOn: "2026-11-24" })).json();
  expect((await (await request()).json()).entries).toEqual([saved, second]);

  const updated = { ...drop, characterProfileId: 2, droppedOn: "2026-11-23", quantity: 3 };
  expect(await (await request("PUT", `/${saved.id}`, updated)).json()).toEqual({ ...updated, id: saved.id });
  expect((await (await request()).json()).entries.map(({ id }) => id)).toEqual([second.id, saved.id]);
  expect((await request("DELETE", `/${saved.id}`)).status).toBe(204);
  database.prepare("DELETE FROM character_profiles WHERE id=1").run();
  expect((await (await request()).json()).entries).toEqual([]);
});

it("validates dates and catalog choices and isolates entries by account", async () => {
  expect((await request("GET", "", undefined, { user: null })).status).toBe(401);
  expect((await request("POST", "", drop, { csrf: false })).status).toBe(403);
  expect((await request("POST", "", { ...drop, droppedOn: "2026-02-29" })).status).toBe(400);
  expect((await request("POST", "", { ...drop, quantity: 0 })).status).toBe(400);
  expect((await request("POST", "", { ...drop, setName: "Brilliant Boss" })).status).toBe(400);
  expect((await request("POST", "", { ...drop, characterProfileId: 3 })).status).toBe(404);

  const saved = await (await request("POST", "", drop)).json();
  expect((await (await request("GET", "", undefined, { user: 2 })).json()).entries).toEqual([]);
  expect((await request("PUT", `/${saved.id}`, { ...drop, characterProfileId: 3 }, { user: 2 })).status).toBe(404);
  expect((await request("PUT", `/${saved.id}`, { ...drop, characterProfileId: 3 })).status).toBe(404);
  expect((await request("DELETE", `/${saved.id}`, undefined, { user: 2 })).status).toBe(404);
});

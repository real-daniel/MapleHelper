"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "@/lib/api";
import {
  DROP_SETS, bossWeeklyReset, type DropCharacter, type DropEntry, type DropSet, type DropTrackerData,
} from "../../../shared/drop-tracker";

const trackerPath = "/api/v1/drop-tracker";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const WEEKS_PER_PAGE = 52;
const emptyDraft = {
  characterProfileId: "", setName: DROP_SETS[0] as DropSet, itemName: "", weeklyReset: "",
};

function characterLabel(character: DropCharacter) {
  return `${character.name} (${character.world})`;
}

async function dropRequest(path: string, fallback: string, init?: RequestInit) {
  const response = await apiFetch(path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? fallback);
  }
  return response;
}

export function DropTracker() {
  const [data, setData] = useState<DropTrackerData | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [weeksShown, setWeeksShown] = useState(WEEKS_PER_PAGE);
  const [editing, setEditing] = useState<DropEntry | null>(null);
  const [characterFilter, setCharacterFilter] = useState("");
  const [setFilter, setSetFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const editSelect = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await dropRequest(trackerPath, "Could not load the drop tracker.", { signal: controller.signal });
        const tracker: DropTrackerData = await response.json();
        if (controller.signal.aborted) return;
        setData(tracker);
        setDraft({
          ...emptyDraft,
          characterProfileId: tracker.characters[0] ? String(tracker.characters[0].id) : "",
          weeklyReset: bossWeeklyReset(new Date()),
        });
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load the drop tracker.");
      }
    }
    void load();
    return () => controller.abort();
  }, [loadAttempt]);

  function edit(entry: DropEntry) {
    setEditing(entry);
    setDraft({
      characterProfileId: String(entry.characterProfileId), setName: entry.setName, itemName: entry.itemName,
      weeklyReset: entry.weeklyReset,
    });
    setError("");
    setStatus("");
    editSelect.current?.focus();
  }

  function resetDraft(characterProfileId: string, setName: DropSet) {
    setDraft((current) => ({ ...emptyDraft, characterProfileId, setName, weeklyReset: current.weeklyReset }));
    setEditing(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await dropRequest(editing ? `${trackerPath}/${editing.id}` : trackerPath, "Could not save the drop.", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, characterProfileId: Number(draft.characterProfileId) }),
      });
      const saved: DropEntry = await response.json();
      setData((current) => current && { ...current, entries: [...current.entries.filter((entry) => entry.id !== saved.id), saved] });
      resetDraft(draft.characterProfileId, draft.setName);
      setStatus(editing ? "Drop updated." : "Drop logged.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the drop.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(entry: DropEntry) {
    if (busy || !window.confirm(`Delete the ${entry.itemName} drop for the reset on ${entry.weeklyReset} UTC?`)) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await dropRequest(`${trackerPath}/${entry.id}`, "Could not delete the drop.", { method: "DELETE" });
      setData((current) => current && { ...current, entries: current.entries.filter((item) => item.id !== entry.id) });
      if (editing?.id === entry.id) resetDraft(draft.characterProfileId, draft.setName);
      setStatus("Drop deleted.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete the drop.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <main className="drop-workspace">
        <h1>Drop tracker</h1>
        {error ? (
          <>
            <p className="message" role="alert">{error}</p>
            <button type="button" className="secondary-button" onClick={() => { setError(""); setLoadAttempt((attempt) => attempt + 1); }}>Retry</button>
          </>
        ) : <p role="status">Loading drop tracker…</p>}
      </main>
    );
  }

  const characters = new Map(data.characters.map((character) => [character.id, characterLabel(character)]));
  const itemOptions = data.items.filter((item) => item.setName === draft.setName).map((item) => item.itemName);
  if (editing?.setName === draft.setName && !itemOptions.includes(editing.itemName)) itemOptions.push(editing.itemName);
  const now = new Date();
  const resetOptions = Array.from({ length: weeksShown }, (_, index) => bossWeeklyReset(now, index));
  if (!resetOptions.includes(draft.weeklyReset)) resetOptions.push(draft.weeklyReset);
  const entries = data.entries
    .filter((entry) => !characterFilter || String(entry.characterProfileId) === characterFilter)
    .sort((a, b) => b.weeklyReset.localeCompare(a.weeklyReset) || b.id - a.id);
  const visibleEntries = entries.filter((entry) => !setFilter || entry.setName === setFilter);
  const totals = { "Pitched Boss": 0, "Brilliant Boss": 0 };
  const itemCounts = new Map<string, { setName: DropSet; itemName: string; count: number }>();
  for (const entry of entries) totals[entry.setName] += 1;
  for (const { setName, itemName } of visibleEntries) {
    const key = `${setName}:${itemName}`;
    itemCounts.set(key, { setName, itemName, count: (itemCounts.get(key)?.count ?? 0) + 1 });
  }
  const rankedItems = Array.from(itemCounts.entries())
    .sort(([, a], [, b]) => b.count - a.count || a.itemName.localeCompare(b.itemName));

  return (
    <main className="drop-workspace">
      <h1>Drop tracker</h1>
      <section aria-labelledby="drop-summary">
        <div className="drop-filters">
          <h2 id="drop-summary">Drop totals</h2>
          <label>Character
            <select value={characterFilter} onChange={(event) => setCharacterFilter(event.target.value)}>
              <option value="">All characters</option>
              {data.characters.map((character) => <option key={character.id} value={character.id}>{characterLabel(character)}</option>)}
            </select>
          </label>
        </div>
        <div className="stat-grid" aria-live="polite">
          <article><span>Total drops</span><strong>{totals["Pitched Boss"] + totals["Brilliant Boss"]}</strong></article>
          <article><span>Pitched Boss</span><strong>{totals["Pitched Boss"]}</strong></article>
          <article><span>Brilliant Boss</span><strong>{totals["Brilliant Boss"]}</strong></article>
        </div>
      </section>

      <section aria-labelledby="drop-form-title">
        <h2 id="drop-form-title">{editing ? "Edit drop" : "Log a drop"}</h2>
        {data.characters.length === 0 ? <p className="muted">Add a character from the Characters tab to start logging drops.</p> : (
          <form onSubmit={save}>
            <fieldset className="drop-form" disabled={busy}>
              <label>Character
                <select required ref={editSelect} value={draft.characterProfileId} onChange={(event) => setDraft({ ...draft, characterProfileId: event.target.value })}>
                  {data.characters.map((character) => <option key={character.id} value={character.id}>{characterLabel(character)}</option>)}
                </select>
              </label>
              <label>Boss set
                <select value={draft.setName} onChange={(event) => setDraft({ ...draft, setName: event.target.value as DropSet, itemName: "" })}>
                  {DROP_SETS.map((set) => <option key={set}>{set}</option>)}
                </select>
              </label>
              <label className="drop-item-field">Item
                <select required value={draft.itemName} onChange={(event) => setDraft({ ...draft, itemName: event.target.value })}>
                  <option value="">Select an item</option>
                  {itemOptions.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label>Weekly reset (UTC)
                <select value={draft.weeklyReset} onChange={(event) => {
                  const reset = event.target.value;
                  if (reset === "earlier") setWeeksShown((count) => count + WEEKS_PER_PAGE);
                  else setDraft({ ...draft, weeklyReset: reset });
                }}>
                  {resetOptions.map((reset, index) => (
                    <option key={reset} value={reset}>
                      {dateFormat.format(new Date(reset))}{index === 0 ? " (current)" : ""}
                    </option>
                  ))}
                  <option value="earlier">Show earlier weeks…</option>
                </select>
              </label>
              <div className="drop-actions">
                <button type="submit" className="primary-button">{editing ? "Save changes" : "Log drop"}</button>
                {editing && <button type="button" className="secondary-button" onClick={() => resetDraft(draft.characterProfileId, draft.setName)}>Cancel</button>}
              </div>
            </fieldset>
          </form>
        )}
        {status && <p className="drop-feedback" role="status">{status}</p>}
        {error && <p className="message drop-feedback" role="alert">{error}</p>}
      </section>

      <section aria-labelledby="drop-history">
        <div className="drop-filters">
          <h2 id="drop-history">Drop history</h2>
          <label>Boss set
            <select value={setFilter} onChange={(event) => setSetFilter(event.target.value)}>
              <option value="">Both sets</option>
              {DROP_SETS.map((set) => <option key={set}>{set}</option>)}
            </select>
          </label>
        </div>
        {visibleEntries.length === 0 ? <p className="muted">{data.entries.length ? "No drops match these filters." : "No drops logged yet."}</p> : (
          <>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Weekly reset (UTC)</th><th>Character</th><th>Item</th><th>Set</th><th>Actions</th></tr></thead>
                <tbody>
                  {visibleEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td><time dateTime={entry.weeklyReset}>{dateFormat.format(new Date(entry.weeklyReset))}</time></td>
                      <td>{characters.get(entry.characterProfileId)}</td>
                      <td>{entry.itemName}</td>
                      <td>{entry.setName}</td>
                      <td><div className="drop-actions">
                        <button type="button" className="text-button" disabled={busy} onClick={() => edit(entry)} aria-label={`Edit ${entry.itemName} drop`}>Edit</button>
                        <button type="button" className="text-button danger" disabled={busy} onClick={() => void remove(entry)} aria-label={`Delete ${entry.itemName} drop`}>Delete</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="drop-item-counts">
              <summary>Drops by item</summary>
              <table>
                <thead><tr><th>Item</th><th>Set</th><th>Drops</th></tr></thead>
                <tbody>
                  {rankedItems.map(([key, item]) => <tr key={key}><td>{item.itemName}</td><td>{item.setName}</td><td>{item.count}</td></tr>)}
                </tbody>
              </table>
            </details>
          </>
        )}
      </section>
    </main>
  );
}

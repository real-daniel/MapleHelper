"use client";

import Image from "next/image";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AccountBossIncome } from "@/components/account-boss-income";
import { apiFetch } from "@/lib/api";
import { BOSSES, formatMeso, type ResetPeriod } from "@/components/boss-tracker-data";
import { CHARACTER_CRYSTAL_LIMIT, characterBossIncome, countedWeeklyBosses } from "../../../shared/boss-income";
import { maxBossPartySize } from "../../../shared/boss-party-size";

type SavedEntry = {
  bossKey: string;
  bossName: string;
  difficulty: string;
  resetPeriod: ResetPeriod;
  crystalValue: number;
  partySize: number;
  tracked: boolean;
  cleared: boolean;
};
type BossState = SavedEntry;
type BossPreset = { id: number; name: string };
type CrystalEditor = { bossKey: string; draft: string | null };

const FILTERS = { all: "All", tracked: "Planned", remaining: "To clear", cleared: "Cleared" };
const PANELS = { presets: "Presets", income: "Income", actions: "Bulk actions" };
type Filter = keyof typeof FILTERS;
type Panel = keyof typeof PANELS;

const DEFAULT_ROWS: BossState[] = BOSSES.map((boss) => ({
  bossKey: boss.key,
  bossName: boss.name,
  difficulty: boss.difficulties[0].name,
  resetPeriod: boss.period,
  crystalValue: boss.difficulties[0].crystalValue,
  partySize: 1,
  tracked: false,
  cleared: false,
}));

export function BossTracker({ profileId, characterName, incomeRevision, onPlanChange }: {
  profileId: number;
  characterName: string;
  incomeRevision: number;
  onPlanChange: () => void;
}) {
  const [rows, setRows] = useState<BossState[]>(DEFAULT_ROWS);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [crystalEditor, setCrystalEditor] = useState<CrystalEditor | null>(null);
  const [entriesLoading, setEntriesLoading] = useState(true);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [presets, setPresets] = useState<BossPreset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [presetId, setPresetId] = useState("");
  const [presetError, setPresetError] = useState("");
  const [presetsLoaded, setPresetsLoaded] = useState(false);
  const [presetEditor, setPresetEditor] = useState<{ id: number; name: string; replaceSelection: boolean } | null>(null);
  const [deletePresetId, setDeletePresetId] = useState<number | null>(null);
  const persistedRows = useRef(DEFAULT_ROWS);
  const selectedPreset = presets.find((preset) => String(preset.id) === presetId);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const response = await apiFetch("/api/v1/boss-tracker/presets");
        if (!response.ok) throw new Error(await responseMessage(response, "Could not load presets."));
        const loaded = await response.json() as BossPreset[];
        if (current) setPresets(loaded);
      } catch (error) {
        if (current) setPresetError(errorMessage(error));
      } finally {
        if (current) setPresetsLoaded(true);
      }
    })();
    return () => { current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const response = await apiFetch(`/api/v1/boss-tracker?characterProfileId=${profileId}`);
        if (!response.ok) throw new Error(await responseMessage(response, "Could not load this boss plan."));
        const saved = await response.json() as SavedEntry[];
        const byKey = new Map(saved.map((entry) => [entry.bossKey, entry]));
        if (current) {
          const loaded = DEFAULT_ROWS.map((row) => ({ ...row, ...byKey.get(row.bossKey) }));
          persistedRows.current = loaded;
          setRows(loaded);
          setPlanLoaded(true);
        }
      } catch (error) {
        if (current) setMessage(errorMessage(error));
      } finally {
        if (current) setEntriesLoading(false);
      }
    })();
    return () => { current = false; };
  }, [profileId]);

  const totals = useMemo(() => characterBossIncome(rows), [rows]);
  const countedKeys = useMemo(() => new Set(countedWeeklyBosses(rows).map((row) => row.bossKey)), [rows]);

  const visibleRows = useMemo(() => rows.filter((row) => {
    if (!row.bossName.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (filter === "tracked" && !row.tracked) return false;
    if (filter === "remaining" && (!row.tracked || row.cleared)) return false;
    if (filter === "cleared" && !row.cleared) return false;
    return true;
  }), [filter, query, rows]);

  async function updateRow(key: string, change: Partial<BossState>) {
    const row = rows.find((row) => row.bossKey === key);
    const previous = persistedRows.current.find((row) => row.bossKey === key);
    if (!row || !previous) return false;
    const next = { ...row, ...change };
    next.partySize = Math.min(next.partySize, maxBossPartySize(next.bossKey, next.difficulty));
    if (!next.tracked) next.cleared = false;
    setRows((current) => current.map((row) => row.bossKey === key ? next : row));
    setSaving(key);
    setMessage("");
    try {
      const response = await apiFetch("/api/v1/boss-tracker", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterProfileId: profileId, ...next }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not save this boss."));
      persistedRows.current = persistedRows.current.map((row) => row.bossKey === key ? next : row);
      onPlanChange();
      return true;
    } catch (error) {
      setRows((current) => current.map((row) => row.bossKey === key ? previous : row));
      setMessage(errorMessage(error));
      return false;
    } finally {
      setSaving((current) => current === key ? null : current);
    }
  }

  async function saveCrystalValue(event: FormEvent<HTMLFormElement>, row: BossState, editor: CrystalEditor) {
    event.preventDefault();
    const crystalValue = editor.draft === null ? row.crystalValue : Number(editor.draft);
    if (await updateRow(row.bossKey, { crystalValue })) setCrystalEditor(null);
  }

  async function resetClears() {
    setSaving("reset");
    setMessage("");
    try {
      const response = await apiFetch("/api/v1/boss-tracker/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterProfileId: profileId }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not reset clears."));
      setRows((current) => current.map((row) => ({ ...row, cleared: false })));
      persistedRows.current = persistedRows.current.map((row) => ({ ...row, cleared: false }));
      setMessage("Clears reset. Your plan and party sizes were kept.");
      onPlanChange();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  async function savePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving("preset");
    setMessage("");
    try {
      const response = await apiFetch("/api/v1/boss-tracker/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterProfileId: profileId, name: presetName.trim(), entries: rows.filter((row) => row.tracked) }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not save preset."));
      const preset = await response.json() as BossPreset;
      setPresets((current) => [...current, preset].sort((a, b) => a.name.localeCompare(b.name)));
      setPresetId(String(preset.id));
      setPresetEditor(null);
      setDeletePresetId(null);
      setPresetName("");
      setMessage(`Saved preset “${preset.name}”. It is available to all your characters.`);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  async function editPreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!presetEditor) return;
    setSaving("preset-edit");
    setMessage("");
    try {
      const response = await apiFetch(`/api/v1/boss-tracker/presets/${presetEditor.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: presetEditor.name.trim(),
          ...(presetEditor.replaceSelection ? { entries: rows.filter((row) => row.tracked) } : {}) }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not update preset."));
      const saved = await response.json() as BossPreset;
      setPresets((current) => current.map((preset) => preset.id === saved.id ? saved : preset).sort((a, b) => a.name.localeCompare(b.name)));
      setPresetEditor(null);
      setMessage(`Updated preset “${saved.name}”.`);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  async function deletePreset() {
    if (deletePresetId === null) return;
    setSaving("preset-delete");
    setMessage("");
    try {
      const response = await apiFetch(`/api/v1/boss-tracker/presets/${deletePresetId}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not delete preset."));
      setPresets((current) => current.filter((preset) => preset.id !== deletePresetId));
      setPresetId("");
      setDeletePresetId(null);
      setMessage("Preset deleted. Your characters’ boss plans were kept.");
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  async function clearAllPlanned() {
    setSaving("clear-all");
    setMessage("");
    try {
      const response = await apiFetch("/api/v1/boss-tracker/clear-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterProfileId: profileId }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not clear planned bosses."));
      const clear = (row: BossState) => row.tracked ? { ...row, cleared: true } : row;
      persistedRows.current = persistedRows.current.map(clear);
      setRows((current) => current.map(clear));
      setMessage(`All of ${characterName}’s planned bosses marked cleared.`);
      onPlanChange();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  async function applyPreset() {
    if (!presetId) return;
    setSaving("preset");
    setMessage("");
    try {
      const response = await apiFetch(`/api/v1/boss-tracker/presets/${presetId}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterProfileId: profileId }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "Could not apply preset."));
      const saved = await response.json() as SavedEntry[];
      const byKey = new Map(saved.map((entry) => [entry.bossKey, entry]));
      const loaded = DEFAULT_ROWS.map((row) => ({ ...row, ...byKey.get(row.bossKey) }));
      persistedRows.current = loaded;
      setRows(loaded);
      setCrystalEditor(null);
      setMessage(`Applied preset to ${characterName}.`);
      onPlanChange();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  if (entriesLoading || !planLoaded) {
    return <div className="boss-calculator"><h2>Boss tracker</h2><p role={entriesLoading ? "status" : "alert"}>{entriesLoading ? `Loading ${characterName}’s boss plan…` : message}</p></div>;
  }

  return (
    <div className="boss-calculator" aria-label={`${characterName} boss tracker`}>
      <div className="boss-heading">
        <div>
          <h2>Boss tracker</h2>
          <p role="status">{totals.cleared} of {totals.planned} planned bosses cleared</p>
        </div>
        <div className="boss-panel-buttons" aria-label="Tracker options" role="group">
          {(Object.entries(PANELS) as [Panel, string][]).map(([value, label]) => (
            <button className="secondary-button" key={value} type="button" aria-expanded={panel === value}
              aria-controls={`boss-panel-${value}`} onClick={() => setPanel(panel === value ? null : value)}>{label}</button>
          ))}
        </div>
      </div>

      <div className="boss-panels">
        <div id="boss-panel-income" hidden={panel !== "income"}>
          {panel === "income" && <>
            <section aria-label="Character boss income">
              <h3>{characterName}’s boss income</h3>
              <div className="boss-summary">
                <article><span>Earned this week</span><strong>{formatMeso(totals.weeklyCleared)}</strong><small>{totals.clearedCrystals} / {CHARACTER_CRYSTAL_LIMIT} weekly crystals</small></article>
                <article><span>Weekly plan</span><strong>{formatMeso(totals.weeklyPlan)}</strong><small>{totals.plannedCrystals} / {CHARACTER_CRYSTAL_LIMIT} weekly crystals</small></article>
                <article><span>Monthly boss plan</span><strong>{formatMeso(totals.monthlyPlan)}</strong><small>{formatMeso(totals.monthlyCleared)} earned this month</small></article>
                <article><span>Monthly projection</span><strong>{formatMeso(totals.monthlyProjection)}</strong><small>4.345 weeks + monthly bosses</small></article>
              </div>
              <p className="boss-income-note muted">Weekly income counts the {CHARACTER_CRYSTAL_LIMIT} highest payouts after party splits.</p>
            </section>
            <AccountBossIncome revision={incomeRevision} />
          </>}
        </div>

        <section className="boss-presets" id="boss-panel-presets" aria-label="Boss presets" hidden={panel !== "presets"}>
          <h3>Boss presets</h3>
          <p className="muted">Presets are shared across characters. Applying one replaces this plan and keeps clears for bosses still on it.</p>
          <form className="boss-preset-form" onSubmit={savePreset}>
            <label>Preset name<input maxLength={80} value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="e.g. Weekly boss mule" required /></label>
            <button className="secondary-button" type="submit" disabled={saving !== null || !presetName.trim() || totals.planned === 0}>Save selected bosses</button>
          </form>
          <div className="boss-preset-form">
            <label>Saved preset<select value={presetId} onChange={(event) => { setPresetId(event.target.value); setPresetEditor(null); setDeletePresetId(null); }} disabled={saving !== null || !presetsLoaded || presets.length === 0}>
              <option value="">{!presetsLoaded ? "Loading presets…" : presetError ? "Presets unavailable" : presets.length === 0 ? "No presets saved yet" : "Choose a preset"}</option>
              {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
            </select></label>
            <button className="secondary-button" type="button" onClick={() => void applyPreset()} disabled={saving !== null || !presetId}>Apply to {characterName}</button>
            <button className="secondary-button" type="button" disabled={saving !== null || !selectedPreset} onClick={() => {
              if (!selectedPreset) return;
              setDeletePresetId(null);
              setPresetEditor({ ...selectedPreset, replaceSelection: false });
            }}>Edit preset</button>
            <button className="secondary-button danger" type="button" disabled={saving !== null || !selectedPreset} onClick={() => {
              if (!selectedPreset) return;
              setPresetEditor(null);
              setDeletePresetId(selectedPreset.id);
            }}>Delete preset</button>
          </div>
          {presetEditor && <form className="boss-preset-editor" onSubmit={editPreset}>
            <label>Edit preset name<input value={presetEditor.name} maxLength={80} required disabled={saving !== null} onChange={(event) => setPresetEditor({ ...presetEditor, name: event.target.value })} /></label>
            <label className="checkbox-label"><input type="checkbox" checked={presetEditor.replaceSelection} disabled={saving !== null} onChange={(event) => setPresetEditor({ ...presetEditor, replaceSelection: event.target.checked })} />Replace saved bosses with {characterName}’s current selection and settings</label>
            <p className="muted">To change the saved bosses, apply the preset to a character, adjust their plan, then edit the preset with this option checked. Changes take effect the next time the preset is applied.</p>
            <div className="boss-preset-actions">
              <button className="secondary-button" type="submit" disabled={saving !== null || !presetEditor.name.trim() || (presetEditor.replaceSelection && totals.planned === 0)}>{saving === "preset-edit" ? "Saving…" : "Save changes"}</button>
              <button className="text-button" type="button" disabled={saving !== null} onClick={() => setPresetEditor(null)}>Cancel</button>
            </div>
          </form>}
          {deletePresetId !== null && <div className="boss-preset-editor" role="group" aria-label="Confirm preset deletion">
            <p>Delete “{selectedPreset?.name}”? Existing character boss plans will be kept.</p>
            <div className="boss-preset-actions">
              <button className="secondary-button danger" type="button" disabled={saving !== null} onClick={() => void deletePreset()}>{saving === "preset-delete" ? "Deleting…" : "Confirm delete"}</button>
              <button className="text-button" type="button" disabled={saving !== null} onClick={() => setDeletePresetId(null)}>Cancel</button>
            </div>
          </div>}
          {presetError && <p role="alert">{presetError}</p>}
        </section>

        <section id="boss-panel-actions" className="boss-bulk-actions" aria-label="Bulk actions" hidden={panel !== "actions"}>
          <button className="secondary-button" type="button" onClick={() => void clearAllPlanned()} disabled={saving !== null || totals.planned === 0 || totals.cleared === totals.planned}>{saving === "clear-all" ? "Marking clears…" : "Mark all planned as cleared"}</button>
          <button className="secondary-button" type="button" onClick={resetClears} disabled={saving !== null || totals.cleared === 0}>{saving === "reset" ? "Resetting…" : "Reset clears"}</button>
        </section>
      </div>

      <div className="boss-toolbar">
        <div className="segmented" role="group" aria-label="Filter bosses">
          {(Object.entries(FILTERS) as [Filter, string][]).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <input aria-label="Search bosses" type="search" placeholder="Search bosses" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {message && <p className="message" role="status">{message}</p>}

      {visibleRows.length ? (
        <ul className="boss-list" role="list" aria-label="Boss checklist" aria-busy={saving !== null}>
          {visibleRows.map((row) => {
            const editor = row.tracked && crystalEditor?.bossKey === row.bossKey ? crystalEditor : null;
            const outsideLimit = row.tracked && row.resetPeriod === "WEEKLY" && !countedKeys.has(row.bossKey);
            const boss = BOSSES.find((item) => item.key === row.bossKey)!;
            const partyLimit = maxBossPartySize(row.bossKey, row.difficulty);
            return (
              <li key={row.bossKey} className={row.cleared ? "boss-card is-cleared" : "boss-card"}>
                <div className="boss-card-row">
                  <Image className="boss-portrait" src={`/bosses/${row.bossKey}.png`} alt="" width={48} height={57} />
                  <div className="boss-card-content">
                    <div className="boss-card-heading">
                      <div className="boss-card-name">
                        <strong>{row.bossName}</strong>
                        {row.resetPeriod === "MONTHLY" && <small>Monthly</small>}
                      </div>
                      <div className="boss-card-actions">
                        <label><input aria-label={`Plan ${row.bossName}`} type="checkbox" checked={row.tracked} disabled={saving !== null} onChange={(event) => {
                          if (editor) setCrystalEditor(null);
                          void updateRow(row.bossKey, { tracked: event.target.checked });
                        }} />Plan</label>
                        {row.tracked && <label><input aria-label={`Mark ${row.bossName} cleared`} type="checkbox" checked={row.cleared} disabled={saving !== null} onChange={(event) => void updateRow(row.bossKey, { cleared: event.target.checked })} />Cleared</label>}
                      </div>
                    </div>
                    <div className="boss-card-selects">
                      <select aria-label={`${row.bossName} difficulty`} value={row.difficulty} disabled={saving !== null} onChange={(event) => {
                        const difficulty = boss.difficulties.find(({ name }) => name === event.target.value);
                        if (difficulty) void updateRow(row.bossKey, { difficulty: difficulty.name, crystalValue: difficulty.crystalValue });
                      }}>
                        {!boss.difficulties.some(({ name }) => name === row.difficulty) && <option>{row.difficulty}</option>}
                        {boss.difficulties.map(({ name }) => <option key={name}>{name}</option>)}
                      </select>
                      <select aria-label={`${row.bossName} party size`} value={row.partySize} disabled={saving !== null} onChange={(event) => void updateRow(row.bossKey, { partySize: Number(event.target.value) })}>
                        {Array.from({ length: partyLimit }, (_, index) => index + 1).map((size) => <option key={size} value={size}>{size === 1 ? "Solo" : `Party of ${size}`}</option>)}
                      </select>
                      {row.tracked && <button className="text-button" type="button" aria-label={`Edit ${row.bossName} crystal value`} aria-expanded={Boolean(editor)} disabled={saving !== null} onClick={() => setCrystalEditor(editor ? null : { bossKey: row.bossKey, draft: null })}>Crystal</button>}
                    </div>
                    {panel === "income" && outsideLimit && <small className="boss-limit-note">Outside weekly income limit</small>}
                  </div>
                </div>
                {editor && (
                  <form className="boss-card-editor" aria-label={`${row.bossName} crystal value`} onSubmit={(event) => void saveCrystalValue(event, row, editor)}>
                    <label>Crystal value (mesos)<input type="number" min={0} max={100_000_000_000} required value={editor.draft ?? String(row.crystalValue)} disabled={saving !== null} onChange={(event) => setCrystalEditor({ ...editor, draft: event.target.value })} /></label>
                    <div className="boss-card-editor-actions">
                      <button className="secondary-button" type="submit" disabled={saving !== null}>Save</button>
                      <button className="text-button" type="button" disabled={saving !== null} onClick={() => setCrystalEditor(null)}>Cancel</button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : <p className="empty-state">{query.trim() ? "No bosses match your search." : filter === "remaining" ? "No planned bosses left to clear." : filter === "tracked" ? "No bosses planned. Select All to add bosses." : "No bosses cleared yet."}</p>}
    </div>
  );
}

async function responseMessage(response: Response, fallback: string) {
  try { return ((await response.json()) as { message?: string }).message ?? fallback; } catch { return fallback; }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

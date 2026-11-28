export const DROP_SETS = ["Pitched Boss", "Brilliant Boss"] as const;
const WEEK_IN_MS = 7 * 24 * 60 * 60 * 1000;
const THURSDAY = 4;

export function bossWeeklyReset(now: Date, weeksAgo = 0) {
  const reset = new Date(now);
  const daysSinceReset = (reset.getUTCDay() - THURSDAY + 7) % 7;
  reset.setUTCDate(reset.getUTCDate() - daysSinceReset);
  return new Date(reset.valueOf() - weeksAgo * WEEK_IN_MS).toISOString().slice(0, 10);
}

export type DropSet = (typeof DROP_SETS)[number];
export type DropItem = { setName: DropSet; itemName: string };
export type DropCharacter = { id: number; name: string; world: string };
export type DropEntry = DropItem & {
  id: number;
  characterProfileId: number;
  weeklyReset: string;
};

export type DropTrackerData = {
  characters: DropCharacter[];
  items: DropItem[];
  entries: DropEntry[];
};

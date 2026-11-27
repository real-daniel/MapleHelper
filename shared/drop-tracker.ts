export const DROP_SETS = ["Pitched Boss", "Brilliant Boss"] as const;
export const MAX_DROP_QUANTITY = 999;

export type DropSet = (typeof DROP_SETS)[number];
export type DropItem = { setName: DropSet; itemName: string };
export type DropCharacter = { id: number; name: string; world: string };
export type DropEntry = DropItem & {
  id: number;
  characterProfileId: number;
  droppedOn: string;
  quantity: number;
};

export type DropTrackerData = {
  characters: DropCharacter[];
  items: DropItem[];
  entries: DropEntry[];
};

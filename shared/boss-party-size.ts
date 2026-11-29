const THREE_PLAYER_BOSSES = new Set(["first-adversary", "malefic-star", "limbo", "baldrix", "jupiter"]);

export function maxBossPartySize(bossKey: string, difficulty: string) {
  if (bossKey === "lotus" && difficulty.toLowerCase() === "extreme") return 2;
  return THREE_PLAYER_BOSSES.has(bossKey) ? 3 : 6;
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { importCharacter } from "../src/nexon";

afterEach(() => vi.unstubAllGlobals());

describe("legacy Nexon character import parity", () => {
  it("imports a North American character from the weekly rankings endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ranks: [{
      characterName: "Unbob", gap: 123456, rank: 42, worldID: 45,
      characterImgURL: "https://msavatar1.nexon.net/Character/Unbob.png", jobName: "Adele",
    }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await importCharacter("https://www.nexon.com", "Unbob", "NORTH_AMERICA");
    expect(fetchMock).toHaveBeenCalledWith(
      new URL("https://www.nexon.com/api/maplestory/ranking/v1/no-auth/na/overall?id=weekly&reboot_index=0&page_index=1&character_name=Unbob"),
      expect.anything(),
    );
    expect(result).toMatchObject({ name: "Unbob", world: "Kronos", job: "Adele", weeklyRank: 42, weeklyExperience: 123456 });
    expect(result.imageUrl).toBe("https://msavatar1.nexon.net/Character/Unbob.png");
  });

  it("rejects avatar URLs outside Nexon's trusted HTTPS host", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ranks: [{
      characterName: "Unbob", gap: 1, rank: 1, worldID: 70,
      characterImgURL: "https://example.com/tracker.png", jobName: "Adele", isSearchTarget: true,
    }] }), { status: 200, headers: { "Content-Type": "application/json" } })));
    expect((await importCharacter("https://www.nexon.com", "Unbob", "NORTH_AMERICA")).imageUrl).toBeNull();
  });

  it("reports missing characters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ranks: [] }), {
      status: 200, headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(importCharacter("https://www.nexon.com", "Missing", "EUROPE"))
      .rejects.toMatchObject({ status: 404, message: "Character Missing was not found." });
    expect(fetchMock).toHaveBeenCalledWith(
      new URL("https://www.nexon.com/api/maplestory/ranking/v1/no-auth/eu/overall?id=weekly&reboot_index=0&page_index=1&character_name=Missing"),
      expect.anything(),
    );
  });
});

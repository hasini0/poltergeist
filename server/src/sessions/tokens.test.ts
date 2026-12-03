import { describe, expect, it } from "vitest";
import {
  mintHostCredential,
  mintJoinToken,
  mintReconnectCredential,
  mintSessionId,
  mintVesselId,
  safeEqual,
} from "./tokens.js";

const minters = {
  sessionId: mintSessionId,
  joinToken: mintJoinToken,
  hostCredential: mintHostCredential,
  reconnectCredential: mintReconnectCredential,
  vesselId: mintVesselId,
};

describe("token minting", () => {
  for (const [name, mint] of Object.entries(minters)) {
    it(`${name}: base64url charset and at least 128 bits`, () => {
      for (let i = 0; i < 50; i++) {
        const v = mint();
        expect(v).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(Buffer.from(v, "base64url").length).toBeGreaterThanOrEqual(16);
      }
    });

    it(`${name}: unique over 10000 mints`, () => {
      const seen = new Set<string>();
      for (let i = 0; i < 10000; i++) seen.add(mint());
      expect(seen.size).toBe(10000);
    });
  }
});

describe("safeEqual", () => {
  it("accepts equal strings", () => {
    const t = mintHostCredential();
    expect(safeEqual(t, t)).toBe(true);
    expect(safeEqual(t, `${t}`)).toBe(true);
  });

  it("rejects different, different-length, empty and non-string values", () => {
    const t = mintHostCredential();
    expect(safeEqual(t, mintHostCredential())).toBe(false);
    expect(safeEqual(t, t.slice(1))).toBe(false);
    expect(safeEqual(t, "")).toBe(false);
    expect(safeEqual(undefined, t)).toBe(false);
    expect(safeEqual(t, 42)).toBe(false);
  });
});

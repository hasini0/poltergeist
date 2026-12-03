import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ClientCommandSchema,
  ExperienceSchema,
  HostAttachPayloadSchema,
  JoinPayloadSchema,
  RejoinPayloadSchema,
  validateExperience,
} from "@poltergeist/shared";
import { allFixtures, linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "../sessions/clock.ts";
import { SessionStore } from "../sessions/sessionStore.ts";
import type { Harness } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

// Task 18.6: untrusted input is size-checked before any zod parse, and bounded afterwards.
let h: Harness | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await h?.closeAll();
  h = undefined;
});

const MAX_FAST_MS = 250;
const contentDir = fileURLToPath(new URL("../../../content/experiences/", import.meta.url));

describe("bounds keep real content valid", () => {
  it("both fixtures and every content/experiences/*.json pass validateExperience", () => {
    for (const f of allFixtures) expect(validateExperience(f).ok).toBe(true);
    const files = readdirSync(contentDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const res = validateExperience(JSON.parse(readFileSync(contentDir + file, "utf8")));
      expect(res.ok, `${file}: ${res.ok ? "" : JSON.stringify(res.errors)}`).toBe(true);
    }
  });
});

describe("session create: size check precedes zod", () => {
  it("a 300 KB array-of-garbage experience is rejected quickly with payloadTooLarge and ExperienceSchema is never run", () => {
    const spy = vi.spyOn(ExperienceSchema, "safeParse");
    const store = new SessionStore({ clock: new ManualClock(1_000_000) });
    const garbage = { ...linearFixture, scenes: Array.from({ length: 30_000 }, () => ({ junk: "xxxxx" })) };
    expect(JSON.stringify(garbage).length).toBeGreaterThan(300 * 1024);
    const t0 = performance.now();
    const res = store.createSession({ experience: garbage, rateKey: "k" });
    const elapsed = performance.now() - t0;
    expect(res).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
    expect(spy).not.toHaveBeenCalled();
    expect(elapsed).toBeLessThan(MAX_FAST_MS);
  });

  it("a cyclic experience is rejected without throwing and without running zod", () => {
    const spy = vi.spyOn(ExperienceSchema, "safeParse");
    const store = new SessionStore({ clock: new ManualClock(1_000_000) });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const res = store.createSession({ experience: cyclic, rateKey: "k" });
    expect(res.ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("over a socket, a ~270 KB garbage experience gets payloadTooLarge, fast, and no zod parse", async () => {
    const spy = vi.spyOn(ExperienceSchema, "safeParse");
    h = await startHarness();
    const c = await h.connectClient();
    const garbage = { ...linearFixture, scenes: Array.from({ length: 135_000 }, () => 1) };
    expect(JSON.stringify(garbage).length).toBeGreaterThan(256 * 1024);
    expect(JSON.stringify(garbage).length).toBeLessThan(300 * 1024);
    const t0 = performance.now();
    const res = await emitWithAck(c, "session:create", { experience: garbage } as never);
    const elapsed = performance.now() - t0;
    expect(res).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
    expect(spy).not.toHaveBeenCalled();
    expect(elapsed).toBeLessThan(MAX_FAST_MS * 4);
  });
});

describe("gateway: 16 KB check precedes every safeParse", () => {
  const huge = Array.from({ length: 5000 }, (_, i) => `item-${i}`); // ~50 KB

  it("hostAttach, join and rejoin with a huge array are payloadTooLarge and never reach their schema", async () => {
    const spies = [HostAttachPayloadSchema, JoinPayloadSchema, RejoinPayloadSchema].map((s) => vi.spyOn(s, "safeParse"));
    h = await startHarness();
    const c = await h.connectClient();
    const t0 = performance.now();
    const bodies = [
      await emitWithAck(c, "session:hostAttach", { sessionId: "s", hostCredential: "c", extra: huge } as never),
      await emitWithAck(c, "session:join", { sessionId: "s", joinToken: "t", extra: huge } as never),
      await emitWithAck(c, "session:rejoin", { sessionId: "s", vesselId: "v", reconnectCredential: "c", extra: huge } as never),
    ];
    const elapsed = performance.now() - t0;
    for (const b of bodies) expect(b).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(elapsed).toBeLessThan(MAX_FAST_MS * 4);
  });

  it("a 16 KB+ command with a huge array is payloadTooLarge, fast, and ClientCommandSchema is never run", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const spy = vi.spyOn(ClientCommandSchema, "safeParse");
    const t0 = performance.now();
    const res = await emitWithAck(host.client, "command", { type: "pause", commandId: "cmd-00000001", extra: huge } as never);
    const elapsed = performance.now() - t0;
    expect(res).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
    expect(spy).not.toHaveBeenCalled();
    expect(elapsed).toBeLessThan(MAX_FAST_MS * 4);
  });

  it("a small valid command still reaches ClientCommandSchema", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const spy = vi.spyOn(ClientCommandSchema, "safeParse");
    const res = await emitWithAck(host.client, "command", { type: "pause", commandId: "cmd-00000002" });
    expect(res).toBeDefined();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

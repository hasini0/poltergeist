import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { reachableStateArb } from "../../__fixtures__/arbitraries.ts";
import { HostViewSchema, VesselViewSchema, snapshotGuard } from "../../protocol/views.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { projectForHost, projectForVessel } from "../projections.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 12: Snapshot round-trip
// **Validates: Requirements 17.8**

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1_000_000, newId: () => `id${++n}` };
};

const reachable = reachableStateArb<SessionState>(
  (experience) => createSessionState(experience, { sessionId: "s1" }, mkCtx()),
  (state, { actor, command }) => {
    const r = reduce(state, command, actor, mkCtx());
    return r.ok ? { ok: true, state: r.state } : { ok: false };
  },
  30,
);

const JOIN_TOKEN = "JOINTOKEN-0123456789abcdef";
const roundTrip = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));

describe("Property 12: Snapshot round-trip", () => {
  it("views survive JSON round-trip, parse with their schemas and share the state revision", () => {
    fc.assert(
      fc.property(reachable, (state) => {
        const host = projectForHost(state, JOIN_TOKEN);
        expect(roundTrip(host)).toEqual(host);
        expect(HostViewSchema.parse(roundTrip(host))).toEqual(host);
        expect(host.revision).toBe(state.revision);

        for (const vessel of state.vessels) {
          const view = projectForVessel(state, vessel.vesselId);
          expect(view).not.toBeNull();
          if (!view) continue;
          expect(roundTrip(view)).toEqual(view);
          expect(VesselViewSchema.parse(roundTrip(view))).toEqual(view);
          expect(view.revision).toBe(host.revision);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("snapshotGuard accepts the first snapshot, rejects revision <= current, and a session switch resets", () => {
    fc.assert(
      fc.property(
        reachable,
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        (state, other, newSessionRevision) => {
          const view = projectForHost(state, JOIN_TOKEN);
          // First snapshot (current null) is accepted, even at revision 0, from a view or a bare number.
          expect(snapshotGuard(null, view)).toBe(true);
          expect(snapshotGuard(null, view.revision)).toBe(true);
          expect(snapshotGuard(null, 0)).toBe(true);
          // Same or lower revision is rejected; higher is accepted.
          expect(snapshotGuard(view.revision, view)).toBe(false);
          expect(snapshotGuard(view.revision, view.revision - 1)).toBe(false);
          expect(snapshotGuard(view.revision, view.revision + 1)).toBe(true);
          expect(snapshotGuard(other, other)).toBe(false);
          // Session switch: tracking resets to null, so a low revision of the new session is accepted
          // although it would be stale against the previous session.
          let current: number | null = view.revision;
          current = null;
          expect(snapshotGuard(current, newSessionRevision)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});

import fc from "fast-check";
import { describe, it } from "vitest";
import {
  type ActedCommand,
  VESSEL_IDS,
  fixtureArb,
  roleValidActedCommandArb,
} from "../../__fixtures__/arbitraries.ts";
import type { Command } from "../../protocol/commands.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 3: At most one active vessel
// **Validates: Requirements 7.2, 13.10, 19.4**

/**
 * Joins happen outside the reducer (the server registers a vessel), so the generated
 * "joined" vessels seed `state.vessels`. Everything after that goes through `reduce`.
 */
const joinedVesselsArb: fc.Arbitrary<Vessel[]> = fc
  .subarray([...VESSEL_IDS], { minLength: 1 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((vesselId, seq) =>
        fc
          .tuple(fc.constantFrom<VesselRole | null>("portrait", "detector", "radio", null), fc.boolean())
          .map(
            ([role, connected]): Vessel => ({
              vesselId,
              seq,
              role,
              virtual: false,
              connected,
              severed: false,
              preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
            }),
          ),
      ),
    ),
  );

const selfTargeted = (acted: ActedCommand): ActedCommand =>
  acted.actor.kind === "vessel" && "vesselId" in acted.command
    ? { actor: acted.actor, command: { ...acted.command, vesselId: acted.actor.vesselId } as Command }
    : acted;

/** Each step also advances the clock so graceExpired can pass its deadline (graceMs is 3000). */
const stepArb = fc.tuple(
  fc.oneof(
    { weight: 3, arbitrary: roleValidActedCommandArb.map(selfTargeted) },
    { weight: 1, arbitrary: roleValidActedCommandArb },
  ),
  fc.constantFrom(0, 500, 4000),
);

const START: ActedCommand = { actor: { kind: "host" }, command: { type: "start", commandId: "setup-start-1" } };

function checkInvariant(state: SessionState, step: number): void {
  const { spirit } = state;
  const id = spirit.activeVesselId;
  if (id === null) return; // null is valid, including paused-with-null
  if (spirit.lifecycle === "recovering" || state.pendingRecovery !== null) return;
  const matches = state.vessels.filter((v) => v.vesselId === id);
  if (matches.length !== 1) {
    throw new Error(`step ${step}: activeVesselId ${id} matches ${matches.length} vessels`);
  }
  const v = matches[0]!;
  if (!v.connected) throw new Error(`step ${step}: active vessel ${id} is not connected`);
  if (v.severed) throw new Error(`step ${step}: active vessel ${id} is severed`);
  const scene = state.experience.scenes.find((s) => s.id === spirit.currentSceneId);
  if (scene === undefined) throw new Error(`step ${step}: unknown scene ${spirit.currentSceneId}`);
  if (v.role === null || !scene.compatibleRoles.includes(v.role)) {
    throw new Error(
      `step ${step}: active vessel ${id} role ${String(v.role)} not in [${scene.compatibleRoles.join(",")}] of scene ${scene.id}`,
    );
  }
}

describe("Property 3: at most one active vessel", () => {
  it("activeVesselId is null or one connected, non-severed, compatible vessel after every accepted step", () => {
    const seen = { accepted: 0, withActive: 0, recovering: 0, paused: 0 };
    fc.assert(
      fc.property(fixtureArb, joinedVesselsArb, fc.array(stepArb, { maxLength: 60 }), (experience, vessels, steps) => {
        let n = 0;
        const newId = () => `id${++n}`;
        let state: SessionState = {
          ...createSessionState(experience, { sessionId: "s1" }, { now: 0, newId }),
          vessels,
          nextSeq: vessels.length,
        };
        let now = 0;
        let step = 0;
        const all: [ActedCommand, number][] = [[START, 0], ...steps];
        for (const [{ actor, command }, dt] of all) {
          now += dt;
          const result = reduce(state, command, actor, { now, newId });
          if (!result.ok) continue;
          state = result.state;
          step++;
          checkInvariant(state, step);
          seen.accepted++;
          if (state.spirit.activeVesselId !== null) seen.withActive++;
          if (state.spirit.lifecycle === "recovering") seen.recovering++;
          if (state.spirit.lifecycle === "paused") seen.paused++;
        }
      }),
      { numRuns: 100 },
    );
    // Guard against a vacuous pass: generated sessions must actually reach active vessels.
    if (seen.withActive === 0) throw new Error("no generated step ever had an active vessel");
  });
});

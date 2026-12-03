import fc from "fast-check";
import type { Actor, ClientCommand, Command, SystemCommand } from "../protocol/commands.ts";
import { roleTable } from "../protocol/commands.ts";
import type { Experience } from "../schema/experience.ts";
import { allFixtures } from "./experiences.ts";

// Shared fast-check arbitraries for engine and server tests. Test-only helper.
// Nothing here imports the reducer: stateful arbitraries take the step function as an argument.

/** Small fixed pool so generated commands often target vessels that exist. */
export const VESSEL_IDS = ["v-a", "v-b", "v-c"] as const;

const ID_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-".split("");

/** Valid CommandId: 8 to 64 chars from [A-Za-z0-9_-]. */
export const commandIdArb: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...ID_CHARS), { minLength: 8, maxLength: 24 })
  .map((cs) => cs.join(""));

export const vesselIdArb: fc.Arbitrary<string> = fc.constantFrom(...VESSEL_IDS);
const roleArb = fc.constantFrom("portrait", "detector", "radio" as const);
const intensityArb = fc.constantFrom("friendly", "haunted" as const);

const nicknameArb = fc
  .array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz ".split("")), { minLength: 1, maxLength: 12 })
  .map((cs) => cs.join("").trim())
  .filter((s) => s.length > 0);

const preferencesPartialArb = fc.record(
  {
    intensityOverride: fc.constantFrom("friendly", "haunted", "default" as const),
    reducedMotion: fc.boolean(),
    captions: fc.boolean(),
    sound: fc.boolean(),
  },
  { requiredKeys: [] },
);

/** Every ClientCommand shape, with ids drawn from the vessel pool. Not filtered by actor. */
export const clientCommandArb: fc.Arbitrary<ClientCommand> = fc.oneof(
  fc.record({ type: fc.constant("setNickname" as const), commandId: commandIdArb, nickname: nicknameArb }),
  fc.record({ type: fc.constant("start" as const), commandId: commandIdArb }),
  fc.record({ type: fc.constant("pause" as const), commandId: commandIdArb }),
  fc.record({ type: fc.constant("resume" as const), commandId: commandIdArb }),
  fc.record({ type: fc.constant("reset" as const), commandId: commandIdArb }),
  fc.record({
    type: fc.constant("interact" as const),
    commandId: commandIdArb,
    kind: fc.constantFrom("greet", "listen", "knock", "call", "noise"),
  }),
  fc.record({
    type: fc.constant("submitPuzzle" as const),
    commandId: commandIdArb,
    puzzleId: fc.constantFrom("puzzle-riddle", "puzzle-cipher", "puzzle-chant", "puzzle-unknown"),
    answer: fc.constantFrom("piano", "1893", "Marrow", "wrong"),
  }),
  fc.record({ type: fc.constant("migrate" as const), commandId: commandIdArb, targetVesselId: vesselIdArb }),
  fc.record({
    type: fc.constant("assignRole" as const),
    commandId: commandIdArb,
    vesselId: vesselIdArb,
    role: roleArb,
  }),
  fc.record({ type: fc.constant("setIntensity" as const), commandId: commandIdArb, intensity: intensityArb }),
  fc.record({
    type: fc.constant("setPreferences" as const),
    commandId: commandIdArb,
    preferences: preferencesPartialArb,
  }),
  fc.record({ type: fc.constant("severVessel" as const), commandId: commandIdArb, vesselId: vesselIdArb }),
  fc.record({ type: fc.constant("restoreVessel" as const), commandId: commandIdArb, vesselId: vesselIdArb }),
);

export const systemCommandArb: fc.Arbitrary<SystemCommand> = fc.oneof(
  fc.record({ type: fc.constant("vesselConnected" as const), commandId: commandIdArb, vesselId: vesselIdArb }),
  fc.record({
    type: fc.constant("vesselDisconnected" as const),
    commandId: commandIdArb,
    vesselId: vesselIdArb,
    cause: fc.constantFrom("deliberate", "network" as const),
  }),
  fc.record({ type: fc.constant("graceExpired" as const), commandId: commandIdArb, vesselId: vesselIdArb }),
);

export interface ActedCommand {
  readonly actor: Actor;
  readonly command: Command;
}

/**
 * A command paired with an actor that roleTable allows for it. Vessel actors act on
 * themselves: self-targeting fields are not forced here, so reducers still see
 * some "acting for another vessel" rejections, which is intended coverage.
 */
export const roleValidActedCommandArb: fc.Arbitrary<ActedCommand> = fc
  .oneof(clientCommandArb, systemCommandArb)
  .chain((command) => {
    const allowed = roleTable[command.type];
    const actors: fc.Arbitrary<Actor>[] = [];
    if (allowed.host) actors.push(fc.constant<Actor>({ kind: "host" }));
    if (allowed.vessel) actors.push(vesselIdArb.map((vesselId): Actor => ({ kind: "vessel", vesselId })));
    if (allowed.system) actors.push(fc.constant<Actor>({ kind: "system" }));
    return fc.oneof(...actors).map((actor) => ({ actor, command }));
  });

/** Role-valid command sequences. */
export const roleValidSequenceArb = (maxLength = 30): fc.Arbitrary<ActedCommand[]> =>
  fc.array(roleValidActedCommandArb, { maxLength });

/** Picks one of the built-in test fixtures. */
export const fixtureArb: fc.Arbitrary<Experience> = fc.constantFrom(...allFixtures);

/** Minimal reducer shape so this helper does not depend on engine/reduce.ts. */
export type StepResult<S> = { readonly ok: true; readonly state: S } | { readonly ok: false };
export type StepFn<S> = (state: S, acted: ActedCommand) => StepResult<S>;

/**
 * Folds a command list over an initial state, keeping only accepted results, so the
 * returned state is always reachable through valid commands.
 */
export function foldValidCommands<S>(initial: S, step: StepFn<S>, commands: readonly ActedCommand[]): S {
  let state = initial;
  for (const acted of commands) {
    const result = step(state, acted);
    if (result.ok) state = result.state;
  }
  return state;
}

/**
 * Session states reached by folding generated role-valid commands from a fixture's
 * initial state. Pass the real `createSessionState` (as `makeInitial`) and `reduce`
 * (wrapped as `step`) once they exist.
 */
export const reachableStateArb = <S>(
  makeInitial: (experience: Experience) => S,
  step: StepFn<S>,
  maxLength = 30,
): fc.Arbitrary<S> =>
  fc
    .tuple(fixtureArb, roleValidSequenceArb(maxLength))
    .map(([experience, commands]) => foldValidCommands(makeInitial(experience), step, commands));

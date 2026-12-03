import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ClientCommandSchema, SystemCommandSchema, roleTable } from "../protocol/commands.ts";
import { ExperienceSchema } from "../schema/experience.ts";
import { clientCommandArb, foldValidCommands, roleValidActedCommandArb, systemCommandArb } from "./arbitraries.ts";
import { branchingFixture, linearFixture } from "./experiences.ts";

describe("test fixtures", () => {
  it.each([
    ["linearFixture", linearFixture],
    ["branchingFixture", branchingFixture],
  ])("%s parses with ExperienceSchema", (_name, fixture) => {
    const result = ExperienceSchema.safeParse(fixture);
    expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true);
  });

  it("fixtures have distinct shapes", () => {
    expect(linearFixture.scenes).toHaveLength(2);
    expect(linearFixture.puzzles).toHaveLength(1);
    expect(branchingFixture.scenes).toHaveLength(3);
    expect(branchingFixture.puzzles).toHaveLength(2);
    expect(branchingFixture.folklore.length).toBeGreaterThan(0);
  });

  it("generated commands satisfy their schemas and role table", () => {
    fc.assert(
      fc.property(clientCommandArb, (c) => ClientCommandSchema.safeParse(c).success),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(systemCommandArb, (c) => SystemCommandSchema.safeParse(c).success),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(roleValidActedCommandArb, ({ actor, command }) => roleTable[command.type][actor.kind]),
      { numRuns: 100 },
    );
  });

  it("foldValidCommands keeps only accepted results", () => {
    const step = (s: number, a: { command: { type: string } }) =>
      a.command.type === "start" ? { ok: true as const, state: s + 1 } : { ok: false as const };
    const cmds = [
      { actor: { kind: "host" as const }, command: { type: "start" as const, commandId: "cmd-00001" } },
      { actor: { kind: "host" as const }, command: { type: "pause" as const, commandId: "cmd-00002" } },
    ];
    expect(foldValidCommands(0, step, cmds)).toBe(1);
  });
});

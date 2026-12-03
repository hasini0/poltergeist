import { describe, expect, it } from "vitest";
import { ClientCommandSchema } from "../protocol/commands.ts";
import { HostAttachPayloadSchema, JoinPayloadSchema, RejoinPayloadSchema } from "../protocol/socket.ts";
import { allFixtures } from "../__fixtures__/experiences.ts";
import { ExperienceSchema } from "./experience.ts";

// Task 18.6: explicit upper bounds on untrusted-input collections and strings.
describe("input bounds", () => {
  it("both built-in fixtures still satisfy ExperienceSchema", () => {
    for (const f of allFixtures) expect(ExperienceSchema.safeParse(f).success).toBe(true);
  });

  it("rejects over-long collections and strings in an experience", () => {
    const base = allFixtures[0]!;
    const many = <T>(item: T, n: number): T[] => Array.from({ length: n }, () => item);
    const cases: Record<string, unknown> = {
      scenes: { ...base, scenes: many(base.scenes[0], 65) },
      nodes: { ...base, nodes: many(base.nodes[0], 257) },
      dialogueVariants: { ...base, dialogues: [{ ...base.dialogues[0], variants: many(base.dialogues[0]!.variants[0], 65) }] },
      title: { ...base, title: "x".repeat(81) },
      spiritName: { ...base, spiritName: "x".repeat(201) },
      clueBody: { ...base, clues: [{ ...base.clues[0], body: "x".repeat(4001) }] },
    };
    for (const [name, input] of Object.entries(cases)) {
      expect(ExperienceSchema.safeParse(input).success, name).toBe(false);
    }
  });

  it("rejects over-long command and payload fields", () => {
    const id = "cmd-00000001";
    expect(ClientCommandSchema.safeParse({ type: "submitPuzzle", commandId: id, puzzleId: "p", answer: "a".repeat(201) }).success).toBe(false);
    expect(ClientCommandSchema.safeParse({ type: "submitPuzzle", commandId: id, puzzleId: "p", answer: "a".repeat(200) }).success).toBe(true);
    expect(ClientCommandSchema.safeParse({ type: "interact", commandId: id, kind: "k".repeat(65) }).success).toBe(false);
    expect(ClientCommandSchema.safeParse({ type: "setNickname", commandId: id, nickname: " ".repeat(300) + "ok" }).success).toBe(false);
    expect(HostAttachPayloadSchema.safeParse({ sessionId: "s", hostCredential: "c".repeat(257) }).success).toBe(false);
    expect(JoinPayloadSchema.safeParse({ sessionId: "s", joinToken: "c".repeat(257) }).success).toBe(false);
    expect(RejoinPayloadSchema.safeParse({ sessionId: "s", vesselId: "v", reconnectCredential: "c".repeat(257) }).success).toBe(false);
  });
});

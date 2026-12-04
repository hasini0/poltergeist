import { describe, expect, it } from "vitest";
import type { HostView } from "@poltergeist/shared";
import story from "../../../content/experiences/hollow-lantern.json";
import { objectiveOf } from "./objective.ts";

const base = {
  phase: "running",
  spirit: { lifecycle: "active", currentNodeId: "n-awaken" },
  activePuzzles: [],
} as unknown as HostView;
const view = (patch: Record<string, unknown>) => ({ ...base, ...patch, spirit: { ...base.spirit, ...(patch.spirit as object) } }) as HostView;
const exp = story as never;

describe("demo objective", () => {
  it("tells the judge to knock on the portrait at the start", () => {
    expect(objectiveOf(exp, base)).toEqual({ role: "portrait", text: expect.stringMatching(/Knock on the laptop/) });
  });

  it("points at the device holding an open puzzle, without giving the answer", () => {
    const o = objectiveOf(exp, view({ activePuzzles: [{ id: "p-lantern", prompt: "Answer the lantern's riddle", role: "detector", interaction: "text", status: "available" }] }));
    expect(o.role).toBe("detector");
    expect(o.text).toMatch(/phone/);
    expect(o.text.toLowerCase()).not.toMatch(/pumpkin|jack/);
  });

  it("explains the three-knock ritual", () => {
    expect(objectiveOf(exp, view({ spirit: { currentNodeId: "n-ritual" } })).text).toMatch(/three times/);
  });

  it("says to wait while the spirit searches, and highlights nothing", () => {
    expect(objectiveOf(exp, view({ spirit: { lifecycle: "recovering" } }))).toEqual({ role: null, text: expect.stringMatching(/searching/) });
  });
});

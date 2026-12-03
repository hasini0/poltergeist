import type { DomainEvent } from "@poltergeist/shared";
import { describe, expect, it } from "vitest";
import { collapseEvent } from "./project.ts";

const said: DomainEvent = {
  type: "said",
  eventId: "s:1:0",
  revision: 1,
  index: 0,
  dialogueId: "d1",
  lines: { friendly: "hello", haunted: "BEGONE" },
  essential: false,
};

describe("collapseEvent", () => {
  it("sets both lines to the recipient's intensity", () => {
    const f = collapseEvent(said, "friendly");
    const h = collapseEvent(said, "haunted");
    expect(f.type === "said" && f.lines).toEqual({ friendly: "hello", haunted: "hello" });
    expect(h.type === "said" && h.lines).toEqual({ friendly: "BEGONE", haunted: "BEGONE" });
  });

  it("does not mutate the input and passes other events through", () => {
    collapseEvent(said, "friendly");
    expect(said.type === "said" && said.lines.haunted).toBe("BEGONE");
    const other: DomainEvent = { type: "sessionResumed", eventId: "s:2:0", revision: 2, index: 0 };
    expect(collapseEvent(other, "haunted")).toBe(other);
  });
});

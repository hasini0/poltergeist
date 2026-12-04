import type { Experience, HostView, VesselRole } from "@poltergeist/shared";

const ROLE_PLACE: Record<VesselRole, string> = { portrait: "the laptop (Haunted Portrait)", detector: "the phone (Spirit Detector)", radio: "the tablet (Spirit Radio)" };

/**
 * What the players should do next, for the host's eyes only. Read from the host view and the story the host
 * launched (the host already has the whole story). Never shows an answer.
 */
export function objectiveOf(story: Experience, hv: HostView): { role: VesselRole | null; text: string } {
  if (hv.phase === "ended") return { role: null, text: "The spirit is free. The Grimoire is open on every screen." };
  if (hv.phase === "lobby") return { role: null, text: "Waking the spirit…" };
  if (hv.phase === "paused") return { role: null, text: "Paused. Restore a device so the spirit has somewhere to go." };
  if (hv.spirit.lifecycle === "recovering") return { role: null, text: "Its vessel died. Wait: the spirit is searching for a new one." };
  const puzzle = hv.activePuzzles.find((p) => p.status === "available");
  if (puzzle) {
    const verb = puzzle.interaction === "dial" ? "Turn the dial to the frequency in the clues, then press Lock" : puzzle.interaction === "choice" ? "Choose the answer" : "Type the answer";
    return { role: puzzle.role, text: `${verb} on ${ROLE_PLACE[puzzle.role]}: “${puzzle.prompt}”` };
  }
  const node = story.nodes.find((n) => n.id === hv.spirit.currentNodeId);
  for (const edge of node?.edges ?? []) {
    if (edge.trigger.type !== "interaction") continue;
    const role = edge.trigger.role ?? "portrait";
    if (edge.trigger.kind === "knock") return { role, text: `Knock on ${ROLE_PLACE[role]}: click the painting.` };
    if (edge.trigger.kind === "ritual") return { role, text: `The ritual: knock three times, quickly, on ${ROLE_PLACE[role]}.` };
    if (edge.trigger.kind === "tuned") return { role, text: `Tune ${ROLE_PLACE[role]} and press Lock.` };
    return { role, text: `Something waits on ${ROLE_PLACE[role]}.` };
  }
  return { role: null, text: "Listen to the spirit." };
}

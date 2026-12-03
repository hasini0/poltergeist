import type { Experience } from "../schema/experience.ts";
import type { Vessel, VesselRole } from "../schema/vessel.ts";

/** Compatible_Vessel: connected, not severed, has a role in `compatibleRoles`. */
export function isCompatible(vessel: Vessel, compatibleRoles: readonly VesselRole[]): boolean {
  return (
    vessel.connected &&
    !vessel.severed &&
    vessel.role !== null &&
    compatibleRoles.includes(vessel.role)
  );
}

export function compatibleRolesOfScene(experience: Experience, sceneId: string): readonly VesselRole[] {
  return experience.scenes.find((s) => s.id === sceneId)?.compatibleRoles ?? [];
}

/** Compatible vessels sorted by Fallback_Order: role preference index, then seq, then vesselId. */
export function fallbackOrder(
  vessels: readonly Vessel[],
  compatibleRoles: readonly VesselRole[],
): Vessel[] {
  return vessels
    .filter((v) => isCompatible(v, compatibleRoles))
    .sort((a, b) => {
      const ra = a.role === null ? -1 : compatibleRoles.indexOf(a.role);
      const rb = b.role === null ? -1 : compatibleRoles.indexOf(b.role);
      if (ra !== rb) return ra - rb;
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.vesselId < b.vesselId ? -1 : a.vesselId > b.vesselId ? 1 : 0;
    });
}

/** First Compatible_Vessel by Fallback_Order, optionally excluding one vessel id. */
export function pickFallbackVessel(
  vessels: readonly Vessel[],
  compatibleRoles: readonly VesselRole[],
  excludeVesselId?: string | null,
): Vessel | undefined {
  return fallbackOrder(
    vessels.filter((v) => v.vesselId !== excludeVesselId),
    compatibleRoles,
  )[0];
}

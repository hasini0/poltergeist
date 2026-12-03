import type { MemoryEntry, SpiritMemory } from "../schema/spirit.ts";

export const MEMORY_MAX_ENTRIES = 200;

export const emptyMemory = (): SpiritMemory => ({
  entries: [],
  nicknames: {},
  discoveredClueIds: [],
});

/** Appends an entry; drops the oldest when over 200. Nicknames and clue ids are untouched. */
export function appendMemoryEntry(memory: SpiritMemory, entry: MemoryEntry): SpiritMemory {
  const entries = [...memory.entries, entry];
  return {
    ...memory,
    entries:
      entries.length > MEMORY_MAX_ENTRIES ? entries.slice(entries.length - MEMORY_MAX_ENTRIES) : entries,
  };
}

/** Stores a nickname in the (never evicted) map; it becomes the most recent. Does not append an entry. */
export function setNicknameInMemory(
  memory: SpiritMemory,
  vesselId: string,
  nickname: string,
): SpiritMemory {
  // Re-insert so the map's last key is always the most recently set nickname.
  const { [vesselId]: _previous, ...others } = memory.nicknames;
  return { ...memory, nicknames: { ...others, [vesselId]: nickname } };
}

/** Records a discovered clue id once. */
export function addDiscoveredClue(memory: SpiritMemory, clueId: string): SpiritMemory {
  return memory.discoveredClueIds.includes(clueId)
    ? memory
    : { ...memory, discoveredClueIds: [...memory.discoveredClueIds, clueId] };
}

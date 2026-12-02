/**
 * PREVIEW ONLY — option lists for laying out the Haunt Architect form.
 * The real template library will live in content/ and produce experience JSON in Kiro's schema,
 * which the Haunt Compiler then validates. Ids here are placeholders.
 */

export const THEMES = [
  { id: "lantern", name: "Jack-o'-lantern mystery", blurb: "A lantern that will not go out, and the soul bound to it." },
  { id: "portrait", name: "Haunted portrait", blurb: "Someone is still sitting for a painting finished a century ago." },
  { id: "witch", name: "Witch's curse", blurb: "A hex left half-spoken. Finish it, or break it." },
  { id: "masquerade", name: "Haunted masquerade", blurb: "One guest at the ball is not wearing a mask." },
  { id: "investigation", name: "Paranormal investigation", blurb: "Instruments out. Something is reading back." },
  { id: "object", name: "Cursed object", blurb: "A gift nobody remembers buying." },
];

export const TEMPERAMENTS = [
  { id: "melancholy", name: "Melancholy", mood: "curious" },
  { id: "mischievous", name: "Mischievous", mood: "friendly" },
  { id: "wary", name: "Wary", mood: "suspicious" },
  { id: "vengeful", name: "Vengeful", mood: "angry" },
] as const;

export const VESSEL_TYPES = [
  { id: "portrait", name: "Haunted Portrait", device: "Laptop, TV or tablet", note: "Where the spirit is first seen. Visitors knock to wake it." },
  { id: "detector", name: "Spirit Detector", device: "Any phone", note: "Needle, lamps and decoded messages. Fictional, for play." },
  { id: "radio", name: "Spirit Radio", device: "Tablet or phone", note: "Tune the dial to hear hidden transmissions, always captioned." },
] as const;

export const PUZZLES = [
  { id: "knock", name: "The knocking code", needs: ["portrait"], folklore: false, blurb: "Knock in the pattern the spirit hints at." },
  { id: "frequency", name: "The lost frequency", needs: ["radio"], folklore: false, blurb: "Find the station where the dead still talk." },
  { id: "lantern-riddle", name: "The lantern riddle", needs: ["detector"], folklore: true, blurb: "A riddle drawn from lantern folklore." },
  { id: "hunt", name: "Cold spot hunt", needs: ["detector"], folklore: false, blurb: "Walk the room until the needle screams." },
  { id: "masks", name: "Whose face?", needs: ["portrait", "detector"], folklore: true, blurb: "A disguise puzzle rooted in Halloween guising." },
] as const;

export const DIFFICULTIES = ["Gentle", "Tricky", "Fiendish"] as const;
export const DURATIONS = [10, 20, 30] as const;

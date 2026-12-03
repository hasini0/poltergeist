---
inclusion: auto
name: product
description: POLTERGEIST product vision, audience, the "Possess My Phone" signature moment, Halloween experience requirements, and MUST/SHOULD/CUT scope. Use when making product, scope, story, or UX decisions.
---

# Product

POLTERGEIST is a reusable platform for connected Halloween hauntings on devices people already own. One persistent ghost lives on the server and moves between phones, laptops and tablets. Tagline: "Don't build a haunted house. Possess one."

**Audience:** party hosts, students, schools, small escape rooms. No accounts, no installs, join by QR or link.

**Signature moment, "Possess My Phone":** the ghost jumps from the laptop onto a real phone. When that phone dies or is severed, the ghost recovers on another screen with its memory intact.

## Experience requirements
- One ghost per session, with mood and memory (interactions, found clues, visitor nicknames). Memory survives migration and recovery.
- Stories are data (experience JSON), never code. Two different experiences must run on the same engine: *The Curse of the Hollow Lantern* (5 acts, 3 puzzles) and *The Masquerade Guest* (about 3 scenes).
- Vessels: Haunted Portrait, Spirit Detector, Spirit Radio. Virtual mode runs several vessels in one browser over real sockets.
- Folklore lives inside puzzles and unlocks Grimoire pages. Every entry has a real source.
- Friendly and Haunted presentation both expose every essential clue and the full story.
- Premium gothic artifact look with tasteful audio. Not a SaaS dashboard.
- Be honest in the UI: label template output "Built from templates", AI output "AI-generated", virtual devices "virtual", offline fallback "Local fallback".

## Scope
- **MUST:** session create/join with host and participant tokens, server-authoritative Soul Engine, ghost migration, Resurrection (disconnect, grace period, move to another vessel or pause), three vessels, flagship story, virtual mode, Haunt Compiler, Host Control room, Friendly/Haunted + accessibility, Grimoire, template-based Haunt Architect, two experiences, "Possess My Phone" landing flow.
- **SHOULD (only after MUST works on a real phone):** live AI generation in the Architect, server-side key, compiled before run, labelled.
- **CUT (roadmap only, never claim):** nightmare mode, camera mirror, drag-and-drop editor, multiple ghosts, runtime AI dialogue, marketplace, smart-home, accounts, saved projects, Redis/DB.

## Deadline
Submit by Dec 5, 2026 01:30 IST (official cutoff 03:30 IST). Finish a MUST item before starting a SHOULD item. Claim only what was actually run and works.

# Development log

Real events only, newest last. Each entry: date/time (IST), tool, what happened, evidence (commit/file).

- Dec 3 00:15 · Claude Code · Read the brief, checked Kiroween 2025 winners on Devpost, wrote MASTER_PLAN, CLAUDE.md, status doc, Kiro prompt 01.
- Dec 3 · Claude Code · Revised plan with the user's 18 decisions (Architect is MUST, two experiences, Render free tier).
- Dec 3 · Claude Code · Scaffolded npm workspaces (shared/server/client), Express shell with /api/health and static serving, Vite + React shell, render.yaml, MIT license. Verified: typecheck passes, build passes, production server serves client and health; dev proxy forwards /api.
- Dec 3 · Claude Code · Built the visual layer on presentation-only preview data: design system, prefs (Friendly/Haunted, sound, reduced motion), ghost + migration/manifest/resurrection animations, Portrait/Detector/Radio vessels, landing page with "Possess my phone" stage, Architect, Control room, Vessel lab, Join. All art and sound original (see asset-credits.md). Verified: typecheck + build pass; checked in browser at laptop and phone sizes. Found and fixed in review: phone vessel hid the spirit's line, portrait cropped on phones.
- Dec 3 · Claude Code · Made Friendly/Haunted a per-vessel presentation prop (scoped CSS, same shared mood), added per-device switches to the Vessel lab, strengthened the radio apparition. Verified in browser: Friendly tablet and Haunted phone render the same angry mood differently.
- Dec 3 · Claude Code · Read Kiro's soul-engine requirements/design. Wrote docs/integration-requests.md (P1 gaps: line text, puzzle prompts, title in views; event-guard contract bug). Built the contract-bound client layer in client/src/live/ (blocked on shared exports), phone join panel, Hollow Lantern + Masquerade content, Grimoire entries, template library + builder (verified by a reference/reachability script).

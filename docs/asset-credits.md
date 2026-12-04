# Assets, content and third-party credits

## Visuals and sound (original)
| Asset | Source | License |
|---|---|---|
| Ghost, portrait painting, gilt frame, candles, detector gauge, radio cabinet, device frames, ornaments, favicon | Original SVG/CSS written for this project | MIT (this repo) |
| Film grain, canvas craquelure, TV/radio static | Generated procedurally (SVG `feTurbulence`, canvas noise) | MIT (this repo) |
| Horror artwork: faces (pale, rage, drowned), eyes, pressing hand, tall silhouette (`client/src/horror/art.tsx`) | Original SVG drawn in code for this project | MIT (this repo) |
| All sounds (drone, knocks, whoosh, chime, static, heartbeat, whisper, breath, riser, sting, interference, shimmer) | Synthesised live with the Web Audio API (`client/src/audio/sound.ts`); no audio files | MIT (this repo) |

No third-party images, photos, recordings, film or game characters, or music are used.

## Fonts
| Font | Source | License |
|---|---|---|
| Cinzel, Cormorant Garamond, IM Fell English (and SC), Inter | Google Fonts (loaded from fonts.googleapis.com) | SIL Open Font License 1.1 |

Note: loading fonts from Google sends the visitor's IP address to Google. Self-hosting the fonts would avoid that.

## Story and folklore text
- Both stories, all dialogue, riddles and the Architect template library are original writing for this project.
- Grimoire pages (`content/folklore/entries.json`) are our own short summaries. On Dec 3, 2026 each claim was checked
  against the pages it cites, institutional sources first: National Museum of Ireland ("Ghost turnip", F1943.350),
  Historic Environment Scotland ("Samhainn and the Scottish traditions of Hallowe'en"), National Records of Scotland
  ("Out Guising"), the Traditional Ballad Index ("Souling Song", Roud 304), with Wikipedia as a secondary reference.
  No text is copied from them. History and legend are kept separate on every page. Britannica and English Heritage
  were not cited because their pages could not be read for checking.

## Libraries (runtime)
| Package | Use | License |
|---|---|---|
| react, react-dom | UI | MIT |
| react-router-dom | Routing | MIT |
| socket.io, socket.io-client | Realtime transport | MIT |
| express | HTTP server | MIT |
| zod | Schemas (shared package) | MIT |
| qrcode.react | QR codes | ISC |
| lucide-react | Icons | ISC |
| tsx | Runs the TypeScript server | MIT |

Development: vite, @vitejs/plugin-react, typescript, vitest, fast-check, concurrently (all MIT).

## AI tools used to build it
Kiro (specs, steering, engine, server) and Claude Code (frontend, content, docs). See `docs/kiro-usage.md` (to be written
from real records) and `docs/development-log.md`.

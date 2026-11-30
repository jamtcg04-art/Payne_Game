# 10 — Web pivot (supersedes engine/architecture/milestone docs)

**Decision (jam, 2026-11-30):** the Godot build wasn't working, so restructure everything to run first in a web browser. Title, pillars, story, mission list, weapons, PSX/modern looks and licensing rules are unchanged. Only the tech changes.

## Stack
| Concern | Choice | Notes |
|---|---|---|
| Renderer | **Three.js** (r170) | WebGL2, forward lighting, ACES tone mapping |
| Physics | **Rapier** (`@dimforge/rapier3d-compat`, WASM) | Ragdolls and corpses. Character/bullet collision is custom (AABB + circle) for predictability |
| Build/dev | **Vite** | `npm run dev` for hot reload, `npm run build` makes a static `dist/` for any host |
| Language | Plain ES modules (JS) | No framework; TypeScript can come later |
| Audio | WebAudio, procedural placeholders | Real SFX/music packs get added later (Piano Pack, CHAOS music stay local) |
| Look | Post pass: grade, vignette, grain, Hush desaturation. PSX mode renders at 360p, nearest-upscaled, with 4x4 dither | Toggle in menu or `L` |

No install is needed to play a build: it is a static site. The old "runs on jam's Mac via Remote Control" requirement goes away.

## Layout
```
index.html            page, HUD and menu
src/main.js           boot + menu wiring + loop
src/game.js           game state: player, enemies, shooting, Hush Time, camera, HUD
src/level.js          Cinder Street grey-box, collision (AABB), raycast, pickups
src/character.js      skinned mannequin + animation + Rapier ragdoll
src/weapons.js        weapon tunables (pistol, machine pistol, shotgun)
src/fx.js             post-processing, rain, sparks, tracers, decals
src/audio.js          procedural WebAudio
src/settings.js       persisted settings
public/assets/ual/    Universal Animation Library (CC0): the only binary asset committed so far
legacy-godot/         the M0 Godot skeleton, kept for reference only
```

## What the first browser slice already does
Rainy street, alley, tenement lobby and hallway; 6 enemies (5 thugs, 1 gunman); pistol, machine pistol and shotgun pickups; Hush Time (slow motion, gauge refilled by kills) and Throw (dive) with aiming in the air; Rapier ragdoll deaths; hit reactions; camera kick and shake; hit-stop on kills; tracers, sparks, decals; PSX and modern looks; end card with time, kills and accuracy.

## Asset plan on the web
- Assets load as GLB through `GLTFLoader`. Convert FBX/OBJ/.blend to GLB (Blender CLI or `gltf-transform`) and optimize textures with `ktx2`/`webp` as needed.
- CC0 packs (Modular kit, Classic 64, Revline, Universal Animation Library) may be committed under `public/assets/`. Everything else goes under `public/assets/local/` which is gitignored; the game must keep running without it (grey-box fallbacks).
- Shooter Essentials' license forbids repos, so it never gets committed. A public web deployment would also redistribute assets, so **only deploy builds containing CC0 assets** until licenses are cleared.
- Keep download size in mind: target under 60 MB for the first load; stream later levels.

## Milestone remap (replaces file 06 and the phases in 09)
| New | Content | Status |
|---|---|---|
| W0 | Vite + Three + Rapier skeleton, one level, player, enemies, ragdolls, Hush, looks | **done in this PR** |
| W1 | Grey-box to dressed street: Modular kit, Classic 64, Revline props (GLB conversion), real stairs and a 2F hallway | next |
| W2 | Cover, melee, enemy variety, better AI (navmesh via `three-pathfinding`), corpses on stairs | |
| W3 | Real weapon models/animations (rifle/shotgun poses), brass shells, decals by surface, audio pass with real SFX | |
| W4 | Apartment hub scene + apartment-escape mission seed | |
| W5 | Missions 2–6, dialogue and Dez voice-over captions per the story bible | |
| W6 | Settings, gamepad, saves, performance pass, deploy (GitHub Pages or itch.io) | |

## Known gaps in the first slice (be honest)
- Grey-box geometry; no real props yet. Hallway is flat (no stairs) for now.
- Enemy pathing is straight-line with wall sliding, so enemies can get stuck on cars.
- Ragdoll joints are unlimited spherical joints (floppy). Needs joint limits.
- Pistol gun mesh is a placeholder box; no brass shells yet; audio is procedural.
- Not tested on a real GPU, only software WebGL.

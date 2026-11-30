# Static Hours

Original third-person noir shooter that runs in your browser (Three.js + Rapier + Vite). Plan: `docs/game-plan/00_README.md`, web decisions: `docs/game-plan/10_web_pivot.md`.

## Run it
```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
```
Click **Start** (the mouse gets captured; Esc pauses).

## Controls
WASD move · mouse look · RMB aim · LMB fire · R reload · 1/2/3 weapons · SPACE Throw (dive) · SHIFT Hush Time · H Steadies · X swap shoulder · L toggle PSX/modern look · F3 debug.

Debug URL flags: `?auto=1` starts without pointer lock, `?look=psx`.

## Assets
Only CC0 packs are committed (currently the Universal Animation Library under `public/assets/ual/`). See `CREDITS.md`. The earlier Godot skeleton lives in `legacy-godot/`.

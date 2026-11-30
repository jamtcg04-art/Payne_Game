#!/usr/bin/env bash
# Builds the single-file page used for the Claude artifact into $1 (default ./artifact-out).
# The artifact host does not serve .glb, so the animation GLB is shipped under a served extension (.wasm).
set -euo pipefail
OUT="${1:-artifact-out}"
npx vite build --mode artifact
mkdir -p "$OUT/assets/ual"
cp public/assets/ual/UAL1_Standard.glb "$OUT/assets/ual/ual1.wasm"
python3 - "$OUT" <<'PY'
import re, sys
out = sys.argv[1]
s = open('dist-artifact/index.html').read()
s = re.sub(r'<!doctype html>', '', s, flags=re.I)
s = re.sub(r'</?(html|head|body)[^>]*>', '', s)
s = re.sub(r'<meta (charset|name="viewport")[^>]*>', '', s)
s = s.replace('<title>Static Hours</title>', "<title>Static Hours</title>\n<script>window.__UAL_URL='./assets/ual/ual1.wasm'</script>", 1)
open(out + '/index.html', 'w').write(s)
PY

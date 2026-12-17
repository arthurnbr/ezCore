#!/usr/bin/env bash
# Pictures of the current schematic and board: fab/schematic.png, fab/render_top.png,
# fab/render_bottom.png.   Usage: tools/export_docs.sh   (from anywhere)
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export KIPRJMOD="$HERE"

kicad-cli sch export svg --exclude-drawing-sheet -o "$TMP" "$HERE/MeshTag.kicad_sch" > /dev/null
rsvg-convert -w 3000 -b white -o "$HERE/fab/schematic.png" "$TMP/MeshTag.svg"
for side in top bottom; do
  kicad-cli pcb render --side "$side" --quality high -w 1400 -h 1100 \
    -o "$HERE/fab/render_$side.png" "$HERE/MeshTag.kicad_pcb" > /dev/null 2>&1
done
echo "wrote fab/schematic.png fab/render_top.png fab/render_bottom.png"

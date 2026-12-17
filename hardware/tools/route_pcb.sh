#!/usr/bin/env bash
# Route MeshTag.kicad_pcb with Freerouting, import the session, finalize (via clean-up,
# GND pours, stitching vias, fill), run the full DRC with schematic parity.
# Usage: tools/route_pcb.sh   (run from hardware/ or anywhere; paths are resolved)
# Exits non-zero if routing is incomplete, the import fails or the DRC finds anything.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
PCB="$HERE/MeshTag.kicad_pcb"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
DSN="$TMP/mt.dsn"
SES="$TMP/mt.ses"
RPT="$TMP/drc.rpt"
JAR="${FREEROUTING_JAR:-$HOME/.local/share/freerouting/freerouting.jar}"
JAVA="${JAVA:-java}"
export KIPRJMOD="$HERE"

echo ">> export DSN"
python3 - "$PCB" "$DSN" <<'PY'
import sys, pcbnew
b = pcbnew.LoadBoard(sys.argv[1])
if not pcbnew.ExportSpecctraDSN(b, sys.argv[2]):
    sys.exit("DSN export failed")
PY

echo ">> autoroute (Freerouting)"
"$JAVA" -jar "$JAR" -de "$DSN" -do "$SES" -mp 200 --gui.enabled=false > "$TMP/fr.log" 2>&1
grep -iE "stage completed|unrouted|saved output|finished with state" "$TMP/fr.log" || true
[ -s "$SES" ] || { echo "Freerouting wrote no session" >&2; tail -20 "$TMP/fr.log" >&2; exit 1; }

echo ">> import SES"
python3 - "$PCB" "$SES" <<'PY'
import sys, pcbnew
b = pcbnew.LoadBoard(sys.argv[1])
if not pcbnew.ImportSpecctraSES(b, sys.argv[2]):
    sys.exit("SES import failed")
b.Save(sys.argv[1])
print("tracks:", len(list(b.GetTracks())))
PY

echo ">> finalize (vias, GND pours, stitching, fill)"
python3 "$HERE/tools/build_pcb.py" finalize

echo ">> DRC (all severities, schematic parity)"
status=0
kicad-cli pcb drc "$PCB" -o "$RPT" --schematic-parity --severity-all --exit-code-violations || status=$?
grep -E "^\*\* Found" "$RPT" || true
grep -oE '^\[[a-z_]+\]' "$RPT" | sort | uniq -c || true
if [ "$status" -ne 0 ]; then
  cp "$RPT" "$HERE/drc_failed.rpt"
  echo "DRC failed: see hardware/drc_failed.rpt" >&2
  exit "$status"
fi
echo "DRC clean"

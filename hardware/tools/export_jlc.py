#!/usr/bin/env python3
"""Export JLCPCB PCBA files into fab/jlc/: gerbers+drill zip, BOM, CPL.

Usage (from anywhere):  python3 tools/export_jlc.py

- BOM: one line per LCSC part, columns Comment / Designator / Footprint / LCSC Part #.
  Parts without an LCSC field (XIAO, Wio, pogo, test pads, battery pads) are left out:
  they are hand-soldered or are bare copper.
- Top side only: JLC Economic PCBA is single-sided, so the back-side parts (SW1, D1,
  D2) are left out too and soldered by hand (listed on stdout).
- CPL: Designator / Mid X / Mid Y / Layer / Rotation, for the same parts, in mm,
  relative to the drill/place origin. JLC_ROT corrects the footprints whose KiCad
  zero orientation differs from JLC's (EasyEDA) one (check the pin-1 marks in the JLC
  placement preview before ordering).
"""
import csv, os, re, subprocess, sys, zipfile, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PCB = os.path.join(ROOT, "MeshTag.kicad_pcb")
OUT = os.path.join(ROOT, "fab", "jlc")

# Extra rotation (deg) to add for JLC, per footprint name.
# SOT-23-6: KiCad has pin 1 top-left with the pins in columns, LCSC C7519 has pin 1
# bottom-left with the pins in rows -> -90 (same as the "^SOT-23" rule of the
# JLCKicadTools / kicad-jlcpcb-tools rotation databases).
JLC_ROT = {
    "SOT-23-6": 270,
    "SW_SPDT_PCM12": 0,
}


def run(*cmd):
    env = dict(os.environ, KIPRJMOD=ROOT)
    subprocess.run(cmd, check=True, env=env, stdout=subprocess.DEVNULL)


def gerbers():
    gdir = os.path.join(OUT, "gerbers")
    os.makedirs(gdir, exist_ok=True)
    for f in glob.glob(os.path.join(gdir, "*")):
        os.remove(f)
    run("kicad-cli", "pcb", "export", "gerbers", "--output", gdir + "/",
        "--layers", "F.Cu,B.Cu,F.Paste,B.Paste,F.Silkscreen,B.Silkscreen,F.Mask,B.Mask,Edge.Cuts",
        "--subtract-soldermask", "--no-x2", "--use-drill-file-origin", PCB)
    run("kicad-cli", "pcb", "export", "drill", "--output", gdir + "/", "--format", "excellon",
        "--drill-origin", "plot", "--excellon-units", "mm", "--excellon-separate-th",
        "--generate-map", "--map-format", "gerberx2", PCB)
    zpath = os.path.join(OUT, "MeshTag_gerbers.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(glob.glob(os.path.join(gdir, "*"))):
            z.write(f, os.path.basename(f))
    return zpath


def _refkey(ref):
    return re.sub(r"\d", "", ref), int(re.sub(r"\D", "", ref) or 0)


def parts():
    import pcbnew
    board = pcbnew.LoadBoard(PCB)
    origin = board.GetDesignSettings().GetAuxOrigin()
    rows, hand = [], []
    for fp in board.GetFootprints():
        if fp.IsDNP() or not fp.HasField("LCSC"):
            continue
        if fp.GetLayer() == pcbnew.B_Cu:
            hand.append(fp.GetReference())
            continue
        name = str(fp.GetFPID().GetLibItemName())
        pos = fp.GetPosition()
        rot = (fp.GetOrientationDegrees() + JLC_ROT.get(name, 0)) % 360
        rows.append(dict(ref=fp.GetReference(), value=fp.GetValue(), fp=name,
                         lcsc=fp.GetFieldText("LCSC"),
                         x=pcbnew.ToMM(pos.x - origin.x), y=-pcbnew.ToMM(pos.y - origin.y),
                         layer="Top", rot=rot))
    return sorted(rows, key=lambda r: _refkey(r["ref"])), sorted(hand, key=_refkey)


def write_bom(rows):
    groups = {}
    for r in rows:
        groups.setdefault((r["lcsc"], r["value"], r["fp"]), []).append(r["ref"])
    path = os.path.join(OUT, "MeshTag_BOM_JLC.csv")
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Comment", "Designator", "Footprint", "LCSC Part #"])
        for (lcsc, value, fp), refs in sorted(groups.items(), key=lambda kv: kv[1][0]):
            w.writerow([value, ",".join(refs), fp, lcsc])
    return path


def write_cpl(rows):
    path = os.path.join(OUT, "MeshTag_CPL_JLC.csv")
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Designator", "Mid X", "Mid Y", "Layer", "Rotation"])
        for r in rows:
            w.writerow([r["ref"], "%.4fmm" % r["x"], "%.4fmm" % r["y"], r["layer"], "%g" % r["rot"]])
    return path


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    rows, hand = parts()
    print("gerbers:", gerbers())
    print("bom:", write_bom(rows))
    print("cpl:", write_cpl(rows))
    print(len(rows), "parts placed by JLC (top side)")
    print("back side, hand-soldered (LCSC part numbers in fab/BOM.csv):", ", ".join(hand))

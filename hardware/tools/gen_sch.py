#!/usr/bin/env python3
"""Generate a human-readable MeshTag.kicad_sch from the component/net definition.

Layout is organised in labelled functional blocks with generous spacing so the
global labels (which carry connectivity) sit clearly outside each symbol and never
overlap it. Text notes annotate every block.

Run: python3 tools/gen_sch.py   (from hardware/ or anywhere)
"""
import uuid, re, os, json, math, itertools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "lib", "MeshTag.kicad_sym")
SCH = os.path.join(ROOT, "MeshTag.kicad_sch")
PRO = os.path.join(ROOT, "MeshTag.kicad_pro")


# Deterministic UUIDs: regenerating the schematic keeps every symbol UUID, so
# "Update PCB from schematic" keeps matching the footprints already on the board.
_NS = uuid.UUID("6f1c0e9a-2d4b-5c8e-9a7f-3b2d1e0c4a5f")
_seq = itertools.count()


def u(key=None):
    return str(uuid.uuid5(_NS, key if key is not None else "auto:%d" % next(_seq)))


def gs(v):
    return round(round(v / 1.27) * 1.27, 2)


# ---- read symbol pin geometry from the local library ----
SLIB = open(LIB).read()


def _symbol_block(name):
    m = re.search(r'\n\t\(symbol "' + re.escape(name) + r'"', SLIB)
    i = m.start() + 1
    d = 0
    j = i
    while j < len(SLIB):
        if SLIB[j] == '(':
            d += 1
        elif SLIB[j] == ')':
            d -= 1
            if d == 0:
                break
        j += 1
    return SLIB[i:j + 1]


def pin_xy(name, num):
    """Return (dx, dy, angle) of a pin tip in symbol-local coords (schematic Y down)."""
    blk = _symbol_block(name)
    for m in re.finditer(
        r'\(pin \w+ \w+\s*\(at ([\d.-]+) ([\d.-]+) (\d+)\)\s*\(length ([\d.]+)\)\s*\(name "([^"]*)"',
        blk):
        n = re.search(r'\(number "([^"]*)"', blk[m.end():m.end() + 160]).group(1)
        if n == num:
            x, y, ang = float(m.group(1)), float(m.group(2)), int(m.group(3))
            return x, -y, ang  # schematic Y is inverted vs the library
    raise KeyError("%s pin %s" % (name, num))


def grab_lib(name):
    """Return the symbol block re-namespaced to MeshTag: and indented for lib_symbols."""
    blk = re.sub(r'^\t\(symbol "' + re.escape(name) + '"',
                 '\t\t(symbol "MeshTag:%s"' % name, _symbol_block(name), count=1)
    return "\n".join(("\t" + ln if ln.strip() else ln) for ln in blk.split("\n"))


# ---- component placement, block by block ----
# Each entry: (ref, lib, x, y, {pin#: net}, label_side)
# label_side: 'L' labels exit left, 'R' right, 'U' up, 'D' down, or a dict per-pin.
ROWS = [
    # ---- MCU (centre) ----
    # Pinout = MeshCore variant Xiao_nrf52 (official firmware runs unmodified):
    # D0 button, D1 DIO1, D2 RST, D3 BUSY, D4 NSS, D5 RXEN, D8/D9/D10 SPI.
    ("U1", "XIAO-nRF52840-SMD", 150, 110, {
        "1": "BTN", "2": "LORA_DIO1", "3": "LORA_RST", "4": "LORA_BUSY",
        "5": "LORA_NSS", "6": "LORA_RXEN", "7": "LED_R_K", "8": "LED_G_K",
        "9": "SPI_SCK", "10": "SPI_MISO",
        "11": "SPI_MOSI", "12": "+3V3", "13": "GND", "14": "VBUS",
        "19": "VBATT", "20": "GND",
        "15": "SWDIO", "16": "SWCLK", "17": "RST_MCU", "18": "GND"}),
    # ---- RADIO (right of MCU) ----
    ("U2", "Wio-SX1262", 235, 110, {
        "1": "LORA_RXEN", "2": "SPI_MISO", "3": "SPI_MOSI", "4": "SPI_SCK",
        "5": "LORA_RST", "6": "LORA_NSS", "7": "GND", "8": "+3V3",
        "9": "ANT", "10": "GND", "11": "LORA_BUSY", "12": "LORA_DIO1"}),
    ("C5", "C", 262, 150, {"1": "+3V3", "2": "GND"}),       # Wio VCC decoupling
    ("C6", "C", 243, 150, {"1": "+3V3", "2": "GND"}),       # Wio VCC bulk (TX 22 dBm ~125 mA)
    # ---- POWER / decoupling (left) ----
    ("C1", "C", 70, 150, {"1": "+3V3", "2": "GND"}),
    ("C2", "C", 85, 150, {"1": "+3V3", "2": "GND"}),
    # ---- BUTTON + user LED (top-left) ----
    ("SW1", "SW_Push", 70, 75, {"1": "BTN", "2": "GND", "SH": "GND"}),  # SH = metal frame lug
    # Active-low LEDs: 3V3 -> R -> anode, cathode -> GPIO (stays off while the stock
    # firmware idles D6/D7 high as I2C).
    ("D1", "LED", 50, 95, {"2": "LED_R_A", "1": "LED_R_K"}),  # red: anode(2), cathode(1)
    ("D2", "LED", 85, 95, {"2": "LED_G_A", "1": "LED_G_K"}),  # green
    ("R1", "R", 50, 120, {"1": "+3V3", "2": "LED_R_A"}),
    ("R2", "R", 85, 120, {"1": "+3V3", "2": "LED_G_A"}),
    # ---- BATTERY + switch (bottom-left) ----
    # Low-side cut: BAT+ stays on VBATT, SW3 opens BAT- from GND.
    # PCM12: pin 2 (B) is the common; POS.1 bridges 1-2 (= ON), POS.2 bridges 2-3 (OFF).
    ("BT1", "LiPo_1S", 60, 185, {"1": "VBATT", "2": "BAT_N"}),
    ("SW3", "SW_SPDT", 95, 185, {"2": "BAT_N", "1": "GND", "3": "NC_sw"}),
    # ---- CHARGE / USB (right) ----
    ("J5", "Pogo_4P", 290, 160, {"1": "VBUS", "2": "GND", "3": "USB_DP", "4": "USB_DM"}),
    # ESD on the exposed pogo contacts (I/O1 = pins 1+6, I/O2 = pins 3+4).
    ("U3", "USBLC6-2SC6", 320, 160, {"1": "USB_DP", "6": "USB_DP", "3": "USB_DM",
                                     "4": "USB_DM", "5": "VBUS", "2": "GND"}),
    ("TP5", "TestPoint", 345, 160, {"1": "USB_DP"}),
    ("TP6", "TestPoint", 355, 160, {"1": "USB_DM"}),
    # ---- SWD / test (top-right) ----
    ("TP1", "TestPoint", 290, 75, {"1": "RST_MCU"}),
    ("TP2", "TestPoint", 306, 75, {"1": "SWDIO"}),
    ("TP3", "TestPoint", 322, 75, {"1": "SWCLK"}),
    ("TP4", "TestPoint", 338, 75, {"1": "GND"}),
    ("TP7", "TestPoint", 354, 75, {"1": "+3V3"}),   # VTref for an SWD probe
]

# PWR_FLAGs so every supply net is driven (ERC clean).
PWR_FLAGS = [("+3V3", 40, 150), ("GND", 40, 165), ("VBATT", 40, 180),
             ("VBUS", 40, 120), ("BAT_N", 40, 135)]

# Explicit no-connects (pins intentionally unused).
# U1 21/22 = NFC1/NFC2 pads: NFC not fitted (no free copper area facing the phone).
NO_CONNECT = [("U2", "9"), ("SW3", "3"), ("U1", "21"), ("U1", "22")]

# Block annotations: (text, x, y).
NOTES = [
    ("=== MCU (Seeed XIAO nRF52840) ===", 120, 70),
    ("=== RADIO LoRa (Wio-SX1262, EU868) ===", 215, 70),
    ("Decouplage 3V3", 62, 140),
    ("Bouton utilisateur", 55, 65),
    ("Batterie LiPo 702030 400 mAh (PCM) + coupure BAT-", 55, 175),
    ("Charge + flash UF2 + serie USB (pogo 4 pts, broche 1 cote aimant N)", 275, 140),
    ("U3 : ESD USB au plus pres de J5 (contacts exposes)", 275, 145),
    ("Points de test SWD / RST + 3V3 (VTref sonde)", 290, 62),
    ("TP5/TP6 : D+/D- vers l'USB du XIAO, fil emaille 0,1 mm", 300, 178),
    ("USB-C du XIAO dessoude : D+ = pad A6 ou B6, D- = pad A7 ou B7", 300, 184),
    ("(le XIAO n'expose D+/D- que sur son USB-C, via R10/R11 33R)", 300, 190),
    ("=== Fonctions ===", 40, 215),
    ("Brochage = variante MeshCore Xiao_nrf52 : firmware officiel sans modification. LED actives a l'etat bas.", 110, 215),
    ("Demarrage : batterie -> SW3 (ON) -> XIAO (LDO 3V3) -> Wio. Rien d'autre a cabler.", 40, 222),
    ("Pogo J5 : VBUS -> broche 5V du XIAO = entree chargeur BQ25101 + detection USB nRF52840.", 40, 228),
    ("Pogo J5 : D+/D- -> USB du XIAO (UF2, serie CDC, 1200 bauds -> bootloader).", 40, 234),
    ("Hors dock, VBUS du pogo est mort : diode D1 + P-MOS Q1 du XIAO, pas de retour batterie.", 40, 240),
    ("SW3 : commun = broche 2 (BAT-) ; ON = 1-2 (GND), OFF = 2-3 : batterie isolee, pas de charge. ~CHG sur P0.17.", 40, 246),
    ("Antenne LoRa FPC 868 MHz sur l'IPEX de U2 (hors PCB). Bouton : pull-up interne nRF.", 40, 252),
]


def label_dir(ang):
    """All labels horizontal (rotation 0), justified so the text points OUTWARD
    (away from the symbol body), never upside-down.

    KiCad global-label justify is relative to the attach point:
      justify right  -> text sits to the LEFT of the pin
      justify left   -> text sits to the RIGHT of the pin
    Library pin angles (schematic Y-down): 0 exits left, 180 right,
    90 exits downward (bottom), 270 exits upward (top)."""
    return {
        0:   (0, "right"),   # left pin   -> text to the left, horizontal
        180: (0, "left"),    # right pin  -> text to the right, horizontal
        90:  (0, "left"),    # bottom pin -> text to the right, horizontal
        270: (0, "left"),    # top pin    -> text to the right, horizontal
    }.get(ang, (0, "left"))


def main():
    proj_uuid = u("root-sheet")
    pro = json.load(open(PRO))
    pro["sheets"] = [[proj_uuid, "Root"]]
    json.dump(pro, open(PRO, "w"), indent=2)

    used = sorted({lib for _, lib, *_ in ROWS} | {"PWR_FLAG"})
    lib_syms = "\n".join(grab_lib(n) for n in used)

    insts, labels, ncs, wires = [], [], [], []
    # For dense parts (XIAO, Wio) route each pin out with a short stub wire of
    # staggered length so the labels never overlap.
    STUB = 7.62   # base stub length (mm)
    for ref, lib, x, y, nm in ROWS:
        x, y = gs(x), gs(y)
        uid = u("symbol:" + ref)
        insts.append((ref, lib, x, y, uid))
        dense = lib in ("XIAO-nRF52840-SMD", "Wio-SX1262")
        # group pins per side to stagger stubs within a side
        side_idx = {}
        for num, net in nm.items():
            dx, dy, ang = pin_xy(lib, num)
            px, py = round(x + dx, 2), round(y + dy, 2)
            if net in ("ANT", "NC_sw"):
                continue                     # no-connect pins: handled below, no stub
            if not dense:
                labels.append((net, px, py, ang))
                continue
            k = side_idx.get(ang, 0)
            side_idx[ang] = k + 1
            # stub direction = outward along the pin
            ux, uy = {0: (-1, 0), 180: (1, 0), 90: (0, 1), 270: (0, -1)}[ang]
            length = STUB + (k % 2) * 3.81      # alternate 7.62 / 11.43 to fan out
            ex, ey = gs(px + ux * length), gs(py + uy * length)
            wires.append(((px, py), (ex, ey)))
            labels.append((net, ex, ey, ang))

    place = {r[0]: (r[1], gs(r[2]), gs(r[3])) for r in ROWS}
    for ref, num in NO_CONNECT:
        lib, x, y = place[ref]
        dx, dy, _ = pin_xy(lib, num)
        ncs.append((round(x + dx, 2), round(y + dy, 2)))

    P = ['(kicad_sch',
         '\t(version 20250114)',
         '\t(generator "meshtag") (generator_version "9.0")',
         '\t(uuid "%s")' % u("schematic"),
         '\t(paper "A3")',
         '\t(lib_symbols\n' + lib_syms + '\n\t)']

    # footprint assigned to each reference (must match build_pcb.py REFFP so the
    # "Update PCB from schematic" step finds a footprint for every symbol)
    FP = {
        "U1": "XIAO-nRF52840-SMD", "U2": "Wio-SX1262-Module",
        "C1": "C_0402_1005Metric", "C2": "C_0402_1005Metric", "C5": "C_0402_1005Metric",
        "C6": "C_0402_1005Metric",
        "SW1": "SW_Push_1P1T-SH_NO_CK_KMR2xxG", "SW3": "SW_SPDT_PCM12",
        "BT1": "Batt_WirePads_2x", "J5": "MagPogo_4P_P2.54mm_THT",
        "D1": "LED_0402_Red_XL-1005SURC", "D2": "LED_0402_Green_XL-1005UGC",
        "R1": "R_0402", "R2": "R_0402", "U3": "SOT-23-6",
        "TP1": "TestPoint_Pad_1.0x1.0mm", "TP2": "TestPoint_Pad_1.0x1.0mm",
        "TP3": "TestPoint_Pad_1.0x1.0mm", "TP4": "TestPoint_Pad_1.0x1.0mm",
        "TP5": "TestPoint_Pad_1.0x1.0mm", "TP6": "TestPoint_Pad_1.0x1.0mm",
        "TP7": "TestPoint_Pad_1.0x1.0mm",
    }
    # Value + JLC assembly fields per reference (BOM/CPL for JLCPCB PCBA).
    _lc = lambda lcsc, mpn, mfr: (("LCSC", lcsc), ("MPN", mpn), ("Manufacturer", mfr))
    _hand = (("JLC", "Non assemblé par JLC - soudé à la main"),)
    _dnp = lambda mpn: (("MPN", mpn), ("Manufacturer", "Seeed Studio")) + _hand
    # Back-side parts: JLC Economic PCBA is single-sided, so they are hand-soldered.
    _back = (("JLC", "Dos : non assemblé par JLC (PCBA économique simple face) - soudé à la main"),)
    BOM = {
        "C1": ("10uF 6.3V X5R", _lc("C15525", "CL05A106MQ5NUNC", "Samsung Electro-Mechanics")),
        "C2": ("100nF 16V X7R", _lc("C1525", "CL05B104KO5NNNC", "Samsung Electro-Mechanics")),
        "C5": ("100nF 16V X7R", _lc("C1525", "CL05B104KO5NNNC", "Samsung Electro-Mechanics")),
        "C6": ("10uF 6.3V X5R", _lc("C15525", "CL05A106MQ5NUNC", "Samsung Electro-Mechanics")),
        # Red (Vf ~2.0 V) ~4 mA, green InGaN (Vf ~2.7 V) ~0.6 mA: similar perceived brightness.
        "R1": ("330R 1%", _lc("C25104", "0402WGF3300TCE", "UNI-ROYAL")),
        "R2": ("1k 1%", _lc("C11702", "0402WGF1001TCE", "UNI-ROYAL")),
        "D1": ("XL-1005SURC (rouge)", _lc("C25503345", "XL-1005SURC", "XINGLIGHT") + _back),
        "D2": ("XL-1005UGC (vert)", _lc("C965793", "XL-1005UGC", "XINGLIGHT") + _back),
        "SW1": ("KMR221GLFS", _lc("C72443", "KMR221GLFS", "C&K") + _back),
        "SW3": ("PCM12SMTR", _lc("C221841", "PCM12SMTR", "C&K")),
        "U3": ("USBLC6-2SC6", _lc("C7519", "USBLC6-2SC6", "STMicroelectronics")),
        # Pogo from an AliExpress kit: no LCSC part, so JLC leaves it out.
        "J5": ("Pogo magnetique 4P 2,54 mm (femelle)",
               (("MPN", "Kit pogo magnetique '4Pin 2.54mm' sans oreille, THT, partie femelle"),
                ("Fournisseur", "https://fr.aliexpress.com/item/1005005605267060.html")) + _hand),
        "BT1": ("LiPo 702030 400mAh PCM",
                (("MPN", "702030 3,7 V 400 mAh, PCM, JST-PH 2,0 coupe"),
                 ("Fournisseur", "https://www.aliexpress.com/item/1005011730327449.html"),
                 ("JLC", "Non assemblé - fils soudés sur BAT+/BAT-"))),
        "U1": ("XIAO-nRF52840-SMD", _dnp("102010448")),
        "U2": ("Wio-SX1262", _dnp("114993390")),
    }
    # symbol instances (Reference above, Value below — never over the pins)
    for ref, lib, x, y, uid in insts:
        fp = "MeshTag:" + FP[ref] if ref in FP else ""
        value, fields = BOM.get(ref, (lib, ()))
        extra = "".join(
            '\t\t(property "%s" "%s" (at %s %s 0) (effects (font (size 1.27 1.27)) hide))\n'
            % (k, v, x, y) for k, v in fields)
        P.append(
            '\t(symbol\n\t\t(lib_id "MeshTag:%s")\n\t\t(at %s %s 0)\n\t\t(unit 1)\n'
            '\t\t(exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no)\n\t\t(uuid "%s")\n'
            '\t\t(property "Reference" "%s" (at %s %s 0) (effects (font (size 1.27 1.27))))\n'
            '\t\t(property "Value" "%s" (at %s %s 0) (effects (font (size 1 1)) (justify bottom)))\n'
            '\t\t(property "Footprint" "%s" (at %s %s 0) (effects (font (size 1.27 1.27)) hide))\n'
            '%s'
            '\t\t(instances (project "MeshTag" (path "/%s" (reference "%s") (unit 1))))\n\t)'
            % (lib, x, y, uid, ref, x, y - 12, value, x, y + 12, fp, x, y, extra, proj_uuid, ref))

    # stub wires for dense parts
    for (ax, ay), (bx, by) in wires:
        P.append('\t(wire (pts (xy %s %s) (xy %s %s))\n\t\t(stroke (width 0) (type default)) (uuid "%s"))'
                 % (ax, ay, bx, by, u()))
    # global labels (outward)
    for net, x, y, ang in labels:
        if net in ("ANT", "NC_sw"):
            continue
        rot, just = label_dir(ang)
        P.append(
            '\t(global_label "%s" (shape input) (at %s %s %s)\n'
            '\t\t(effects (font (size 1.27 1.27)) (justify %s)) (uuid "%s"))'
            % (net, x, y, rot, just, u()))

    for x, y in ncs:
        P.append('\t(no_connect (at %s %s) (uuid "%s"))' % (x, y, u()))

    # power flags
    for net, x, y in PWR_FLAGS:
        x, y = gs(x), gs(y)
        uid = u("pwr_flag:" + net)
        P.append(
            '\t(symbol (lib_id "MeshTag:PWR_FLAG") (at %s %s 0) (unit 1)\n'
            '\t\t(exclude_from_sim no)(in_bom no)(on_board yes)(dnp no)(uuid "%s")\n'
            '\t\t(property "Reference" "#FLG%s" (at %s %s 0)(effects (font (size 1.27 1.27)) hide))\n'
            '\t\t(property "Value" "PWR_FLAG" (at %s %s 0)(effects (font (size 1 1))))\n'
            '\t\t(instances (project "MeshTag" (path "/%s" (reference "#FLG%s")(unit 1)))))'
            % (x, y, uid, int(y * 100), x, y - 4, x, y + 4, proj_uuid, int(y * 100)))
        dx, dy, ang = pin_xy("PWR_FLAG", "1")
        P.append(
            '\t(global_label "%s" (shape input) (at %s %s 0)\n'
            '\t\t(effects (font (size 1.27 1.27)) (justify right)) (uuid "%s"))'
            % (net, round(x + dx, 2), round(y + dy, 2), u()))

    # block annotations
    for txt, x, y in NOTES:
        P.append(
            '\t(text "%s" (at %s %s 0)\n\t\t(effects (font (size 1.6 1.6) (thickness 0.3)) (justify left bottom)) (uuid "%s"))'
            % (txt, gs(x), gs(y), u()))

    P += ['\t(sheet_instances (path "/" (page "1")))', ')']
    txt = "\n".join(P) + "\n"
    assert txt.count("(") == txt.count(")"), (txt.count("("), txt.count(")"))
    open(SCH, "w").write(txt)
    print("wrote", SCH)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Montage autonome de la vidéo commerciale ezCORE — 60 s Full HD (1920x1080 @ 30 fps).

Assemble :
  - les séquences 3D Cycles Full HD (`seq_scroll_hero/film_fhd`, `seq_dock_drop/film_fhd`),
  - les plans studio HD 2400x1800 (`stills/web/*.png`) avec mouvements caméra cinéma,
  - la typographie & motion design strictement calés sur `brand/BRANDING.md` (Archivo + Mono + Chirp),
  - une bande-son minimaliste & Foley sur mesure (chirp LoRa, clic magnétique dock, nappe sombre).

Usage :
    cd renders && python3 build_commercial.py
Sortie :
    renders/out/ezcore_commercial_1080p.mp4 (60.0 s, 1920x1080, 30 fps, H.264 + AAC 48kHz)
"""
import glob
import math
import os
import subprocess
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_DIR = os.path.join(HERE, "out")
STILLS_DIR = os.path.join(OUT_DIR, "stills", "web")
SCROLL_DIR = os.path.join(OUT_DIR, "seq_scroll_hero", "film_fhd")
DOCK_DIR = os.path.join(OUT_DIR, "seq_dock_drop", "film_fhd")
FONT_ARCHIVO = os.path.join(ROOT, "brand", "fonts", "Archivo[wdth,wght].ttf")
FONT_MONO_CANDIDATES = (
    os.path.join(ROOT, "brand", "fonts", "IBMPlexMono-Regular.ttf"),
    "/usr/share/fonts/TTF/IBMPlexMono-Regular.ttf",
    "/usr/share/fonts/ibm-plex/IBMPlexMono-Regular.ttf",
    "/usr/share/fonts/noto/NotoSansMono-Regular.ttf",
    "/usr/share/fonts/TTF/CaskaydiaMonoNerdFont-Light.ttf",
)
FONT_MONO = next((p for p in FONT_MONO_CANDIDATES if os.path.exists(p)), FONT_MONO_CANDIDATES[-1])

sys.path.insert(0, os.path.join(ROOT, "brand"))
import mark  # noqa: E402

W, H = 1920, 1080
FPS = 30
DURATION = 60.0
TOTAL_FRAMES = int(DURATION * FPS)  # 1800

# Marges éditoriales sûres (aucun texte ne touche le hardware centré x ≈ 489..1400)
SAFE_X = 88
SAFE_RIGHT = W - SAFE_X  # 1832
LEFT_COL_MAX_W = 400     # x = 88..488, totalement hors du produit centré

# Repères temporels partagés vidéo ↔ audio
ACT6_START = 34.5
DOCK_ANIM_DUR = 6.2
DOCK_CLICK_U = 0.55
DOCK_CLICK_TIME = ACT6_START + DOCK_CLICK_U * DOCK_ANIM_DUR  # 37.91 s (exact f_click)
OUTRO_LOCKUP_START = 52.5 + 2.2  # 54.70 s

# Palette stricte brand/BRANDING.md
CARBONE = (10, 10, 11)
GRAPHITE = (21, 21, 23)
ARDOISE = (43, 43, 46)
CENDRE = (142, 141, 137)
GIVRE = (236, 236, 234)
OR_POGO = (201, 165, 76)
LED_RED = (217, 48, 37)
LED_GREEN = (34, 197, 94)


# ------------------------------------------------------------------ Easing & polices
def clamp01(x):
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def ease_brand(t):
    """Approximation fluide du cubic-bezier(0.22, 1, 0.36, 1) de BRANDING.md."""
    t = clamp01(t)
    return 1.0 - (1.0 - t) ** 3.2


def ease_in_out(t):
    t = clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def load_archivo(size, wdth=100, wght=400):
    """Charge Archivo variable en mappant les axes par nom (Weight avant Width dans le TTF)."""
    f = ImageFont.truetype(FONT_ARCHIVO, size)
    try:
        axes = f.get_variation_axes()
        values = []
        for ax in axes:
            name = ax.get("name", b"")
            if isinstance(name, bytes):
                name = name.decode("ascii", errors="ignore")
            low = name.lower()
            if "weight" in low or low == "wght":
                values.append(wght)
            elif "width" in low or low == "wdth":
                values.append(wdth)
            else:
                values.append(ax.get("default", 0))
        if values:
            f.set_variation_by_axes(values)
    except Exception:
        pass
    return f


def load_mono(size):
    return ImageFont.truetype(FONT_MONO, size)


LOCKUP_SIZE = 74
FONTS = {
    "h1": load_archivo(68, wdth=125, wght=800),
    "h2": load_archivo(36, wdth=125, wght=800),
    "ez": load_archivo(LOCKUP_SIZE, wdth=100, wght=300),
    "core": load_archivo(LOCKUP_SIZE, wdth=125, wght=800),
    "sub": load_archivo(26, wdth=100, wght=400),
    "body": load_archivo(21, wdth=100, wght=400),
    "spec_val": load_archivo(22, wdth=100, wght=400),
    "mono": load_mono(16),
    "mono_sm": load_mono(14),
}


# ------------------------------------------------------------------ Chargement assets
def load_still_rgb(name):
    path = os.path.join(STILLS_DIR, f"{name}.png")
    img = Image.open(path).convert("RGB")
    return img


def load_sequence_paths(seq_dir):
    files = sorted(glob.glob(os.path.join(seq_dir, "frame_*.png")))
    if not files:
        raise FileNotFoundError(f"Aucune frame dans {seq_dir}")
    return files


class SeqCache:
    """Charge les frames 1080p à la volée avec cache glissant (faible RAM)."""

    def __init__(self, paths):
        self.paths = paths
        self._cache = {}

    def get(self, idx):
        idx = max(0, min(len(self.paths) - 1, idx))
        if idx not in self._cache:
            if len(self._cache) > 6:
                self._cache.pop(next(iter(self._cache)))
            self._cache[idx] = Image.open(self.paths[idx]).convert("RGB")
        return self._cache[idx]

    def sample(self, u):
        """Échantillonne la séquence à u ∈ [0, 1] avec fondu sub-frame pour un ralenti soyeux."""
        f = clamp01(u) * (len(self.paths) - 1)
        i0 = int(math.floor(f))
        i1 = min(len(self.paths) - 1, i0 + 1)
        frac = f - i0
        im0 = self.get(i0)
        if frac < 1e-3 or i0 == i1:
            return im0.copy()
        return Image.blend(im0, self.get(i1), frac)


def ken_burns(img, t, zoom0=1.0, zoom1=1.07, pan0=(0.0, 0.0), pan1=(0.0, 0.0)):
    """Recadrage 16:9 cinéma avec léger zoom / panoramique sur un still HD 2400x1800."""
    u = ease_in_out(t)
    zoom = zoom0 + (zoom1 - zoom0) * u
    px = pan0[0] + (pan1[0] - pan0[0]) * u
    py = pan0[1] + (pan1[1] - pan0[1]) * u

    iw, ih = img.size
    target_ratio = W / H
    # Zone de crop de ratio 16:9 à l'intérieur de l'image source
    if iw / ih > target_ratio:
        base_h = ih
        base_w = ih * target_ratio
    else:
        base_w = iw
        base_h = iw / target_ratio

    cw = base_w / zoom
    ch = base_h / zoom
    cx = iw * (0.5 + px)
    cy = ih * (0.5 + py)
    x0 = max(0.0, min(iw - cw, cx - cw / 2.0))
    y0 = max(0.0, min(ih - ch, cy - ch / 2.0))
    crop = img.crop((x0, y0, x0 + cw, y0 + ch))
    return crop.resize((W, H), Image.Resampling.LANCZOS)


# ------------------------------------------------------------------ Dessin vectoriel & typo
CHIRP_PTS = mark.points(480)  # grille 64x64, x 8..56, y ~20..44 (dense pour tracé capsule 100 % lisse)


def draw_chirp(overlay, cx, cy, width, progress=1.0, alpha=255, color=GIVRE, stroke_ratio=5.5 / 48.0):
    """Dessine le signe Chirp (mark.py) anti-aliasé 2x sans aucun artefact de jointure (balayage disques)."""
    if progress <= 0.005 or alpha <= 1:
        return
    scale = width / 48.0
    stroke = max(2.0, width * stroke_ratio)
    pad = int(math.ceil(stroke * 2 + 8))
    bw = int(round(width + 2 * pad))
    bh = int(round(width * 0.65 + 2 * pad))
    # Rendu 2x supersampled pour des courbes parfaitement lisses
    hi = Image.new("RGBA", (bw * 2, bh * 2), (0, 0, 0, 0))
    dr = ImageDraw.Draw(hi)

    n = max(2, int(round(progress * len(CHIRP_PTS))))
    rgba = (*color, int(alpha))
    r = stroke  # rayon en coordonnées 2x (= sw / 2)
    for u, v in CHIRP_PTS[:n]:
        x = ((u - 32.0) * scale + bw / 2.0) * 2.0
        y = ((v - 32.0) * scale + bh / 2.0) * 2.0
        dr.ellipse((x - r, y - r, x + r, y + r), fill=rgba)

    lo = hi.resize((bw, bh), Image.Resampling.LANCZOS)
    overlay.alpha_composite(lo, (int(round(cx - bw / 2.0)), int(round(cy - bh / 2.0))))


def measure_tracked(draw, text, font, tracking=0.0):
    if not text:
        return 0.0
    if tracking == 0.0:
        return draw.textlength(text, font=font)
    return sum(draw.textlength(ch, font=font) for ch in text) + tracking * max(0, len(text) - 1)


def draw_text_tracked(draw, pos, text, font, fill, tracking=0.0, anchor=None):
    x, y = pos
    kw = {"anchor": anchor} if anchor else {}
    if tracking == 0.0:
        draw.text((x, y), text, font=font, fill=fill, **kw)
        return
    for i, ch in enumerate(text):
        draw.text((x, y), ch, font=font, fill=fill, **kw)
        x += draw.textlength(ch, font=font) + (tracking if i < len(text) - 1 else 0.0)


def draw_lockup(overlay, cx, cy, alpha=255, chirp_progress=1.0):
    """Lockup officiel `Chirp + ezCORE` centré sur (cx, cy), proportions exactes BRANDING.md / gen_brand.py."""
    if alpha <= 1:
        return
    dr = ImageDraw.Draw(overlay)
    f_ez = FONTS["ez"]
    f_core = FONTS["core"]

    # Mesures exactes de la capitale CORE et du signe Chirp (mark.bbox())
    cap_bb = f_core.getbbox("E", anchor="ls")  # (x0, -cap_h, x1, 0)
    cap_h = float(cap_bb[3] - cap_bb[1])
    bx0, by0, bx1, by1 = mark.bbox()
    mark_scale = cap_h / (by1 - by0)
    chirp_box_w = (bx1 - bx0) * mark_scale
    chirp_centerline_w = 48.0 * mark_scale
    gap = 0.55 * cap_h

    core_track = 0.04 * LOCKUP_SIZE
    ez_gap = 0.03 * LOCKUP_SIZE
    w_ez = dr.textlength("ez", font=f_ez)
    w_core = measure_tracked(dr, "CORE", f_core, tracking=core_track)

    total_w = chirp_box_w + gap + w_ez + ez_gap + w_core
    x0 = cx - total_w / 2.0
    baseline_y = cy + cap_h / 2.0

    # Signe Chirp centré verticalement sur la hauteur de capitale de CORE
    draw_chirp(
        overlay,
        x0 + chirp_box_w / 2.0,
        cy,
        chirp_centerline_w,
        progress=chirp_progress,
        alpha=alpha,
    )
    tx = x0 + chirp_box_w + gap
    col = (*GIVRE, int(alpha))
    dr.text((tx, baseline_y), "ez", font=f_ez, fill=col, anchor="ls")
    draw_text_tracked(dr, (tx + w_ez + ez_gap, baseline_y), "CORE", f_core, col, tracking=core_track, anchor="ls")


def fade_alpha(t_local, dur, fin=0.45, fout=0.45):
    a_in = ease_brand(t_local / fin) if fin > 0 else 1.0
    a_out = ease_brand((dur - t_local) / fout) if fout > 0 else 1.0
    return clamp01(min(a_in, a_out))


def apply_light_sweep(img, progress, intensity=0.42):
    """Balayage lumineux spéculaire diagonal soyeux sur un macro sombre (Acte 1)."""
    if progress <= -0.25 or progress >= 1.25 or intensity <= 0.005:
        return img
    arr = np.asarray(img, dtype=np.float32)
    h, w, _ = arr.shape
    # Grille basse résolution puis sur-échantillonnage implicite via coordonnées normalisées
    xs = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    ys = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    # Bande diagonale douce de gauche à droite
    diag = xs * 0.85 + ys * 0.25
    center = -0.15 + 1.40 * progress
    band = np.exp(-0.5 * ((diag - center) / 0.13) ** 2)
    # Enveloppe temporelle douce aux extrémités
    env = math.sin(math.pi * clamp01(progress)) ** 0.7
    boost = 1.0 + intensity * env * band[:, :, None]
    # Léger voile spéculaire Givre sur les reliefs existants (proportionnel à la luminance)
    out = np.clip(arr * boost, 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(out, mode="RGB")


def draw_lower_left_card(overlay, t_local, dur, kicker, title, body, mono_line=None, accent_dot=None, vignette=True):
    """Cartouche éditorial ultra-minimaliste en colonne gauche (x = 88..488, zéro chevauchement 3D)."""
    a = fade_alpha(t_local, dur, fin=0.55, fout=0.45)
    if a <= 0.01:
        return
    slide = int((1.0 - ease_brand(min(1.0, t_local / 0.65))) * 16)
    x = SAFE_X

    title_lines = title.split("\n")
    body_lines = body.split("\n")
    mono_lines = mono_line.split("\n") if mono_line else []

    # Ancre le bas du cartouche au-dessus de la marge basse (y ≈ 996) pour un équilibre éditorial constant
    block_h = (
        28  # kicker + espace
        + 14  # filet Ardoise
        + len(title_lines) * 44
        + 14
        + len(body_lines) * 30
        + (14 + len(mono_lines) * 22 if mono_lines else 0)
    )
    y = int(992 - block_h + slide)

    if vignette:
        # Dégradé Carbone discret localisé uniquement sous la colonne gauche
        grad = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        gdr = ImageDraw.Draw(grad)
        gdr.rectangle((0, max(540, y - 56), SAFE_X + LEFT_COL_MAX_W + 72, H), fill=(10, 10, 11, int(130 * a)))
        grad = grad.filter(ImageFilter.GaussianBlur(radius=55))
        overlay.alpha_composite(grad)

    dr = ImageDraw.Draw(overlay)

    # Ligne kicker + point optionnel (ex. Or pogo)
    kx = x
    if accent_dot is not None:
        r = 4
        dr.ellipse((kx, y + 5, kx + 2 * r, y + 5 + 2 * r), fill=(*accent_dot, int(255 * a)))
        kx += 18
    draw_text_tracked(dr, (kx, y), kicker.upper(), FONTS["mono"], (*CENDRE, int(235 * a)), tracking=1.6)

    # Filet fin Ardoise
    dr.line((x, y + 28, x + 48, y + 28), fill=(*ARDOISE, int(255 * a)), width=2)

    # Titre Archivo 125/800 capitales
    ty = y + 40
    for tline in title_lines:
        draw_text_tracked(dr, (x, ty), tline.upper(), FONTS["h2"], (*GIVRE, int(255 * a)), tracking=1.2)
        ty += 44

    # Phrase courte concrète
    by = ty + 10
    for line in body_lines:
        dr.text((x, by), line, font=FONTS["body"], fill=(*CENDRE, int(242 * a)))
        by += 30

    if mono_lines:
        my = by + 12
        for mline in mono_lines:
            draw_text_tracked(dr, (x, my), mline, FONTS["mono_sm"], (*CENDRE, int(205 * a)), tracking=1.0)
            my += 22


def draw_ble_pill(overlay, t_local, dur, y=114):
    """Indicateur discret `● BLE · CONNECTÉ` aligné marge droite, seul accent Or pogo de l'écran."""
    a = fade_alpha(t_local, dur, fin=0.5, fout=0.45)
    if a <= 0.01:
        return
    dr = ImageDraw.Draw(overlay)
    label = "BLE · CONNECTÉ"
    lw = measure_tracked(dr, label, FONTS["mono"], tracking=1.5)
    pw = int(round(lw + 64))
    ph = 42
    x = SAFE_RIGHT - pw
    dr.rounded_rectangle(
        (x, y, x + pw, y + ph),
        radius=ph // 2,
        fill=(*GRAPHITE, int(218 * a)),
        outline=(*ARDOISE, int(255 * a)),
        width=1,
    )
    pulse = 0.65 + 0.35 * math.sin(t_local * 4.5)
    dr.ellipse((x + 19, y + 16, x + 29, y + 26), fill=(*OR_POGO, int(255 * a * pulse)))
    draw_text_tracked(dr, (x + 41, y + 12), label, FONTS["mono"], (*GIVRE, int(242 * a)), tracking=1.5)


def draw_led_legend(overlay, t_local, dur, y=904):
    """Légende ultra-propre des 2 LED affleurantes alignée marge droite (hors hardware)."""
    a = fade_alpha(t_local, dur, fin=0.55, fout=0.45)
    if a <= 0.01:
        return
    dr = ImageDraw.Draw(overlay)
    items = [
        (LED_GREEN, "LED VERTE · ÉTAT & MESH"),
        (LED_RED, "LED ROUGE · CHARGE"),
    ]
    max_w = max(measure_tracked(dr, lbl, FONTS["mono"], tracking=1.2) for _, lbl in items)
    x = int(SAFE_RIGHT - max_w - 24)
    for i, (col, label) in enumerate(items):
        yy = y + i * 36
        dr.ellipse((x, yy + 4, x + 10, yy + 14), fill=(*col, int(255 * a)))
        draw_text_tracked(dr, (x + 22, yy), label, FONTS["mono"], (*CENDRE, int(232 * a)), tracking=1.2)


def draw_opensource_specs(overlay, t_local, dur, x=1448, y=220):
    """Colonne technique façon Teenage Engineering à droite (x = 1448..1832, 0 chevauchement 3D)."""
    a = fade_alpha(t_local, dur, fin=0.5, fout=0.45)
    if a <= 0.01:
        return
    dr = ImageDraw.Draw(overlay)
    rows = [
        ("MCU + BLE", "Seeed XIAO nRF52840"),
        ("RADIO LORA", "Wio-SX1262 · EU868"),
        ("BATTERIE", "LiPo 702030 · 400 mAh"),
        ("PCB", "36 × 24 mm · 2 couches"),
        ("BOÎTIER", "PA12 MJF · 9,96 mm"),
        ("FIRMWARE", "MeshCore officiel"),
    ]
    col_w = SAFE_RIGHT - x  # 384 px
    for i, (k, v) in enumerate(rows):
        delay = i * 0.14
        ai = a * ease_brand((t_local - delay) / 0.45)
        if ai <= 0.01:
            continue
        yy = y + i * 76
        dr.line((x, yy, x + col_w, yy), fill=(*ARDOISE, int(210 * ai)), width=1)
        draw_text_tracked(dr, (x, yy + 12), k, FONTS["mono_sm"], (*CENDRE, int(215 * ai)), tracking=1.6)
        dr.text((x, yy + 35), v, font=FONTS["spec_val"], fill=(*GIVRE, int(246 * ai)))


def draw_top_brand_watermark(overlay, alpha=135):
    """Discret repère de marque haut-gauche aligné sur SAFE_X."""
    if alpha <= 1:
        return
    draw_chirp(overlay, SAFE_X + 22, 66, 44, progress=1.0, alpha=alpha)


def draw_act_index(overlay, index, total=6, alpha=215, vignette=False):
    """Index éditorial minimal `01 / 06` en haut-droite en Cendre #8E8D89."""
    if alpha <= 1:
        return
    if vignette:
        grad = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        gdr = ImageDraw.Draw(grad)
        gdr.rectangle((SAFE_RIGHT - 160, 0, W, 128), fill=(10, 10, 11, int(135 * (alpha / 215.0))))
        grad = grad.filter(ImageFilter.GaussianBlur(radius=42))
        overlay.alpha_composite(grad)
    dr = ImageDraw.Draw(overlay)
    text = f"{index:02d} / {total:02d}"
    tw = measure_tracked(dr, text, FONTS["mono_sm"], tracking=2.0)
    draw_text_tracked(dr, (SAFE_RIGHT - tw, 58), text, FONTS["mono_sm"], (*CENDRE, int(alpha)), tracking=2.0)


def draw_progress_bar(overlay, t):
    """Fine barre de progression 2 px en pied d'image (piste Ardoise #2B2B2E, avance Givre #ECECEA)."""
    a = fade_alpha(t, DURATION, fin=0.8, fout=0.9)
    if a <= 0.01:
        return
    dr = ImageDraw.Draw(overlay)
    y0 = H - 2
    dr.rectangle((0, y0, W, H), fill=(*ARDOISE, int(175 * a)))
    fill_w = int(round(W * clamp01(t / DURATION)))
    if fill_w > 0:
        dr.rectangle((0, y0, fill_w, H), fill=(*GIVRE, int(225 * a)))


# ------------------------------------------------------------------ Bande-son minimaliste + Foley
def generate_soundtrack(wav_path):
    """Synthétise une bande-son cinématique ultra-sobre (48 kHz stéréo) sans aucune dépendance externe."""
    sr = 48000
    n = int(DURATION * sr)
    t = np.linspace(0.0, DURATION, n, endpoint=False, dtype=np.float64)

    # 1. Nappe sombre minimaliste (accord ouvert D2 / A2 / E3 très doux, respire lentement)
    lfo1 = 0.72 + 0.28 * np.sin(2.0 * np.pi * 0.085 * t)
    lfo2 = 0.78 + 0.22 * np.sin(2.0 * np.pi * 0.055 * t + 1.2)
    drone_l = (
        0.22 * np.sin(2.0 * np.pi * 73.42 * t) * lfo1
        + 0.11 * np.sin(2.0 * np.pi * 110.00 * t + 0.2) * lfo2
        + 0.05 * np.sin(2.0 * np.pi * 164.81 * t) * lfo1
        + 0.025 * np.sin(2.0 * np.pi * 220.00 * t + 0.5) * lfo2
    )
    drone_r = (
        0.22 * np.sin(2.0 * np.pi * 73.42 * t + 0.08) * lfo1
        + 0.11 * np.sin(2.0 * np.pi * 110.18 * t) * lfo2
        + 0.05 * np.sin(2.0 * np.pi * 164.81 * t + 0.35) * lfo1
        + 0.025 * np.sin(2.0 * np.pi * 220.30 * t) * lfo2
    )

    # Montée harmonique douce sur l'éclaté Open Source (44.5s – 52.5s)
    swell_env = np.exp(-0.5 * ((t - 48.2) / 3.4) ** 2)
    shimmer = 0.045 * swell_env * (
        np.sin(2.0 * np.pi * 293.66 * t) + 0.6 * np.sin(2.0 * np.pi * 440.0 * t)
    )
    drone_l += shimmer
    drone_r += shimmer * 0.96

    # 2. Signature sonore LoRa Chirp (onde montante pure + harmonique) à 0.30s et écho doux à 54.5s
    def add_chirp(buf_l, buf_r, start_s, dur_s, f0, f1, amp):
        i0 = int(start_s * sr)
        m = int(dur_s * sr)
        if i0 + m > n:
            return
        lt = np.linspace(0.0, dur_s, m, endpoint=False)
        u = lt / dur_s
        # Phase quadratique (vrai chirp linéaire en fréquence !)
        phase = 2.0 * np.pi * (f0 * lt + 0.5 * (f1 - f0) * lt * u)
        env = np.sin(np.pi * u) ** 1.4
        sig = amp * env * (0.8 * np.sin(phase) + 0.2 * np.sin(2.0 * phase))
        buf_l[i0 : i0 + m] += sig
        buf_r[i0 : i0 + m] += sig * 0.95

    add_chirp(drone_l, drone_r, 0.35, 0.90, 290.0, 980.0, 0.14)
    add_chirp(drone_l, drone_r, OUTRO_LOCKUP_START, 0.90, 290.0, 980.0, 0.09)

    # 3. Micro-impulsion douce sur « BLE · CONNECTÉ » (13.55s)
    add_chirp(drone_l, drone_r, 13.55, 0.22, 660.0, 880.0, 0.055)

    # 4. Clic magnétique tactile sur le dock à 24° (exact f_click : u = 0.55 de dock_drop = 37.91 s)
    c0 = int(round(DOCK_CLICK_TIME * sr))
    cm = int(0.12 * sr)
    ct = np.linspace(0.0, 0.12, cm, endpoint=False)
    click = (
        0.24 * np.exp(-ct * 75.0) * np.sin(2.0 * np.pi * 165.0 * ct)
        + 0.14 * np.exp(-ct * 160.0) * np.sin(2.0 * np.pi * 1450.0 * ct)
        + 0.08 * np.exp(-ct * 220.0) * np.sin(2.0 * np.pi * 3100.0 * ct)
    )
    drone_l[c0 : c0 + cm] += click
    drone_r[c0 : c0 + cm] += click

    # Fondu d'entrée / sortie propre
    fin = np.minimum(1.0, t / 0.6)
    fout = np.minimum(1.0, (DURATION - t) / 1.8)
    env_master = fin * fout
    left = np.tanh(drone_l * env_master * 1.1) * 0.62
    right = np.tanh(drone_r * env_master * 1.1) * 0.62

    stereo = np.stack([left, right], axis=1)
    pcm = np.clip(stereo * 32767.0, -32767, 32767).astype(np.int16)
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    print(f"[Audio] Bande-son générée : {wav_path}")


# ------------------------------------------------------------------ Rendu frame par frame
def render_frame(t, stills, scroll_seq, dock_seq, carbone_bg):
    """Compose une frame Full HD 1920x1080 à l'instant t (secondes)."""
    def blend_black(img, factor):
        if factor >= 0.999:
            return img
        if factor <= 0.001:
            return carbone_bg.copy()
        return Image.blend(carbone_bg, img, factor)

    base = carbone_bg.copy()
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov)

    # ---- ACTE 1 (0.0 – 5.0 s) : Ouverture Physique → Vectoriel Chirp + Lockup ----
    if t < 5.0:
        fade_out = 1.0 - ease_brand((t - 4.25) / 0.75)

        # Phase A (0.0 – 2.25 s) : macro_chirp sombre + balayage spéculaire soyeux sur le Chirp embouti
        if t < 2.25:
            macro_in = ease_brand(t / 0.55)
            macro_out = 1.0 - ease_brand((t - 1.25) / 0.95)
            macro_vis = clamp01(macro_in * macro_out) * 0.44
            if macro_vis > 0.005:
                bg = ken_burns(
                    stills["macro_chirp"],
                    t / 2.25,
                    zoom0=1.08,
                    zoom1=1.18,
                    pan0=(-0.03, -0.02),
                    pan1=(0.01, 0.01),
                )
                sweep_p = (t - 0.12) / 1.35
                bg = apply_light_sweep(bg, sweep_p, intensity=0.55)
                base = blend_black(bg, macro_vis)

        # Phase B (0.35 – 1.85 s) : tracé vectoriel du Chirp (900 ms) puis fondu vers le lockup complet
        chirp_p = ease_brand((t - 0.35) / 0.90)
        solo_fade = 1.0 - ease_brand((t - 1.45) / 0.40)
        if solo_fade > 0.01 and chirp_p > 0.005:
            draw_chirp(ov, W / 2, H / 2 - 14, 210, progress=chirp_p, alpha=int(255 * solo_fade * fade_out))

        # Phase C (1.55 – 5.0 s) : Lockup officiel Chirp + ezCORE + signature
        if t >= 1.50:
            a_lock = ease_brand((t - 1.50) / 0.55) * fade_out
            draw_lockup(ov, W / 2, H / 2 - 22, alpha=int(255 * a_lock), chirp_progress=1.0)
            a_tag = ease_brand((t - 2.00) / 0.55) * fade_out
            sub = "Le réseau, sans le réseau."
            sw = dr.textlength(sub, font=FONTS["sub"])
            dr.text(((W - sw) / 2, H / 2 + 44), sub, font=FONTS["sub"], fill=(*CENDRE, int(235 * a_tag)))

    # ---- ACTE 2 (5.0 – 12.5 s) : Révélation 3D Face Commande (01 / 06) ----
    elif t < 12.5:
        tl, dur = t - 5.0, 7.5
        u = 0.0 + 0.25 * ease_in_out(tl / dur)
        base = scroll_seq.sample(u)
        base = blend_black(base, fade_alpha(tl, dur, fin=0.65, fout=0.55))
        a_hdr = fade_alpha(tl, dur, 0.5, 0.5)
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 1, 6, alpha=int(215 * a_hdr))
        draw_lower_left_card(
            ov, tl, dur,
            kicker="Porte-clés MeshCore",
            title="Hors réseau",
            body="Envoie un message sans 4G ni Wi-Fi.\nRelié de poche en poche sur\nplusieurs kilomètres.",
            mono_line="LoRa EU868 · BLE · 43 × 52,5 × 9,96 mm",
            vignette=False,
        )

    # ---- ACTE 3 (12.5 – 20.0 s) : Connexion Facile BLE + App (02 / 06) ----
    elif t < 20.0:
        tl, dur = t - 12.5, 7.5
        base = ken_burns(stills["macro_chirp"], tl / dur, zoom0=1.02, zoom1=1.12, pan0=(-0.02, 0.0), pan1=(0.02, -0.02))
        base = blend_black(base, fade_alpha(tl, dur, fin=0.6, fout=0.55))
        a_hdr = fade_alpha(tl, dur, 0.4, 0.4)
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 2, 6, alpha=int(215 * a_hdr), vignette=True)
        draw_ble_pill(ov, tl - 0.5, dur - 0.5)
        draw_lower_left_card(
            ov, tl, dur,
            kicker="Connexion facile",
            title="Appairé en\nun instant",
            body="Connecté en Bluetooth à ton téléphone.\nTu écris comme d'habitude —\nezCORE transmet en LoRa.",
            mono_line="App compagnon · Zéro abonnement",
        )

    # ---- ACTE 4 (20.0 – 27.5 s) : LED d'affichage & Bouton tactile (03 / 06) ----
    elif t < 27.5:
        tl, dur = t - 20.0, 7.5
        base = ken_burns(stills["hero_control"], tl / dur, zoom0=1.02, zoom1=1.12, pan0=(0.01, 0.01), pan1=(-0.01, -0.01))
        base = blend_black(base, fade_alpha(tl, dur, fin=0.6, fout=0.55))
        a_hdr = fade_alpha(tl, dur, 0.4, 0.4)
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 3, 6, alpha=int(215 * a_hdr), vignette=True)
        draw_led_legend(ov, tl - 0.3, dur - 0.3)
        draw_lower_left_card(
            ov, tl, dur,
            kicker="Interface calme",
            title="Un bouton.\nDeux LED.",
            body="Bouton mat dans la même matière,\nrepérable au doigt. Deux points\naffleurants : charge et état mesh.",
            mono_line="Appui 3 s ON/OFF · Double appui advert",
        )

    # ---- ACTE 5 (27.5 – 34.5 s) : Contacts Or pogo & Finesse (04 / 06) ----
    elif t < 34.5:
        tl, dur = t - 27.5, 7.0
        if tl < 3.6:
            u = 0.25 + 0.22 * ease_in_out(tl / 3.6)
            base = scroll_seq.sample(u)
            base = blend_black(base, fade_alpha(tl, 3.6, fin=0.5, fout=0.35))
            use_vig = False
        else:
            sl = tl - 3.6
            base = ken_burns(stills["macro_pogo"], sl / 3.4, zoom0=1.0, zoom1=1.10, pan0=(0.0, 0.0), pan1=(0.0, -0.02))
            base = blend_black(base, fade_alpha(sl, 3.4, fin=0.35, fout=0.5))
            use_vig = True
        a_hdr = fade_alpha(tl, dur, 0.4, 0.4)
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 4, 6, alpha=int(215 * a_hdr), vignette=use_vig)
        draw_lower_left_card(
            ov, tl, dur,
            kicker="Contacts magnétiques",
            title="Quatre points\nd'or",
            body="Aucun port USB sur le porte-clés.\nLes aimants guident la connexion\ndans le bon sens.",
            mono_line="Pogo 4 pts ENIG · PA12 lissé vapeur",
            vignette=use_vig,
        )

    # ---- ACTE 6 (34.5 – 44.5 s) : Dock 24° Plug & Play PC + Nomade (05 / 06) ----
    elif t < 44.5:
        tl, dur = t - ACT6_START, 10.0
        a_hdr = fade_alpha(tl, dur, 0.4, 0.4)
        if tl < 6.8:
            # Échantillonnage linéaire : préserve le snap Bézier 3D et cale u = 0.55 exactement à 37.91 s
            u = clamp01(tl / DOCK_ANIM_DUR)
            base = dock_seq.sample(u)
            base = blend_black(base, fade_alpha(tl, 6.8, fin=0.55, fout=0.45))
            dock_connected = tl >= (DOCK_CLICK_U * DOCK_ANIM_DUR)
            draw_lower_left_card(
                ov, tl, 6.8,
                kicker="Dock de bureau 24°",
                title="Plug & Play PC",
                body="Pose-le dans la fente. Il se plaque\ntout seul : charge, série USB et\nflash UF2 sans rien ouvrir.",
                mono_line="USB-C · CHARGE · SÉRIE · FLASH UF2",
                accent_dot=OR_POGO if dock_connected else None,
            )
        else:
            nl = tl - 6.8
            base = ken_burns(stills["nomade_hero"], nl / 3.2, zoom0=1.02, zoom1=1.10)
            base = blend_black(base, fade_alpha(nl, 3.2, fin=0.4, fout=0.5))
            draw_lower_left_card(
                ov, nl, 3.2,
                kicker="Adaptateur nomade",
                title="Aimanté\npartout",
                body="Le même pogo magnétique en\nformat poche. Glisse dans un sac,\nse détache d'un geste.",
                mono_line="29,5 × 22,3 × 10,5 mm · USB-C direct",
            )
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 5, 6, alpha=int(215 * a_hdr))

    # ---- ACTE 7 (44.5 – 52.5 s) : 100 % Open Source — Éclaté 3D (06 / 06) ----
    elif t < 52.5:
        tl, dur = t - 44.5, 8.0
        u = 0.48 + 0.30 * ease_in_out(tl / dur)
        base = scroll_seq.sample(u)
        base = blend_black(base, fade_alpha(tl, dur, fin=0.55, fout=0.55))
        a_hdr = fade_alpha(tl, dur, 0.4, 0.4)
        draw_top_brand_watermark(ov, alpha=int(145 * a_hdr))
        draw_act_index(ov, 6, 6, alpha=int(215 * a_hdr))
        draw_opensource_specs(ov, tl - 0.35, dur - 0.35)
        draw_lower_left_card(
            ov, tl, dur,
            kicker="Matériel ouvert",
            title="100 % Open\nSource",
            body="Schéma, PCB, STEP, dock et firmware :\nconstruis-le toi-même ou\nprécommande-le assemblé.",
            mono_line="KiCad · CadQuery · MeshCore · GitHub",
            vignette=False,
        )

    # ---- ACTE 8 (52.5 – 60.0 s) : Refermeture & Outro Précommande ----
    else:
        tl, dur = t - 52.5, 7.5
        if tl < 2.2:
            u = 0.78 + 0.22 * ease_in_out(tl / 2.2)
            base = scroll_seq.sample(u)
            base = blend_black(base, fade_alpha(tl, 2.2, fin=0.4, fout=0.6))
        else:
            ol = tl - 2.2
            odur = dur - 2.2
            a = fade_alpha(ol, odur, fin=0.65, fout=0.85)
            chirp_p = ease_brand(ol / 0.90)
            draw_lockup(ov, W / 2, H / 2 - 48, alpha=int(255 * a), chirp_progress=chirp_p)

            a2 = fade_alpha(max(0.0, ol - 0.45), odur - 0.45, fin=0.55, fout=0.85)
            sub = "Le réseau, sans le réseau."
            sw = dr.textlength(sub, font=FONTS["sub"])
            dr.text(((W - sw) / 2, H / 2 + 20), sub, font=FONTS["sub"], fill=(*GIVRE, int(230 * a2)))

            # Filet Ardoise + ligne précommande / open source
            dr.line((W / 2 - 140, H / 2 + 78, W / 2 + 140, H / 2 + 78), fill=(*ARDOISE, int(255 * a2)), width=1)
            cta = "PRÉCOMMANDE OUVERTE  ·  SOURCES SUR GITHUB"
            cw = measure_tracked(dr, cta, FONTS["mono"], tracking=1.6)
            draw_text_tracked(
                dr, ((W - cw) / 2, H / 2 + 102), cta, FONTS["mono"], (*CENDRE, int(235 * a2)), tracking=1.6
            )

    # Barre de progression 2 px en pied d'image
    draw_progress_bar(ov, t)

    return Image.alpha_composite(base.convert("RGBA"), ov).convert("RGB")


def render_commercial():
    print("=== Chargement des assets HD ===")
    stills = {
        name: load_still_rgb(name)
        for name in ("hero_control", "macro_chirp", "macro_pogo", "profile_groove", "dock_hero", "nomade_hero")
    }
    scroll_seq = SeqCache(load_sequence_paths(SCROLL_DIR))
    dock_seq = SeqCache(load_sequence_paths(DOCK_DIR))

    wav_path = os.path.join(OUT_DIR, "ezcore_commercial_audio.wav")
    generate_soundtrack(wav_path)

    out_mp4 = os.path.join(OUT_DIR, "ezcore_commercial_1080p.mp4")
    cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
        "-i", "-",
        "-i", wav_path,
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-crf", "17", "-preset", "medium",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart",
        "-shortest",
        out_mp4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    carbone_bg = Image.new("RGB", (W, H), CARBONE)

    print(f"=== Encodage Full HD 1920x1080 ({TOTAL_FRAMES} frames / {DURATION:.0f}s) ===")
    for fidx in range(TOTAL_FRAMES):
        t = fidx / FPS
        frame = render_frame(t, stills, scroll_seq, dock_seq, carbone_bg)
        proc.stdin.write(frame.tobytes())
        if (fidx + 1) % 300 == 0:
            print(f"  {fidx + 1}/{TOTAL_FRAMES} frames ({(fidx + 1) / TOTAL_FRAMES * 100:.0f} %)")

    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg a échoué avec le code {rc}")
    print(f"\n[OK] Vidéo commerciale Full HD prête : {out_mp4}")


if __name__ == "__main__":
    render_commercial()

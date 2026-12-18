#!/usr/bin/env python3
"""Standalone Full HD (1920x1080 @ 60fps, 6.0s) logo reveal animation for ezCORE.

Strict adherence to /home/arthur/Documents/ezCore/brand/BRANDING.md:
  - Palette: Carbone #0A0A0B, Graphite #151517, Ardoise #2B2B2E,
             Cendre #8E8D89, Givre #ECECEA, rare Or pogo #C9A54C glint.
  - Geometry: exact LoRa up-chirp from brand/mark.py (points(240)),
              supersampled anti-aliasing, round caps and joins.
  - Typography: brand/fonts/Archivo[wdth,wght].ttf
                `ez` (wdth=100, wght=300), `CORE` (wdth=125, wght=800, +0.04em),
                signature `Le réseau, sans le réseau.` (wdth=100, wght=400).
  - Lockup: Chirp on the left, height = cap height of CORE, gap = 0.55x cap height.

Choreography (360 frames @ 60 fps = 6.00 s):
  0.00s - 1.80s : Studio light sweep gliding L->R across the real 3D PA12 debossed
                  Chirp (macro_chirp.png), seamlessly vignetted into #0A0A0B.
  1.60s - 2.70s : Seamless emergence of pure Givre #ECECEA vector Chirp tracing
                  L->R in 900 ms with cubic-bezier(0.22, 1, 0.36, 1) easing +
                  warm ascending 48 kHz stereo LoRa chirp audio sweep.
  2.70s - 3.50s : Chirp glides smoothly left into official lockup position while
                  `ezCORE` reveals cleanly via horizontal mask/slide + fade.
  3.50s - 5.20s : Calm hold with Ardoise hairline divider + Cendre signature.
  5.20s - 6.00s : Clean fade back to Carbone #0A0A0B.
"""

from __future__ import annotations

import math
import os
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Paths & Brand imports
# ---------------------------------------------------------------------------
ROOT = Path("/home/arthur/Documents/ezCore")
BRAND_DIR = ROOT / "brand"
RENDERS_OUT = ROOT / "renders" / "out"
MACRO_CHIRP_PATH = RENDERS_OUT / "stills" / "web" / "macro_chirp.png"
FONT_PATH = BRAND_DIR / "fonts" / "Archivo[wdth,wght].ttf"

OUT_MP4 = RENDERS_OUT / "ezcore_logo_reveal_1080p.mp4"
OUT_WEBM = RENDERS_OUT / "ezcore_logo_reveal_1080p.webm"

sys.path.insert(0, str(BRAND_DIR))
import mark  # noqa: E402

# ---------------------------------------------------------------------------
# Video & Palette constants
# ---------------------------------------------------------------------------
W, H = 1920, 1080
FPS = 60
DURATION = 6.0
N_FRAMES = int(round(DURATION * FPS))  # 360

CARBONE = (10, 10, 11)       # #0A0A0B
GRAPHITE = (21, 21, 23)      # #151517
ARDOISE = (43, 43, 46)       # #2B2B2E
CENDRE = (142, 141, 137)     # #8E8D89
GIVRE = (236, 236, 234)      # #ECECEA
OR_POGO = (201, 165, 76)     # #C9A54C

CARBONE_F = np.array(CARBONE, dtype=np.float32)

# Brand lockup ratios (from brand/gen_brand.py)
CORE_TRACK_EM = 0.04
EZ_GAP_EM = 0.03
MARK_GAP_CAP = 0.55

# Layout parameters (1920x1080)
WORDMARK_FONT_SIZE = 140      # gives CORE cap height ~97 px, total lockup ~880 px wide
LOCKUP_CENTER_Y = 508.0       # optical center slightly above 540 to balance signature below
SOLO_CHIRP_SCALE = 1.32       # solo Chirp is 1.32x lockup height before gliding into lockup

# QA timestamps (seconds)
QA_TIMES = [1.0, 2.2, 3.8, 4.8]


# ---------------------------------------------------------------------------
# Easing utilities
# ---------------------------------------------------------------------------
def clamp01(x: float) -> float:
    return 0.0 if x <= 0.0 else (1.0 if x >= 1.0 else x)


def smoothstep(t: float) -> float:
    t = clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def cubic_bezier(t: float, x1: float, y1: float, x2: float, y2: float) -> float:
    """Exact CSS cubic-bezier(x1, y1, x2, y2) solver via Newton-Raphson."""
    t = clamp01(t)
    if t <= 0.0:
        return 0.0
    if t >= 1.0:
        return 1.0
    # Solve B_x(u) = t for u in [0, 1]
    u = t
    for _ in range(8):
        om = 1.0 - u
        bx = 3.0 * om * om * u * x1 + 3.0 * om * u * u * x2 + u * u * u
        dbx = 3.0 * om * om * x1 + 6.0 * om * u * (x2 - x1) + 3.0 * u * u * (1.0 - x2)
        if abs(dbx) < 1e-7:
            break
        u = clamp01(u - (bx - t) / dbx)
    om = 1.0 - u
    return 3.0 * om * om * u * y1 + 3.0 * om * u * u * y2 + u * u * u


def ease_brand(t: float) -> float:
    """Official ezCORE motion curve: cubic-bezier(0.22, 1, 0.36, 1)."""
    return cubic_bezier(t, 0.22, 1.0, 0.36, 1.0)


def ease_in_out_cubic(t: float) -> float:
    t = clamp01(t)
    if t < 0.5:
        return 4.0 * t * t * t
    return 1.0 - ((-2.0 * t + 2.0) ** 3) / 2.0


# ---------------------------------------------------------------------------
# Phase 1: 3D PA12 Debossed Chirp Asset & Light Sweep
# ---------------------------------------------------------------------------
def prepare_macro_plate() -> tuple[np.ndarray, np.ndarray]:
    """Load macro_chirp.png, tightly center on the debossed Chirp, dark-grade
    to match PA12 Carbone aesthetic, and build a seamless elliptical vignette mask.

    Returns:
      plate_rgb: (H, W, 3) float32 in [0, 255]
      vignette:  (H, W, 1) float32 in [0, 1]
    """
    src = Image.open(MACRO_CHIRP_PATH).convert("RGB")
    sw, sh = src.size  # 2400 x 1800

    # Debossed Chirp center measured in macro_chirp.png: (881.5, 623.0), size 573x206
    cx_src, cy_src = 882.0, 623.0

    # Crop a 1536x864 (16:9) window centered on the deboss -> 1.25x gentle macro scale to 1920x1080.
    # Deboss becomes ~716x257 px, centered on (960, LOCKUP_CENTER_Y).
    crop_w, crop_h = 1536.0, 864.0
    # Shift crop slightly in Y so deboss lands at LOCKUP_CENTER_Y instead of H/2
    y_shift_src = (H / 2.0 - LOCKUP_CENTER_Y) * (crop_h / H)
    left = cx_src - crop_w / 2.0
    top = (cy_src + y_shift_src) - crop_h / 2.0
    crop = src.crop((left, top, left + crop_w, top + crop_h)).resize(
        (W, H), Image.Resampling.LANCZOS
    )

    arr = np.asarray(crop, dtype=np.float32) / 255.0

    # Subtle neutral desaturation so the PA12 shell reads strictly Carbone/Graphite/Givre
    lum = 0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]
    arr = 0.85 * lum[..., None] + 0.15 * arr

    # Dark moody studio grade: crush mid-lows slightly while preserving crisp specular bevels
    arr = np.clip(arr, 0.0, 1.0)
    graded = np.power(arr, 1.85) * 0.88

    # Tight elliptical vignette centered on the deboss (completely hides lanyard hole, LEDs, button)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = (xx - W / 2.0) / 470.0
    dy = (yy - LOCKUP_CENTER_Y) / 215.0
    r2 = dx * dx + dy * dy
    # Smooth super-Gaussian falloff that hits exact 0 well before LEDs/lanyard
    vignette = np.exp(-2.1 * (r2 ** 1.45))
    vignette = np.clip((vignette - 0.015) / 0.985, 0.0, 1.0)
    vignette = vignette[..., None]

    return (graded * 255.0).astype(np.float32), vignette.astype(np.float32)


def render_macro_sweep_frame(
    t: float,
    plate_rgb: np.ndarray,
    vignette: np.ndarray,
    xx_norm: np.ndarray,
    yy_norm: np.ndarray,
) -> np.ndarray:
    """Render Phase 1 (0.0s - 1.8s): studio light sweep across 3D debossed Chirp."""
    out = np.empty((H, W, 3), dtype=np.float32)
    out[:] = CARBONE_F

    if t <= 0.12 or t >= 1.85:
        return out

    # Overall envelope: gentle rise 0.15 -> 0.55, hold, dissolve 1.35 -> 1.82
    env_in = smoothstep((t - 0.15) / 0.40)
    env_out = 1.0 - smoothstep((t - 1.32) / 0.50)
    env = env_in * env_out
    if env <= 1e-4:
        return out

    # Sweep progress: glides smoothly left-to-right across the deboss
    p = clamp01((t - 0.16) / 1.56)
    p_ease = cubic_bezier(p, 0.25, 0.1, 0.25, 1.0)
    # Sweep center x in normalized coords [-0.30 .. +0.30] around center
    cx = -0.30 + 0.60 * p_ease

    # Angled studio softbox light bar (~16 deg tilt matching deboss perspective)
    dist_line = (xx_norm - cx) + 0.28 * yy_norm
    # Primary soft linear beam + subtle broader radial spill
    beam = np.exp(-((dist_line / 0.165) ** 2))
    radial = np.exp(-(((xx_norm - cx) / 0.26) ** 2 + (yy_norm / 0.20) ** 2))
    light_mask = (0.80 * beam + 0.36 * radial) * vignette[..., 0] * env

    # Subtle micro-specular boost on the bright bevel highlights inside the beam
    # Keep Carbone floor strictly >= #0A0A0B
    spec_boost = 1.0 + 0.32 * beam * env
    lit = CARBONE_F + (plate_rgb * spec_boost[..., None] - CARBONE_F) * np.clip(
        light_mask[..., None], 0.0, 1.0
    )
    return np.clip(lit, CARBONE_F, 255.0)


# ---------------------------------------------------------------------------
# Phase 2 & 3: Exact Vector Chirp (mark.py points(240), supersampled)
# ---------------------------------------------------------------------------
class ChirpRenderer:
    """High-precision supersampled renderer for ezCORE's exact mark.py Chirp."""

    def __init__(self, n_samples: int = 240):
        self.pts_grid = np.array(mark.points(n_samples), dtype=np.float64)
        self.bx0, self.by0, self.bx1, self.by1 = mark.bbox()
        self.grid_w = self.bx1 - self.bx0
        self.grid_h = self.by1 - self.by0
        self.grid_cx = 0.5 * (self.bx0 + self.bx1)
        self.grid_cy = 0.5 * (self.by0 + self.by1)

        # Cumulative arc length normalized to [0, 1]
        diffs = np.diff(self.pts_grid, axis=0)
        seg_lens = np.hypot(diffs[:, 0], diffs[:, 1])
        cum = np.concatenate(([0.0], np.cumsum(seg_lens)))
        self.arc_norm = cum / cum[-1]

    def sample_partial(self, progress: float) -> tuple[np.ndarray, tuple[float, float]]:
        """Return grid-space polyline up to normalized arc-length `progress` and tip point."""
        p = clamp01(progress)
        if p <= 0.0:
            return self.pts_grid[:1], (float(self.pts_grid[0, 0]), float(self.pts_grid[0, 1]))
        if p >= 1.0:
            return self.pts_grid, (float(self.pts_grid[-1, 0]), float(self.pts_grid[-1, 1]))

        idx = int(np.searchsorted(self.arc_norm, p, side="right")) - 1
        idx = max(0, min(idx, len(self.pts_grid) - 2))
        s0, s1 = self.arc_norm[idx], self.arc_norm[idx + 1]
        frac = (p - s0) / max(s1 - s0, 1e-12)
        tip = self.pts_grid[idx] * (1.0 - frac) + self.pts_grid[idx + 1] * frac
        sub = np.vstack([self.pts_grid[: idx + 1], tip[None, :]])
        return sub, (float(tip[0]), float(tip[1]))

    def render_rgba(
        self,
        height_px: float,
        progress: float,
        color: tuple[int, int, int] = GIVRE,
        alpha: float = 1.0,
        glint_strength: float = 0.0,
        ss: int = 3,
    ) -> tuple[Image.Image, float, float]:
        """Render the Chirp at exact outer height `height_px` with `ss`x supersampling.

        Returns (rgba_img, center_offset_x, center_offset_y) where center_offset is
        the position of the mark's bbox center inside `rgba_img`.
        """
        scale = height_px / self.grid_h
        width_px = self.grid_w * scale
        stroke_px = mark.STROKE * scale

        # Generous padding for round caps + optional subtle tip glint
        pad = int(math.ceil(stroke_px * 1.4 + 24))
        out_w = int(math.ceil(width_px)) + 2 * pad
        out_h = int(math.ceil(height_px)) + 2 * pad
        cx_out = out_w / 2.0
        cy_out = out_h / 2.0

        if progress <= 1e-4 or alpha <= 1e-4:
            return Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0)), cx_out, cy_out

        # Build mask at `ss`x supersampling for pristine round caps & joins
        hi_w, hi_h = out_w * ss, out_h * ss
        mask = Image.new("L", (hi_w, hi_h), 0)
        draw = ImageDraw.Draw(mask)

        pts_grid, tip_grid = self.sample_partial(progress)
        # Map grid coordinates -> hi-res pixel coordinates
        xs = ((pts_grid[:, 0] - self.grid_cx) * scale + cx_out) * ss
        ys = ((pts_grid[:, 1] - self.grid_cy) * scale + cy_out) * ss
        r = 0.5 * stroke_px * ss

        # Draw exact capsule for each segment (perpendicular quad + round end disks)
        for i in range(len(xs) - 1):
            x0, y0 = float(xs[i]), float(ys[i])
            x1, y1 = float(xs[i + 1]), float(ys[i + 1])
            dx, dy = x1 - x0, y1 - y0
            seg_l = math.hypot(dx, dy)
            if seg_l > 1e-6:
                nx, ny = -dy / seg_l * r, dx / seg_l * r
                draw.polygon(
                    [
                        (x0 + nx, y0 + ny),
                        (x1 + nx, y1 + ny),
                        (x1 - nx, y1 - ny),
                        (x0 - nx, y0 - ny),
                    ],
                    fill=255,
                )
            draw.ellipse((x0 - r, y0 - r, x0 + r, y0 + r), fill=255)
        # Final cap
        xf, yf = float(xs[-1]), float(ys[-1])
        draw.ellipse((xf - r, yf - r, xf + r, yf + r), fill=255)

        mask_1x = mask.resize((out_w, out_h), Image.Resampling.LANCZOS)
        mask_arr = (np.asarray(mask_1x, dtype=np.float32) / 255.0) * clamp01(alpha)

        rgba = np.zeros((out_h, out_w, 4), dtype=np.float32)
        rgba[..., 0] = color[0]
        rgba[..., 1] = color[1]
        rgba[..., 2] = color[2]
        rgba[..., 3] = mask_arr * 255.0

        # Subtle rare Or pogo #C9A54C micro-glint right at the active drawing tip
        if glint_strength > 1e-3 and 0.02 < progress < 0.995:
            tx = (tip_grid[0] - self.grid_cx) * scale + cx_out
            ty = (tip_grid[1] - self.grid_cy) * scale + cy_out
            yy, xx = np.mgrid[0:out_h, 0:out_w].astype(np.float32)
            d2 = (xx - tx) ** 2 + (yy - ty) ** 2
            # Whisper-subtle warm Or pogo micro-glint right at the active tip (keeps stroke pure Givre)
            halo = np.exp(-d2 / (2.0 * (stroke_px * 0.95) ** 2)) * 0.13 * glint_strength * alpha
            core = np.exp(-d2 / (2.0 * (stroke_px * 0.35) ** 2)) * 0.22 * glint_strength * alpha

            # Blend warm glint onto stroke core
            for c_idx in range(3):
                rgba[..., c_idx] = rgba[..., c_idx] * (1.0 - core) + OR_POGO[c_idx] * core

            # Additive-like soft halo where alpha is low
            halo_a = np.clip(halo, 0.0, 1.0)
            out_a = np.clip(mask_arr + halo_a * (1.0 - mask_arr), 0.0, 1.0)
            # Mix RGB proportionally
            w_stroke = mask_arr / np.maximum(out_a, 1e-6)
            w_halo = 1.0 - w_stroke
            for c_idx in range(3):
                rgba[..., c_idx] = rgba[..., c_idx] * w_stroke + OR_POGO[c_idx] * w_halo
            rgba[..., 3] = out_a * 255.0

        return Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA"), cx_out, cy_out


# ---------------------------------------------------------------------------
# Phase 3 & 4: Exact Wordmark (`ezCORE`) & Signature (`Le réseau, sans le réseau.`)
# ---------------------------------------------------------------------------
def build_wordmark_and_metrics(font_size: int = WORDMARK_FONT_SIZE, ss: int = 2) -> dict:
    """Render `ezCORE` at `ss`x supersampling using exact Archivo variable axes
    and brand/gen_brand.py tracking, returning the RGBA image + exact lockup metrics.
    """
    hi_size = font_size * ss
    f_ez = ImageFont.truetype(str(FONT_PATH), hi_size)
    f_ez.set_variation_by_axes([300, 100])   # wght=300, wdth=100
    f_core = ImageFont.truetype(str(FONT_PATH), hi_size)
    f_core.set_variation_by_axes([800, 125])  # wght=800, wdth=125

    canvas_w = int(hi_size * 12)
    canvas_h = int(hi_size * 2.4)
    baseline_y = int(hi_size * 1.65)
    start_x = int(hi_size * 0.6)

    mask = Image.new("L", (canvas_w, canvas_h), 0)
    draw = ImageDraw.Draw(mask)

    # Measure exact cap height of 'E' in CORE
    bb_E = draw.textbbox((start_x, baseline_y), "E", font=f_core, anchor="ls")
    cap_hi = float(bb_E[3] - bb_E[1])

    # Render `ez`
    x = float(start_x)
    draw.text((x, baseline_y), "ez", font=f_ez, fill=255, anchor="ls")
    x += draw.textlength("ez", font=f_ez) + EZ_GAP_EM * hi_size

    # Render `CORE` character by character with +0.04em tracking
    core_track = CORE_TRACK_EM * hi_size
    for i, ch in enumerate("CORE"):
        draw.text((x, baseline_y), ch, font=f_core, fill=255, anchor="ls")
        x += draw.textlength(ch, font=f_core) + (core_track if i < 3 else 0.0)

    # Exact ink bounding box of the rendered wordmark
    ink_bbox = mask.getbbox()
    assert ink_bbox is not None, "Wordmark rendered empty"
    ix0, iy0, ix1, iy1 = ink_bbox

    # Pad evenly (divisible by ss) so downsampling has clean edges
    pad_hi = 16 * ss
    cx0 = max(0, (ix0 - pad_hi) // ss * ss)
    cy0 = max(0, (iy0 - pad_hi) // ss * ss)
    cx1 = min(canvas_w, ((ix1 + pad_hi + ss - 1) // ss) * ss)
    cy1 = min(canvas_h, ((iy1 + pad_hi + ss - 1) // ss) * ss)

    crop_hi = mask.crop((cx0, cy0, cx1, cy1))
    out_w, out_h = (cx1 - cx0) // ss, (cy1 - cy0) // ss
    mask_1x = crop_hi.resize((out_w, out_h), Image.Resampling.LANCZOS)

    rgba = Image.new("RGBA", (out_w, out_h), (*GIVRE, 0))
    rgba.putalpha(mask_1x)

    # Compute exact 1x metrics relative to the returned `rgba` image
    cap_px = cap_hi / ss
    ink_left_in_img = (ix0 - cx0) / ss
    ink_right_in_img = (ix1 - cx0) / ss
    word_ink_w = ink_right_in_img - ink_left_in_img
    cap_center_y_in_img = (baseline_y - cap_hi / 2.0 - cy0) / ss
    baseline_y_in_img = (baseline_y - cy0) / ss

    # Official lockup geometry:
    #   mark_h = cap_px
    #   mark_w = cap_px * (mark_grid_w / mark_grid_h)
    #   gap    = 0.55 * cap_px
    bx0, by0, bx1, by1 = mark.bbox()
    mark_w = cap_px * ((bx1 - bx0) / (by1 - by0))
    gap_px = MARK_GAP_CAP * cap_px
    total_lockup_w = mark_w + gap_px + word_ink_w

    # Center the entire lockup horizontally in 1920
    lockup_left_x = (W - total_lockup_w) / 2.0
    mark_final_cx = lockup_left_x + mark_w / 2.0
    mark_final_cy = LOCKUP_CENTER_Y

    # Wordmark image placement so its ink left aligns at lockup_left_x + mark_w + gap_px
    # and its cap center aligns with LOCKUP_CENTER_Y
    word_ink_left_x = lockup_left_x + mark_w + gap_px
    word_img_x = word_ink_left_x - ink_left_in_img
    word_img_y = LOCKUP_CENTER_Y - cap_center_y_in_img
    word_baseline_y = word_img_y + baseline_y_in_img

    return {
        "image": rgba,
        "cap_px": cap_px,
        "mark_w": mark_w,
        "gap_px": gap_px,
        "total_w": total_lockup_w,
        "lockup_left_x": lockup_left_x,
        "mark_final_cx": mark_final_cx,
        "mark_final_cy": mark_final_cy,
        "word_ink_left_x": word_ink_left_x,
        "word_img_x": word_img_x,
        "word_img_y": word_img_y,
        "word_baseline_y": word_baseline_y,
    }


def build_signature_image(text: str = "Le réseau, sans le réseau.", size: int = 27, ss: int = 2) -> Image.Image:
    """Render the signature in Archivo wdth=100 wght=400, Cendre #8E8D89, with subtle tracking."""
    hi_size = size * ss
    f_sig = ImageFont.truetype(str(FONT_PATH), hi_size)
    f_sig.set_variation_by_axes([400, 100])  # wght=400, wdth=100

    track_hi = 0.045 * hi_size
    tmp = ImageDraw.Draw(Image.new("L", (16, 16), 0))
    total_w = sum(tmp.textlength(ch, font=f_sig) for ch in text) + track_hi * max(0, len(text) - 1)

    pad = 24 * ss
    cw = int(math.ceil(total_w + 2 * pad))
    cw = ((cw + ss - 1) // ss) * ss
    ch = int(math.ceil(hi_size * 2.2))
    ch = ((ch + ss - 1) // ss) * ss
    base_y = int(hi_size * 1.45)

    mask = Image.new("L", (cw, ch), 0)
    draw = ImageDraw.Draw(mask)
    x = float(pad)
    for i, ch_char in enumerate(text):
        draw.text((x, base_y), ch_char, font=f_sig, fill=255, anchor="ls")
        x += draw.textlength(ch_char, font=f_sig) + (track_hi if i < len(text) - 1 else 0.0)

    mask_1x = mask.resize((cw // ss, ch // ss), Image.Resampling.LANCZOS)
    rgba = Image.new("RGBA", (cw // ss, ch // ss), (*CENDRE, 0))
    rgba.putalpha(mask_1x)
    return rgba


# ---------------------------------------------------------------------------
# Audio synthesis (48 kHz stereo NumPy): subtle warm ascending LoRa chirp
# ---------------------------------------------------------------------------
def synthesize_audio(wav_path: Path) -> None:
    """Synthesize a refined, warm 48 kHz stereo soundscape for the 6.0s logo reveal:
      - Ultra-subtle dark room swell during the PA12 light sweep (0.2s - 1.7s)
      - Warm ascending LoRa-inspired chirp (1.65s - 2.55s, exact 4x frequency rise
        matching mark.py's C0=1.0, C1=1.5 quadratic phase law, subtle L->R stereo glide)
      - Gentle warm spatial tail & soft air settle into the calm lockup hold.
    """
    sr = 48000
    n_samples = int(round(DURATION * sr))
    t = np.arange(n_samples, dtype=np.float64) / sr

    left = np.zeros(n_samples, dtype=np.float64)
    right = np.zeros(n_samples, dtype=np.float64)

    # 1. Subtle dark sub-warmth bed during light sweep & hold (55 Hz + 110 Hz gentle pad)
    pad_env = np.clip((t - 0.15) / 0.85, 0.0, 1.0)
    pad_env = pad_env * pad_env * (3.0 - 2.0 * pad_env)
    pad_out = 1.0 - np.clip((t - 4.75) / 1.15, 0.0, 1.0)
    pad_out = pad_out * pad_out * (3.0 - 2.0 * pad_out)
    pad_a = pad_env * pad_out

    bed = (
        0.032 * np.sin(2.0 * math.pi * 65.41 * t)          # C2 warm fundamental
        + 0.016 * np.sin(2.0 * math.pi * 130.81 * t + 0.4)  # C3 soft octave
        + 0.007 * np.sin(2.0 * math.pi * 196.00 * t + 1.1)  # G3 airy fifth
    )
    # Subtle stereo width on the pad
    left += bed * pad_a * 0.98
    right += (
        0.032 * np.sin(2.0 * math.pi * 65.41 * t + 0.08)
        + 0.016 * np.sin(2.0 * math.pi * 130.81 * t + 0.55)
        + 0.007 * np.sin(2.0 * math.pi * 196.00 * t + 1.35)
    ) * pad_a * 0.98

    # 2. Ascending LoRa chirp synchronized with the 900 ms vector trace (1.65s -> 2.55s)
    t0, dur_chirp = 1.65, 0.90
    idx0 = int(round(t0 * sr))
    n_c = int(round(dur_chirp * sr))
    u = np.arange(n_c, dtype=np.float64) / n_c  # 0 -> 1

    # Match mark.py's 4x frequency rise: f(u) = f0 * (1 + 3 * u^1.15), warm musical C3->C5 (196 Hz -> 784 Hz)
    f0 = 196.0  # G3 -> G5 (784 Hz): warm, tactile, unmistakably LoRa without harshness
    f_inst = f0 * (1.0 + 3.0 * np.power(u, 1.08))
    phase_c = 2.0 * math.pi * np.cumsum(f_inst) / sr

    # Smooth window (soft 45 ms attack, smooth 110 ms release)
    atk = np.clip(u / 0.06, 0.0, 1.0)
    atk = 0.5 - 0.5 * np.cos(math.pi * atk)
    rel = np.clip((1.0 - u) / 0.16, 0.0, 1.0)
    rel = 0.5 - 0.5 * np.cos(math.pi * rel)
    # Gentle tonal taper at top frequency so high end stays silky
    hf_taper = 1.0 - 0.25 * u
    env_c = atk * rel * hf_taper

    chirp_sig = (
        0.26 * np.sin(phase_c)
        + 0.065 * np.sin(2.0 * phase_c) * (1.0 - 0.5 * u)   # warm 2nd harmonic
        + 0.022 * np.sin(0.5 * phase_c)                     # subtle sub-octave body
    ) * env_c

    # Subtle L -> R stereo pan following the drawing mark (-0.28 to +0.28)
    pan = -0.28 + 0.56 * u
    gain_l = np.sqrt(0.5 * (1.0 - pan))
    gain_r = np.sqrt(0.5 * (1.0 + pan))

    chirp_l = np.zeros(n_samples, dtype=np.float64)
    chirp_r = np.zeros(n_samples, dtype=np.float64)
    chirp_l[idx0 : idx0 + n_c] = chirp_sig * gain_l
    chirp_r[idx0 : idx0 + n_c] = chirp_sig * gain_r

    # 3. Clean multi-tap algorithmic shimmer/reverb tail on the chirp (no harshness)
    taps = [
        (0.041, 0.22, 0.16),
        (0.089, 0.15, 0.21),
        (0.157, 0.13, 0.10),
        (0.241, 0.08, 0.11),
        (0.353, 0.06, 0.05),
        (0.491, 0.035, 0.04),
    ]
    wet_l = np.zeros(n_samples, dtype=np.float64)
    wet_r = np.zeros(n_samples, dtype=np.float64)
    for d_sec, gl, gr in taps:
        d = int(round(d_sec * sr))
        if d < n_samples:
            wet_l[d:] += chirp_l[:-d] * gl + chirp_r[:-d] * (gl * 0.35)
            wet_r[d:] += chirp_r[:-d] * gr + chirp_l[:-d] * (gr * 0.35)

    # Simple 1-pole lowpass on reverb tail for warm dark acoustic decay
    alpha_lp = 0.08
    for ch_arr in (wet_l, wet_r):
        prev = 0.0
        for i in range(0, n_samples, 1):
            prev += alpha_lp * (ch_arr[i] - prev)
            ch_arr[i] = prev

    # 4. Subtle tactile harmonic resonance when lockup settles (~3.35s)
    t_set = 3.32
    idx_s = int(round(t_set * sr))
    n_s = min(int(round(1.6 * sr)), n_samples - idx_s)
    ts = np.arange(n_s, dtype=np.float64) / sr
    set_env = np.clip(ts / 0.08, 0.0, 1.0) * np.exp(-ts / 0.45)
    set_sig = (
        0.045 * np.sin(2.0 * math.pi * 196.0 * ts)
        + 0.025 * np.sin(2.0 * math.pi * 293.66 * ts)  # D4 fifth
    ) * set_env

    left += chirp_l + wet_l
    right += chirp_r + wet_r
    left[idx_s : idx_s + n_s] += set_sig * 0.72
    right[idx_s : idx_s + n_s] += set_sig * 0.72

    # Master fade-in (30ms) & fade-out (450ms) to exact digital silence
    n_fi = int(0.03 * sr)
    n_fo = int(0.45 * sr)
    fi = 0.5 - 0.5 * np.cos(math.pi * np.linspace(0, 1, n_fi))
    fo = 0.5 + 0.5 * np.cos(math.pi * np.linspace(0, 1, n_fo))
    left[:n_fi] *= fi
    right[:n_fi] *= fi
    left[-n_fo:] *= fo
    right[-n_fo:] *= fo

    # Peak normalize to -6.0 dBFS (~0.50) for tasteful, balanced headroom
    peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-9)
    gain = 0.50 / peak
    stereo = np.stack([left * gain, right * gain], axis=-1)
    pcm = np.clip(np.round(stereo * 32767.0), -32768, 32767).astype("<i2")

    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


# ---------------------------------------------------------------------------
# Compositing helpers
# ---------------------------------------------------------------------------
def alpha_composite_np(
    dst_rgb: np.ndarray,
    src_rgba: Image.Image,
    x: float,
    y: float,
    opacity: float = 1.0,
    clip_left_x: float | None = None,
) -> None:
    """Alpha-composite an RGBA PIL image onto float32 `dst_rgb` (H, W, 3) in-place,
    with optional left vertical clip mask (for clean horizontal wordmark reveal).
    """
    if opacity <= 1e-4:
        return
    sw, sh = src_rgba.size
    ix, iy = int(round(x)), int(round(y))

    # Destination overlap bounds
    dx0 = max(0, ix)
    dy0 = max(0, iy)
    dx1 = min(W, ix + sw)
    dy1 = min(H, iy + sh)

    if clip_left_x is not None:
        dx0 = max(dx0, int(math.floor(clip_left_x)))

    if dx0 >= dx1 or dy0 >= dy1:
        return

    sx0, sy0 = dx0 - ix, dy0 - iy
    sx1, sy1 = dx1 - ix, dy1 - iy

    src_arr = np.asarray(src_rgba, dtype=np.float32)[sy0:sy1, sx0:sx1]
    a = (src_arr[..., 3:4] / 255.0) * clamp01(opacity)

    # Soft 6-pixel feather on the clip edge if clip_left_x is active
    if clip_left_x is not None:
        xs_world = np.arange(dx0, dx1, dtype=np.float32)
        feather = np.clip((xs_world - clip_left_x) / 8.0, 0.0, 1.0)
        a = a * feather[None, :, None]

    dst_rgb[dy0:dy1, dx0:dx1] = (
        dst_rgb[dy0:dy1, dx0:dx1] * (1.0 - a) + src_arr[..., :3] * a
    )


def draw_hairline_np(
    dst_rgb: np.ndarray,
    y: float,
    half_width: float,
    opacity: float,
    color: tuple[int, int, int] = ARDOISE,
) -> None:
    """Draw a crisp 1.5px anti-aliased centered horizontal hairline in Ardoise #2B2B2E."""
    if half_width <= 0.5 or opacity <= 1e-4:
        return
    iy = int(round(y))
    x0 = max(0, int(math.floor(W / 2.0 - half_width)))
    x1 = min(W, int(math.ceil(W / 2.0 + half_width)))
    if x0 >= x1 or iy < 1 or iy >= H - 1:
        return

    xs = np.arange(x0, x1, dtype=np.float32)
    # Softly tapered tips (18 px at each end) so the hairline feels architectural
    dist_edge = np.minimum(xs - (W / 2.0 - half_width), (W / 2.0 + half_width) - xs)
    edge_a = np.clip(dist_edge / 18.0, 0.0, 1.0) * clamp01(opacity)

    col = np.array(color, dtype=np.float32)
    # Clean 2px architectural hairline in Ardoise #2B2B2E
    for dy_row, weight in ((0, 1.0), (1, 0.85)):
        a = (edge_a * weight)[:, None]
        dst_rgb[iy + dy_row, x0:x1] = dst_rgb[iy + dy_row, x0:x1] * (1.0 - a) + col * a


# ---------------------------------------------------------------------------
# Main render & encode pipeline
# ---------------------------------------------------------------------------
def render_all(qa_dir: Path | None = None) -> None:
    RENDERS_OUT.mkdir(parents=True, exist_ok=True)
    if qa_dir is not None:
        qa_dir.mkdir(parents=True, exist_ok=True)

    print("1/4 Preparing 3D PA12 macro plate, vector Chirp, and Archivo typography...")
    plate_rgb, vignette = prepare_macro_plate()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx_norm = (xx - W / 2.0) / float(W)
    yy_norm = (yy - LOCKUP_CENTER_Y) / float(H)

    chirp = ChirpRenderer(n_samples=240)
    wm = build_wordmark_and_metrics(WORDMARK_FONT_SIZE, ss=2)
    sig_img = build_signature_image("Le réseau, sans le réseau.", size=27, ss=2)

    cap_px = wm["cap_px"]
    solo_h = cap_px * SOLO_CHIRP_SCALE
    lockup_h = cap_px

    # Pre-render the finished lockup-size Chirp for fast frames after 3.5s
    chirp_final_rgba, chirp_final_cx, chirp_final_cy = chirp.render_rgba(
        height_px=lockup_h, progress=1.0, color=GIVRE, alpha=1.0, glint_strength=0.0, ss=3
    )

    # Divider and signature vertical positions below lockup
    hairline_y = wm["word_baseline_y"] + 46.0
    hairline_max_half_w = 130.0  # 260 px wide subtle architectural hairline
    sig_x = (W - sig_img.size[0]) / 2.0
    sig_final_y = hairline_y + 22.0

    # Map QA timestamps to exact frame numbers
    qa_frames = {int(round(ts * FPS)): ts for ts in QA_TIMES}

    with tempfile.TemporaryDirectory(prefix="ezcore_reveal_") as tmpdir:
        wav_path = Path(tmpdir) / "audio.wav"
        print("2/4 Synthesizing 48 kHz stereo LoRa chirp audio...")
        synthesize_audio(wav_path)

        print(f"3/4 Rendering {N_FRAMES} frames (1920x1080 @ {FPS}fps) -> {OUT_MP4.name}...")
        ffmpeg_mp4_cmd = [
            "ffmpeg",
            "-y",
            "-loglevel", "error",
            "-f", "rawvideo",
            "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}",
            "-r", str(FPS),
            "-i", "pipe:0",
            "-i", str(wav_path),
            "-c:v", "libx264",
            "-profile:v", "high",
            "-level:v", "4.2",
            "-crf", "16",
            "-preset", "slow",
            "-pix_fmt", "yuv420p",
            "-color_range", "tv",
            "-colorspace", "bt709",
            "-color_primaries", "bt709",
            "-color_trc", "bt709",
            "-c:a", "aac",
            "-b:a", "192k",
            "-ar", "48000",
            "-movflags", "+faststart",
            "-shortest",
            str(OUT_MP4),
        ]
        proc = subprocess.Popen(ffmpeg_mp4_cmd, stdin=subprocess.PIPE)
        assert proc.stdin is not None

        for frame_idx in range(N_FRAMES):
            t = frame_idx / float(FPS)

            # Global clean fade-out to Carbone #0A0A0B during 5.20s - 5.92s
            if t >= 5.20:
                master_alpha = 1.0 - ease_in_out_cubic((t - 5.20) / 0.72)
            else:
                master_alpha = 1.0

            # --- Phase 1: 0.0s - 1.8s (3D debossed PA12 Chirp light sweep) ---
            frame_rgb = render_macro_sweep_frame(t, plate_rgb, vignette, xx_norm, yy_norm)

            # --- Phase 2 & 3: Vector Chirp (1.65s -> 6.0s) ---
            if t >= 1.65 and master_alpha > 1e-4:
                # 900ms trace: 1.65s -> 2.55s with official cubic-bezier(0.22, 1, 0.36, 1)
                trace_p = ease_brand((t - 1.65) / 0.90)
                # Subtle micro-fade-in over first 50ms for silky emergence
                chirp_in = smoothstep((t - 1.65) / 0.06)

                # Rare Or pogo micro-glint only while actively tracing
                if t < 2.55:
                    u_tr = clamp01((t - 1.65) / 0.90)
                    glint = math.sin(math.pi * u_tr) ** 0.8
                else:
                    glint = 0.0

                # Phase 3 glide: 2.70s -> 3.50s (800ms)
                glide_p = ease_brand((t - 2.70) / 0.80) if t > 2.70 else 0.0

                cur_h = solo_h + (lockup_h - solo_h) * glide_p
                cur_cx = (W / 2.0) + (wm["mark_final_cx"] - W / 2.0) * glide_p
                cur_cy = LOCKUP_CENTER_Y

                if t >= 3.50:
                    c_img, c_cx, c_cy = chirp_final_rgba, chirp_final_cx, chirp_final_cy
                else:
                    c_img, c_cx, c_cy = chirp.render_rgba(
                        height_px=cur_h,
                        progress=trace_p,
                        color=GIVRE,
                        alpha=1.0,
                        glint_strength=glint,
                        ss=3,
                    )
                alpha_composite_np(
                    frame_rgb,
                    c_img,
                    cur_cx - c_cx,
                    cur_cy - c_cy,
                    opacity=chirp_in * master_alpha,
                )

            # --- Phase 3: `ezCORE` horizontal mask/slide + fade (2.82s -> 3.52s) ---
            if t >= 2.82 and master_alpha > 1e-4:
                wm_p = ease_brand((t - 2.82) / 0.70)
                wm_alpha = smoothstep((t - 2.82) / 0.42) * master_alpha
                slide_dx = -34.0 * (1.0 - wm_p)
                # Vertical reveal mask just to the left of the wordmark's final ink start
                clip_x = wm["word_ink_left_x"] - 10.0
                alpha_composite_np(
                    frame_rgb,
                    wm["image"],
                    wm["word_img_x"] + slide_dx,
                    wm["word_img_y"],
                    opacity=wm_alpha,
                    clip_left_x=clip_x,
                )

            # --- Phase 4: Ardoise hairline & Cendre signature (3.50s -> 5.20s) ---
            if t >= 3.50 and master_alpha > 1e-4:
                line_p = ease_brand((t - 3.50) / 0.60)
                draw_hairline_np(
                    frame_rgb,
                    y=hairline_y,
                    half_width=hairline_max_half_w * line_p,
                    opacity=line_p * master_alpha,
                    color=ARDOISE,
                )

            if t >= 3.62 and master_alpha > 1e-4:
                sig_p = ease_brand((t - 3.62) / 0.68)
                sig_alpha = smoothstep((t - 3.62) / 0.55) * master_alpha
                sig_dy = 10.0 * (1.0 - sig_p)
                alpha_composite_np(
                    frame_rgb,
                    sig_img,
                    sig_x,
                    sig_final_y + sig_dy,
                    opacity=sig_alpha,
                )

            # Quantize cleanly to uint8 RGB24
            frame_u8 = np.clip(np.rint(frame_rgb), 0, 255).astype(np.uint8)
            proc.stdin.write(frame_u8.tobytes())

            # Save QA frame if requested
            if qa_dir is not None and frame_idx in qa_frames:
                ts = qa_frames[frame_idx]
                qa_path = qa_dir / f"qa_{ts:.1f}s.png"
                Image.fromarray(frame_u8, "RGB").save(qa_path)

        proc.stdin.close()
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"ffmpeg MP4 encode failed with exit code {ret}")

    print(f"4/4 Encoding VP9 web-ready WebM -> {OUT_WEBM.name}...")
    ffmpeg_webm_cmd = [
        "ffmpeg",
        "-y",
        "-loglevel", "error",
        "-i", str(OUT_MP4),
        "-c:v", "libvpx-vp9",
        "-crf", "22",
        "-b:v", "0",
        "-row-mt", "1",
        "-cpu-used", "2",
        "-pix_fmt", "yuv420p",
        "-c:a", "libopus",
        "-b:a", "160k",
        str(OUT_WEBM),
    ]
    subprocess.run(ffmpeg_webm_cmd, check=True)
    print("Done!")
    print(f"  MP4 : {OUT_MP4} ({OUT_MP4.stat().st_size / 1024:.1f} KB)")
    print(f"  WebM: {OUT_WEBM} ({OUT_WEBM.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    qa_out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    render_all(qa_out)

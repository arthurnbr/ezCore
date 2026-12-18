#!/usr/bin/env bash
# Encode les sorties Blender (PNG 16-bit) en assets web ultra-légers pour hero & scroll-scrubbing.
#
# Usage :
#   ./encode_web.sh web
#   ./encode_web.sh hero_4k
#
# Produit dans out/web/<preset>/ :
#   - stills/*.webp + *.avif         (images fixes ultra-propres, zéro banding dans les noirs)
#   - scroll_hero_frames/*.webp      (séquence d'images pour <canvas> scrubbé au scroll)
#   - scroll_hero_scrub.mp4          (H.264 All-I / GOP=1 : scrubbing instantané avant/arrière)
#   - scroll_hero_loop.webm          (VP9 léger pour boucle hero autoplay)
set -euo pipefail

PRESET="${1:-web}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STILL_IN="$HERE/out/stills/$PRESET"
SEQ_IN="$HERE/out/seq_scroll_hero/$PRESET"
WEB_OUT="$HERE/out/web/$PRESET"

mkdir -p "$WEB_OUT/stills" "$WEB_OUT/scroll_hero_frames"

if [[ -d "$STILL_IN" ]]; then
    echo "=== Encodage des visuels fixes ($PRESET) ==="
    for png in "$STILL_IN"/*.png; do
        [[ -e "$png" ]] || continue
        base="$(basename "$png" .png)"
        # WebP haute qualité (préserve les dégradés sombres sans aplats)
        magick "$png" -quality 90 -define webp:method=6 "$WEB_OUT/stills/${base}.webp"
        # AVIF (si supporté par ImageMagick/ffmpeg sur la machine)
        if magick -list format | grep -qi "AVIF"; then
            magick "$png" -quality 72 "$WEB_OUT/stills/${base}.avif"
        fi
        echo "  ok : $base"
    done
fi

if [[ -d "$SEQ_IN" ]] && compgen -G "$SEQ_IN/frame_*.png" > /dev/null; then
    echo "=== Encodage de la séquence scroll ($PRESET) ==="
    # 1. Frames WebP individuelles (méthode Apple AirPods : <canvas> 60fps sans latence décodeur)
    for png in "$SEQ_IN"/frame_*.png; do
        base="$(basename "$png" .png)"
        magick "$png" -resize 1440x810\> -quality 84 -define webp:method=4 \
            "$WEB_OUT/scroll_hero_frames/${base}.webp"
    done

    # 2. MP4 All-Intra (GOP = 1) : seek instantané au scroll dans <video> sans saccade
    ffmpeg -y -framerate 30 -i "$SEQ_IN/frame_%04d.png" \
        -c:v libx264 -pix_fmt yuv420p -g 1 -keyint_min 1 -crf 19 -movflags +faststart \
        "$WEB_OUT/scroll_hero_scrub.mp4"

    # 3. WebM VP9 léger pour boucle hero autoplay
    ffmpeg -y -framerate 30 -i "$SEQ_IN/frame_%04d.png" \
        -c:v libvpx-vp9 -pix_fmt yuv420p -crf 26 -b:v 0 -row-mt 1 \
        "$WEB_OUT/scroll_hero_loop.webm"

    echo "=== Terminé → $WEB_OUT ==="
    du -sh "$WEB_OUT"/*
else
    echo "Aucune séquence trouvée dans $SEQ_IN (lance d'abord --sequence scroll_hero)."
fi

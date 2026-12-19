import { useEffect, useRef, useState } from "react";

interface ScrollCanvasScrubberProps {
  framePath: (index: number) => string;
  frameCount: number;
  posterSrc: string;
  alt: string;
  className?: string;
  /** Progress from 0 to 1 controlled by parent scroll */
  progress: number;
  /** Optional callback when a specific frame threshold is crossed */
  onFrameChange?: (frameIndex: number) => void;
}

/**
 * High-performance Apple-style canvas frame scrubber.
 * - 2-pass preload (every 4th frame first for instant scrub, then fill in idle)
 * - Decodes off-main-thread via createImageBitmap
 * - Smooth lerp inertia in RAF only when visible
 * - Respects prefers-reduced-motion (shows static high-res poster)
 */
export function ScrollCanvasScrubber({
  framePath,
  frameCount,
  posterSrc,
  alt,
  className = "",
  progress,
  onFrameChange,
}: ScrollCanvasScrubberProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapsRef = useRef<(ImageBitmap | HTMLImageElement | null)[]>(
    Array.from({ length: frameCount }, () => null),
  );
  const targetFrameRef = useRef(0);
  const currentFrameRef = useRef(0);
  const lastDrawnRef = useRef(-1);
  const visibleRef = useRef(true);
  const onFrameChangeRef = useRef(onFrameChange);
  onFrameChangeRef.current = onFrameChange;

  const [loadedCount, setLoadedCount] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    const clamped = Math.max(0, Math.min(1, progress));
    targetFrameRef.current = clamped * (frameCount - 1);
  }, [progress, frameCount]);

  // 2-pass preloader
  useEffect(() => {
    if (reducedMotion) return;
    let cancelled = false;

    const loadSingle = async (idx: number) => {
      if (cancelled || bitmapsRef.current[idx]) return;
      try {
        const res = await fetch(framePath(idx + 1));
        if (!res.ok || cancelled) return;
        const blob = await res.blob();
        if (cancelled) return;
        if ("createImageBitmap" in window) {
          const bmp = await createImageBitmap(blob);
          if (!cancelled) {
            bitmapsRef.current[idx] = bmp;
            setLoadedCount((c) => c + 1);
          } else {
            bmp.close();
          }
        } else {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.src = url;
          await img.decode();
          if (!cancelled) {
            bitmapsRef.current[idx] = img;
            setLoadedCount((c) => c + 1);
          }
        }
      } catch {
        // Ignore transient fetch aborts
      }
    };

    const run = async () => {
      // Pass 1: frame 0 + every 4th frame
      const pass1: number[] = [];
      const pass2: number[] = [];
      for (let i = 0; i < frameCount; i++) {
        if (i === 0 || i === frameCount - 1 || i % 4 === 0) pass1.push(i);
        else pass2.push(i);
      }

      const runPool = async (indices: number[], concurrency: number) => {
        let cursor = 0;
        const workers = Array.from({ length: concurrency }, async () => {
          while (cursor < indices.length && !cancelled) {
            const next = indices[cursor++];
            await loadSingle(next);
          }
        });
        await Promise.all(workers);
      };

      await runPool(pass1, 4);
      if (!cancelled) {
        await runPool(pass2, 3);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [frameCount, framePath, reducedMotion]);

  // IntersectionObserver + RAF draw loop with lerp
  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        visibleRef.current = entry.isIntersecting;
      },
      { rootMargin: "200px" },
    );
    io.observe(canvas);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        lastDrawnRef.current = -1;
      }
    };

    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    const findNearestLoaded = (idx: number): ImageBitmap | HTMLImageElement | null => {
      const arr = bitmapsRef.current;
      if (arr[idx]) return arr[idx];
      for (let d = 1; d < frameCount; d++) {
        if (idx - d >= 0 && arr[idx - d]) return arr[idx - d];
        if (idx + d < frameCount && arr[idx + d]) return arr[idx + d];
      }
      return null;
    };

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (!visibleRef.current) return;

      const diff = targetFrameRef.current - currentFrameRef.current;
      currentFrameRef.current += diff * 0.14;
      const frameIdx = Math.max(0, Math.min(frameCount - 1, Math.round(currentFrameRef.current)));

      if (frameIdx !== lastDrawnRef.current) {
        const img = findNearestLoaded(frameIdx);
        if (img) {
          const cw = canvas.width;
          const ch = canvas.height;
          const iw = img.width;
          const ih = img.height;

          // object-fit: cover math on #0A0A0B
          ctx.fillStyle = "#0A0A0B";
          ctx.fillRect(0, 0, cw, ch);

          const scale = Math.max(cw / iw, ch / ih);
          const dw = iw * scale;
          const dh = ih * scale;
          const dx = (cw - dw) / 2;
          const dy = (ch - dh) / 2;

          ctx.drawImage(img, dx, dy, dw, dh);
          lastDrawnRef.current = frameIdx;
          onFrameChangeRef.current?.(frameIdx);
        }
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [frameCount, reducedMotion]);

  if (reducedMotion) {
    return (
      <img
        src={posterSrc}
        alt={alt}
        className={`w-full h-full object-cover bg-carbone ${className}`}
      />
    );
  }

  return (
    <div className={`relative w-full h-full bg-carbone ${className}`}>
      {loadedCount === 0 && (
        <img src={posterSrc} alt={alt} className="absolute inset-0 w-full h-full object-cover" />
      )}
      <canvas ref={canvasRef} aria-label={alt} className="w-full h-full block" />
    </div>
  );
}

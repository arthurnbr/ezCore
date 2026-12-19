import { ChirpMark } from "@/components/ChirpMark";
import { soundEngine } from "@/lib/sound";
import { Play } from "lucide-react";
import { useEffect, useRef } from "react";

interface HeroSectionProps {
  onOpenFilm: () => void;
}

/**
 * Calm minimalist LoRa chirp waveform canvas: φ(t) = 2π(t + 1.5 t²)
 * Rendered in Ardoise (#2B2B2E) at low opacity, respecting prefers-reduced-motion.
 */
function HeroChirpCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = mq.matches;
    let visible = true;
    let rafId = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const draw = (phaseOffset: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const midY = h * 0.54;
      const amp = Math.min(h * 0.16, 130 * dpr);
      const samples = 260;

      // Subtle horizontal reference axis
      ctx.strokeStyle = "rgba(43, 43, 46, 0.22)";
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Primary LoRa chirp curve: φ(t) = 2π(t + 1.5 t²)
      ctx.strokeStyle = "rgba(43, 43, 46, 0.55)";
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const t = u * 2.2;
        const envelope = Math.sin(Math.PI * u) ** 0.65;
        const phi = 2 * Math.PI * (t + 1.5 * t * t) - phaseOffset;
        const x = u * w;
        const y = midY - Math.sin(phi) * amp * envelope;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Secondary ghost harmonic for subtle depth
      ctx.strokeStyle = "rgba(43, 43, 46, 0.24)";
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const t = u * 2.2;
        const envelope = Math.sin(Math.PI * u) ** 0.85;
        const phi = 2 * Math.PI * (t + 1.5 * t * t) - phaseOffset * 0.65 + 0.9;
        const x = u * w;
        const y = midY - Math.sin(phi) * (amp * 0.55) * envelope;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    resize();
    draw(0);

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
      },
      { rootMargin: "120px" },
    );
    io.observe(canvas);

    let start = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (reducedMotion || !visible) return;
      const elapsed = (now - start) / 1000;
      draw(elapsed * 0.55);
    };

    if (!reducedMotion) {
      rafId = requestAnimationFrame(tick);
    }

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        cancelAnimationFrame(rafId);
        draw(0);
      } else {
        start = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const onResize = () => {
      resize();
      if (reducedMotion) draw(0);
    };

    mq.addEventListener("change", onMotionChange);
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      mq.removeEventListener("change", onMotionChange);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
    />
  );
}

export function HeroSection({ onOpenFilm }: HeroSectionProps) {
  return (
    <section
      aria-label="Présentation ezCORE"
      className="relative flex min-h-[96vh] flex-col justify-between overflow-hidden bg-carbone pt-14"
    >
      {/* Calm LoRa chirp waveform background */}
      <HeroChirpCanvas />

      {/* Main split editorial layout */}
      <div className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-center gap-10 px-6 py-12 lg:grid-cols-12 lg:gap-8 lg:px-10 lg:py-16">
        {/* Left editorial column */}
        <div className="flex flex-col items-start lg:col-span-6">
          <div className="mb-6 flex items-center gap-3">
            <ChirpMark mode="draw" className="h-9 w-9 shrink-0" />
            <span className="font-mono text-[11px] tracking-[0.18em] text-cendre uppercase">
              PORTE-CLÉS MESHCORE · EU868 · BLE
            </span>
          </div>

          <h1 className="font-display text-4xl leading-[0.98] text-givre sm:text-5xl md:text-6xl xl:text-[64px]">
            LE RÉSEAU,
            <br />
            SANS LE RÉSEAU.
          </h1>

          <p className="mt-6 max-w-lg text-base leading-relaxed text-cendre sm:text-lg">
            Envoie des messages sans 4G ni Wi-Fi. Un galet de 9,96&nbsp;mm à tes clés, piloté depuis
            ton téléphone.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3.5">
            <a
              href="#batch"
              onPointerDown={() => soundEngine.playButtonClick()}
              className="inline-flex items-center gap-2.5 rounded-sm bg-givre px-5 py-3 text-sm font-semibold tracking-wide text-carbone transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-givre"
            >
              <span className="h-2 w-2 rounded-full bg-pogo" aria-hidden="true" />
              <span>Rejoindre le Batch 01</span>
            </a>

            <button
              type="button"
              onClick={() => {
                soundEngine.playButtonClick();
                onOpenFilm();
              }}
              className="inline-flex items-center gap-2.5 rounded-sm border border-ardoise bg-graphite/80 px-5 py-3 text-sm font-medium text-givre transition-colors hover:border-cendre/60 hover:bg-graphite focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-givre"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Voir le film</span>
            </button>
          </div>
        </div>

        {/* Right hero hardware visual */}
        <div className="relative flex flex-col items-center lg:col-span-6">
          <div className="relative w-full max-w-2xl overflow-hidden bg-carbone">
            <img
              src="/media/stills/hero_control.webp"
              alt="Porte-clés radio ezCORE en PA12 noir mat, face commande avec bouton pilule et gravure Chirp"
              width={1600}
              height={1200}
              fetchPriority="high"
              className="h-auto w-full object-cover select-none"
            />
            {/* Seamless edge blend into #0A0A0B Carbone */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(ellipse 74% 72% at 50% 50%, rgba(10,10,11,0) 48%, rgba(10,10,11,0.82) 86%, #0A0A0B 100%)",
              }}
            />
          </div>

          {/* Micro-caption with subtle pulsing green LED indicator */}
          <div className="mt-2 flex items-center gap-2.5 font-mono text-[11px] tracking-[0.14em] text-cendre">
            <span className="relative flex h-2 w-2 items-center justify-center">
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full bg-led-green opacity-50 motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span
                className="relative inline-flex h-1.5 w-1.5 rounded-full bg-led-green"
                aria-hidden="true"
              />
            </span>
            <span>43,0 × 52,5 × 9,96 mm · PA12 MJF</span>
          </div>
        </div>
      </div>

      {/* Bottom hairline spec strip */}
      <div className="relative z-10 hairline-t bg-carbone/85 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-4 font-mono text-[11px] tracking-[0.16em] text-cendre lg:px-10">
          <span>EU868 · MESHCORE · NRF52840 + SX1262 · LIPO 400 MAH · 100 % OPEN HARDWARE</span>
          <span className="hidden text-cendre/70 sm:inline">ezCORE · REV 01</span>
        </div>
      </div>
    </section>
  );
}

import { ScrollCanvasScrubber } from "@/components/ScrollCanvasScrubber";
import { useEffect, useRef, useState } from "react";

interface ScrubCallout {
  id: string;
  index: string;
  title: string;
  body: string;
  range: [number, number];
  pogoAccent?: boolean;
}

const CALLOUTS: ScrubCallout[] = [
  {
    id: "face-commande",
    index: "01",
    title: "FACE COMMANDE",
    body: "Un bouton pilule mat, deux LED affleurantes, le Chirp embouti au nombre d'or.",
    range: [0, 0.25],
  },
  {
    id: "pogo",
    index: "02",
    title: "QUATRE POINTS D'OR",
    body: "Aucun port USB sur le porte-clés. Pogo magnétique en retrait de 0,57 mm : charge, série et flash UF2.",
    range: [0.25, 0.5],
    pogoAccent: true,
  },
  {
    id: "open-source",
    index: "03",
    title: "OPEN SOURCE À CŒUR OUVERT",
    body: "PCB 2 couches 36 × 24 mm, XIAO nRF52840, Wio-SX1262, LiPo 400 mAh. Zéro vis, zéro colle.",
    range: [0.5, 0.78],
  },
  {
    id: "galet",
    index: "04",
    title: "UN GALET DE 9,96 MM",
    body: "PA12 MJF lissé vapeur. Silencieux dans la poche, toujours prêt.",
    range: [0.78, 1.01],
  },
];

interface MacroCard {
  src: string;
  alt: string;
  code: string;
  title: string;
  spec: string;
}

const MACRO_CARDS: MacroCard[] = [
  {
    src: "/media/stills/profile_groove.webp",
    alt: "Profil du boîtier ezCORE avec rainure périmétrique et lissage vapeur PA12",
    code: "M01 · PROFIL",
    title: "Rainure d'assemblage",
    spec: "PA12 MJF · LISSAGE VAPEUR · 9,96 MM",
  },
  {
    src: "/media/stills/macro_chirp.webp",
    alt: "Gros plan sur la gravure Chirp emboutie dans la coque PA12 ezCORE",
    code: "M02 · CHIRP",
    title: "Signature emboutie",
    spec: "φ(t) = 2π(t + 1,5 t²) · PROFONDEUR 0,35 MM",
  },
  {
    src: "/media/stills/macro_pogo.webp",
    alt: "Gros plan sur les quatre contacts pogo plaqués or en retrait sur la face arrière ezCORE",
    code: "M03 · POGO 4 BROCHES",
    title: "Contacts en retrait",
    spec: "RETRAIT 0,57 MM · CHARGE · SÉRIE · UF2",
  },
];

const HERO_FRAME_COUNT = 60;
const getHeroFramePath = (i: number) => `/media/seq_hero/frame_${String(i).padStart(3, "0")}.webp`;

function getActiveStep(progress: number): number {
  for (let i = 0; i < CALLOUTS.length; i++) {
    const [start, end] = CALLOUTS[i].range;
    if (progress >= start && progress < end) return i;
  }
  return CALLOUTS.length - 1;
}

export function ObjectScrubSection() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const STICKY_OFFSET = 56; // top-14 = 3.5rem

    const updateProgress = () => {
      const rect = el.getBoundingClientRect();
      const viewportH = window.innerHeight - STICKY_OFFSET;
      const scrollable = Math.max(1, rect.height - viewportH);
      const raw = (STICKY_OFFSET - rect.top) / scrollable;
      const clamped = Math.max(0, Math.min(1, raw));
      setProgress(clamped);
    };

    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);

    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, []);

  const activeIndex = getActiveStep(progress);

  const scrollToStep = (index: number) => {
    const el = containerRef.current;
    if (!el) return;
    const STICKY_OFFSET = 56;
    const rect = el.getBoundingClientRect();
    const containerTop = window.scrollY + rect.top;
    const viewportH = window.innerHeight - STICKY_OFFSET;
    const scrollable = Math.max(1, rect.height - viewportH);
    const [start, end] = CALLOUTS[index].range;
    const targetProgress =
      index === 0 ? 0.04 : index === CALLOUTS.length - 1 ? 0.92 : (start + Math.min(end, 1)) / 2;
    window.scrollTo({
      top: containerTop - STICKY_OFFSET + scrollable * targetProgress,
      behavior: "smooth",
    });
  };

  return (
    <section id="objet" className="relative bg-carbone">
      {/* Part A: Sticky scroll-scrubbed 60-frame product tour */}
      <div ref={containerRef} className="relative h-[280vh]">
        <div className="sticky top-14 h-[calc(100vh-3.5rem)] w-full overflow-hidden bg-carbone">
          {/* Full-bleed scrubbed product canvas */}
          <ScrollCanvasScrubber
            frameCount={HERO_FRAME_COUNT}
            framePath={getHeroFramePath}
            posterSrc="/media/stills/hero_control.webp"
            alt="Vue 360° et éclatée du porte-clés radio ezCORE"
            progress={progress}
            className="h-full w-full"
          />

          {/* Subtle bottom-left vignette for callout legibility without obscuring the object */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(12deg, rgba(10,10,11,0.88) 0%, rgba(10,10,11,0.35) 36%, rgba(10,10,11,0) 64%)",
            }}
          />

          {/* Top-left section label */}
          <div className="pointer-events-none absolute top-6 left-6 z-10 lg:top-8 lg:left-10">
            <span className="font-mono text-[11px] tracking-[0.18em] text-cendre uppercase">
              L'OBJET · INSPECTION 360°
            </span>
          </div>

          {/* Bottom-left synchronized callout stack + 4-step progress indicator */}
          <div className="absolute right-6 bottom-6 left-6 z-10 flex flex-col gap-5 sm:right-auto sm:max-w-md lg:bottom-10 lg:left-10">
            {/* Callout cards container */}
            <div className="relative min-h-[136px] sm:min-h-[144px]">
              {CALLOUTS.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <article
                    key={item.id}
                    aria-hidden={!isActive}
                    className={`surface-card absolute inset-x-0 bottom-0 rounded-sm bg-graphite/88 p-5 backdrop-blur-md transition-all duration-300 ease-out ${
                      isActive
                        ? "translate-y-0 opacity-100"
                        : "pointer-events-none translate-y-2 opacity-0"
                    }`}
                  >
                    <p
                      className={`font-mono text-[11px] tracking-[0.16em] uppercase ${
                        item.pogoAccent ? "text-pogo" : "text-cendre"
                      }`}
                    >
                      {item.index} / {item.title}
                    </p>
                    <p className="mt-2.5 text-sm leading-relaxed text-givre sm:text-[15px]">
                      {item.body}
                    </p>
                  </article>
                );
              })}
            </div>

            {/* Subtle 4-step progress bar */}
            <div
              className="flex items-center gap-2"
              role="tablist"
              aria-label="Étapes d'inspection ezCORE"
            >
              {CALLOUTS.map((item, idx) => {
                const [start, end] = item.range;
                const clampedEnd = Math.min(1, end);
                const segFill =
                  progress <= start
                    ? 0
                    : progress >= clampedEnd
                      ? 1
                      : (progress - start) / Math.max(0.01, clampedEnd - start);
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`${item.index} ${item.title}`}
                    onClick={() => scrollToStep(idx)}
                    className="group flex flex-1 flex-col gap-1.5 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-givre"
                  >
                    <span className="h-[2px] w-full overflow-hidden bg-ardoise">
                      <span
                        className="block h-full bg-givre transition-transform duration-150 origin-left"
                        style={{ transform: `scaleX(${segFill})` }}
                      />
                    </span>
                    <span
                      className={`font-mono text-[10px] tracking-[0.14em] transition-colors ${
                        isActive ? "text-givre" : "text-cendre/65 group-hover:text-cendre"
                      }`}
                    >
                      {item.index}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom-right live frame telemetry */}
          <div className="pointer-events-none absolute right-6 bottom-6 z-10 hidden font-mono text-[11px] tracking-[0.14em] text-cendre/80 sm:block lg:right-10 lg:bottom-10">
            FRAME{" "}
            {String(
              Math.min(
                HERO_FRAME_COUNT,
                Math.max(1, Math.round(progress * (HERO_FRAME_COUNT - 1)) + 1),
              ),
            ).padStart(2, "0")}
            /{HERO_FRAME_COUNT}
          </div>
        </div>
      </div>

      {/* Part B: 3-column macro triptych — MATIÈRE & TOUCHER */}
      <div className="hairline-t bg-carbone">
        <div className="mx-auto max-w-7xl px-6 py-20 lg:px-10 lg:py-24">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono text-[11px] tracking-[0.18em] text-cendre uppercase">
                FINITION · DÉTAILS MÉCANIQUES
              </p>
              <h2 className="font-display mt-2 text-2xl text-givre sm:text-3xl">
                MATIÈRE &amp; TOUCHER
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-cendre">
              Nylon PA12 fritté laser, lissé vapeur. Aucun vernis, aucune pièce fragile : l'objet
              encaisse les clés et la poche sans broncher.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {MACRO_CARDS.map((card) => (
              <figure key={card.code} className="surface-card group overflow-hidden rounded-sm">
                <div className="aspect-[4/3] w-full overflow-hidden bg-carbone">
                  <img
                    src={card.src}
                    alt={card.alt}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                  />
                </div>
                <figcaption className="p-5">
                  <p className="font-mono text-[10px] tracking-[0.16em] text-cendre uppercase">
                    {card.code}
                  </p>
                  <p className="mt-1.5 text-base font-medium text-givre">{card.title}</p>
                  <p className="mt-2 font-mono text-[11px] tracking-[0.08em] text-cendre">
                    {card.spec}
                  </p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

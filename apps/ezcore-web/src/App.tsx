import { ChirpMark } from "@/components/ChirpMark";
import { FilmModal } from "@/components/FilmModal";
import { Navbar } from "@/components/Navbar";
import { OfflineBanner } from "@/components/OfflineBanner";
import { BatchFooterSection } from "@/sections/BatchFooterSection";
import { EcosystemSection } from "@/sections/EcosystemSection";
import { HeroSection } from "@/sections/HeroSection";
import { MeshSimulatorSection } from "@/sections/MeshSimulatorSection";
import { ObjectScrubSection } from "@/sections/ObjectScrubSection";
import { OpenHardwareSection } from "@/sections/OpenHardwareSection";
import { Suspense, lazy, useEffect, useState } from "react";

const HardwarePlaygroundSection = lazy(() =>
  import("@/sections/HardwarePlaygroundSection").then((m) => ({
    default: m.HardwarePlaygroundSection,
  })),
);

const ACT_IDS = ["hero", "objet", "mesh", "playground", "ecosysteme", "open-source", "batch"];

export function App() {
  const [filmOpen, setFilmOpen] = useState(false);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeAct, setActiveAct] = useState(1);

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.max(0, Math.min(1, window.scrollY / maxScroll));
        setScrollProgress(pct);

        const mid = window.scrollY + window.innerHeight * 0.35;
        let current = 1;
        for (let i = 0; i < ACT_IDS.length; i++) {
          const el = document.getElementById(ACT_IDS[i]);
          if (el && el.offsetTop <= mid) {
            current = i + 1;
          }
        }
        setActiveAct(current);
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="min-h-screen bg-carbone text-givre">
      <Navbar scrollProgress={scrollProgress} activeAct={activeAct} totalActs={ACT_IDS.length} />

      <main>
        <div id="hero">
          <HeroSection onOpenFilm={() => setFilmOpen(true)} />
        </div>

        <ObjectScrubSection />

        <MeshSimulatorSection
          simulatedOffline={simulatedOffline}
          onToggleOffline={() => setSimulatedOffline((v) => !v)}
        />

        <Suspense
          fallback={
            <section
              id="playground"
              className="py-24 px-5 sm:px-8 max-w-7xl mx-auto flex flex-col items-center justify-center gap-4 min-h-[520px]"
            >
              <ChirpMark mode="loop" className="w-10 h-10" />
              <p className="font-mono text-xs text-cendre">CHARGEMENT DU MODÈLE 3D EZCORE…</p>
            </section>
          }
        >
          <HardwarePlaygroundSection />
        </Suspense>

        <EcosystemSection />

        <OpenHardwareSection />

        <BatchFooterSection
          simulatedOffline={simulatedOffline}
          onToggleOffline={() => setSimulatedOffline((v) => !v)}
        />
      </main>

      <FilmModal open={filmOpen} onClose={() => setFilmOpen(false)} />

      <OfflineBanner
        simulatedOffline={simulatedOffline}
        onToggleSimulated={() => setSimulatedOffline((v) => !v)}
      />
    </div>
  );
}

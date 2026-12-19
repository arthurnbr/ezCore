import { EzCoreLockup } from "@/components/ChirpMark";
import { soundEngine } from "@/lib/sound";
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

interface NavbarProps {
  scrollProgress: number;
  activeAct: number;
  totalActs: number;
}

export function Navbar({ scrollProgress, activeAct, totalActs }: NavbarProps) {
  const [audioOn, setAudioOn] = useState(soundEngine.isEnabled());
  const [ledPulse, setLedPulse] = useState(false);

  useEffect(() => {
    return soundEngine.subscribe(setAudioOn);
  }, []);

  const handleLockupClick = () => {
    soundEngine.playChirp(0.09, true);
    setLedPulse(true);
    window.setTimeout(() => setLedPulse(false), 320);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-carbone/85 backdrop-blur-md hairline-b">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <EzCoreLockup onClick={handleLockupClick} />
          {/* Hardware-inspired dual micro-LEDs (D1 red, D2 green) */}
          <div
            className="hidden sm:flex items-center gap-1.5 pl-3 border-l border-ardoise"
            title="État hardware simulé — D1 (charge) / D2 (signal)"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-ardoise" />
            <span
              className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                ledPulse ? "bg-led-green shadow-[0_0_8px_#22C55E] scale-125" : "bg-led-green/70"
              }`}
            />
            <span className="font-mono text-[10px] tracking-wider text-cendre ml-1">
              {String(activeAct).padStart(2, "0")} / {String(totalActs).padStart(2, "0")}
            </span>
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-7 text-[13px] text-cendre">
          <a href="#objet" className="hover:text-givre transition-colors">
            L'objet
          </a>
          <a href="#mesh" className="hover:text-givre transition-colors">
            Hors réseau
          </a>
          <a href="#playground" className="hover:text-givre transition-colors">
            Playground 3D
          </a>
          <a href="#ecosysteme" className="hover:text-givre transition-colors">
            Écosystème
          </a>
          <a href="#open-source" className="hover:text-givre transition-colors">
            Open Source
          </a>
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => soundEngine.toggle()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-ardoise text-[11px] font-mono text-cendre hover:text-givre hover:border-cendre/50 transition-colors"
            title="Activer ou couper les micro-sons (chirp LoRa, clic bouton, dock)"
          >
            {audioOn ? (
              <Volume2 className="w-3.5 h-3.5 text-givre" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">AUDIO: {audioOn ? "ON" : "OFF"}</span>
          </button>

          <a
            href="#batch"
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-graphite border border-ardoise text-[12px] font-mono text-givre hover:border-givre/50 transition-colors"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-pogo" />
            <span>Batch 01</span>
          </a>
        </div>
      </div>

      {/* 1px Chirp reading progress hairline */}
      <div className="h-px w-full bg-ardoise/60 overflow-hidden">
        <div
          className="h-full bg-givre origin-left transition-transform duration-75"
          style={{ transform: `scaleX(${Math.max(0, Math.min(1, scrollProgress))})` }}
        />
      </div>
    </header>
  );
}

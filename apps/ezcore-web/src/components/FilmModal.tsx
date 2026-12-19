import { X } from "lucide-react";
import { useEffect } from "react";

interface FilmModalProps {
  open: boolean;
  onClose: () => void;
}

export function FilmModal({ open, onClose }: FilmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-carbone/95 backdrop-blur-lg flex items-center justify-center p-4 sm:p-8"
      onClick={onClose}
      aria-modal="true"
      aria-label="Film produit ezCORE"
    >
      <div
        className="relative w-full max-w-5xl surface-card rounded-xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 hairline-b">
          <span className="font-mono text-[11px] text-cendre tracking-wider">
            EZCORE · FILM PRODUIT · 1080P STUDIO CYCLES
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-[12px] font-mono text-cendre hover:text-givre transition-colors"
          >
            <span>ESC</span>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="bg-carbone aspect-video">
          <video
            src="/media/commercial.mp4"
            controls
            autoPlay
            playsInline
            className="w-full h-full object-contain"
          >
            <track kind="captions" label="Français" />
          </video>
        </div>
      </div>
    </div>
  );
}

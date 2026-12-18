import { ChirpMark } from "./ChirpMark";

export interface WordmarkProps {
  size?: "sm" | "md" | "lg";
  markMode?: "static" | "trace" | "loading";
  showMark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { mark: 20, text: "text-[17px]", gap: "gap-[9px]" },
  md: { mark: 24, text: "text-[20px]", gap: "gap-[11px]" },
  lg: { mark: 34, text: "text-[28px]", gap: "gap-[14px]" },
} as const;

/**
 * Lockup officiel ezCORE (brand/BRANDING.md §3) :
 * Chirp à gauche, `ez` Archivo 300/100 + `CORE` Archivo 800/125.
 */
export function Wordmark({
  size = "md",
  markMode = "static",
  showMark = true,
  className = "",
}: WordmarkProps) {
  const cfg = SIZE_MAP[size];
  return (
    <span className={`inline-flex items-center ${cfg.gap} select-none text-givre ${className}`}>
      {showMark && <ChirpMark mode={markMode} size={cfg.mark} />}
      <span className={`${cfg.text} leading-none tracking-tight`}>
        <span className="ez-wordmark-ez">ez</span>
        <span className="ez-wordmark-core">CORE</span>
      </span>
    </span>
  );
}

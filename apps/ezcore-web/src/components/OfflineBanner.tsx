import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

interface OfflineBannerProps {
  simulatedOffline: boolean;
  onToggleSimulated: () => void;
}

export function OfflineBanner({ simulatedOffline, onToggleSimulated }: OfflineBannerProps) {
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  useEffect(() => {
    const goOff = () => setBrowserOffline(true);
    const goOn = () => setBrowserOffline(false);
    window.addEventListener("offline", goOff);
    window.addEventListener("online", goOn);
    return () => {
      window.removeEventListener("offline", goOff);
      window.removeEventListener("online", goOn);
    };
  }, []);

  const active = browserOffline || simulatedOffline;
  if (!active) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-lg bg-graphite/95 border border-ardoise shadow-2xl backdrop-blur-md flex items-center gap-3 max-w-[92vw]">
      <span className="w-2 h-2 rounded-full bg-pogo shrink-0" />
      <WifiOff className="w-3.5 h-3.5 text-cendre shrink-0" />
      <span className="font-mono text-[11px] sm:text-[12px] text-givre tracking-wide">
        RÉSEAU COUPÉ — ezCORE CONTINUE DE TRANSMETTRE.
      </span>
      {simulatedOffline && !browserOffline && (
        <button
          type="button"
          onClick={onToggleSimulated}
          className="font-mono text-[11px] text-cendre hover:text-givre underline ml-1 shrink-0"
        >
          Rétablir
        </button>
      )}
    </div>
  );
}

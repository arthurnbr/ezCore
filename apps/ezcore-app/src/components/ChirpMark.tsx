import { motion } from "motion/react";

/**
 * Géométrie exacte copiée depuis brand/logo/ezcore-mark-white.svg
 * NE JAMAIS redessiner ou modifier ce tracé (brand/BRANDING.md §2).
 */
export const CHIRP_PATH_D =
  "M8.00 32.00C8.17 31.73 8.67 30.93 9.00 30.39C9.33 29.84 9.67 29.27 10.00 28.70C10.33 28.14 10.67 27.56 11.00 27.00C11.33 26.44 11.67 25.87 12.00 25.33C12.33 24.79 12.67 24.26 13.00 23.76C13.33 23.27 13.67 22.79 14.00 22.36C14.33 21.94 14.67 21.54 15.00 21.22C15.33 20.89 15.67 20.61 16.00 20.41C16.33 20.21 16.67 20.07 17.00 20.02C17.33 19.98 17.67 20.00 18.00 20.13C18.33 20.26 18.67 20.47 19.00 20.79C19.33 21.10 19.67 21.51 20.00 22.02C20.33 22.53 20.67 23.14 21.00 23.83C21.33 24.52 21.67 25.32 22.00 26.17C22.33 27.02 22.67 27.97 23.00 28.94C23.33 29.91 23.67 30.96 24.00 32.00C24.33 33.04 24.67 34.13 25.00 35.15C25.33 36.18 25.67 37.23 26.00 38.17C26.33 39.11 26.67 40.03 27.00 40.79C27.33 41.56 27.67 42.25 28.00 42.76C28.33 43.27 28.67 43.66 29.00 43.85C29.33 44.03 29.67 44.05 30.00 43.87C30.33 43.69 30.67 43.30 31.00 42.74C31.33 42.18 31.67 41.40 32.00 40.49C32.33 39.57 32.67 38.45 33.00 37.26C33.33 36.08 33.67 34.71 34.00 33.37C34.33 32.03 34.67 30.57 35.00 29.23C35.33 27.89 35.67 26.50 36.00 25.33C36.33 24.16 36.67 23.05 37.00 22.22C37.33 21.39 37.67 20.71 38.00 20.36C38.33 20.01 38.67 19.90 39.00 20.11C39.33 20.32 39.67 20.84 40.00 21.61C40.33 22.38 40.67 23.49 41.00 24.73C41.33 25.98 41.67 27.54 42.00 29.08C42.33 30.63 42.67 32.41 43.00 34.00C43.33 35.60 43.67 37.30 44.00 38.67C44.33 40.04 44.67 41.34 45.00 42.22C45.33 43.09 45.67 43.73 46.00 43.92C46.33 44.11 46.67 43.92 47.00 43.35C47.33 42.77 47.67 41.74 48.00 40.49C48.33 39.23 48.67 37.52 49.00 35.81C49.33 34.10 49.67 32.05 50.00 30.24C50.33 28.43 50.67 26.47 51.00 24.97C51.33 23.47 51.67 22.06 52.00 21.24C52.33 20.41 52.67 19.93 53.00 20.01C53.33 20.09 53.67 20.70 54.00 21.71C54.33 22.71 54.67 24.33 55.00 26.04C55.33 27.76 55.83 31.01 56.00 32.00";

export interface ChirpMarkProps {
  mode?: "trace" | "loading" | "static";
  size?: number;
  className?: string;
  label?: string;
}

export function ChirpMark({
  mode = "static",
  size = 24,
  className = "text-givre",
  label = "ezCORE",
}: ChirpMarkProps) {
  if (mode === "loading") {
    const windowWidth = Math.round(size * 1.5);
    const trackWidth = Math.round(windowWidth * 3);
    return (
      <span
        className={`inline-block overflow-hidden align-middle ${className}`}
        style={{ width: windowWidth, height: size }}
        role="img"
        aria-label={label}
      >
        <svg
          viewBox="8 0 144 64"
          className="ez-chirp-loop block"
          style={{ width: trackWidth, height: size }}
          aria-hidden="true"
        >
          <path
            d={CHIRP_PATH_D}
            fill="none"
            stroke="currentColor"
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <g transform="translate(48 0)">
            <path
              d={CHIRP_PATH_D}
              fill="none"
              stroke="currentColor"
              strokeWidth={5.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          <g transform="translate(96 0)">
            <path
              d={CHIRP_PATH_D}
              fill="none"
              stroke="currentColor"
              strokeWidth={5.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      </span>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`block shrink-0 ${className}`}
      role="img"
      aria-label={label}
    >
      {mode === "trace" ? (
        <motion.path
          d={CHIRP_PATH_D}
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth={5.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ strokeDasharray: 1, strokeDashoffset: 1 }}
          animate={{ strokeDashoffset: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : (
        <path
          d={CHIRP_PATH_D}
          fill="none"
          stroke="currentColor"
          strokeWidth={5.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

import type { Transition, Variants } from "motion/react";

/**
 * ezCORE unified motion language — calm, tactile hardware precision
 * inspired by Apple, Linear, and Tesla OS.
 */
export const EZ_EASE = [0.22, 1, 0.36, 1] as const;

export const EZ_SPRING = {
  type: "spring",
  stiffness: 380,
  damping: 34,
  mass: 0.9,
} as const satisfies Transition;

export const EZ_SPRING_SNAPPY = {
  type: "spring",
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const satisfies Transition;

export const EZ_SPRING_SOFT = {
  type: "spring",
  stiffness: 240,
  damping: 28,
  mass: 1,
} as const satisfies Transition;

export const EZ_TRANSITION_FAST: Transition = {
  duration: 0.16,
  ease: EZ_EASE,
};

export const EZ_TRANSITION_BASE: Transition = {
  duration: 0.28,
  ease: EZ_EASE,
};

export const pageVariants: Variants = {
  initial: {
    opacity: 0,
    y: 10,
    scale: 0.992,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.3,
      ease: EZ_EASE,
    },
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.996,
    transition: {
      duration: 0.18,
      ease: EZ_EASE,
    },
  },
};

export const listStaggerVariants: Variants = {
  initial: {
    opacity: 0,
  },
  animate: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.03,
    },
  },
  exit: {
    opacity: 0,
    transition: {
      staggerChildren: 0.02,
      staggerDirection: -1,
    },
  },
};

export const listItemVariants: Variants = {
  initial: {
    opacity: 0,
    y: 8,
  },
  animate: {
    opacity: 1,
    y: 0,
    transition: EZ_SPRING,
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: EZ_TRANSITION_FAST,
  },
};

export const panelSlideVariants: Variants = {
  initial: {
    opacity: 0,
    x: 18,
  },
  animate: {
    opacity: 1,
    x: 0,
    transition: EZ_SPRING,
  },
  exit: {
    opacity: 0,
    x: 12,
    transition: {
      duration: 0.18,
      ease: EZ_EASE,
    },
  },
};

export const floatingBarVariants: Variants = {
  initial: {
    opacity: 0,
    y: 16,
    scale: 0.96,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: EZ_SPRING_SNAPPY,
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.97,
    transition: {
      duration: 0.16,
      ease: EZ_EASE,
    },
  },
};

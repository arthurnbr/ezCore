// Real-time ezCORE Traveler firmware state machine simulator
// Faithful to docs/specs/02-power-and-connectivity.md & 03-button-and-leds.md

export type PowerMode = "free" | "dock_usb" | "wall_charger";

export type FirmwareState = "on_ble" | "on_usb" | "pairing" | "dfu" | "system_off" | "charge_only";

export type ActiveLink = "BLE" | "USB" | "OFF";

export type LogLevel = "info" | "radio" | "usb" | "warn" | "power";

export interface FirmwareLogEntry {
  id: number;
  ts: string;
  level: LogLevel;
  text: string;
}

export type LedEffectKind =
  | "none"
  | "status_ok" // Green solid 800 ms
  | "status_ble_idle" // 2 green flashes
  | "status_low_batt" // 2 red flashes
  | "power_on_ramp" // Soft green ramp 400 ms
  | "lora_advert" // Double vivid green flash
  | "ble_disabled" // Green -> Red
  | "ble_enabled" // Red -> Green
  | "power_off_arm" // Red solid while holding >= 3.5 s
  | "power_off_fade" // Red fade to dark on release
  | "pocket_stuck"; // Brief amber/red warning pulse

export interface LedEffect {
  kind: LedEffectKind;
  startedAt: number;
  durationMs: number;
}

export interface FirmwareSnapshot {
  state: FirmwareState;
  powerMode: PowerMode;
  bleRadioEnabled: boolean;
  batteryPct: number;
  gpregret: string;
  pendingOffOnRelease: boolean;
  pocketStuckIgnored: boolean;
  pairingExpiresAt: number | null;
  ledEffect: LedEffect | null;
  logs: FirmwareLogEntry[];
  nextLogId: number;
}

export type QuickGestureId =
  | "click_1"
  | "click_2"
  | "click_3"
  | "hold_2s"
  | "hold_3_5s"
  | "hold_9s";

export interface EvaluatedLedOutput {
  ledRedActive: boolean;
  ledGreenActive: boolean;
  pulsing: boolean;
  charging: boolean;
  description: string;
}

export const SW1_THRESHOLDS_MS = {
  DEBOUNCE: 25,
  MULTI_CLICK_WINDOW: 350,
  PAIRING_HOLD: 2000,
  POWER_OFF_HOLD: 3500,
  DFU_HOLD: 9000,
  STUCK_SAFETY: 15000,
} as const;

export const PAIRING_DURATION_MS = 60_000;

const MAX_LOGS = 24;

function formatTimestamp(nowMs: number): string {
  const date = new Date(nowMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const ms = String(date.getMilliseconds()).padStart(3, "0").slice(0, 2);
  return `${hh}:${mm}:${ss}.${ms}`;
}

function appendLog(
  snapshot: FirmwareSnapshot,
  level: LogLevel,
  text: string,
  nowMs: number,
): { logs: FirmwareLogEntry[]; nextLogId: number } {
  const entry: FirmwareLogEntry = {
    id: snapshot.nextLogId,
    ts: formatTimestamp(nowMs),
    level,
    text,
  };
  const nextLogs = [entry, ...snapshot.logs].slice(0, MAX_LOGS);
  return {
    logs: nextLogs,
    nextLogId: snapshot.nextLogId + 1,
  };
}

export function getActiveLink(snapshot: FirmwareSnapshot): ActiveLink {
  if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
    return "OFF";
  }
  if (snapshot.state === "on_usb") {
    return "USB";
  }
  if (snapshot.state === "dfu") {
    return snapshot.powerMode === "dock_usb" ? "USB" : "BLE";
  }
  if (snapshot.powerMode === "dock_usb") {
    return "USB";
  }
  return snapshot.bleRadioEnabled ? "BLE" : "OFF";
}

export function getStateLabel(state: FirmwareState): string {
  switch (state) {
    case "on_ble":
      return "ON · BLE";
    case "on_usb":
      return "ON · USB";
    case "pairing":
      return "PAIRING (60s)";
    case "dfu":
      return "BOOTLOADER DFU";
    case "system_off":
      return "SYSTEM OFF";
    case "charge_only":
      return "CHARGE SEULE";
  }
}

export function createInitialFirmwareSnapshot(nowMs = Date.now()): FirmwareSnapshot {
  const ts = formatTimestamp(nowMs);
  return {
    state: "on_ble",
    powerMode: "free",
    bleRadioEnabled: true,
    batteryPct: 86,
    gpregret: "0x00 (NORMAL)",
    pendingOffOnRelease: false,
    pocketStuckIgnored: false,
    pairingExpiresAt: null,
    ledEffect: null,
    nextLogId: 3,
    logs: [
      {
        id: 2,
        ts,
        level: "info",
        text: "BLE balanced_watch · Latence 4 (~25 µA) · LEDs au repos",
      },
      {
        id: 1,
        ts,
        level: "radio",
        text: "BOOT ezcore_v5 · nRF52840 + SX1262 EU868 prêt",
      },
    ],
  };
}

export function applyPowerMode(
  snapshot: FirmwareSnapshot,
  nextMode: PowerMode,
  nowMs: number,
): FirmwareSnapshot {
  if (snapshot.powerMode === nextMode) return snapshot;

  let nextState = snapshot.state;
  let logLevel: LogLevel = "power";
  let logText = "";

  if (nextMode === "dock_usb") {
    logLevel = "usb";
    if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
      // On PC dock while off -> stays in charge_only until SW1 wakes it (or enumerates charge)
      nextState = "charge_only";
      logText = "VBUS=1 · Dock 24° magnétique · Charge seule (1 clic SW1 pour allumer)";
    } else if (snapshot.state === "dfu") {
      logText = "VBUS=1 · USB UF2 monté sur Dock PC";
    } else {
      nextState = "on_usb";
      logText = "TransportMux: USB > BLE · ActiveLink::Usb (Or pogo)";
    }
  } else if (nextMode === "wall_charger") {
    logLevel = "power";
    if (snapshot.state === "system_off") {
      nextState = "charge_only";
      logText = "VBUS=1, USB_CDC=0 · Mode Charge Seule (radios coupées)";
    } else if (snapshot.state === "on_usb") {
      nextState = "on_ble";
      logText = "Chargeur mural (USB_CDC=0) · Charge active + reprise BLE";
    } else if (snapshot.state === "charge_only") {
      logText = "Chargeur mural · Charge seule maintenue";
    } else {
      logText = "Chargeur mural (VBUS=1) · Charge active, BLE conservé";
    }
  } else {
    // nextMode === "free" (VBUS = 0)
    logLevel = "power";
    if (snapshot.state === "charge_only") {
      nextState = "system_off";
      logText = "VBUS=0 · Retour immédiat en System OFF (~5 µA)";
    } else if (snapshot.state === "on_usb") {
      nextState = "on_ble";
      logLevel = "usb";
      logText = snapshot.bleRadioEnabled
        ? "Retrait dock · TransportMux: reprise ActiveLink::Ble"
        : "Retrait dock · USB coupé (radio BLE désactivée)";
    } else {
      logText = "VBUS=0 · Alimentation batterie LiPo 400 mAh";
    }
  }

  const { logs, nextLogId } = appendLog(snapshot, logLevel, logText, nowMs);

  return {
    ...snapshot,
    powerMode: nextMode,
    state: nextState,
    pairingExpiresAt: nextState === "pairing" ? snapshot.pairingExpiresAt : null,
    logs,
    nextLogId,
  };
}

export function applyClicks(
  snapshot: FirmwareSnapshot,
  clickCount: 1 | 2 | 3,
  nowMs: number,
): FirmwareSnapshot {
  if (snapshot.pocketStuckIgnored) return snapshot;

  // Device is OFF or CHARGE_ONLY
  if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
    if (clickCount === 1) {
      const nextState: FirmwareState = snapshot.powerMode === "dock_usb" ? "on_usb" : "on_ble";
      const { logs, nextLogId } = appendLog(
        snapshot,
        "power",
        `SW1 1 clic · Allumage (${nextState === "on_usb" ? "USB prioritaire" : "BLE"}) · GPREGRET=0x00`,
        nowMs,
      );
      return {
        ...snapshot,
        state: nextState,
        gpregret: "0x00 (NORMAL)",
        pendingOffOnRelease: false,
        ledEffect: {
          kind: "power_on_ramp",
          startedAt: nowMs,
          durationMs: 700,
        },
        logs,
        nextLogId,
      };
    }

    const { logs, nextLogId } = appendLog(
      snapshot,
      "warn",
      "Appareil en veille profonde — 1 clic court SW1 pour allumer",
      nowMs,
    );
    return { ...snapshot, logs, nextLogId };
  }

  // Device is in DFU bootloader
  if (snapshot.state === "dfu") {
    if (clickCount === 1) {
      const nextState: FirmwareState = snapshot.powerMode === "dock_usb" ? "on_usb" : "on_ble";
      const { logs, nextLogId } = appendLog(
        snapshot,
        "power",
        "SW1 1 clic · Sortie DFU → redémarrage applicatif",
        nowMs,
      );
      return {
        ...snapshot,
        state: nextState,
        gpregret: "0x00 (NORMAL)",
        ledEffect: {
          kind: "power_on_ramp",
          startedAt: nowMs,
          durationMs: 650,
        },
        logs,
        nextLogId,
      };
    }
    return snapshot;
  }

  // Device is ON (on_ble | on_usb | pairing)
  if (clickCount === 1) {
    if (snapshot.batteryPct < 15) {
      const { logs, nextLogId } = appendLog(
        snapshot,
        "warn",
        `SW1 1 clic · Batterie faible (${snapshot.batteryPct}%) — 2 flashs rouges`,
        nowMs,
      );
      return {
        ...snapshot,
        ledEffect: {
          kind: "status_low_batt",
          startedAt: nowMs,
          durationMs: 900,
        },
        logs,
        nextLogId,
      };
    }

    const link = getActiveLink(snapshot);
    const connected = link === "USB" || link === "BLE";
    const { logs, nextLogId } = appendLog(
      snapshot,
      "info",
      connected
        ? `SW1 1 clic · État OK (${link} · ${snapshot.batteryPct}%) — Vert fixe 800 ms`
        : `SW1 1 clic · BLE coupé (${snapshot.batteryPct}%) — 2 flashs verts`,
      nowMs,
    );
    return {
      ...snapshot,
      ledEffect: {
        kind: connected ? "status_ok" : "status_ble_idle",
        startedAt: nowMs,
        durationMs: 800,
      },
      logs,
      nextLogId,
    };
  }

  if (clickCount === 2) {
    const { logs, nextLogId } = appendLog(
      snapshot,
      "radio",
      "TX ADVERT · EU868 · SF8 · +22 dBm",
      nowMs,
    );
    return {
      ...snapshot,
      ledEffect: {
        kind: "lora_advert",
        startedAt: nowMs,
        durationMs: 850,
      },
      logs,
      nextLogId,
    };
  }

  // 3 clicks: toggle BLE radio
  const nextBle = !snapshot.bleRadioEnabled;
  const { logs, nextLogId } = appendLog(
    snapshot,
    "info",
    nextBle
      ? "SW1 3 clics · Radio BLE réactivée (advertising)"
      : snapshot.powerMode === "dock_usb"
        ? "SW1 3 clics · Radio BLE coupée (session USB maintenue)"
        : "SW1 3 clics · Radio BLE coupée (mode silencieux)",
    nowMs,
  );
  return {
    ...snapshot,
    bleRadioEnabled: nextBle,
    state: !nextBle && snapshot.state === "pairing" ? "on_ble" : snapshot.state,
    pairingExpiresAt: !nextBle ? null : snapshot.pairingExpiresAt,
    ledEffect: {
      kind: nextBle ? "ble_enabled" : "ble_disabled",
      startedAt: nowMs,
      durationMs: 750,
    },
    logs,
    nextLogId,
  };
}

export function applyHoldMilestone(
  snapshot: FirmwareSnapshot,
  milestone: "pairing" | "power_off_arm" | "dfu" | "stuck",
  nowMs: number,
): FirmwareSnapshot {
  if (milestone === "stuck") {
    const restoredState: FirmwareState =
      snapshot.state === "system_off" || snapshot.state === "charge_only"
        ? snapshot.state
        : snapshot.powerMode === "dock_usb"
          ? "on_usb"
          : "on_ble";
    const { logs, nextLogId } = appendLog(
      snapshot,
      "warn",
      "Sécurité poche (> 15 s) · Bouton SW1 coincé ignoré jusqu'au relâchement",
      nowMs,
    );
    return {
      ...snapshot,
      state: restoredState,
      gpregret:
        restoredState === "system_off" || restoredState === "charge_only"
          ? "0xA1 (FLAG_USER_OFF)"
          : "0x00 (NORMAL)",
      pendingOffOnRelease: false,
      pocketStuckIgnored: true,
      pairingExpiresAt: null,
      ledEffect: {
        kind: "pocket_stuck",
        startedAt: nowMs,
        durationMs: 900,
      },
      logs,
      nextLogId,
    };
  }

  if (snapshot.pocketStuckIgnored) return snapshot;

  if (milestone === "pairing") {
    if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
      return snapshot;
    }
    const { logs, nextLogId } = appendLog(
      snapshot,
      "info",
      "SW1 2,0 s · Mode Appairage BLE ouvert 60 s (adv 100 ms)",
      nowMs,
    );
    return {
      ...snapshot,
      state: "pairing",
      bleRadioEnabled: true,
      pairingExpiresAt: nowMs + PAIRING_DURATION_MS,
      ledEffect: null,
      logs,
      nextLogId,
    };
  }

  if (milestone === "power_off_arm") {
    if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
      return snapshot;
    }
    const { logs, nextLogId } = appendLog(
      snapshot,
      "power",
      "SW1 3,5 s · Extinction armée (relâcher pour System OFF)",
      nowMs,
    );
    return {
      ...snapshot,
      pendingOffOnRelease: true,
      pairingExpiresAt: null,
      ledEffect: {
        kind: "power_off_arm",
        startedAt: nowMs,
        durationMs: 6000,
      },
      logs,
      nextLogId,
    };
  }

  // milestone === "dfu" (9.0 s)
  const { logs, nextLogId } = appendLog(
    snapshot,
    "warn",
    "SW1 9,0 s · Bootloader DFU (USB UF2 + BLE DFU) · GPREGRET=0xB1",
    nowMs,
  );
  return {
    ...snapshot,
    state: "dfu",
    gpregret: "0xB1 (DFU_MAGIC)",
    pendingOffOnRelease: false,
    pairingExpiresAt: null,
    ledEffect: null,
    logs,
    nextLogId,
  };
}

export function applyHoldRelease(snapshot: FirmwareSnapshot, nowMs: number): FirmwareSnapshot {
  if (snapshot.pocketStuckIgnored) {
    const { logs, nextLogId } = appendLog(
      snapshot,
      "info",
      "SW1 relâché · Fin de sécurité bouton coincé",
      nowMs,
    );
    return {
      ...snapshot,
      pocketStuckIgnored: false,
      logs,
      nextLogId,
    };
  }

  if (snapshot.pendingOffOnRelease) {
    const nextState: FirmwareState = snapshot.powerMode === "free" ? "system_off" : "charge_only";
    const { logs, nextLogId } = appendLog(
      snapshot,
      "power",
      nextState === "system_off"
        ? "System OFF · GPREGRET = FLAG_USER_OFF (~5 µA)"
        : "Extinction radios · GPREGRET = FLAG_USER_OFF → Charge seule",
      nowMs,
    );
    return {
      ...snapshot,
      state: nextState,
      gpregret: "0xA1 (FLAG_USER_OFF)",
      pendingOffOnRelease: false,
      pairingExpiresAt: null,
      ledEffect: {
        kind: "power_off_fade",
        startedAt: nowMs,
        durationMs: 550,
      },
      logs,
      nextLogId,
    };
  }

  return snapshot;
}

export function tickFirmware(snapshot: FirmwareSnapshot, nowMs: number): FirmwareSnapshot {
  let next = snapshot;

  if (next.ledEffect && nowMs - next.ledEffect.startedAt >= next.ledEffect.durationMs) {
    next = { ...next, ledEffect: null };
  }

  if (
    next.state === "pairing" &&
    next.pairingExpiresAt !== null &&
    nowMs >= next.pairingExpiresAt
  ) {
    const restored: FirmwareState = next.powerMode === "dock_usb" ? "on_usb" : "on_ble";
    const { logs, nextLogId } = appendLog(
      next,
      "info",
      "Fenêtre appairage 60 s expirée · Retour veille calme",
      nowMs,
    );
    next = {
      ...next,
      state: restored,
      pairingExpiresAt: null,
      logs,
      nextLogId,
    };
  }

  return next;
}

export function triggerQuickGesture(
  snapshot: FirmwareSnapshot,
  gesture: QuickGestureId,
  nowMs: number,
): FirmwareSnapshot {
  switch (gesture) {
    case "click_1":
      return applyClicks(snapshot, 1, nowMs);
    case "click_2":
      return applyClicks(snapshot, 2, nowMs);
    case "click_3":
      return applyClicks(snapshot, 3, nowMs);
    case "hold_2s":
      if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
        const woken = applyClicks(snapshot, 1, nowMs);
        return applyHoldMilestone(woken, "pairing", nowMs + 1);
      }
      return applyHoldMilestone(snapshot, "pairing", nowMs);
    case "hold_3_5s": {
      if (snapshot.state === "system_off" || snapshot.state === "charge_only") {
        const { logs, nextLogId } = appendLog(
          snapshot,
          "info",
          "Déjà en System OFF (GPREGRET = FLAG_USER_OFF)",
          nowMs,
        );
        return { ...snapshot, logs, nextLogId };
      }
      const armed = applyHoldMilestone(snapshot, "power_off_arm", nowMs);
      return applyHoldRelease(armed, nowMs + 1);
    }
    case "hold_9s":
      return applyHoldMilestone(snapshot, "dfu", nowMs);
  }
}

export function toggleLowBattery(snapshot: FirmwareSnapshot, nowMs: number): FirmwareSnapshot {
  const nextPct = snapshot.batteryPct < 15 ? 86 : 11;
  const { logs, nextLogId } = appendLog(
    snapshot,
    nextPct < 15 ? "warn" : "info",
    nextPct < 15
      ? "Simulation batterie critique (11 %) · Testez 1 clic SW1"
      : "Batterie nominale rétablie (86 %)",
    nowMs,
  );
  return {
    ...snapshot,
    batteryPct: nextPct,
    logs,
    nextLogId,
  };
}

/**
 * Evaluates real-time LED state (D1 Red / D2 Green) for the 3D scene and HUD.
 */
export function evaluateLedOutput(snapshot: FirmwareSnapshot, nowMs: number): EvaluatedLedOutput {
  const isCharging = snapshot.powerMode !== "free";

  // 1. Active transient effect takes priority
  const effect = snapshot.ledEffect;
  if (effect) {
    const elapsed = nowMs - effect.startedAt;
    if (elapsed >= 0 && elapsed < effect.durationMs) {
      switch (effect.kind) {
        case "status_ok":
          return {
            ledRedActive: false,
            ledGreenActive: true,
            pulsing: false,
            charging: false,
            description: "D2 Vert fixe (800 ms)",
          };
        case "status_ble_idle": {
          const on = (elapsed >= 0 && elapsed < 180) || (elapsed >= 320 && elapsed < 520);
          return {
            ledRedActive: false,
            ledGreenActive: on,
            pulsing: false,
            charging: false,
            description: "D2 2× flashs verts",
          };
        }
        case "status_low_batt": {
          const on = (elapsed >= 0 && elapsed < 200) || (elapsed >= 360 && elapsed < 580);
          return {
            ledRedActive: on,
            ledGreenActive: false,
            pulsing: false,
            charging: false,
            description: "D1 2× flashs rouges (batterie < 15 %)",
          };
        }
        case "power_on_ramp":
          return {
            ledRedActive: false,
            ledGreenActive: true,
            pulsing: true,
            charging: false,
            description: "D2 Montée douce verte (allumage)",
          };
        case "lora_advert": {
          const on = (elapsed >= 0 && elapsed < 180) || (elapsed >= 300 && elapsed < 520);
          return {
            ledRedActive: false,
            ledGreenActive: on,
            pulsing: true,
            charging: false,
            description: "D2 Double impulsion LoRa Advert",
          };
        }
        case "ble_disabled": {
          const firstHalf = elapsed < 340;
          return {
            ledRedActive: !firstHalf,
            ledGreenActive: firstHalf,
            pulsing: false,
            charging: false,
            description: "D2 → D1 (BLE coupé)",
          };
        }
        case "ble_enabled": {
          const firstHalf = elapsed < 340;
          return {
            ledRedActive: firstHalf,
            ledGreenActive: !firstHalf,
            pulsing: false,
            charging: false,
            description: "D1 → D2 (BLE activé)",
          };
        }
        case "power_off_arm":
          return {
            ledRedActive: true,
            ledGreenActive: false,
            pulsing: false,
            charging: false,
            description: "D1 Rouge fixe — relâcher pour éteindre",
          };
        case "power_off_fade":
          return {
            ledRedActive: elapsed < 360,
            ledGreenActive: false,
            pulsing: false,
            charging: false,
            description: "D1 Fondu vers noir (System OFF)",
          };
        case "pocket_stuck": {
          const blink = Math.floor(elapsed / 150) % 2 === 0;
          return {
            ledRedActive: blink,
            ledGreenActive: blink,
            pulsing: false,
            charging: false,
            description: "Sécurité poche (> 15 s) · SW1 ignoré",
          };
        }
        case "none":
          break;
      }
    }
  }

  // 2. Continuous firmware state indicators
  if (snapshot.state === "dfu") {
    const phase = Math.floor(nowMs / 250) % 2 === 0;
    return {
      ledRedActive: phase,
      ledGreenActive: !phase,
      pulsing: true,
      charging: false,
      description: "Alternance D1/D2 (250 ms) · Mode DFU",
    };
  }

  if (snapshot.state === "pairing") {
    const wave = Math.sin((nowMs / 1600) * Math.PI * 2) > -0.25;
    return {
      ledRedActive: false,
      ledGreenActive: wave,
      pulsing: true,
      charging: false,
      description: "D2 Respiration verte lente (Appairage 60 s)",
    };
  }

  if (snapshot.state === "charge_only") {
    return {
      ledRedActive: false,
      ledGreenActive: false,
      pulsing: false,
      charging: true,
      description: "D1 Respiration charge douce (radios coupées)",
    };
  }

  if (snapshot.state === "system_off") {
    return {
      ledRedActive: false,
      ledGreenActive: false,
      pulsing: false,
      charging: false,
      description: "LEDs éteintes · System OFF (~5 µA)",
    };
  }

  // on_ble or on_usb at rest
  if (isCharging) {
    return {
      ledRedActive: false,
      ledGreenActive: false,
      pulsing: false,
      charging: true,
      description: "Charge active sur VBUS · Respiration douce",
    };
  }

  return {
    ledRedActive: false,
    ledGreenActive: false,
    pulsing: false,
    charging: false,
    description: "LEDs éteintes au repos (objet calme)",
  };
}

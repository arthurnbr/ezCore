export function printConsoleEasterEgg(): void {
  if (typeof window === "undefined") return;
  const art = [
    "",
    "      .---.          .-.       .  .",
    "     /     \\        /   \\     / \\/ \\",
    " ---'       '------'     '---'      '---",
    "        ezCORE · LE RÉSEAU, SANS LE RÉSEAU.",
    "",
    "  FREQ   : 869.618 MHz (EU868 · MeshCore)",
    "  RADIO  : Wio-SX1262 (+22 dBm · SF8 · CR8)",
    "  MCU    : Seeed XIAO nRF52840 (BLE 5.0 · USB CDC)",
    "  CASE   : PA12 MJF · 43.0 × 52.5 × 9.96 mm",
    "",
    "  Tu inspectes le DOM ? Les schémas KiCad 10 et le code CadQuery",
    "  sont encore plus propres -> https://github.com/arthurnbr/ezCore",
    "",
  ].join("\n");

  console.log(
    `%c${art}`,
    "color: #ECECEA; background: #0A0A0B; font-family: monospace; font-size: 11px; padding: 6px 10px;",
  );
}

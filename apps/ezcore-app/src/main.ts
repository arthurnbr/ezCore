const isTauri = "__TAURI_INTERNALS__" in window;

const runtimeEl = document.getElementById("runtime-mode")!;
const badgeEl = document.getElementById("transport-badge")!;
const detailEl = document.getElementById("link-detail")!;

runtimeEl.textContent = isTauri ? "Tauri natif" : "Web / PWA";

async function init() {
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    const link = await invoke<string>("get_active_link");
    badgeEl.textContent = link === "Disconnected" ? "Déconnecté" : link;
    detailEl.textContent = `TransportMux : ${link}`;
  } else {
    const hasBle = "bluetooth" in navigator;
    const hasUsb = "serial" in navigator;
    detailEl.textContent = `WebBLE:${hasBle ? "OK" : "non"} · WebSerial:${hasUsb ? "OK" : "non"}`;
  }
}

init().catch((err) => {
  detailEl.textContent = String(err);
});

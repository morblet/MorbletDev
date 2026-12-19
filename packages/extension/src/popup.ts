/** Toolbar popup: on/off switch and what the extension does. */
declare const __API__: string;
export {};

const toggle = document.getElementById("enabled") as HTMLInputElement;
const statusText = document.getElementById("status")!;

function show(on: boolean) {
  toggle.checked = on;
  statusText.textContent = on ? "On: every signature and transaction request is checked before your wallet opens." : "Off: requests go straight to your wallet.";
}

void chrome.storage.local.get("enabled").then(({ enabled }) => show(enabled !== false));
toggle.addEventListener("change", () => {
  void chrome.storage.local.set({ enabled: toggle.checked });
  show(toggle.checked);
});
(document.getElementById("site") as HTMLAnchorElement).href = __API__;

import { action, bridge, element, handleCrown, haptic, section } from "./ui.js";
import { createBusApp } from "./apps/bus.js";
import { openDiagnostics } from "./apps/diagnostics.js";

const apps = [
  { name: "公車", icon: "▣", theme: "公車", open: createBusApp(launcher) },
  { name: "感測器診斷", icon: "⌁", theme: "診斷", open: () => openDiagnostics(launcher) }
];
if (bridge) document.body.dataset.watch = "";

function launcher() {
  delete document.body.dataset.app;
  const [stack] = section("應用程式");
  for (const app of apps) {
    const button = action(null, () => { haptic("click"); document.body.dataset.app = app.theme; app.open(); }, "app-tile");
    button.dataset.app = app.theme;
    const icon = element("span", app.icon, "app-icon");
    icon.setAttribute("aria-hidden", "true");
    const arrow = element("span", "›");
    arrow.setAttribute("aria-hidden", "true");
    button.append(icon, element("strong", app.name), arrow);
    stack.append(button);
  }
}

let lastDetent = 0;
bridge?.addEventListener("crown", event => {
  const delta = Number(event.detail?.delta);
  if (!Number.isFinite(delta) || handleCrown(delta)) return;
  const top = window.scrollY;
  window.scrollBy(0, Math.max(-80, Math.min(80, delta * 240)));
  if (window.scrollY !== top && performance.now() - lastDetent > 140) {
    lastDetent = performance.now();
    haptic("click");
  }
});
launcher();

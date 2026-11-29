import { action, bridge, element, haptic, section } from "./ui.js";
import { createBusApp } from "./apps/bus.js";
import { openDiagnostics } from "./apps/diagnostics.js";

const apps = [
  { name: "公車", summary: "路線、到站時間與附近站牌", open: createBusApp(launcher) },
  { name: "感測器診斷", summary: "定位、動作、電池與觸覺回饋", open: () => openDiagnostics(launcher) }
];

function launcher() {
  const [stack] = section("應用程式");
  for (const app of apps) {
    const button = action(null, () => { haptic("click"); app.open(); }, "app-tile");
    const label = element("span");
    label.append(element("strong", app.name), element("span", app.summary, "label"));
    button.append(label, element("span", "›"));
    stack.append(button);
  }
}

let lastDetent = 0;
bridge?.addEventListener("crown", event => {
  const delta = Number(event.detail?.delta);
  if (!Number.isFinite(delta)) return;
  const top = window.scrollY;
  window.scrollBy(0, Math.max(-80, Math.min(80, delta * 240)));
  if (window.scrollY !== top && performance.now() - lastDetent > 140) {
    lastDetent = performance.now();
    haptic("click");
  }
});
launcher();

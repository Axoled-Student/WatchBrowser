import { action, bridge, element, handleCrown, haptic, icon, section } from "./ui.js";
import { createBusApp } from "./apps/bus.js";
import { openDiagnostics } from "./apps/diagnostics.js";

const apps = [
  { name: "公車", sub: "即時到站 · 收藏", icon: "bus", theme: "公車", open: createBusApp(launcher) },
  { name: "感測器診斷", sub: "定位 · 動作", icon: "diag", theme: "診斷", open: () => openDiagnostics(launcher) }
];
if (bridge) document.body.dataset.watch = "";

function launcher() {
  delete document.body.dataset.app;
  const [stack] = section("應用程式");
  for (const app of apps) {
    const button = action(null, () => { haptic("click"); document.body.dataset.app = app.theme; app.open(); }, "feature-card app-tile");
    button.dataset.app = app.theme;
    const badge = element("span", null, "feature-icon");
    badge.append(icon(app.icon));
    const body = element("span", null, "feature-body");
    body.append(element("strong", app.name, "feature-title"), element("span", app.sub, "feature-sub"));
    button.append(badge, body, icon("chevron", "ico ico-chevron"));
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
bridge?.addEventListener("deeplink", event => {
  const detail = event.detail || {};
  const target = detail.app || (typeof detail.path === "string" && detail.path.includes("bus") ? "bus" : null);
  if (target === "bus") {
    document.body.dataset.app = apps[0].theme;
    apps[0].open(detail);
  } else if (target === "diag") {
    document.body.dataset.app = apps[1].theme;
    apps[1].open();
  } else if (detail.path === "/") {
    launcher();
  }
});
launcher();
requestAnimationFrame(() => bridge?.firstPaint?.().catch?.(() => {}));

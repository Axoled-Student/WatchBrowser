export const bridge = window.WatchBridge;
const content = document.querySelector("#content");
const title = document.querySelector("#title");
const source = document.querySelector("#source");
const backButton = document.querySelector("#back");
const svgNS = "http://www.w3.org/2000/svg";

let view = 0;
let crownHandler;
let screenCleanup;
let backHandler;

const ICON_PATHS = {
  back: ["M15 18l-6-6 6-6"],
  chevron: ["M9 18l6-6-6-6"],
  search: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", "M20 20l-3.5-3.5"],
  star: ["M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.3 6.2 20.4l1.1-6.5-4.7-4.6 6.5-.9z"],
  starFilled: ["M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.3 6.2 20.4l1.1-6.5-4.7-4.6 6.5-.9z"],
  nearby: ["M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z", "M12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"],
  map: ["M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z", "M9 4v13.5", "M15 6.5V20"],
  bus: ["M6 4h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M4 11h16", "M7 18v2", "M17 18v2", "M8 14.5h.01", "M16 14.5h.01"],
  upload: ["M12 16V4", "M7 9l5-5 5 5", "M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"],
  diag: ["M3 12h4l2.5-6 4 12 2.5-6H21"]
};

export function icon(name, cls = "ico") {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", cls);
  if (name === "starFilled") {
    svg.setAttribute("fill", "currentColor");
  } else {
    svg.setAttribute("fill", "none");
  }
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const d of ICON_PATHS[name] ?? []) {
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

if (backButton) {
  backButton.append(icon("back", "ico ico-back"));
  backButton.addEventListener("click", () => {
    if (!backHandler) return;
    haptic("click");
    backHandler();
  });
}

export function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export function action(text, apply, cls = "") {
  const node = element("button", text, cls);
  node.type = "button";
  node.addEventListener("click", apply);
  return node;
}

export function section(name, back) {
  screenCleanup?.();
  screenCleanup = undefined;
  view += 1;
  crownHandler = undefined;
  backHandler = back || undefined;
  title.textContent = name;
  title.title = name;
  if (backButton) backButton.hidden = !back;
  showSource(null);
  const stack = element("div", null, "stack");
  content.replaceChildren(stack);
  window.scrollTo(0, 0);
  return [stack, view];
}

export function showSource(value) {
  source.hidden = !value;
  source.textContent = value === "mixed" ? "含示範" : value === "mock" ? "示範" : "即時";
  source.classList.toggle("demo", value === "mock" || value === "mixed");
}

export function haptic(type) {
  bridge?.haptic(type).catch(() => {});
}

export const isCurrent = screen => view === screen;
export function onScreenExit(cleanup) { screenCleanup = cleanup; }
export function onCrown(handler, cleanup) {
  crownHandler = handler;
  onScreenExit(cleanup);
}
export function handleCrown(delta) {
  if (!crownHandler) return false;
  crownHandler(delta);
  return true;
}

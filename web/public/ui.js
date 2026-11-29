export const bridge = window.WatchBridge;
const content = document.querySelector("#content");
const title = document.querySelector("#title");
const source = document.querySelector("#source");
let view = 0;
let crownHandler;
let screenCleanup;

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
  title.textContent = name;
  title.title = name;
  showSource(null);
  const stack = element("div", null, "stack");
  if (back) stack.append(action("‹ 返回", back, "compact"));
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

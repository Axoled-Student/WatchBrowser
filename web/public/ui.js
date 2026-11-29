export const bridge = window.WatchBridge;
const content = document.querySelector("#content");
const title = document.querySelector("#title");
const source = document.querySelector("#source");
let view = 0;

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
  view += 1;
  title.textContent = name;
  showSource(null);
  const stack = element("div", null, "stack");
  if (back) stack.append(action("‹ 返回", back, "compact"));
  content.replaceChildren(stack);
  window.scrollTo(0, 0);
  return [stack, view];
}

export function showSource(value) {
  source.hidden = !value;
  source.textContent = value === "mock" ? "示範" : "即時";
  source.classList.toggle("demo", value === "mock");
}

export function haptic(type) {
  bridge?.haptic(type).catch(() => {});
}

export const isCurrent = screen => view === screen;

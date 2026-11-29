const bridge = window.WatchBridge;
const content = document.querySelector("#content");
const title = document.querySelector("#title");
const source = document.querySelector("#source");
const demo = new URLSearchParams(location.search).get("demo") === "1";
let view = 0;
let favorites = readFavorites();

function readFavorites() {
  try {
    const list = JSON.parse(localStorage.getItem("watch-transit-favorites") ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function action(text, apply, cls = "") {
  const node = element("button", text, cls);
  node.type = "button";
  node.addEventListener("click", apply);
  return node;
}

function section(name, back) {
  view += 1;
  title.textContent = name;
  showSource(null);
  const stack = element("div", null, "stack");
  if (back) stack.append(action("‹ Back", back, "compact"));
  content.replaceChildren(stack);
  window.scrollTo(0, 0);
  return [stack, view];
}

function showSource(value) {
  source.hidden = !value;
  source.textContent = value === "mock" ? "DEMO" : "LIVE";
  source.classList.toggle("demo", value === "mock");
}

async function api(name, params = {}) {
  const query = new URLSearchParams(params);
  if (demo) query.set("demo", "1");
  const response = await fetch(`/api/${name}?${query}`, { signal: AbortSignal.timeout(12000) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Transit service unavailable.");
  return payload;
}

function haptic(type) {
  bridge?.haptic(type).catch(() => {});
}

function routeLabel(route) {
  return route.route_name || route.name || route.routeid;
}

function home() {
  const [stack] = section("Bus now");
  stack.append(action("⌕ Find a route", () => search("", true), "primary"),
    action("◎ Nearby stops", nearby), action("★ Favorites", showFavorites),
    action("Bridge diagnostics", diagnostics, "compact"));
}

function routeButton(route) {
  const row = action(null, () => { haptic("success"); routeDetails(route); }, "line");
  const name = element("span");
  name.append(element("span", routeLabel(route), "number"));
  const info = route.path_name_en || route.path_name || route.city_code;
  if (info) name.append(element("span", info, "label"));
  row.append(name, element("span", "›"));
  return row;
}

function search(initial = "", openKeyboard = false) {
  const [stack, screen] = section("Find route", home);
  const results = element("div", null, "stack results");
  let request = 0;
  let term = initial;
  async function load(next) {
    term = next.trim();
    const active = ++request;
    results.replaceChildren(element("p", term ? `Searching “${term}”…` : "Loading routes…", "status"));
    try {
      const { source: mode, data } = await api("routes", { query: term });
      if (screen !== view || active !== request) return;
      showSource(mode);
      const unique = [...new Map(data.map(route => [route.routeid, route])).values()];
      results.replaceChildren(...(unique.length ? unique.map(routeButton) :
        [element("p", "No matching routes.", "status")]));
    } catch (error) {
      if (screen === view && active === request) results.replaceChildren(element("p", error.message, "status"));
    }
  }
  if (bridge) {
    const searchButton = action(initial || "⌕ Enter route", activate, "primary");
    stack.append(searchButton);
    async function activate() {
      try {
        const value = await bridge.keyboard({ prompt: "Bus route", initial: term });
        if (value !== null && view === screen) {
          searchButton.textContent = value.trim() || "⌕ Enter route";
          load(value);
        }
      } catch (error) { if (view === screen) results.replaceChildren(element("p", error.message, "status")); }
    }
    if (openKeyboard) activate();
  } else {
    const form = element("form", null, "row");
    const input = element("input");
    input.setAttribute("aria-label", "Bus route");
    input.placeholder = "Route number";
    input.value = initial;
    input.maxLength = 40;
    const submit = element("button", "Search", "primary");
    form.append(input, submit);
    form.addEventListener("submit", event => { event.preventDefault(); load(input.value); });
    stack.append(form);
    if (openKeyboard) input.focus();
  }
  stack.append(results);
  load(initial);
}

async function routeDetails(route, back = () => search(routeLabel(route))) {
  const [stack, screen] = section(`Route ${routeLabel(route)}`, back);
  const controls = element("div", null, "row controls");
  const list = element("div", null, "stack");
  const direction = element("select");
  direction.setAttribute("aria-label", "Direction");
  direction.disabled = true;
  const refresh = action("↻ Refresh", () => { haptic("retry"); updateETAs(); }, "compact");
  refresh.disabled = true;
  controls.append(direction, refresh);
  const routeKey = `route:${route.routeid}`;
  const favorite = action("", () => {
    toggleFavorite({ key: routeKey, route });
    favorite.textContent = isFavorite(routeKey) ? "★ Saved route" : "☆ Save route";
  }, "compact");
  favorite.textContent = isFavorite(routeKey) ? "★ Saved route" : "☆ Save route";
  stack.append(controls, favorite, list);
  list.append(element("p", "Loading stops…", "status"));
  const id = encodeURIComponent(route.routeid);
  let stops;
  let realtime;
  let etaError;
  let request = 0;
  try {
    stops = await api(`routes/${id}/stops`);
    if (view !== screen) return;
    showSource(stops.source);
    stops.data.paths.forEach((path, index) => {
      const option = element("option", path.name_en || path.name || `Direction ${index + 1}`);
      option.value = path.pathid;
      direction.append(option);
    });
    if (route.pathid != null && [...direction.options].some(option => option.value === String(route.pathid))) {
      direction.value = route.pathid;
    }
    direction.disabled = direction.options.length < 2;
    direction.addEventListener("change", () => { haptic("click"); renderStops(); });
    refresh.disabled = false;
    renderStops();
    updateETAs();
  } catch (error) {
    if (view === screen) list.replaceChildren(element("p", error.message, "status"));
  }
  async function updateETAs() {
    const token = ++request;
    refresh.disabled = true;
    refresh.textContent = "Updating…";
    etaError = null;
    try { const result = await api(`routes/${id}/realtime`); if (token === request) realtime = result; }
    catch (error) { if (token === request) etaError = error.message; }
    finally {
      if (view === screen && token === request) {
        refresh.disabled = false;
        refresh.textContent = "↻ Refresh";
        renderStops();
      }
    }
  }
  function renderStops() {
    const path = stops.data.paths.find(item => String(item.pathid) === direction.value);
    const livePath = realtime?.data.paths.find(item => String(item.pathid) === direction.value);
    const etas = new Map(livePath?.stops?.map(stop => [String(stop.stopid), stop]));
    showSource(stops.source === "mock" || realtime?.source === "mock" ? "mock" : "live");
    const rows = (path?.stops ?? []).map(stop => {
      const eta = etas.get(String(stop.stopid));
      const row = element("div", null, "line stop");
      row.append(element("span", stop.stop_name_en || stop.stop_name || stop.name || `Stop ${stop.seq}`),
        element("strong", formatETA(eta)));
      return row;
    });
    if (!rows.length) rows.push(element("p", "No stops for this direction.", "status"));
    if (etaError) rows.unshift(element("p", etaError, "status"));
    list.replaceChildren(...rows);
  }
}

function formatETA(stop) {
  if (typeof stop?.eta === "number" && stop.eta >= 0) {
    if (stop.eta < 60) return "Due";
    return `${Math.ceil(stop.eta / 60)} min`;
  }
  return stop?.message || "—";
}

function isFavorite(key) { return favorites.some(item => item.key === key); }

function toggleFavorite(item) {
  favorites = isFavorite(item.key) ? favorites.filter(entry => entry.key !== item.key) : [item, ...favorites];
  try { localStorage.setItem("watch-transit-favorites", JSON.stringify(favorites)); } catch {}
  haptic("click");
}

function stopButton(stop, back) {
  const key = `stop:${stop.routeid}:${stop.pathid}:${stop.stopid}`;
  const row = element("div", null, "row");
  const open = action(null, () => { haptic("success"); routeDetails(stop, back); });
  open.append(element("span", stop.stop_name_en || stop.stop_name, "label"),
    element("span", `Route ${routeLabel(stop)}${Number.isFinite(stop.distance) ? ` · ${Math.round(stop.distance)} m` : ""}`));
  const star = action(isFavorite(key) ? "★" : "☆", () => {
    toggleFavorite({ key, stop });
    if (back === showFavorites) showFavorites();
    else star.textContent = isFavorite(key) ? "★" : "☆";
  }, "star");
  star.setAttribute("aria-label", "Toggle favorite stop");
  row.append(open, star);
  return row;
}

function showFavorites() {
  const [stack] = section("Favorites", home);
  if (!favorites.length) stack.append(element("p", "Save routes or nearby stops to see them here.", "status"));
  favorites.forEach(item => {
    if (item.stop) stack.append(stopButton(item.stop, showFavorites));
    else if (item.route) {
      stack.append(action(`★ Route ${routeLabel(item.route)}`, () => routeDetails(item.route, showFavorites)));
    }
  });
}

async function nearby() {
  const [stack, screen] = section("Nearby", home);
  const city = element("select");
  city.setAttribute("aria-label", "Transit city");
  for (const [value, name] of Object.entries({ Taipei: "Taipei", NewTaipei: "New Taipei", Taoyuan: "Taoyuan",
    Taichung: "Taichung", Tainan: "Tainan", Kaohsiung: "Kaohsiung" })) {
    const option = element("option", name);
    option.value = value;
    city.append(option);
  }
  const gps = element("p", "Getting location…", "status");
  const results = element("div", null, "stack");
  const refresh = action("↻ Refresh GPS", () => { haptic("retry"); load(); }, "compact");
  stack.append(city, gps, refresh, results);
  city.addEventListener("change", load);
  let request = 0;
  async function load() {
    const token = ++request;
    refresh.disabled = true;
    city.disabled = true;
    gps.textContent = "Getting location…";
    showSource(null);
    results.replaceChildren();
    try {
      const sample = bridge ? await bridge.location() : await new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("Location unavailable."));
        navigator.geolocation.getCurrentPosition(value => resolve(value.coords), reject, { timeout: 10000 });
      });
      if (view !== screen || token !== request) return;
      gps.textContent = `${sample.mock ? "Sim GPS" : "GPS"} · ${sample.latitude.toFixed(4)}, ${sample.longitude.toFixed(4)}`;
      const result = await api("nearby", { city: city.value, lat: sample.latitude, lon: sample.longitude });
      if (view !== screen || token !== request) return;
      showSource(result.source);
      results.replaceChildren(...(result.data.length ? result.data.map(stop => stopButton(stop, nearby)) :
        [element("p", "No stops within 500 m for this city.", "status")]));
    } catch (error) {
      if (view === screen && token === request) results.replaceChildren(element("p", error.message, "status"));
    } finally {
      if (view === screen && token === request) refresh.disabled = city.disabled = false;
    }
  }
  load();
}

function diagnostics() {
  const [stack, screen] = section("Bridge", home);
  if (!bridge) {
    stack.append(element("p", "WatchBridge only runs inside the watch app.", "status"));
    return;
  }
  const output = element("pre");
  async function check(method, args) {
    try {
      const value = await bridge[method](args);
      if (view === screen) output.textContent = `${method}\n${JSON.stringify(value, null, 2)}`;
    } catch (error) { if (view === screen) output.textContent = `${method}: ${error.message}`; }
  }
  const type = element("select");
  type.setAttribute("aria-label", "Haptic type");
  bridge.hapticTypes.forEach(name => type.append(element("option", name)));
  const haptics = element("div", null, "row");
  haptics.append(type, action("Play", () => check("haptic", type.value), "compact"));
  const sensors = element("div", null, "row");
  sensors.append(action("GPS", () => check("location"), "compact"),
    action("Motion", () => check("motion"), "compact"), action("Battery", () => check("device"), "compact"));
  stack.append(sensors, action("Keyboard", () => check("keyboard", { prompt: "Keyboard test" }), "compact"),
    haptics, output);
  check("motion");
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
home();

import { action, bridge, element, haptic, isCurrent, section, showSource } from "../ui.js";

const cityNames = { TPE: "臺北市", NWT: "新北市", KEE: "基隆市", TAO: "桃園市", HSZ: "新竹市",
  HSQ: "新竹縣", MIA: "苗栗縣", TXG: "臺中市", CHA: "彰化縣", NAN: "南投縣", YUN: "雲林縣",
  CYI: "嘉義市", CYQ: "嘉義縣", TNN: "臺南市", KHH: "高雄市", PIF: "屏東縣", ILA: "宜蘭縣",
  HUA: "花蓮縣", TTT: "臺東縣", PEN: "澎湖縣", KIN: "金門縣", LIE: "連江縣", INT: "公路客運" };
const cityName = code => cityNames[code] || "";

async function api(name, params = {}) {
  const query = new URLSearchParams(params);
  if (new URLSearchParams(location.search).get("demo") === "1") query.set("demo", "1");
  let response, payload;
  try {
    response = await fetch(`/api/${name}?${query}`, { signal: AbortSignal.timeout(12000) });
    payload = await response.json();
  } catch {
    throw new Error("暫時無法連線，請稍後再試。");
  }
  if (!response.ok) throw new Error(payload.error ?? "暫時無法取得公車資料。");
  return payload;
}

function readFavorites() {
  try {
    const list = JSON.parse(localStorage.getItem("watch-transit-favorites") ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

export function createBusApp(back) {
  let favorites = readFavorites();

  function routeLabel(route) {
    return route.route_name || route.name || route.routeid;
  }

  function home() {
    const [stack] = section("公車", back);
    stack.append(action("⌕ 查詢路線", () => search("", true), "primary"),
      action("◎ 附近站牌", nearby), action("★ 我的收藏", showFavorites));
  }

  function routeButton(route) {
    const row = action(null, () => { haptic("success"); routeDetails(route); }, "line");
    const name = element("span");
    name.append(element("span", routeLabel(route), "number"));
    const info = [cityName(route.city_code), route.path_name === "Unknown" ? "" : route.path_name].filter(Boolean).join(" · ");
    if (info) name.append(element("span", info, "label"));
    row.append(name, element("span", "›"));
    return row;
  }

  function search(initial = "", openKeyboard = false) {
    const [stack, screen] = section("查詢路線", home);
    const results = element("div", null, "stack results");
    let request = 0;
    let term = initial;
    async function load(next) {
      term = next.trim();
      const active = ++request;
      results.replaceChildren(element("p", term ? `正在查詢「${term}」…` : "正在載入公車路線…", "status"));
      try {
        const { source: mode, data } = await api("routes", { query: term });
        if (!isCurrent(screen) || active !== request) return;
        showSource(mode);
        const unique = [...new Map(data.map(route => [route.routeid, route])).values()];
        results.replaceChildren(...(unique.length ? unique.map(routeButton) :
          [element("p", "找不到符合的路線。", "status")]));
      } catch (error) {
        if (isCurrent(screen) && active === request) results.replaceChildren(element("p", error.message, "status"));
      }
    }
    if (bridge) {
      const searchButton = action(initial || "⌕ 輸入路線", activate, "primary");
      stack.append(searchButton);
      async function activate() {
        try {
          const value = await bridge.keyboard({ prompt: "公車路線", initial: term });
          if (value !== null && isCurrent(screen)) {
            searchButton.textContent = value.trim() || "⌕ 輸入路線";
            load(value);
          }
        } catch (error) { if (isCurrent(screen)) results.replaceChildren(element("p", error.message, "status")); }
      }
      if (openKeyboard) activate();
    } else {
      const form = element("form", null, "row");
      const input = element("input");
      input.setAttribute("aria-label", "公車路線");
      input.placeholder = "路線編號";
      input.value = initial;
      input.maxLength = 40;
      const submit = element("button", "搜尋", "primary");
      form.append(input, submit);
      form.addEventListener("submit", event => { event.preventDefault(); load(input.value); });
      stack.append(form);
      if (openKeyboard) input.focus();
    }
    stack.append(results);
    load(initial);
  }

  async function routeDetails(route, back = () => search(routeLabel(route))) {
    const [stack, screen] = section(`${routeLabel(route)} 路`, back);
    const controls = element("div", null, "row controls");
    const list = element("div", null, "stack");
    const direction = element("select");
    direction.setAttribute("aria-label", "行駛方向");
    direction.disabled = true;
    const refresh = action("↻ 更新", () => { haptic("retry"); updateETAs(); }, "compact");
    refresh.disabled = true;
    controls.append(direction, refresh);
    const routeKey = `route:${route.routeid}`;
    const favorite = action("", () => {
      toggleFavorite({ key: routeKey, route });
      favorite.textContent = isFavorite(routeKey) ? "★ 已收藏路線" : "☆ 收藏路線";
    }, "compact");
    favorite.textContent = isFavorite(routeKey) ? "★ 已收藏路線" : "☆ 收藏路線";
    stack.append(controls, favorite, list);
    list.append(element("p", "正在載入站牌…", "status"));
    const id = encodeURIComponent(route.routeid);
    let stops;
    let realtime;
    let etaError;
    let request = 0;
    try {
      stops = await api(`routes/${id}/stops`);
      if (!isCurrent(screen)) return;
      showSource(stops.source);
      stops.data.paths.forEach((path, index) => {
        const option = element("option", path.name || `方向 ${index + 1}`);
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
      if (isCurrent(screen)) list.replaceChildren(element("p", error.message, "status"));
    }
    async function updateETAs() {
      const token = ++request;
      refresh.disabled = true;
      refresh.textContent = "更新中…";
      etaError = null;
      try { const result = await api(`routes/${id}/realtime`); if (token === request) realtime = result; }
      catch (error) { if (token === request) etaError = error.message; }
      finally {
        if (isCurrent(screen) && token === request) {
          refresh.disabled = false;
          refresh.textContent = "↻ 更新";
          renderStops();
        }
      }
    }
    function renderStops() {
      const path = stops.data.paths.find(item => String(item.pathid) === direction.value);
      const livePath = realtime?.data.paths.find(item => String(item.pathid) === direction.value);
      const etas = new Map(livePath?.stops?.map(stop => [String(stop.stopid), stop]));
      showSource(stops.source === "mock" || realtime?.source === "mock" ? "mock" : realtime && !etaError ? "live" : null);
      const rows = (path?.stops ?? []).map(stop => {
        const eta = etas.get(String(stop.stopid));
        const row = element("div", null, "line stop");
        row.append(element("span", stop.stop_name || stop.name || `第 ${stop.seq} 站`),
          element("strong", formatETA(eta)));
        return row;
      });
      if (!rows.length) rows.push(element("p", "此方向沒有站牌。", "status"));
      if (etaError) rows.unshift(element("p", etaError, "status"));
      list.replaceChildren(...rows);
    }
  }

  function formatETA(stop) {
    if (typeof stop?.eta === "number" && stop.eta >= 0) {
      if (stop.eta < 60) return "即將到站";
      return `${Math.ceil(stop.eta / 60)} 分鐘`;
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
    open.append(element("span", stop.stop_name || "未命名站牌", "label"),
      element("span", `${routeLabel(stop)} 路${Number.isFinite(stop.distance) ? ` · ${Math.round(stop.distance)} 公尺` : ""}`));
    const star = action(isFavorite(key) ? "★" : "☆", () => {
      toggleFavorite({ key, stop });
      if (back === showFavorites) showFavorites();
      else star.textContent = isFavorite(key) ? "★" : "☆";
    }, "star");
    star.setAttribute("aria-label", "切換站牌收藏");
    row.append(open, star);
    return row;
  }

  function showFavorites() {
    const [stack] = section("我的收藏", home);
    if (!favorites.length) stack.append(element("p", "收藏的路線和站牌會顯示在這裡。", "status"));
    favorites.forEach(item => {
      if (item.stop) stack.append(stopButton(item.stop, showFavorites));
      else if (item.route) {
        stack.append(action(`★ ${routeLabel(item.route)} 路`, () => routeDetails(item.route, showFavorites)));
      }
    });
  }

  async function nearby() {
    const [stack, screen] = section("附近站牌", home);
    const city = element("select");
    city.setAttribute("aria-label", "選擇縣市");
    for (const [value, name] of Object.entries({ Taipei: "臺北市", NewTaipei: "新北市", Taoyuan: "桃園市",
      Taichung: "臺中市", Tainan: "臺南市", Kaohsiung: "高雄市" })) {
      const option = element("option", name);
      option.value = value;
      city.append(option);
    }
    const gps = element("p", "正在取得定位…", "status");
    const results = element("div", null, "stack");
    const refresh = action("↻ 更新定位", () => { haptic("retry"); load(); }, "compact");
    stack.append(city, gps, refresh, results);
    city.addEventListener("change", load);
    let request = 0;
    async function load() {
      const token = ++request;
      refresh.disabled = true;
      city.disabled = true;
      gps.textContent = "正在取得定位…";
      showSource(null);
      results.replaceChildren();
      try {
        const sample = bridge ? await bridge.location() : await new Promise((resolve, reject) => {
          if (!navigator.geolocation) return reject(new Error("無法取得定位。"));
          navigator.geolocation.getCurrentPosition(value => resolve(value.coords), () => reject(new Error("無法取得定位。")), { timeout: 10000 });
        });
        if (!isCurrent(screen) || token !== request) return;
        gps.textContent = `${sample.mock ? "模擬定位" : "定位"} · ${sample.latitude.toFixed(4)}, ${sample.longitude.toFixed(4)}`;
        const result = await api("nearby", { city: city.value, lat: sample.latitude, lon: sample.longitude });
        if (!isCurrent(screen) || token !== request) return;
        showSource(result.source);
        results.replaceChildren(...(result.data.length ? result.data.map(stop => stopButton(stop, nearby)) :
          [element("p", "此縣市 500 公尺內沒有站牌。", "status")]));
      } catch (error) {
        if (isCurrent(screen) && token === request) results.replaceChildren(element("p", error.message, "status"));
      } finally {
        if (isCurrent(screen) && token === request) refresh.disabled = city.disabled = false;
      }
    }
    load();
  }

  return home;
}

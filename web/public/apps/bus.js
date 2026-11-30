import { action, bridge, element, haptic, isCurrent, onScreenExit, section, showSource } from "../ui.js";
import { openTransitMap, routeGeometry } from "./transit-map.js";
import { findStopETA, formatETA, importYABusFavorites, mergeFavorites, readFavorites, saveFavorites, stopKey } from "./favorites.js";
import { pollETAs } from "./eta-poll.js";

const cityNames = { TPE: "臺北市", NWT: "新北市", KEE: "基隆市", TAO: "桃園市", HSZ: "新竹市",
  HSQ: "新竹縣", MIA: "苗栗縣", TXG: "臺中市", CHA: "彰化縣", NAN: "南投縣", YUN: "雲林縣",
  CYI: "嘉義市", CYQ: "嘉義縣", TNN: "臺南市", KHH: "高雄市", PIF: "屏東縣", ILA: "宜蘭縣",
  HUA: "花蓮縣", TTT: "臺東縣", PEN: "澎湖縣", KIN: "金門縣", LIE: "連江縣", INT: "公路客運" };
const cityName = code => cityNames[code] || "";

async function api(name, params = {}, signal) {
  const query = new URLSearchParams(params);
  if (new URLSearchParams(location.search).get("demo") === "1") query.set("demo", "1");
  let response, payload;
  try {
    const timeout = AbortSignal.timeout(12000);
    response = await fetch(`/api/${name}?${query}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    payload = await response.json();
  } catch {
    throw new Error("暫時無法連線，請稍後再試。");
  }
  if (!response.ok) throw new Error(payload.error ?? "暫時無法取得公車資料。");
  return payload;
}

export function createBusApp(back) {
  let favorites = readFavorites(localStorage);

  function routeLabel(route) {
    return route.route_name || route.name || route.routeid;
  }

  function stopCard(card, stop, eta, direction) {
    const heading = element("span", null, "stop-heading");
    heading.append(element("strong", routeLabel(stop)), eta);
    card.append(heading);
    if (direction && direction !== "Unknown") card.append(element("span", `往 ${direction}`, "stop-direction"));
    card.append(element("span", stop.stop_name || stop.name || "未命名站牌", "stop-name"));
    if (Number.isFinite(stop.distance)) card.append(element("span", `${Math.round(stop.distance)} 公尺`, "stop-distance"));
    return card;
  }

  function home() {
    const [stack] = section("公車", back);
    stack.append(action("⌕ 查詢路線", () => search("", true), "primary"),
      action("◎ 附近站牌", () => nearby()), action("★ 我的收藏", showFavorites),
      action("備份匯入", openImport, "compact"));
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
    const [stack, screen] = section(routeLabel(route), back);
    const controls = element("div", null, "row controls");
    const list = element("div", null, "stack");
    const direction = element("select");
    direction.setAttribute("aria-label", "行駛方向");
    direction.disabled = true;
    const map = action("地圖", () => {
      const path = stops.data.paths.find(item => String(item.pathid) === direction.value);
      if (!path) return;
      openTransitMap({ title: "路線地圖", stops: path.stops,
        back: () => routeDetails({ ...route, pathid: path.pathid }, back), async load() {
          const [geometry, live] = await Promise.allSettled([
            api(`routes/${id}/paths/${encodeURIComponent(path.pathid)}/points`),
            api(`routes/${id}/realtime/buses`)
          ]);
          if (geometry.status !== "fulfilled" && live.status !== "fulfilled") throw new Error();
          const buses = (live.value?.data ?? []).filter(bus => bus &&
            String(bus.pathid ?? bus.direction) === String(path.pathid))
            .map(bus => ({ ...bus, route_name: routeLabel(route), path_name: path.name }));
          return { curve: geometry.value ? routeGeometry(geometry.value.data) : [], buses,
            source: geometry.value?.source === "mock" || live.value?.source === "mock" ? "mock" : "live",
            notice: geometry.status === "rejected" ? "無法取得路徑，仍顯示站牌。" :
              live.status === "rejected" ? "無法取得公車位置。" : undefined };
        }
      });
    }, "compact");
    map.disabled = true;
    controls.append(direction, map);
    const routeKey = `route:${route.routeid}`;
    const favorite = action("", () => {
      toggleFavorite({ key: routeKey, route });
      favorite.textContent = isFavorite(routeKey) ? "★ 已收藏路線" : "☆ 收藏路線";
    }, "compact");
    favorite.textContent = isFavorite(routeKey) ? "★ 已收藏路線" : "☆ 收藏路線";
    const status = element("p", "", "status");
    status.hidden = true;
    stack.append(controls, favorite, status, list);
    list.append(element("p", "正在載入站牌…", "status"));
    const id = encodeURIComponent(route.routeid);
    let stops;
    let realtime;
    let entries = [];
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
      map.disabled = !direction.options.length;
      direction.addEventListener("change", () => { haptic("click"); renderStops(); });
      renderStops();
      if (direction.options.length) onScreenExit(pollETAs(updateETAs).stop);
    } catch (error) {
      if (isCurrent(screen)) list.replaceChildren(element("p", error.message, "status"));
    }
    async function updateETAs(signal) {
      try {
        const result = await api(`routes/${id}/realtime`, stops.source === "mock" ? { demo: "1" } : {}, signal);
        if (signal.aborted) return;
        realtime = result;
        status.hidden = true;
      } catch (error) {
        if (signal.aborted) return;
        realtime = undefined;
        status.textContent = error.message;
        status.hidden = false;
      }
      showSource(realtime?.source ?? (stops.source === "mock" ? "mock" : null));
      renderETAs();
    }
    function renderETAs() {
      const livePath = realtime?.data.paths.find(item => String(item.pathid) === direction.value);
      const etas = new Map(livePath?.stops?.map(stop => [String(stop.stopid), stop]));
      for (const { stop, eta } of entries) setETA(eta, formatETA(etas.get(String(stop.stopid))), realtime?.source);
    }
    function renderStops() {
      const path = stops.data.paths.find(item => String(item.pathid) === direction.value);
      entries = (path?.stops ?? []).map(stop => ({ stop, eta: element("strong", null, "stop-eta") }));
      const rows = entries.map(({ stop, eta }) => {
        return stopCard(element("div", null, "stop-card"), {
          route_name: routeLabel(route), stop_name: stop.stop_name || stop.name || `第 ${stop.seq} 站`
        }, eta, path.name);
      });
      if (!rows.length) rows.push(element("p", "此方向沒有站牌。", "status"));
      list.replaceChildren(...rows);
      renderETAs();
    }
  }

  function isFavorite(key) { return favorites.some(item => item.key === key); }

  function toggleFavorite(item) {
    favorites = isFavorite(item.key) ? favorites.filter(entry => entry.key !== item.key) : [item, ...favorites];
    saveFavorites(localStorage, favorites);
    haptic("click");
  }

  function stopButton(stop, back, eta) {
    const key = stopKey(stop);
    const row = element("div", null, "stop-card stop-actions");
    const open = action(null, () => { haptic("success"); routeDetails(stop, back); }, "stop-open");
    stopCard(open, stop, eta, stop.path_name);
    const star = action(isFavorite(key) ? "★" : "☆", () => {
      toggleFavorite({ key, stop });
      if (back === showFavorites) showFavorites();
      else star.textContent = isFavorite(key) ? "★" : "☆";
    }, "star");
    star.setAttribute("aria-label", "切換站牌收藏");
    row.append(open, star);
    return row;
  }

  function setETA(eta, value, source) {
    if (eta.textContent !== value) eta.textContent = value;
    eta.classList.toggle("demo-eta", source === "mock");
  }

  async function loadStopETAs(entries, signal, current, source = null) {
    const pending = new Map();
    const sources = new Set(source ? [source] : []);
    await Promise.all(entries.map(async ({ stop, eta }) => {
      const { routeid } = stop;
      if (!pending.has(routeid)) pending.set(routeid, api(`routes/${encodeURIComponent(routeid)}/realtime`,
        source === "mock" ? { demo: "1" } : {}, signal));
      try {
        const result = await pending.get(routeid);
        if (signal.aborted || !current()) return;
        setETA(eta, formatETA(findStopETA(result.data, stop)), result.source);
        sources.add(result.source);
      } catch {
        if (!signal.aborted && current()) setETA(eta, "無到站資料");
      }
    }));
    if (!signal.aborted && current()) showSource(sources.size > 1 ? "mixed" : sources.values().next().value);
  }

  function showFavorites() {
    const [stack, screen] = section("我的收藏", home);
    if (!favorites.length) stack.append(element("p", "收藏的路線和站牌會顯示在這裡。", "status"));
    const entries = [];
    for (const item of favorites) {
      if (!item.stop) {
        if (item.route) stack.append(action(`★ ${routeLabel(item.route)}`, () => routeDetails(item.route, showFavorites)));
        continue;
      }
      const eta = element("strong", "…", "stop-eta");
      stack.append(stopButton(item.stop, showFavorites, eta));
      entries.push({ stop: item.stop, eta });
    }
    if (entries.length) {
      stack.prepend(action("地圖", () => favoritesMap(entries.map(entry => entry.stop)), "compact"));
      onScreenExit(pollETAs(signal => loadStopETAs(entries, signal, () => isCurrent(screen))).stop);
    }
  }

  // One map for every favorite stop: each route's path, its buses in that direction, nearest bus highlighted.
  async function favoritesMap(stops) {
    const paths = [...new Map(stops.map(stop => [`${stop.routeid}:${stop.pathid}`, stop])).values()];
    const fixed = new Map();
    let user;
    try {
      const sample = await bridge?.location();
      if (sample) user = [sample.latitude, sample.longitude];
    } catch {}
    openTransitMap({ title: "收藏地圖", user, stops: [], back: showFavorites, async load() {
      const results = await Promise.all(paths.map(async item => {
        const id = encodeURIComponent(item.routeid);
        const cached = fixed.get(item) ?? {};
        const [geometry, list, live, times] = await Promise.allSettled([
          cached.curve ?? api(`routes/${id}/paths/${encodeURIComponent(item.pathid)}/points`).then(r => routeGeometry(r.data)),
          cached.stops ?? api(`routes/${id}/stops`).then(r => r.data.paths
            .find(path => String(path.pathid) === String(item.pathid))?.stops ?? []),
          api(`routes/${id}/realtime/buses`),
          api(`routes/${id}/realtime`)
        ]);
        fixed.set(item, { curve: geometry.value, stops: list.value });
        const wanted = new Set(stops.filter(stop => stop.routeid === item.routeid &&
          String(stop.pathid) === String(item.pathid)).map(stop => String(stop.stopid)));
        const plate = value => String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
        const arrivals = new Map();
        for (const stop of stops) {
          if (!wanted.has(String(stop.stopid))) continue;
          for (const eta of findStopETA(times.value?.data, stop)?.etas ?? []) {
            const key = plate(eta?.plate);
            if (key && Number.isFinite(eta.eta) && eta.eta >= 0 && !(arrivals.get(key) <= eta.eta)) arrivals.set(key, eta.eta);
          }
        }
        return { curve: geometry.value ?? [], source: live.value?.source,
          stops: (list.value ?? []).filter(stop => wanted.has(String(stop.stopid))),
          buses: (live.value?.data ?? []).filter(bus => bus && String(bus.pathid ?? bus.direction) === String(item.pathid))
            .map(bus => ({ ...bus, route_name: item.route_name, path_name: item.path_name,
              arrival: arrivals.get(plate(bus.plate ?? bus.plate_numb ?? bus.PlateNumb ?? bus.id)) })) };
      }));
      return { curves: results.map(item => item.curve).filter(curve => curve.length),
        stops: results.flatMap(item => item.stops), buses: results.flatMap(item => item.buses),
        source: results.some(item => item.source === "mock") ? "mock" : "live" };
    } });
  }

  function openImport() {
    const [panel] = section("匯入收藏", home);
    const input = element("textarea");
    input.placeholder = "貼上 YABus 收藏備份";
    input.maxLength = 100_000;
    input.setAttribute("aria-label", input.placeholder);
    const status = element("p", "", "status");
    panel.append(element("p", "目前無法登入同步。若已持有 YABus 收藏備份，可匯入路線與站牌；資料只儲存在此裝置。", "status"),
      input, action("匯入", () => {
        try {
          const items = importYABusFavorites(JSON.parse(input.value));
          if (!items.length) throw new Error();
          favorites = mergeFavorites(favorites, items);
          saveFavorites(localStorage, favorites);
          showFavorites();
        } catch {
          status.textContent = "無法匯入，請確認備份含有路線或站牌。";
        }
      }, "primary"), status);
  }

  async function nearby(initialCity) {
    const [stack, screen] = section("附近站牌", home);
    const city = element("select");
    city.setAttribute("aria-label", "選擇縣市");
    for (const [value, name] of Object.entries({ Taipei: "臺北市", NewTaipei: "新北市", Taoyuan: "桃園市",
      Taichung: "臺中市", Tainan: "臺南市", Kaohsiung: "高雄市" })) {
      const option = element("option", name);
      option.value = value;
      city.append(option);
    }
    city.value = initialCity ?? "Taipei";
    let chosen = Boolean(initialCity);
    const gps = element("p", "正在取得定位…", "status");
    const results = element("div", null, "stack");
    const map = action("地圖", () => {
      const { data, source } = nearbyResults;
      const [lat, lon] = position;
      const selectedCity = city.value;
      openTransitMap({ title: "附近地圖", origin: position, stops: data, back: () => nearby(selectedCity), async load() {
        try {
          const live = await api(`cities/${selectedCity}/buses`, { lat, lon });
          return { buses: live.data.buses,
            source: source === "mock" || live.source === "mock" ? "mock" : "live",
            notice: live.data.stale ? "公車位置可能已過時。" : undefined };
        } catch {
          return { buses: [], source, notice: "無法取得公車位置，仍顯示站牌。" };
        }
      } });
    }, "compact");
    stack.append(city, gps, map, results);
    city.addEventListener("change", () => { chosen = true; load(); });
    let request = 0, position, nearbyResults, polling, entries = [];
    async function load() {
      const token = ++request;
      city.disabled = true;
      map.disabled = true;
      entries = [];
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
        if (!chosen) {
          const centers = { Taipei: [25.04, 121.56], NewTaipei: [25.01, 121.46], Taoyuan: [24.99, 121.3],
            Taichung: [24.15, 120.67], Tainan: [23, 120.21], Kaohsiung: [22.63, 120.3] };
          const far = ([lat, lon]) => Math.hypot(lat - sample.latitude, lon - sample.longitude);
          city.value = Object.keys(centers).reduce((a, b) => far(centers[a]) <= far(centers[b]) ? a : b);
        }
        const result = await api("nearby", { city: city.value, lat: sample.latitude, lon: sample.longitude });
        if (!isCurrent(screen) || token !== request) return;
        showSource(result.source);
        position = [sample.latitude, sample.longitude];
        nearbyResults = result;
        map.disabled = false;
        entries = result.data.map(stop => ({ stop, eta: element("strong", "…", "stop-eta") }));
        results.replaceChildren(...(entries.length ?
          entries.map(({ stop, eta }) => stopButton(stop, () => nearby(city.value), eta)) :
          [element("p", "此縣市 500 公尺內沒有站牌。", "status")]));
        if (polling) polling.refresh();
        else if (entries.length) {
          polling = pollETAs(signal => {
            const currentRequest = request;
            if (entries.length) return loadStopETAs(entries, signal,
              () => isCurrent(screen) && currentRequest === request, nearbyResults.source);
          });
          onScreenExit(polling.stop);
        }
      } catch (error) {
        if (isCurrent(screen) && token === request) results.replaceChildren(element("p", error.message, "status"));
      } finally {
        if (isCurrent(screen) && token === request) city.disabled = false;
      }
    }
    load();
  }

  return home;
}

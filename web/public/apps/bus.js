import { action, bridge, element, haptic, icon, isCurrent, onScreenExit, section, showSource } from "../ui.js";
import { openTransitMap, routeGeometry } from "./transit-map.js";
import { etaTier, findStopETA, formatETA, importYABusFavorites, mergeFavorites, readFavorites, routeBadgeLines, saveFavorites, stopKey } from "./favorites.js";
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

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  return meters < 1000 ? `${Math.round(meters)}m` : `${(meters / 1000).toFixed(1)}km`;
}

function makeRouteBadge(name) {
  const lines = routeBadgeLines(name);
  const badge = element("span", null, lines.length > 1 ? "route-badge two-line" : "route-badge");
  badge.setAttribute("aria-hidden", "true");
  for (const line of lines) badge.append(element("span", line));
  return badge;
}

function makeEtaBadge(text = "…", tier = "empty") {
  const badge = element("span", text, "eta-badge");
  badge.dataset.tier = tier;
  return badge;
}

function updateEtaBadge(badge, stop, source, fallbackText) {
  const text = fallbackText ?? formatETA(stop);
  const tier = fallbackText ? "empty" : etaTier(stop, source);
  if (badge.textContent !== text) badge.textContent = text;
  if (badge.dataset.tier !== tier) badge.dataset.tier = tier;
}

function makeStarButton(starred, onClick) {
  const btn = action(null, onClick, starred ? "star-btn starred" : "star-btn");
  btn.setAttribute("aria-label", starred ? "取消收藏站牌" : "收藏站牌");
  btn.append(icon(starred ? "starFilled" : "star", "ico ico-sm"));
  return btn;
}

function setStarState(btn, starred) {
  btn.classList.toggle("starred", starred);
  btn.setAttribute("aria-label", starred ? "取消收藏站牌" : "收藏站牌");
  btn.replaceChildren(icon(starred ? "starFilled" : "star", "ico ico-sm"));
}

function featureCard({ iconName, title, sub, count, featured, onClick }) {
  const btn = action(null, onClick, featured ? "feature-card featured" : "feature-card");
  const icoBox = element("span", null, "feature-icon");
  icoBox.append(icon(iconName));
  const body = element("span", null, "feature-body");
  body.append(element("strong", title, "feature-title"));
  if (sub) body.append(element("span", sub, "feature-sub"));
  btn.append(icoBox, body);
  if (count != null && count > 0) btn.append(element("span", String(count), "count-pill"));
  btn.append(icon("chevron", "ico ico-chevron"));
  return btn;
}

export function createBusApp(back) {
  let favorites = readFavorites(localStorage);

  function routeLabel(route) {
    return route.route_name || route.name || route.routeid;
  }

  function home() {
    const [stack] = section("公車", back);
    const importBtn = action(null, openImport, "secondary-link");
    importBtn.append(icon("upload", "ico ico-sm"), element("span", "匯入 YABus 備份"));
    stack.append(
      featureCard({ iconName: "search", title: "查詢路線", sub: "路線與即時到站", featured: true, onClick: () => search("", true) }),
      featureCard({ iconName: "star", title: "我的收藏", sub: "常用站牌", count: favorites.length, onClick: showFavorites }),
      featureCard({ iconName: "nearby", title: "附近站牌", sub: "500m 內公車", onClick: () => nearby() }),
      importBtn
    );
  }

  function routeButton(route, returnTo) {
    const label = routeLabel(route);
    const row = action(null, () => { haptic("success"); routeDetails(route, returnTo); }, "route-row");
    const info = element("span", null, "route-info");
    const pathText = route.path_name && route.path_name !== "Unknown" ? route.path_name : label;
    info.append(element("span", pathText, "route-title"));
    const city = cityName(route.city_code);
    if (city || pathText !== label) {
      info.append(element("span", [city, pathText !== label ? label : ""].filter(Boolean).join(" · "), "route-meta"));
    }
    row.append(makeRouteBadge(label), info, icon("chevron", "ico ico-chevron"));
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
        results.replaceChildren(...(unique.length
          ? unique.map(route => routeButton(route, () => search(term)))
          : [element("p", "找不到符合的路線。", "status")]));
      } catch (error) {
        if (isCurrent(screen) && active === request) results.replaceChildren(element("p", error.message, "status"));
      }
    }

    if (bridge) {
      const searchLabel = element("span", initial || "輸入路線編號…", initial ? "" : "search-placeholder");
      const searchButton = action(null, activate, "search-bar");
      searchButton.append(icon("search", "ico ico-sm"), searchLabel);
      stack.append(searchButton);
      async function activate() {
        try {
          const value = await bridge.keyboard({ prompt: "公車路線", initial: term });
          if (value !== null && isCurrent(screen)) {
            const trimmed = value.trim();
            searchLabel.textContent = trimmed || "輸入路線編號…";
            searchLabel.className = trimmed ? "" : "search-placeholder";
            load(value);
          }
        } catch (error) {
          if (isCurrent(screen)) results.replaceChildren(element("p", error.message, "status"));
        }
      }
      if (openKeyboard) activate();
    } else {
      const form = element("form", null, "search-form");
      const input = element("input");
      input.setAttribute("aria-label", "公車路線");
      input.placeholder = "輸入路線編號…";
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
    const label = routeLabel(route);
    const [stack, screen] = section(label, back);
    const dirHolder = element("div");
    const actionBar = element("div", null, "row controls");

    let selectedPathId = route.pathid != null ? String(route.pathid) : null;
    let stops;
    let realtime;
    let entries = [];

    const mapBtn = action(null, () => {
      const path = stops?.data.paths.find(item => String(item.pathid) === selectedPathId);
      if (!path) return;
      openTransitMap({
        title: `${label} 地圖`,
        stops: path.stops,
        back: () => routeDetails({ ...route, pathid: path.pathid }, back),
        async load() {
          const [geometry, live] = await Promise.allSettled([
            api(`routes/${id}/paths/${encodeURIComponent(path.pathid)}/points`),
            api(`routes/${id}/realtime/buses`)
          ]);
          if (geometry.status !== "fulfilled" && live.status !== "fulfilled") throw new Error();
          const buses = (live.value?.data ?? []).filter(bus => bus &&
            String(bus.pathid ?? bus.direction) === String(path.pathid))
            .map(bus => ({ ...bus, route_name: label, path_name: path.name }));
          return {
            curve: geometry.value ? routeGeometry(geometry.value.data) : [],
            buses,
            source: geometry.value?.source === "mock" || live.value?.source === "mock" ? "mock" : "live",
            notice: geometry.status === "rejected" ? "無法取得路徑，仍顯示站牌。" :
              live.status === "rejected" ? "無法取得公車位置。" : undefined
          };
        }
      });
    }, "pill-btn");
    mapBtn.append(icon("map", "ico ico-sm"), element("span", "地圖"));
    mapBtn.disabled = true;

    const routeKey = `route:${route.routeid}`;
    const favBtn = action(null, () => {
      toggleFavorite({ key: routeKey, route });
      syncFavButton();
    }, "pill-btn");
    function syncFavButton() {
      const saved = isFavorite(routeKey);
      favBtn.classList.toggle("active", saved);
      favBtn.replaceChildren(icon(saved ? "starFilled" : "star", "ico ico-sm"), element("span", saved ? "已收藏" : "收藏"));
    }
    syncFavButton();

    actionBar.append(mapBtn, favBtn);
    const status = element("p", "", "status");
    status.hidden = true;
    const listWrap = element("div");
    listWrap.append(element("p", "正在載入站牌…", "status"));
    stack.append(dirHolder, actionBar, status, listWrap);

    const id = encodeURIComponent(route.routeid);
    try {
      stops = await api(`routes/${id}/stops`);
      if (!isCurrent(screen)) return;
      showSource(stops.source);
      const paths = stops.data.paths ?? [];
      if (paths.length) {
        if (!paths.some(p => String(p.pathid) === selectedPathId)) {
          selectedPathId = String(paths[0].pathid);
        }
        renderDirectionSelector(paths);
        mapBtn.disabled = false;
        renderStops();
        onScreenExit(pollETAs(updateETAs).stop);
      } else {
        listWrap.replaceChildren(element("p", "找不到這條路線的站牌。", "status"));
      }
    } catch (error) {
      if (isCurrent(screen)) listWrap.replaceChildren(element("p", error.message, "status"));
    }

    function renderDirectionSelector(paths) {
      if (paths.length <= 2) {
        const tabs = element("div", null, "dir-tabs");
        tabs.setAttribute("role", "group");
        tabs.setAttribute("aria-label", "行駛方向");
        const buttons = paths.map((path, idx) => {
          const text = path.name && path.name !== "Unknown" ? `往 ${path.name}` : `方向 ${idx + 1}`;
          const active = String(path.pathid) === selectedPathId;
          const btn = action(text, () => {
            if (selectedPathId === String(path.pathid)) return;
            selectedPathId = String(path.pathid);
            haptic("click");
            for (const item of buttons) {
              const isSelected = item.id === selectedPathId;
              item.el.classList.toggle("active", isSelected);
              item.el.setAttribute("aria-pressed", String(isSelected));
            }
            renderStops();
          }, active ? "dir-tab active" : "dir-tab");
          btn.setAttribute("aria-pressed", String(active));
          btn.title = text;
          return { id: String(path.pathid), el: btn };
        });
        tabs.append(...buttons.map(item => item.el));
        dirHolder.replaceChildren(tabs);
      } else {
        const select = element("select");
        select.setAttribute("aria-label", "行駛方向");
        paths.forEach((path, idx) => {
          const opt = element("option", path.name ? `往 ${path.name}` : `方向 ${idx + 1}`);
          opt.value = path.pathid;
          select.append(opt);
        });
        select.value = selectedPathId;
        select.addEventListener("change", () => {
          selectedPathId = select.value;
          haptic("click");
          renderStops();
        });
        dirHolder.replaceChildren(select);
      }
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
      const livePath = realtime?.data.paths.find(item => String(item.pathid) === selectedPathId);
      const etas = new Map(livePath?.stops?.map(stop => [String(stop.stopid), stop]));
      for (const { stop, badge, plates } of entries) {
        const live = etas.get(String(stop.stopid));
        updateEtaBadge(badge, live, realtime?.source);
        const plateList = (live?.etas ?? []).map(item => item?.plate).filter(Boolean).slice(0, 2);
        plates.replaceChildren(...plateList.map(plate => element("span", plate, "bus-plate")));
      }
    }

    function renderStops() {
      const path = stops.data.paths.find(item => String(item.pathid) === selectedPathId);
      const list = element("div", null, "stop-list");
      entries = (path?.stops ?? []).map((stop, idx) => {
        const badge = makeEtaBadge("…", "empty");
        const plates = element("span", null, "stop-sub");
        const seq = Number.isFinite(stop.seq) ? stop.seq : idx + 1;
        const stopName = stop.stop_name || stop.name || `第 ${seq} 站`;
        const stopObj = {
          routeid: route.routeid,
          route_name: label,
          city_code: route.city_code,
          pathid: path.pathid,
          path_name: path.name,
          stopid: stop.stopid,
          stop_name: stopName
        };
        const key = stopKey(stopObj);
        const star = makeStarButton(isFavorite(key), () => {
          toggleFavorite({ key, stop: stopObj });
          setStarState(star, isFavorite(key));
        });
        const main = element("div", null, "stop-main");
        const sub = element("div", null, "stop-sub");
        sub.append(element("span", `#${seq}`), plates);
        main.append(element("span", stopName, "stop-title"), sub);

        const row = element("div", null, "stop-row");
        row.append(badge, main, star);
        if (route.focusStopId != null && String(stop.stopid) === String(route.focusStopId)) {
          route.focusStopId = null;
          requestAnimationFrame(() => row.scrollIntoView({ block: "center" }));
        }
        list.append(row);
        return { stop, badge, plates };
      });
      if (!entries.length) {
        listWrap.replaceChildren(element("p", "此方向沒有站牌。", "status"));
      } else {
        listWrap.replaceChildren(list);
        renderETAs();
      }
    }
  }

  function isFavorite(key) { return favorites.some(item => item.key === key); }

  function toggleFavorite(item) {
    favorites = isFavorite(item.key) ? favorites.filter(entry => entry.key !== item.key) : [item, ...favorites];
    saveFavorites(localStorage, favorites);
    haptic("click");
  }

  function stopButton(stop, back, badge) {
    const key = stopKey(stop);
    const card = element("div", null, "fav-card");
    const open = action(null, () => { haptic("success"); routeDetails(stop, back); }, "fav-open");
    const body = element("span", null, "fav-body");
    const heading = element("span", null, "fav-heading");
    heading.append(element("span", routeLabel(stop), "fav-route"), document.createTextNode(stop.stop_name || stop.name || "未命名站牌"));
    body.append(heading);
    const metaParts = [];
    if (stop.path_name && stop.path_name !== "Unknown") metaParts.push(`往 ${stop.path_name}`);
    const dist = formatDistance(stop.distance);
    if (dist) metaParts.push(dist);
    if (metaParts.length) body.append(element("span", metaParts.join(" · "), "fav-meta"));
    open.append(badge, body);

    const star = makeStarButton(isFavorite(key), () => {
      toggleFavorite({ key, stop });
      if (back === showFavorites) showFavorites();
      else setStarState(star, isFavorite(key));
    });
    card.append(open, star);
    return card;
  }

  async function loadStopETAs(entries, signal, current, source = null) {
    const pending = new Map();
    const sources = new Set(source ? [source] : []);
    await Promise.all(entries.map(async ({ stop, badge }) => {
      const { routeid } = stop;
      if (!pending.has(routeid)) {
        pending.set(routeid, api(`routes/${encodeURIComponent(routeid)}/realtime`,
          source === "mock" ? { demo: "1" } : {}, signal));
      }
      try {
        const result = await pending.get(routeid);
        if (signal.aborted || !current()) return;
        updateEtaBadge(badge, findStopETA(result.data, stop), result.source);
        sources.add(result.source);
      } catch {
        if (!signal.aborted && current()) updateEtaBadge(badge, null, null, "無資料");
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
        if (item.route) stack.append(routeButton(item.route, showFavorites));
        continue;
      }
      const badge = makeEtaBadge("…", "empty");
      stack.append(stopButton(item.stop, showFavorites, badge));
      entries.push({ stop: item.stop, badge });
    }
    if (entries.length) {
      const mapBtn = action(null, () => favoritesMap(entries.map(entry => entry.stop)), "pill-btn");
      mapBtn.append(icon("map", "ico ico-sm"), element("span", "收藏地圖"));
      stack.prepend(mapBtn);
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
    const topControls = element("div", null, "row controls");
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
    const mapBtn = action(null, () => {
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
    }, "pill-btn");
    mapBtn.append(icon("map", "ico ico-sm"), element("span", "地圖"));
    topControls.append(city, mapBtn);
    stack.append(topControls, gps, results);
    city.addEventListener("change", () => { chosen = true; load(); });
    let request = 0, position, nearbyResults, polling, entries = [];
    async function load() {
      const token = ++request;
      city.disabled = true;
      mapBtn.disabled = true;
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
        mapBtn.disabled = false;
        entries = result.data.map(stop => ({ stop, badge: makeEtaBadge("…", "empty") }));
        results.replaceChildren(...(entries.length ?
          entries.map(({ stop, badge }) => stopButton(stop, () => nearby(city.value), badge)) :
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

  return function open(params) {
    if (params && typeof params === "object" && params.route) {
      routeDetails({
        routeid: params.route,
        pathid: params.path,
        focusStopId: params.stop,
        name: params.routeName || params.route
      }, home);
      return;
    }
    home();
  };
}

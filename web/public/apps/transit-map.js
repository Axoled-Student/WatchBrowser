import { action, bridge, element, isCurrent, onCrown, section, showSource } from "../ui.js";

const svgNS = "http://www.w3.org/2000/svg";
const size = 200;

function graphic(tag, attrs) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

export function coordinate(row) {
  const lat = row?.lat ?? row?.latitude ?? row?.y;
  const lon = row?.lon ?? row?.lng ?? row?.longitude ?? row?.x;
  if (lat == null || lon == null || lat === "" || lon === "") return null;
  const point = [Number(lat), Number(lon)];
  return point.every(Number.isFinite) && Math.abs(point[0]) <= 90 &&
    Math.abs(point[1]) <= 180 && point.some(Boolean) ? point : null;
}

export function routeGeometry({ polyline, points }) {
  let lat = 0, lon = 0, index = 0;
  const route = [];
  function delta() {
    let bits = 0;
    for (let shift = 0; shift <= 25 && index < polyline.length; shift += 5) {
      const digit = polyline.charCodeAt(index++) - 63;
      if (digit < 0 || digit > 63) break;
      bits |= (digit & 31) << shift;
      if (digit < 32) return bits & 1 ? ~(bits >>> 1) : bits >>> 1;
    }
    throw new Error("路線座標格式不正確。");
  }
  if (typeof polyline === "string" && polyline) {
    try {
      while (index < polyline.length) {
        lat += delta();
        lon += delta();
        const point = coordinate({ lat: lat / 1e5, lon: lon / 1e5 });
        if (!point) throw new Error("路線座標超出範圍。");
        route.push(point);
      }
      return route;
    } catch {}
  }
  return (Array.isArray(points) ? points : []).map(coordinate).filter(Boolean);
}

const busName = bus => String(bus?.plate ?? bus?.plate_numb ?? bus?.PlateNumb ?? bus?.id ?? "");
const busDetail = bus => [bus?.route_name ?? bus?.routeid, bus?.path_name && `往 ${bus.path_name}`,
  Number.isFinite(Number(bus?.speed)) && `${Math.round(Number(bus.speed))} km/h`].filter(Boolean).join(" · ");
const curvesOf = data => data.curves ?? (data.curve?.length ? [data.curve] : []);
// Index of the bus to highlight and its label: the soonest arrival when known, else the closest to `origin`.
function nearestBus(buses, origin) {
  let best = -1, least = Infinity;
  buses.forEach((bus, index) => {
    if (Number.isFinite(bus?.arrival) && bus.arrival < least) { least = bus.arrival; best = index; }
  });
  if (best >= 0) return [best, least < 60 ? "即將到站" : `最快到站 ${Math.ceil(least / 60)}分`];
  if (!origin) return [-1, ""];
  const aspect = Math.cos(origin[0] * Math.PI / 180);
  buses.forEach((bus, index) => {
    const point = coordinate(bus);
    if (!point) return;
    const distance = Math.hypot(point[0] - origin[0], (point[1] - origin[1]) * aspect);
    if (distance < least) { least = distance; best = index; }
  });
  return [best, "最近"];
}
const stopName = stop => String(stop?.name ?? stop?.stop_name ?? stop?.StopName ?? "");

// Shows the watch's native Apple Maps sheet and keeps bus positions fresh until it is closed.
async function openNativeMap({ title, origin, user, stops, load }) {
  const place = name => row => {
    const point = coordinate(row);
    return point && { lat: point[0], lon: point[1], name: name(row) };
  };
  let open = true, busy = false;
  const send = async () => {
    if (busy || !open || document.hidden) return;
    busy = true;
    try {
      const data = await load();
      const curves = curvesOf(data);
      const [near, label] = nearestBus(data.buses, user);
      if (open) await bridge.map({ title, route: curves[0] ?? [], routes: curves,
        showsUser: Boolean(origin ?? user), origin: origin ?? null,
        stops: (data.stops ?? stops).map(place(stopName)).filter(Boolean),
        buses: data.buses.map((bus, index) => {
          const item = place(busName)(bus);
          return item && { ...item, detail: [busDetail(bus), index === near && label].filter(Boolean).join(" · "), near: index === near };
        }).filter(Boolean) });
    } finally { busy = false; }
  };
  await send();
  const timer = setInterval(() => send().catch(() => {}), 5000);
  window.addEventListener("mapclosed", () => { open = false; clearInterval(timer); }, { once: true });
}

export function openTransitMap(options) {
  if (!bridge?.map) return openWebMap(options);
  return openNativeMap(options).catch(() => openWebMap(options));
}

function openWebMap({ title, back, origin = null, user, stops, load }) {
  origin ??= user ?? null;
  const [stack, screen] = section(title, back);
  const svg = graphic("svg", { viewBox: `0 0 ${size} ${size}`, class: "transit-map", role: "img", "aria-label": title });
  const status = element("p", "", "status");
  const controls = element("div", null, "row");
  let zoom = 1, points = [], buses = [], near = null, curves = [], shift = [0, 0], pointer;
  const refresh = action("更新", update, "compact");
  for (const [label, factor] of [["縮小", 0.8], ["放大", 1.25]]) {
    controls.append(action(label, () => changeZoom(factor), "compact"));
  }
  controls.append(refresh);
  stack.append(svg, controls, status);
  svg.addEventListener("pointerdown", event => {
    if (!event.isPrimary) return;
    pointer = [event.clientX, event.clientY];
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", event => {
    if (!svg.hasPointerCapture(event.pointerId)) return;
    const scale = size / svg.getBoundingClientRect().width;
    shift = [shift[0] + (event.clientX - pointer[0]) * scale, shift[1] + (event.clientY - pointer[1]) * scale];
    pointer = [event.clientX, event.clientY];
    draw();
  });
  const zoomBy = delta => changeZoom(Math.exp(Math.max(-0.5, Math.min(0.5, delta))));
  const scrollCenter = 220;
  function scrollToZoom() {
    const distance = window.scrollY - scrollCenter;
    if (!distance) return;
    window.scrollTo(0, scrollCenter);
    zoomBy(distance / 150);
  }
  if (bridge) {
    document.body.dataset.map = "";
    window.scrollTo(0, scrollCenter);
    window.addEventListener("scroll", scrollToZoom);
  }
  onCrown(delta => zoomBy(delta * 2), () => {
    window.removeEventListener("scroll", scrollToZoom);
    delete document.body.dataset.map;
  });
  draw();
  update();

  function changeZoom(factor) {
    const next = Math.max(0.75, Math.min(12, zoom * factor));
    if (next === zoom) return;
    zoom = next;
    draw();
  }

  async function update() {
    refresh.disabled = true;
    status.textContent = "正在載入地圖…";
    try {
      const data = await load();
      if (!isCurrent(screen)) return;
      curves = curvesOf(data);
      points = (data.stops ?? stops).map(coordinate).filter(Boolean);
      buses = data.buses.map(coordinate).filter(Boolean);
      near = coordinate(data.buses[nearestBus(data.buses, user)[0]]);
      showSource(data.source);
      status.textContent = data.notice ?? (data.source === "mock" ? "示範地圖" :
        buses.length ? "● 站牌　◆ 公車" : "目前沒有公車位置。");
      draw();
    } catch {
      if (isCurrent(screen)) status.textContent = "無法載入地圖，請重試。";
    } finally {
      if (isCurrent(screen)) refresh.disabled = false;
    }
  }

  function draw() {
    const bounds = [...curves.flat(), ...points, ...(origin ? [origin] : [])];
    if (!bounds.length) bounds.push(...buses);
    if (!bounds.length) return;
    const extrema = bounds.reduce(([south, north, west, east], [lat, lon]) =>
      [Math.min(south, lat), Math.max(north, lat), Math.min(west, lon), Math.max(east, lon)],
    [Infinity, -Infinity, Infinity, -Infinity]);
    const [south, north, west, east] = extrema;
    const [lat, lon] = origin ?? [(south + north) / 2, (west + east) / 2];
    const aspect = Math.cos(lat * Math.PI / 180);
    const scale = (size - 30) * zoom / Math.max(0.004, (north - south), (east - west) * aspect);
    const project = ([y, x]) => [size / 2 + shift[0] + (x - lon) * scale * aspect,
      size / 2 + shift[1] - (y - lat) * scale];
    const features = [];
    for (const curve of curves) if (curve.length > 1) features.push(graphic("polyline", {
      points: curve.map(project).map(point => point.map(n => n.toFixed(1)).join(",")).join(" "),
      class: "map-route"
    }));
    for (const point of points) {
      const [cx, cy] = project(point);
      features.push(graphic("circle", { cx, cy, r: 3, class: "map-stop" }));
    }
    for (const point of buses) {
      const [x, y] = project(point);
      features.push(graphic("path", { d: `M${x},${y - 5} l5,5 -5,5 -5,-5 Z`, class: near && point[0] === near[0] && point[1] === near[1] ? "map-bus near" : "map-bus" }));
    }
    if (origin) {
      const [cx, cy] = project(origin);
      features.push(graphic("circle", { cx, cy, r: 5, class: "map-origin" }));
    }
    svg.replaceChildren(...features);
  }
}

const storageKey = "watch-transit-favorites";
const seedKey = "watch-transit-taichung-favorites-v1";
const stopName = "臺中高工(高工路)";

export const stopKey = stop => `stop:${stop.routeid}:${stop.pathid}:${stop.stopid}`;

const seeded = [
  { routeid: "TXG4030", pathid: 0, stopid: "21815", route_name: "綠3", path_name: "臺中市議會" },
  { routeid: "TXG73", pathid: 1, stopid: "21938", route_name: "73", path_name: "統聯轉運站" }
].map(route => {
  const stop = { ...route, stop_name: stopName, city_code: "TXG" };
  return { key: stopKey(stop), stop };
});

export function readFavorites(storage) {
  try {
    const saved = JSON.parse(storage.getItem(storageKey) ?? "[]");
    const existing = Array.isArray(saved) ? saved : [];
    if (storage.getItem(seedKey)) return existing;
    const merged = mergeFavorites(existing, seeded);
    storage.setItem(storageKey, JSON.stringify(merged));
    storage.setItem(seedKey, "1");
    return merged;
  } catch { return seeded; }
}

export function saveFavorites(storage, favorites) {
  try { storage.setItem(storageKey, JSON.stringify(favorites)); } catch {}
}

export function mergeFavorites(existing, incoming) {
  return [...new Map([...incoming, ...existing].map(item => [item.key, item])).values()];
}

export function findStopETA(data, stop) {
  return data?.paths?.find(path => String(path.pathid) === String(stop.pathid))?.stops
    ?.find(item => String(item.stopid) === String(stop.stopid));
}

export function formatETA(stop) {
  if (Number.isFinite(stop?.eta) && stop.eta >= 0) {
    if (stop.eta === 0) return "進站中";
    return stop.eta < 60 ? "即將進站" : `${Math.ceil(stop.eta / 60)}分`;
  }
  return stop?.message?.trim() || "—";
}

// Mirrors YABus buildEtaPresentation color tiers for rounded-square ETA badges.
export function etaTier(stop, source) {
  if (source === "mock") return "demo";
  if (Number.isFinite(stop?.eta) && stop.eta >= 0) {
    if (stop.eta === 0) return "arriving";
    if (stop.eta < 60) return "soon";
    if (stop.eta < 180) return "urgent";
    return "normal";
  }
  const msg = stop?.message?.trim() || "";
  if (!msg) return "empty";
  if (/^\d{1,2}:\d{2}$/.test(msg)) return "scheduled";
  return "muted";
}

// Mirrors YABus RouteNameBadge line-splitting so route numbers fit cleanly inside a square badge.
const lineSeparators = new Set([" ", "-", "－", "–", "—", "/", "／", "、", "·"]);
const openingBrackets = new Set(["(", "（", "[", "【", "〔"]);
const codeChar = /^[0-9A-Za-z]$/;

export function routeBadgeLines(name) {
  const chars = [...String(name ?? "").trim()];
  if (!chars.length) return ["?"];
  if (chars.length <= 4) return [chars.join("")];
  const mid = chars.length / 2;
  let firstEnd = null, secondStart = null, best = Infinity;
  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1], curr = chars[i];
    if (lineSeparators.has(prev)) continue;
    const isSep = lineSeparators.has(curr);
    if (!isSep && !openingBrackets.has(curr) && codeChar.test(prev) === codeChar.test(curr)) continue;
    const dist = Math.abs(i - mid);
    if (dist < best) { best = dist; firstEnd = i; secondStart = isSep ? i + 1 : i; }
  }
  if (firstEnd == null) {
    if (chars.every(c => codeChar.test(c))) return [chars.join("")];
    firstEnd = secondStart = Math.ceil(chars.length / 2);
  }
  const a = chars.slice(0, firstEnd).join("").trim();
  const b = chars.slice(secondStart).join("").trim();
  return a && b ? [a, b] : [chars.join("")];
}

export function importYABusFavorites(document) {
  const payload = document?.payload ?? document;
  if ((document?.schema_version != null && Number(document.schema_version) !== 2) ||
      !payload?.groups || typeof payload.groups !== "object" || Array.isArray(payload.groups)) {
    throw new Error("無法辨識 YABus 收藏備份。");
  }
  const parsed = [];
  for (const group of Object.values(payload.groups)) {
    if (!Array.isArray(group)) continue;
    for (const item of group) {
      if (typeof item?.routeId !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(item.routeId)) continue;
      const route = { routeid: item.routeId, route_name: typeof item.routeName === "string" ? item.routeName : item.routeId };
      if (item.type === "route") {
        parsed.push({ key: `route:${route.routeid}`, route });
      } else if ((item.type == null || item.type === "boarding") && Number.isInteger(item.pathId) && item.pathId >= 0) {
        const stopid = typeof item.rawStopId === "string" && item.rawStopId.trim() ?
          item.rawStopId.trim() : Number.isInteger(item.stopId) && item.stopId > 0 ? String(item.stopId) : "";
        if (!stopid) continue;
        const stop = { ...route, pathid: item.pathId, stopid,
          stop_name: typeof item.stopName === "string" ? item.stopName : "" };
        parsed.push({ key: stopKey(stop), stop });
      }
    }
  }
  return mergeFavorites([], parsed);
}

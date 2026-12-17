import * as busEta from "./bus-eta.mjs";
import * as nextDeparture from "./next-departure.mjs";
import * as serverStatus from "./server-status.mjs";
import { WIDGET_FAMILIES, validateRenderResponse } from "./validate.mjs";

const WIDGETS = [busEta, nextDeparture, serverStatus];
const BY_ID = new Map(WIDGETS.map(widget => [widget.meta.id, widget]));

export { WIDGET_FAMILIES, validateRenderResponse };

export function listWidgets() {
  return WIDGETS.map(widget => widget.meta);
}

export function getWidget(id) {
  return BY_ID.get(id) ?? null;
}

export async function renderWidget(id, family, params, ctx) {
  const widget = getWidget(id);
  if (!widget) {
    return { error: `Unknown widget "${id}".`, status: 404 };
  }
  const resolvedFamily = family || widget.meta.families[0] || "accessoryRectangular";
  if (!WIDGET_FAMILIES.includes(resolvedFamily)) {
    return { error: `Unsupported widget family "${resolvedFamily}".`, status: 400 };
  }
  const payload = await widget.render(params, resolvedFamily, ctx);
  const check = validateRenderResponse(payload);
  if (!check.valid) {
    return {
      error: `Widget "${id}" produced an invalid view tree: ${check.errors.join("; ")}`,
      status: 500
    };
  }
  return { payload, status: 200 };
}

export async function handleWidgetAction({ widgetId, action, params } = {}, ctx = {}) {
  if (typeof widgetId !== "string" || typeof action !== "string" || !action.trim()) {
    return { error: "Missing widgetId or action.", status: 400 };
  }
  const widget = getWidget(widgetId);
  if (!widget) {
    return { error: `Unknown widget "${widgetId}".`, status: 404 };
  }
  if (typeof widget.handleAction === "function") {
    const result = await widget.handleAction(action, params ?? {}, ctx);
    return { payload: { ok: true, reload: true, ...result }, status: 200 };
  }
  return { payload: { ok: true, reload: true }, status: 200 };
}

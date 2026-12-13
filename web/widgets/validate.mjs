export const WIDGET_FAMILIES = [
  "accessoryCircular",
  "accessoryCorner",
  "accessoryRectangular",
  "accessoryInline"
];

const NODE_TYPES = new Set([
  "vstack",
  "hstack",
  "zstack",
  "spacer",
  "text",
  "date",
  "symbol",
  "image",
  "gauge",
  "progress",
  "widgetLabel",
  "button",
  "toggle",
  "link"
]);

const FONTS = new Set([
  "largeTitle",
  "title",
  "title2",
  "title3",
  "headline",
  "subheadline",
  "body",
  "callout",
  "footnote",
  "caption",
  "caption2"
]);

const WEIGHTS = new Set([
  "ultraLight",
  "thin",
  "light",
  "regular",
  "medium",
  "semibold",
  "bold",
  "heavy",
  "black"
]);

const DESIGNS = new Set(["default", "rounded", "monospaced", "serif"]);

const ALIGNMENTS = new Set([
  "leading",
  "center",
  "trailing",
  "top",
  "bottom",
  "topLeading",
  "topTrailing",
  "bottomLeading",
  "bottomTrailing"
]);

const DATE_STYLES = new Set(["timer", "relative", "offset", "time", "date"]);
const RENDERING_MODES = new Set(["monochrome", "hierarchical", "palette", "multicolor"]);

function isValidIsoDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validateNode(node, path, errors, depth = 0) {
  if (depth > 16) {
    errors.push(`${path}: max nesting depth (16) exceeded`);
    return;
  }
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    errors.push(`${path}: node must be an object`);
    return;
  }
  if (!NODE_TYPES.has(node.type)) {
    errors.push(`${path}.type: unsupported node type "${node.type}"`);
    return;
  }
  if (node.font !== undefined && !FONTS.has(node.font)) {
    errors.push(`${path}.font: invalid font "${node.font}"`);
  }
  if (node.weight !== undefined && !WEIGHTS.has(node.weight)) {
    errors.push(`${path}.weight: invalid weight "${node.weight}"`);
  }
  if (node.design !== undefined && !DESIGNS.has(node.design)) {
    errors.push(`${path}.design: invalid design "${node.design}"`);
  }
  if (node.alignment !== undefined && !ALIGNMENTS.has(node.alignment)) {
    errors.push(`${path}.alignment: invalid alignment "${node.alignment}"`);
  }
  if (node.renderingMode !== undefined && !RENDERING_MODES.has(node.renderingMode)) {
    errors.push(`${path}.renderingMode: invalid renderingMode "${node.renderingMode}"`);
  }
  if (node.type === "text" && typeof node.text !== "string") {
    errors.push(`${path}.text: text node requires string "text"`);
  }
  if (node.type === "date") {
    if (!isValidIsoDate(node.date)) {
      errors.push(`${path}.date: date node requires valid ISO date-time`);
    }
    if (node.style !== undefined && !DATE_STYLES.has(node.style)) {
      errors.push(`${path}.style: invalid date style "${node.style}"`);
    }
  }
  if (node.type === "symbol" && typeof node.name !== "string") {
    errors.push(`${path}.name: symbol node requires string "name"`);
  }
  if (node.type === "image" && typeof node.url !== "string") {
    errors.push(`${path}.url: image node requires string "url"`);
  }
  if (node.type === "gauge" && typeof node.value !== "number") {
    errors.push(`${path}.value: gauge node requires numeric "value"`);
  }
  if (node.type === "progress") {
    const hasInterval = isValidIsoDate(node.startDate) && isValidIsoDate(node.endDate);
    const hasValue = typeof node.value === "number";
    if (!hasInterval && !hasValue) {
      errors.push(`${path}: progress node requires numeric "value" or "startDate"+"endDate"`);
    }
  }
  if ((node.type === "button" || node.type === "toggle") && typeof node.action !== "string") {
    errors.push(`${path}.action: ${node.type} node requires string "action"`);
  }
  if (node.type === "link" && typeof node.destination !== "string") {
    errors.push(`${path}.destination: link node requires string "destination"`);
  }
  if (node.children !== undefined) {
    if (!Array.isArray(node.children)) {
      errors.push(`${path}.children: must be an array`);
    } else {
      node.children.forEach((child, index) => validateNode(child, `${path}.children[${index}]`, errors, depth + 1));
    }
  }
  if (node.child !== undefined) {
    validateNode(node.child, `${path}.child`, errors, depth + 1);
  }
  if (node.label !== undefined && typeof node.label === "object") {
    validateNode(node.label, `${path}.label`, errors, depth + 1);
  }
}

export function validateRenderResponse(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: ["payload must be an object"] };
  }
  if (payload.version !== 1) {
    errors.push(`version must be 1, got ${payload.version}`);
  }
  if (payload.family !== undefined && !WIDGET_FAMILIES.includes(payload.family)) {
    errors.push(`family "${payload.family}" is not supported`);
  }
  if (payload.reloadAfter !== undefined && !isValidIsoDate(payload.reloadAfter)) {
    errors.push("reloadAfter must be an ISO 8601 date-time string");
  }
  if (!Array.isArray(payload.entries) || payload.entries.length === 0) {
    errors.push("entries must be a non-empty array");
  } else {
    payload.entries.forEach((entry, index) => {
      if (!entry || typeof entry !== "object") {
        errors.push(`entries[${index}] must be an object`);
        return;
      }
      if (!isValidIsoDate(entry.date)) {
        errors.push(`entries[${index}].date must be an ISO 8601 date-time string`);
      }
      if (entry.relevance !== undefined && (typeof entry.relevance !== "number" || entry.relevance < 0 || entry.relevance > 1)) {
        errors.push(`entries[${index}].relevance must be a number in [0, 1]`);
      }
      validateNode(entry.view, `entries[${index}].view`, errors);
    });
  }
  return { valid: errors.length === 0, errors };
}

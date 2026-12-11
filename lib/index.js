// src/index.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { dirname as dirname2, join as join4 } from "node:path";
import { fileURLToPath } from "node:url";

// src/host/core/path.ts
function parsePath(expr) {
  if (typeof expr !== "string" || expr.length === 0 || expr[0] !== "$") return null;
  const segments = [];
  let i = 1;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === ".") {
      const match = /^[A-Za-z0-9_$-]+/.exec(expr.slice(i + 1));
      if (match === null) return null;
      segments.push(match[0]);
      i += 1 + match[0].length;
      continue;
    }
    if (ch === "[") {
      const close = expr.indexOf("]", i + 1);
      if (close < 0) return null;
      const inner = expr.slice(i + 1, close);
      if (/^\d+$/.test(inner)) {
        segments.push(Number(inner));
      } else {
        const quoted = /^(['"])(.*)\1$/.exec(inner);
        if (quoted === null) return null;
        segments.push(quoted[2]);
      }
      i = close + 1;
      continue;
    }
    return null;
  }
  return segments;
}
function getPath(root, segments) {
  let current = root;
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(current) || segment >= current.length) return { found: false };
      current = current[segment];
      continue;
    }
    if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return { found: false };
    }
    current = current[segment];
  }
  return { found: true, value: current };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/host/core/validate.ts
var ZONES = ["top-left", "top-right", "bottom-left", "bottom-right", "composer-dock"];
var FLOATING_ZONES = ["top-left", "top-right", "bottom-left", "bottom-right"];
var SLOT_ZONES = ["shell.bottom", "conversation.input.dock", "conversation.composer.dock", "sidebar.footer.action"];
var SLOT_FALLBACKS = ["hide", "float", "bottom"];
var KINDS = ["currency", "percent", "tokens", "credits", "count", "boolean", "text", "link"];
var DISPLAY_TYPES = ["text", "bar", "badge", "switch", "link"];
var DISPLAY_BY_KIND = {
  currency: ["text", "badge", "link"],
  percent: ["text", "bar", "badge"],
  tokens: ["text", "badge", "link"],
  credits: ["text", "badge", "link"],
  count: ["text", "badge", "link"],
  boolean: ["badge", "switch"],
  text: ["text", "badge"],
  link: ["link"]
};
var DERIVES_BY_KIND = {
  currency: ["value", "remaining", "sum"],
  tokens: ["value", "remaining", "sum"],
  credits: ["value", "remaining", "sum"],
  count: ["value", "remaining", "sum"],
  percent: ["ratio", "remainingPercent"],
  boolean: ["value"],
  text: ["value"],
  link: ["value"]
};
var MAX_DEFS = 32;
var MAX_PATHS = 6;
var MAX_PATH_LENGTH = 256;
var MAX_CARDS = 24;
var MAX_METRICS_PER_CARD = 4;
var ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
var REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
var HEADER_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
function fail(code, field, message) {
  return { ok: false, error: { code, field, message } };
}
function urlProblem(raw, allowHttp) {
  if (typeof raw !== "string" || raw.trim() === "") return "url is required";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "url is not valid";
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    return "url must use https";
  }
  if (url.username !== "" || url.password !== "") return "url must not embed credentials";
  if (url.hash !== "") return "url must not carry a fragment";
  return void 0;
}
function validateOptions(display) {
  const options = display.options ?? {};
  if (options === null || typeof options !== "object") return fail("invalid-display", "display.options", "options must be an object");
  if (options.decimals !== void 0 && (!Number.isInteger(options.decimals) || options.decimals < 0 || options.decimals > 4)) {
    return fail("invalid-display", "display.options.decimals", "decimals must be 0..4");
  }
  if (options.height !== void 0 && (typeof options.height !== "number" || options.height < 2 || options.height > 12)) {
    return fail("invalid-display", "display.options.height", "height must be 2..12");
  }
  if (options.thresholds !== void 0) {
    if (!Array.isArray(options.thresholds) || options.thresholds.length > 4) {
      return fail("invalid-display", "display.options.thresholds", "thresholds must hold at most four values");
    }
    let previous = -1;
    for (const value of options.thresholds) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100 || value < previous) {
        return fail("invalid-display", "display.options.thresholds", "thresholds must be ascending values within 0..100");
      }
      previous = value;
    }
  }
  for (const key of ["showLimit", "showRemaining", "showReset"]) {
    if (options[key] !== void 0 && typeof options[key] !== "boolean") {
      return fail("invalid-display", `display.options.${key}`, `${key} must be a boolean`);
    }
  }
  for (const key of ["onLabel", "offLabel"]) {
    if (options[key] !== void 0 && (typeof options[key] !== "string" || options[key].length > 24)) {
      return fail("invalid-display", `display.options.${key}`, `${key} must be a string of at most 24 characters`);
    }
  }
  return { ok: true };
}
function validateDef(raw, { presets, existing = [], isCreate = true, allowHttp = false }) {
  if (!isRecord(raw)) return fail("invalid-def", "def", "definition must be an object");
  const def = raw;
  if (typeof def.id !== "string" || !ID_PATTERN.test(def.id)) {
    return fail("invalid-id", "id", "id must be 1-32 lowercase letters, digits or hyphens");
  }
  if (typeof def.label !== "string" || def.label.trim().length === 0 || def.label.trim().length > 40) {
    return fail("invalid-label", "label", "label must be 1-40 characters");
  }
  const preset = presets.find((entry) => entry.id === def.preset);
  if (preset === void 0) return fail("unknown-preset", "preset", "unknown preset");
  if (isCreate && existing.some((entry) => entry.id === def.id)) {
    return fail("duplicate-id", "id", "id already exists");
  }
  if (preset.id !== "custom") {
    if (typeof def.interface !== "string" || !preset.interfaces.some((entry) => entry.id === def.interface)) {
      return fail("unknown-interface", "interface", "unknown interface for this preset");
    }
  }
  if (def.format === null || typeof def.format !== "object") return fail("invalid-format", "format", "format is required");
  if (!KINDS.includes(def.format.kind)) return fail("invalid-kind", "format.kind", "unknown data semantics");
  if (def.display === null || typeof def.display !== "object") return fail("invalid-display", "display", "display is required");
  if (!DISPLAY_TYPES.includes(def.display.type)) {
    return fail("invalid-display", "display.type", "unknown display form");
  }
  const allowed = DISPLAY_BY_KIND[def.format.kind] ?? [];
  if (!allowed.includes(def.display.type)) {
    return fail("incompatible-display", "display.type", `this data semantics does not support ${def.display.type}`);
  }
  const optionsCheck = validateOptions(def.display);
  if (!optionsCheck.ok) return optionsCheck;
  const derive = def.extract?.derive ?? "value";
  if (!DERIVES_BY_KIND[def.format.kind].includes(derive)) {
    return fail("incompatible-derive", "extract.derive", `derive ${derive} does not fit ${def.format.kind}`);
  }
  if (def.format.kind === "link") {
    if (def.link === void 0 || typeof def.link.url !== "string") {
      return fail("invalid-link", "link.url", "link metrics need a link.url");
    }
    const problem = urlProblem(def.link.url, allowHttp);
    if (problem !== void 0) return fail("invalid-link", "link.url", problem);
    return { ok: true, def };
  }
  if (def.extract === null || typeof def.extract !== "object") {
    return fail("invalid-extract", "extract", "extract is required");
  }
  const fields = ["value", "limit", "currency", "resetsAt"].filter((key) => def.extract[key] !== void 0);
  if (fields.length > MAX_PATHS) return fail("invalid-extract", "extract", "too many paths");
  if (def.extract.value === void 0) return fail("invalid-extract", "extract.value", "value path is required");
  for (const key of fields) {
    if (typeof def.extract[key] !== "string" || def.extract[key].length > MAX_PATH_LENGTH) {
      return fail("invalid-extract", `extract.${key}`, "path must be a string within the length limit");
    }
    if (parsePath(def.extract[key]) === null) {
      return fail("invalid-path", `extract.${key}`, "path is malformed");
    }
  }
  if (derive === "ratio" || derive === "remainingPercent") {
    if (def.extract.limit === void 0) return fail("invalid-extract", "extract.limit", "a ratio needs a limit path");
  }
  if (preset.id === "custom") {
    if (def.request === null || typeof def.request !== "object") {
      return fail("invalid-request", "request", "custom metrics need a request");
    }
    const problem = urlProblem(def.request.url, allowHttp);
    if (problem !== void 0) return fail("invalid-request", "request.url", problem);
    if (def.request.method !== void 0 && !["GET", "POST"].includes(def.request.method)) {
      return fail("invalid-request", "request.method", "method must be GET or POST");
    }
    const auth = def.request.auth ?? { type: "none" };
    if (!["none", "bearer", "header", "basic", "query"].includes(auth.type)) {
      return fail("invalid-request", "request.auth.type", "unknown auth type");
    }
    if (auth.type !== "none" && (typeof auth.ref !== "string" || !REF_PATTERN.test(auth.ref))) {
      return fail("invalid-request", "request.auth.ref", "credential reference is malformed");
    }
    if (auth.type === "header" && (typeof auth.name !== "string" || !HEADER_PATTERN.test(auth.name))) {
      return fail("invalid-request", "request.auth.name", "header name is malformed");
    }
    if (auth.type === "query" && (typeof auth.name !== "string" || !HEADER_PATTERN.test(auth.name))) {
      return fail("invalid-request", "request.auth.name", "query parameter name is malformed");
    }
    if (def.request.body !== void 0 && JSON.stringify(def.request.body).length > 8192) {
      return fail("invalid-request", "request.body", "request body is too large");
    }
  } else if (def.fields !== void 0 && !isRecord(def.fields)) {
    return fail("invalid-fields", "fields", "fields must be an object");
  }
  if (isCreate && existing.length >= MAX_DEFS) return fail("too-many-definitions", "defs", "definition limit reached");
  return { ok: true, def };
}
function validateLayout(raw) {
  if (!isRecord(raw)) return fail("invalid-layout", "layout", "layout must be an object");
  if (raw.version !== 1) return fail("invalid-layout", "layout.version", "unsupported layout version");
  if (!isRecord(raw.zones)) return fail("invalid-layout", "layout.zones", "zones must be an object");
  for (const [zone, value] of Object.entries(raw.zones)) {
    if (!ZONES.includes(zone)) return fail("invalid-layout", `zones.${zone}`, "unknown zone");
    if (!isRecord(value)) return fail("invalid-layout", `zones.${zone}`, "zone must be an object");
    for (const key of ["offsetX", "offsetY"]) {
      if (value[key] !== void 0 && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < -200 || value[key] > 400)) {
        return fail("invalid-layout", `zones.${zone}.${key}`, "offset must be within -200..400");
      }
    }
  }
  if (!Array.isArray(raw.cards)) return fail("invalid-layout", "layout.cards", "cards must be an array");
  if (raw.cards.length > MAX_CARDS) return fail("invalid-layout", "layout.cards", "too many cards");
  const ids = /* @__PURE__ */ new Set();
  for (const card of raw.cards) {
    if (!isRecord(card)) return fail("invalid-layout", "cards", "card must be an object");
    if (typeof card.id !== "string" || card.id.length === 0 || card.id.length > 32 || ids.has(card.id)) {
      return fail("invalid-layout", "cards.id", "card id is missing or duplicated");
    }
    ids.add(card.id);
    if (!ZONES.includes(card.zone)) return fail("invalid-layout", "cards.zone", "unknown zone");
    if (!Array.isArray(card.metrics) || card.metrics.length < 1 || card.metrics.length > MAX_METRICS_PER_CARD) {
      return fail("invalid-layout", "cards.metrics", "a card needs 1-4 metric ids");
    }
    if (card.metrics.some((id) => typeof id !== "string" || id.length === 0 || id.length > 64)) {
      return fail("invalid-layout", "cards.metrics", "metric ids must be strings");
    }
    if (card.layout !== "rows" && card.layout !== "inline") {
      return fail("invalid-layout", "cards.layout", "layout must be rows or inline");
    }
    if (card.label !== null && card.label !== void 0 && (typeof card.label !== "string" || card.label.length > 40)) {
      return fail("invalid-layout", "cards.label", "label must be null or at most 40 characters");
    }
    if (card.hidden !== void 0 && typeof card.hidden !== "boolean") {
      return fail("invalid-layout", "cards.hidden", "hidden must be a boolean");
    }
    if (card.width !== void 0) {
      if (!isRecord(card.width) || !["auto", "px", "%"].includes(card.width.unit)) {
        return fail("invalid-layout", "cards.width", "width unit must be auto, px or %");
      }
      if (card.width.unit !== "auto") {
        if (typeof card.width.value !== "number" || !Number.isFinite(card.width.value)) {
          return fail("invalid-layout", "cards.width.value", "width needs a numeric value");
        }
        if (card.width.unit === "px" && (card.width.value < 24 || card.width.value > 1600)) {
          return fail("invalid-layout", "cards.width.value", "pixel width must be within 24..1600");
        }
        if (card.width.unit === "%" && (card.width.value < 5 || card.width.value > 100)) {
          return fail("invalid-layout", "cards.width.value", "percentage width must be within 5..100");
        }
      }
    }
    if (card.height !== void 0) {
      if (!isRecord(card.height) || !["auto", "px"].includes(card.height.unit)) {
        return fail("invalid-layout", "cards.height", "height unit must be auto or px");
      }
      if (card.height.unit !== "auto") {
        if (typeof card.height.value !== "number" || !Number.isFinite(card.height.value)) {
          return fail("invalid-layout", "cards.height.value", "height needs a numeric value");
        }
        if (card.height.value < 40 || card.height.value > 800) {
          return fail("invalid-layout", "cards.height.value", "pixel height must be within 40..800");
        }
      }
    }
    if (card.align !== void 0) {
      if (!isRecord(card.align)) return fail("invalid-layout", "cards.align", "align must be an object");
      if (card.align.horizontal !== void 0 && !["left", "center", "right"].includes(card.align.horizontal)) {
        return fail("invalid-layout", "cards.align.horizontal", "horizontal alignment must be left, center or right");
      }
      if (card.align.vertical !== void 0 && !["top", "center", "bottom"].includes(card.align.vertical)) {
        return fail("invalid-layout", "cards.align.vertical", "vertical alignment must be top, center or bottom");
      }
    }
    if (card.colors !== void 0) {
      if (!isRecord(card.colors)) return fail("invalid-layout", "cards.colors", "colors must be an object");
      for (const key of ["background", "text"]) {
        const value = card.colors[key];
        if (value !== void 0 && value !== "" && (typeof value !== "string" || !/^#[0-9a-fA-F]{3,8}$/.test(value))) {
          return fail("invalid-layout", `cards.colors.${key}`, "color must be a hex string or empty");
        }
      }
    }
    if (card.anchor !== void 0) {
      if (!isRecord(card.anchor)) return fail("invalid-layout", "cards.anchor", "anchor must be an object");
      if (card.anchor.kind === "floating") {
        if (!FLOATING_ZONES.includes(card.anchor.zone)) {
          return fail("invalid-layout", "cards.anchor.zone", "floating anchor needs a corner zone");
        }
      } else if (card.anchor.kind === "slot") {
        if (!SLOT_ZONES.includes(card.anchor.slot)) {
          return fail("invalid-layout", "cards.anchor.slot", "unknown slot zone");
        }
        if (card.anchor.order !== void 0 && (!Number.isInteger(card.anchor.order) || card.anchor.order < 0 || card.anchor.order > 1e3)) {
          return fail("invalid-layout", "cards.anchor.order", "order must be an integer within 0..1000");
        }
        if (card.anchor.fallback !== void 0 && !SLOT_FALLBACKS.includes(card.anchor.fallback)) {
          return fail("invalid-layout", "cards.anchor.fallback", "fallback must be hide, float or bottom");
        }
      } else if (card.anchor.kind === "free") {
        for (const axis of ["x", "y"]) {
          const value = card.anchor[axis];
          if (typeof value !== "number" || !Number.isFinite(value) || value < -2e4 || value > 2e4) {
            return fail("invalid-layout", `cards.anchor.${axis}`, "free position needs finite coordinates");
          }
        }
      } else {
        return fail("invalid-layout", "cards.anchor.kind", "anchor kind must be floating, slot or free");
      }
    }
  }
  return { ok: true, layout: raw };
}

// src/host/core/fetch-guard.ts
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
var FetchGuardError = class extends Error {
  code;
  field;
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code, field, message) {
    super(message);
    this.code = code;
    this.field = field;
  }
};
function isPrivateV4(ip) {
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && octets[2] === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}
function isPrivateV6(ip) {
  const value = ip.toLowerCase();
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) return true;
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  if (value.startsWith("::ffff:")) {
    const mapped = value.slice("::ffff:".length);
    if (isIP(mapped) === 4) return isPrivateV4(mapped);
  }
  return false;
}
function isPrivateAddress(ip) {
  if (isIP(ip) === 4) return isPrivateV4(ip);
  if (isIP(ip) === 6) return isPrivateV6(ip);
  return true;
}
function assertSafeUrl(raw, allowHttp) {
  if (typeof raw !== "string" || raw.trim() === "") throw new FetchGuardError("invalid-url", "request.url", "url is required");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchGuardError("invalid-url", "request.url", "url is not valid");
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new FetchGuardError("invalid-url", "request.url", "url must use https");
  }
  if (url.username !== "" || url.password !== "") throw new FetchGuardError("invalid-url", "request.url", "url must not embed credentials");
  if (url.hash !== "") throw new FetchGuardError("invalid-url", "request.url", "url must not carry a fragment");
  if (url.hostname === "localhost") throw new FetchGuardError("private-address", "request.url", "loopback hosts are refused");
  return url;
}
async function assertPublicHost(url, lookupImpl = lookup) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) {
    if (isPrivateAddress(host)) throw new FetchGuardError("private-address", "request.url", "private addresses are refused");
    return;
  }
  const answers = await lookupImpl(host, { all: true, verbatim: true });
  if (answers.length === 0) throw new FetchGuardError("dns-failure", "request.url", "host did not resolve");
  for (const answer of answers) {
    if (isPrivateAddress(answer.address)) {
      throw new FetchGuardError("private-address", "request.url", "host resolves to a private address");
    }
  }
}
async function readCapped(response, maxBytes, controller) {
  if (response.body === null || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) throw new FetchGuardError("response-too-large", "request.url", "response exceeds the size cap");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      controller.abort(new Error("size"));
      throw new FetchGuardError("response-too-large", "request.url", "response exceeds the size cap");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function safeFetchJson(input) {
  const url = assertSafeUrl(input.url, input.allowHttp === true);
  await assertPublicHost(url, input.lookupImpl);
  const doFetch = input.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") throw new FetchGuardError("fetch-unavailable", "request.url", "this runtime has no fetch");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), input.timeoutMs ?? 8e3);
  const forwardAbort = () => controller.abort();
  if (input.signal !== void 0) {
    if (input.signal.aborted) controller.abort();
    else input.signal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const headers = { accept: "application/json", ...input.headers ?? {} };
    if (input.body !== void 0 && headers["content-type"] === void 0 && headers["Content-Type"] === void 0) {
      headers["content-type"] = "application/json";
    }
    const response = await doFetch(url.href, {
      method: input.method ?? "GET",
      headers,
      body: input.body,
      redirect: "manual",
      signal: controller.signal
    });
    if (response.status >= 300 && response.status < 400) {
      throw new FetchGuardError("redirect", "request.url", "redirects are not followed");
    }
    if (!response.ok) throw new FetchGuardError("http-error", "request.url", `upstream returned HTTP ${response.status}`);
    const mediaType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!mediaType.includes("json")) throw new FetchGuardError("not-json", "request.url", "response is not JSON");
    const text = await readCapped(response, input.maxBytes ?? 262144, controller);
    try {
      return JSON.parse(text);
    } catch {
      throw new FetchGuardError("invalid-json", "request.url", "response is not valid JSON");
    }
  } catch (error) {
    if (error instanceof FetchGuardError) throw error;
    if (controller.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error && reason.message === "timeout") {
        throw new FetchGuardError("timeout", "request.url", "request timed out");
      }
      if (reason instanceof Error && reason.message === "size") {
        throw new FetchGuardError("response-too-large", "request.url", "response exceeds the size cap");
      }
      throw new FetchGuardError("aborted", "request.url", "request was cancelled");
    }
    throw new FetchGuardError("network", "request.url", "request failed");
  } finally {
    clearTimeout(timer);
    if (input.signal !== void 0) input.signal.removeEventListener("abort", forwardAbort);
  }
}

// src/host/core/format.ts
function toNumber(input) {
  if (typeof input === "number") return Number.isFinite(input) ? input : void 0;
  if (typeof input === "string" && input.trim() !== "") {
    const value = Number(input);
    return Number.isFinite(value) ? value : void 0;
  }
  return void 0;
}
function grouped(value) {
  const [integer, fraction] = value.split(".");
  return `${Number(integer).toLocaleString("en-US")}.${fraction}`;
}
function truncatedCents(value) {
  return (Math.floor(value * 100) / 100).toFixed(2);
}
function formatCurrency(amount, symbol = "\xA5") {
  const value = toNumber(amount);
  if (value === void 0) return void 0;
  if (value === 0) return `${symbol}0.00`;
  if (value < 0) {
    return `-${symbol}${Math.abs(value) < 0.01 ? "0.01" : grouped(truncatedCents(Math.abs(value)))}`;
  }
  if (value < 0.01) return `<${symbol}0.01`;
  return `${symbol}${grouped(truncatedCents(value))}`;
}
function formatCompact(value) {
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1e4) return `${(value / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(value));
}
function formatPercent(value, decimals = 0) {
  const digits = Math.min(4, Math.max(0, Math.trunc(decimals)));
  return `${value.toFixed(digits)}%`;
}

// src/host/core/extract.ts
var ExtractError = class extends Error {
  code;
  field;
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code, field, message) {
    super(message);
    this.code = code;
    this.field = field;
  }
};
var PATH_FIELDS = ["value", "limit", "currency", "resetsAt"];
function extractFields(def, raw) {
  const extract = def.extract ?? {};
  const parsed = {};
  for (const field of PATH_FIELDS) {
    const expression = extract[field];
    if (expression === void 0) continue;
    const segments = parsePath(expression);
    if (segments === null) throw new ExtractError("invalid-path", `extract.${field}`, `invalid path: ${expression}`);
    parsed[field] = segments;
  }
  const pick = (field) => {
    const segments = parsed[field];
    if (segments === void 0) return void 0;
    const result = getPath(raw, segments);
    if (!result.found) throw new ExtractError("invalid-path", `extract.${field}`, `path not found: ${extract[field]}`);
    return result.value;
  };
  let value = pick("value");
  if (extract.derive === "sum") {
    if (!Array.isArray(value)) throw new ExtractError("invalid-value", "extract.value", "sum requires an array at the value path");
    const numbers = value.map(toNumber);
    if (numbers.some((number) => number === void 0)) {
      throw new ExtractError("invalid-value", "extract.value", "sum requires numeric array members");
    }
    value = numbers.reduce((total, number) => total + number, 0);
  }
  return {
    value,
    limit: pick("limit"),
    currency: pick("currency"),
    resetsAt: pick("resetsAt"),
    link: def.link?.url
  };
}
function toBoolean(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (["true", "1", "on", "yes"].includes(lower)) return true;
    if (["false", "0", "off", "no", ""].includes(lower)) return false;
  }
  return void 0;
}
function currencySymbol(def, fields) {
  const code = String(fields.currency ?? def.format?.currency ?? "CNY").toUpperCase();
  if (def.format?.symbol === "\xA5" || def.format?.symbol === "$") return def.format.symbol;
  return code === "USD" ? "$" : "\xA5";
}
function finalizeMetric(def, fields, fetchedAt) {
  const kind = def.format?.kind ?? "text";
  const display = def.display ?? { type: "text" };
  const base = {
    id: def.id,
    label: def.label,
    preset: def.preset,
    kind,
    display,
    format: def.format ?? {},
    fetchedAt,
    ...fields.link === void 0 ? {} : { link: { url: fields.link } }
  };
  if (kind === "link") {
    return {
      ...base,
      status: "link",
      text: "link",
      link: fields.link ? { url: fields.link } : void 0,
      fetchedAt
    };
  }
  if (kind === "percent") {
    const used = toNumber(fields.value);
    const limit2 = toNumber(fields.limit);
    if (used === void 0) throw new ExtractError("invalid-value", "extract.value", "value is not numeric");
    let percent;
    if (def.extract?.derive === "remainingPercent") {
      if (limit2 === void 0 || limit2 === 0) throw new ExtractError("invalid-value", "extract.limit", "limit is missing or zero");
      percent = (limit2 - used) / limit2 * 100;
    } else {
      if (limit2 === void 0 || limit2 === 0) throw new ExtractError("invalid-value", "extract.limit", "limit is missing or zero");
      percent = used / limit2 * 100;
    }
    const decimals = Number.isInteger(display.options?.decimals) ? display.options.decimals : 0;
    return {
      ...base,
      status: "ok",
      value: used,
      limit: limit2,
      percent: Math.max(0, Math.min(100, percent)),
      percentRaw: percent,
      text: formatPercent(Math.max(0, percent), decimals),
      resetsAt: fields.resetsAt ?? void 0,
      fetchedAt
    };
  }
  if (kind === "boolean") {
    const value = toBoolean(fields.value);
    if (value === void 0) throw new ExtractError("invalid-value", "extract.value", "value is not boolean");
    return { ...base, status: "ok", value, text: value ? "on" : "off", fetchedAt };
  }
  if (kind === "text") {
    if (fields.value === void 0 || fields.value === null) {
      throw new ExtractError("invalid-value", "extract.value", "value is missing");
    }
    return { ...base, status: "ok", value: fields.value, text: String(fields.value), fetchedAt };
  }
  const numeric = toNumber(fields.value);
  if (numeric === void 0) throw new ExtractError("invalid-value", "extract.value", "value is not numeric");
  const limit = toNumber(fields.limit);
  const derive = def.extract?.derive ?? "value";
  let text;
  if (kind === "currency") {
    text = formatCurrency(numeric, currencySymbol(def, fields));
  } else if (derive === "remaining" && limit !== void 0) {
    text = formatCompact(limit - numeric);
  } else {
    text = formatCompact(numeric);
  }
  if (def.format?.unit && kind !== "currency") text = `${text} ${def.format.unit}`;
  return {
    ...base,
    status: "ok",
    value: numeric,
    limit,
    text,
    fetchedAt
  };
}

// src/host/metric-result.ts
function blank(def, status, at, extra) {
  return {
    id: def.id,
    label: def.label,
    preset: def.preset,
    kind: def.format?.kind ?? "text",
    display: def.display ?? { type: "text" },
    format: def.format ?? {},
    status,
    text: status === "link" ? "link" : "\u2014",
    fetchedAt: at,
    ...extra
  };
}
function unconfigured(defs, reason, at, link) {
  const map = /* @__PURE__ */ new Map();
  for (const def of defs) map.set(def.id, blank(def, "unconfigured", at, { reason, link: link ? { url: link } : void 0 }));
  return map;
}
function failed(defs, error, at) {
  const map = /* @__PURE__ */ new Map();
  for (const def of defs) {
    map.set(def.id, blank(def, "error", at, { error: { code: error.code ?? "error", message: error.message ?? "request failed" } }));
  }
  return map;
}
function linkMetrics(defs, at, fallback) {
  const map = /* @__PURE__ */ new Map();
  for (const def of defs) {
    map.set(def.id, finalizeMetric(def, { link: def.link?.url ?? fallback }, at));
  }
  return map;
}

// src/host/presets/deepseek.ts
var DEEPSEEK_USAGE = "https://platform.deepseek.com/usage";
var deepseek = {
  id: "deepseek",
  label: { en: "DeepSeek", zh: "DeepSeek" },
  status: "ready",
  interfaces: [{
    id: "account-balance",
    label: { en: "Account balance", zh: "\u8D26\u6237\u4F59\u989D" },
    capability: "balance",
    status: "ready",
    fields: [{ id: "includeBonus", label: { en: "Include bonus credit", zh: "\u663E\u793A\u8D60\u9001\u4F59\u989D" }, type: "boolean" }]
  }],
  sourceKey: () => "deepseek:account",
  async read(defs, env) {
    const at = Date.now();
    const account = env.getAccount?.();
    if (account === void 0) return unconfigured(defs, "account-service-missing", at);
    let state;
    try {
      state = await account.getState();
    } catch {
      return failed(defs, { code: "account-state-failed", message: "account state failed" }, at);
    }
    const link = state?.links?.usageUrl ?? DEEPSEEK_USAGE;
    if (state === void 0 || state === null || state.status !== "credential-stored") {
      return unconfigured(defs, "signed-out", at, link);
    }
    let balance;
    try {
      balance = await account.getBalance(env.accountMetadata());
    } catch {
      return failed(defs, { code: "account-read-failed", message: "account balance failed" }, at);
    }
    if (balance === null || balance === void 0) return unconfigured(defs, "signed-out", at, link);
    if (balance.status === "failed") return failed(defs, { code: "balance-failed", message: "platform balance query failed" }, at);
    const wallets = Array.isArray(balance.value) ? balance.value : [];
    const bonus = Array.isArray(balance.bonusWallets) ? balance.bonusWallets : [];
    const wallet = wallets.find((entry) => entry.currency === "CNY") ?? wallets[0];
    if (wallet === void 0) return failed(defs, { code: "no-wallet", message: "no wallet in the response" }, at);
    const positiveBonus = bonus.filter((entry) => Number(entry.balance) > 0);
    const note = positiveBonus.length === 0 ? void 0 : `\u8D60 ${positiveBonus.map((entry) => formatCurrency(entry.balance, entry.currency === "USD" ? "$" : "\xA5")).join(" \xB7 ")}`;
    const map = /* @__PURE__ */ new Map();
    for (const def of defs) {
      try {
        const metric = finalizeMetric(def, { value: wallet.balance, currency: wallet.currency, link }, at);
        if (def.fields?.includeBonus !== false && note !== void 0) metric.note = note;
        map.set(def.id, metric);
      } catch (error) {
        map.set(def.id, blank(def, "error", at, { error: { code: error.code ?? "invalid-value", message: error.message } }));
      }
    }
    return map;
  }
};

// src/host/presets/link-preset.ts
function createLinkPreset({ id, label, interfaceId, interfaceLabel, usageUrl, capability = "link", status = "unverified", sourceKeyPrefix = id }) {
  return {
    id,
    label,
    status,
    interfaces: [{ id: interfaceId, label: interfaceLabel, capability, status, fields: [] }],
    sourceKey: (def) => `${sourceKeyPrefix}:${def.link?.url ?? ""}`,
    async read(defs) {
      return linkMetrics(defs, Date.now(), usageUrl);
    }
  };
}

// src/host/presets/volcengine.ts
var volcengine = createLinkPreset({
  id: "volcengine",
  label: { en: "Volcengine Ark", zh: "\u706B\u5C71\u65B9\u821F" },
  interfaceId: "coding-plan-quota",
  interfaceLabel: { en: "Coding Plan quota", zh: "Coding Plan \u914D\u989D" },
  usageUrl: "https://console.volcengine.com/ark"
});

// src/host/presets/qianfan.ts
var qianfan = createLinkPreset({
  id: "qianfan",
  label: { en: "Baidu Qianfan", zh: "\u767E\u5EA6\u5343\u5E06" },
  interfaceId: "token-plan-quota",
  interfaceLabel: { en: "Token Plan quota", zh: "Token Plan \u914D\u989D" },
  usageUrl: "https://console.bce.baidu.com/qianfan/resource/token-plan"
});

// src/host/presets/system.ts
import { hostname } from "node:os";
var system = {
  id: "system",
  label: { en: "System", zh: "\u7CFB\u7EDF" },
  status: "ready",
  interfaces: [
    {
      id: "clock",
      label: { en: "Clock", zh: "\u65F6\u95F4" },
      capability: "local",
      status: "ready",
      fields: [{ id: "mode", label: { en: "Mode", zh: "\u6A21\u5F0F" }, type: "select", options: ["time", "date", "weekday"] }]
    },
    {
      id: "public-ip",
      label: { en: "Public IP", zh: "\u516C\u7F51 IP" },
      capability: "local",
      status: "ready",
      fields: []
    },
    {
      id: "host",
      label: { en: "Host", zh: "\u4E3B\u673A" },
      capability: "local",
      status: "ready",
      fields: [{ id: "field", label: { en: "Field", zh: "\u5B57\u6BB5" }, type: "select", options: ["hostname", "platform", "arch", "timezone", "homedir"] }]
    }
  ],
  sourceKey(def) {
    return `system:${def.interface}:${def.fields?.mode ?? ""}:${def.fields?.field ?? ""}`;
  },
  async read(defs, env, signal) {
    const at = Date.now();
    const map = /* @__PURE__ */ new Map();
    for (const def of defs) {
      if (def.interface === "clock") {
        const mode = def.fields?.mode ?? "time";
        const shaped = finalizeMetric({ ...def, format: { ...def.format, live: mode } }, { value: at }, at);
        map.set(def.id, shaped);
        continue;
      }
      if (def.interface === "public-ip") {
        try {
          const raw = await safeFetchJson({
            url: "https://api.ipify.org?format=json",
            timeoutMs: env.fetchPolicy?.timeoutMs,
            maxBytes: 4096,
            allowHttp: env.fetchPolicy?.allowHttp,
            signal
          });
          const ip = raw !== null && typeof raw === "object" && typeof raw.ip === "string" ? raw.ip : void 0;
          if (ip === void 0) {
            map.set(def.id, blank(def, "error", at, { error: { code: "invalid-ip-response", message: "IP lookup returned no address" } }));
          } else {
            map.set(def.id, finalizeMetric({ ...def, format: { kind: "text" } }, { value: ip }, at));
          }
        } catch (error) {
          map.set(def.id, blank(def, "error", at, { error: { code: error.code ?? "ip-lookup-failed", message: error.message ?? "IP lookup failed" } }));
        }
        continue;
      }
      const field = def.fields?.field ?? "hostname";
      const value = field === "platform" ? process.platform : field === "arch" ? process.arch : field === "timezone" ? Intl.DateTimeFormat().resolvedOptions().timeZone : field === "homedir" ? process.env.USERPROFILE ?? process.env.HOME ?? "" : hostname();
      map.set(def.id, finalizeMetric({ ...def, format: { kind: "text" } }, { value }, at));
    }
    return map;
  }
};

// src/host/presets/custom.ts
function authHeader(auth, secret) {
  if (auth.type === "bearer") return { authorization: `Bearer ${secret}` };
  if (auth.type === "header") return { [auth.name.toLowerCase()]: secret };
  if (auth.type === "basic") return { authorization: `Basic ${Buffer.from(secret, "utf8").toString("base64")}` };
  return {};
}
function shapeOf(value, depth = 0) {
  if (depth > 4) return typeof value;
  if (Array.isArray(value)) return value.length === 0 ? [] : [shapeOf(value[0], depth + 1)];
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [key, entry] of Object.entries(value).slice(0, 40)) out[key] = shapeOf(entry, depth + 1);
    return out;
  }
  return value === null ? "null" : typeof value;
}
async function customRequest(def, env, signal) {
  const request = def.request ?? {};
  const auth = request.auth ?? { type: "none" };
  let secret;
  if (auth.type !== "none") {
    try {
      secret = await env.resolveCredential?.(auth.ref);
    } catch {
      secret = void 0;
    }
    if (typeof secret !== "string" || secret === "") {
      const error = new Error("credential is not configured");
      error.code = "missing-credential";
      throw error;
    }
  }
  const headers = {};
  if (request.headers !== null && typeof request.headers === "object") {
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === "string") headers[name.toLowerCase()] = value;
    }
  }
  Object.assign(headers, authHeader(auth, secret));
  let url = request.url;
  if (auth.type === "query") {
    const parsed = new URL(url);
    parsed.searchParams.set(auth.name, secret);
    url = parsed.href;
  }
  return safeFetchJson({
    url,
    method: request.method ?? "GET",
    headers,
    body: request.body === void 0 ? void 0 : JSON.stringify(request.body),
    timeoutMs: env.fetchPolicy?.timeoutMs,
    maxBytes: env.fetchPolicy?.maxResponseBytes,
    allowHttp: env.fetchPolicy?.allowHttp,
    signal
  });
}
var custom = {
  id: "custom",
  label: { en: "Custom HTTP", zh: "\u81EA\u5B9A\u4E49 HTTP" },
  status: "ready",
  interfaces: [{
    id: "http",
    label: { en: "HTTP JSON", zh: "HTTP JSON" },
    capability: "custom",
    status: "ready",
    fields: []
  }],
  sourceKey(def) {
    const request = def.request ?? {};
    return JSON.stringify({
      url: request.url,
      method: request.method ?? "GET",
      auth: request.auth ?? { type: "none" },
      headers: request.headers ?? {},
      body: request.body ?? null
    });
  },
  async read(defs, env, signal) {
    const at = Date.now();
    let raw;
    try {
      raw = await customRequest(defs[0], env, signal);
    } catch (error) {
      if (error.code === "missing-credential") return unconfigured(defs, "missing-credential", at);
      return failed(defs, { code: error.code ?? "request-failed", message: error.message ?? "request failed" }, at);
    }
    const map = /* @__PURE__ */ new Map();
    for (const def of defs) {
      try {
        map.set(def.id, finalizeMetric(def, extractFields(def, raw), at));
      } catch (error) {
        map.set(def.id, blank(def, "error", at, {
          error: { code: error.code ?? "invalid-path", message: error.message ?? "extraction failed" }
        }));
      }
    }
    return map;
  },
  async probe(def, env, signal) {
    const at = Date.now();
    let raw;
    try {
      raw = await customRequest(def, env, signal);
    } catch (error) {
      return {
        status: error.code === "missing-credential" ? "unconfigured" : "error",
        error: { code: error.code ?? "request-failed", message: error.message ?? "request failed" }
      };
    }
    const shape = shapeOf(raw);
    try {
      const metric = finalizeMetric(def, extractFields(def, raw), at);
      return { status: metric.status, metric, shape };
    } catch (error) {
      return { status: "error", error: { code: error.code ?? "invalid-path", message: error.message }, shape };
    }
  }
};

// src/host/presets/index.ts
function createPresets() {
  return [deepseek, volcengine, qianfan, system, custom];
}
function presetCatalog(presets) {
  return presets.map((preset) => ({
    id: preset.id,
    label: preset.label,
    status: preset.status,
    interfaces: preset.interfaces.map((entry) => ({
      id: entry.id,
      label: entry.label,
      capability: entry.capability,
      status: entry.status,
      fields: entry.fields
    }))
  }));
}

// src/host/channel/handlers.ts
function ok(value) {
  return { ok: true, value };
}
function failure(code, field, message) {
  return { ok: false, error: { code, message, details: { field } } };
}
function validationFailure(error) {
  return failure(error.code, error.field, error.message);
}
function normalizeDef(def) {
  const next = { ...def, label: typeof def.label === "string" ? def.label.trim() : def.label };
  next.fields = isRecord(def.fields) ? def.fields : {};
  if (next.preset === "custom") {
    next.request = { method: "GET", ...def.request, auth: def.request?.auth ?? { type: "none" } };
  }
  return next;
}
function metricShape(metric) {
  if (metric === void 0) return null;
  return {
    value: typeof metric.value,
    limit: typeof metric.limit,
    percent: typeof metric.percent,
    resetsAt: typeof metric.resetsAt
  };
}
function probeValue(metric) {
  if (metric === void 0) return [];
  return [{
    label: metric.label ?? "",
    text: metric.text ?? "",
    value: metric.value ?? null,
    percent: metric.percent ?? null
  }];
}
function createHandlers({ store, layout, scheduler, presets, buildEnv, dataDir, endpointCheck }) {
  const byId = new Map(presets.map((preset) => [preset.id, preset]));
  const catalog = presetCatalog(presets);
  const checkDef = (def, { isCreate, allowSameId = false }) => {
    const id = isRecord(def) && typeof def.id === "string" ? def.id : void 0;
    const existing = allowSameId ? store.defs.filter((entry) => entry.id !== id) : store.defs;
    return validateDef(def, {
      presets: catalog,
      existing,
      isCreate,
      allowHttp: store.settings.allowHttp
    });
  };
  const checkEndpoint = endpointCheck ?? (async (def) => {
    if (def.preset !== "custom") return;
    await assertPublicHost(new URL(def.request.url));
  });
  return async function handle(endpoint, payload, signal) {
    try {
      switch (endpoint) {
        case "ping":
          return ok({ ok: true, ts: Date.now() });
        case "snapshot": {
          const result = scheduler.snapshot(store.defs, byId);
          return ok({ ...result, revision: layout.load().revision, generatedAt: Date.now() });
        }
        case "refresh": {
          const locale = isRecord(payload) && typeof payload.locale === "string" ? payload.locale : "en";
          const force = isRecord(payload) && payload.force === true;
          const result = await scheduler.refresh(store.defs, byId, buildEnv(locale), { force, signal });
          return ok({ ...result, revision: layout.load().revision, generatedAt: Date.now() });
        }
        case "definitions":
          return ok({
            presets: catalog,
            defs: store.defs,
            settings: store.settings,
            secretRefs: store.load().secretRefs,
            dataDir,
            corrupt: { metrics: store.corruptPath ?? null, layout: layout.corruptPath ?? null }
          });
        case "define": {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure("bad-request", "def", "def is required");
          const checked = checkDef(payload.def, { isCreate: true });
          if (!checked.ok) return validationFailure(checked.error);
          await checkEndpoint(payload.def);
          const stored = normalizeDef(payload.def);
          store.define(stored);
          return ok({ def: stored });
        }
        case "update": {
          if (!isRecord(payload) || typeof payload.id !== "string") return failure("bad-request", "id", "id is required");
          const def = payload.def;
          if (!isRecord(def)) return failure("bad-request", "def", "def is required");
          if (def.id !== payload.id) return failure("id-mismatch", "id", "definition id must match the target id");
          if (!store.defs.some((entry) => entry.id === payload.id)) return failure("missing-id", "id", "definition does not exist");
          const checked = checkDef(def, { isCreate: false, allowSameId: true });
          if (!checked.ok) return validationFailure(checked.error);
          await checkEndpoint(def);
          const stored = normalizeDef(def);
          store.update(payload.id, stored);
          return ok({ def: stored });
        }
        case "delete": {
          if (!isRecord(payload) || typeof payload.id !== "string") return failure("bad-request", "id", "id is required");
          return ok(store.remove(payload.id));
        }
        case "layout": {
          const current = layout.load();
          return ok({ layout: current, revision: current.revision });
        }
        case "layout/save": {
          if (!isRecord(payload) || !Number.isInteger(payload.revision)) return failure("bad-request", "revision", "revision is required");
          const checked = validateLayout(payload.layout);
          if (!checked.ok) return validationFailure(checked.error);
          const result = layout.save(payload.revision, payload.layout);
          return ok(result.conflict === true ? { conflict: true, layout: result.layout, revision: result.layout.revision } : { conflict: false, layout: result.layout, revision: result.layout.revision });
        }
        case "settings": {
          if (!isRecord(payload) || !isRecord(payload.settings)) return failure("bad-request", "settings", "settings are required");
          const settings = store.setSettings(payload.settings);
          scheduler.setMinInterval(settings.refreshMinIntervalMs);
          return ok({ settings, dataDir });
        }
        case "test": {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure("bad-request", "def", "def is required");
          const checked = checkDef(payload.def, { isCreate: true, allowSameId: true });
          if (!checked.ok) return validationFailure(checked.error);
          await checkEndpoint(checked.def);
          const preset = byId.get(checked.def.preset);
          const locale = typeof payload.locale === "string" ? payload.locale : "en";
          const def = normalizeDef(checked.def);
          const env = buildEnv(locale);
          if (typeof preset.probe === "function") {
            const probe = await preset.probe(def, env, signal);
            return ok({
              status: probe.status,
              values: probeValue(probe.metric),
              shape: probe.shape ?? null,
              error: probe.error ?? probe.metric?.error ?? null
            });
          }
          const metrics = await preset.read([def], env, signal);
          const metric = metrics.get(def.id);
          return ok({
            status: metric?.status ?? "error",
            values: probeValue(metric),
            shape: metricShape(metric),
            error: metric?.error ?? null
          });
        }
        default:
          return failure("unknown-endpoint", "endpoint", `unknown endpoint: ${String(endpoint)}`);
      }
    } catch (error) {
      if (error !== null && typeof error === "object" && typeof error.code === "string") {
        return failure(error.code, error.field ?? "handler", error.message ?? "request failed");
      }
      return failure("internal", "handler", "unexpected failure");
    }
  };
}

// src/host/channel/route.ts
var CHANNEL = "/info-card";
var MAX_BODY = 65536;
function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY) {
        reject(Object.assign(new Error("request body is too large"), { code: "request-too-large" }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text === "" ? {} : JSON.parse(text));
      } catch {
        reject(Object.assign(new Error("request body is not JSON"), { code: "bad-json" }));
      }
    });
    request.on("error", reject);
  });
}
function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(text);
}
function registerInfoCardRoute(sub, handler) {
  sub.effect(() => sub.webServer.register({
    kind: "prefix",
    path: CHANNEL,
    handler: async (request, response) => {
      const headers = { headers: request.headers };
      if (sub.connection.requestRejection(headers) !== void 0) {
        response.writeHead(403);
        response.end("forbidden");
        return;
      }
      const admission = sub.connection.admit(headers);
      if ("rejection" in admission) {
        response.writeHead(admission.rejection);
        response.end(admission.rejection === 401 ? "unauthorized" : "forbidden");
        return;
      }
      if (admission.peer.principal.kind !== "owner") {
        response.writeHead(403);
        response.end("forbidden");
        return;
      }
      if (request.method !== "POST") {
        response.writeHead(405, { allow: "POST" });
        response.end();
        return;
      }
      const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      if (!pathname.startsWith(`${CHANNEL}/`)) {
        response.writeHead(404);
        response.end();
        return;
      }
      const endpoint = decodeURIComponent(pathname.slice(CHANNEL.length + 1));
      const mediaType = String(request.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
      if (mediaType !== "application/json") {
        response.writeHead(415);
        response.end("content type must be application/json");
        return;
      }
      let payload;
      try {
        payload = await readJsonBody(request);
      } catch (error) {
        sendJson(response, 400, { ok: false, error: { code: error.code ?? "bad-request", message: error.message, details: {} } });
        return;
      }
      const result = await handler(endpoint, payload, admission.peer.signal);
      sendJson(response, 200, result);
    }
  }), "info-card: panel route");
}

// src/host/core/paths.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
function defaultProfileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR;
  const profile = process.env.DSH_PROFILE || "desktop";
  return join(homedir(), ".dsh", "profiles", profile);
}
function probeWritable(dir) {
  try {
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, `.probe-${process.pid}-${Date.now()}`);
    writeFileSync(probe, "");
    rmSync(probe);
    return true;
  } catch {
    return false;
  }
}
function resolveDataDir({ configured, pluginDir, profileRoot }) {
  const reasons = [];
  if (typeof configured === "string" && configured.trim() !== "") {
    if (probeWritable(configured)) return { dir: configured, source: "config", reasons };
    reasons.push("configured dataDir is not writable");
  }
  const pluginData = join(pluginDir, "data");
  if (probeWritable(pluginData)) return { dir: pluginData, source: "plugin", reasons };
  reasons.push("plugin directory is not writable");
  const profileData = join(profileRoot ?? defaultProfileDir(), "data", "info-card");
  probeWritable(profileData);
  return { dir: profileData, source: "profile", reasons };
}

// src/host/seeds.ts
function seedDefs() {
  return [
    {
      id: "sys-clock",
      label: "\u5F53\u524D\u65F6\u95F4",
      preset: "system",
      interface: "clock",
      fields: { mode: "time" },
      format: { kind: "text", live: "time" },
      display: { type: "text", options: {} },
      extract: { value: "$" }
    },
    {
      id: "sys-date",
      label: "\u65E5\u671F",
      preset: "system",
      interface: "clock",
      fields: { mode: "date" },
      format: { kind: "text", live: "date" },
      display: { type: "text", options: {} },
      extract: { value: "$" }
    },
    {
      id: "sys-ip",
      label: "\u516C\u7F51 IP",
      preset: "system",
      interface: "public-ip",
      fields: {},
      format: { kind: "text" },
      display: { type: "text", options: {} },
      extract: { value: "$" }
    },
    {
      id: "sys-hostname",
      label: "\u4E3B\u673A\u540D",
      preset: "system",
      interface: "host",
      fields: { field: "hostname" },
      format: { kind: "text" },
      display: { type: "text", options: {} },
      extract: { value: "$" }
    },
    {
      id: "ds-balance",
      label: "DeepSeek \u4F59\u989D",
      preset: "deepseek",
      interface: "account-balance",
      fields: { includeBonus: true },
      format: { kind: "currency" },
      display: { type: "text", options: {} },
      extract: { value: "$" }
    }
  ];
}
function seedCard() {
  return {
    id: "card-default",
    zone: "top-right",
    layout: "rows",
    label: null,
    hidden: false,
    metrics: ["sys-clock", "ds-balance", "sys-ip"]
  };
}

// src/host/scheduler.ts
var DEFAULT_BACKOFF = [6e4, 12e4, 24e4, 48e4, 9e5];
function blankLoading(def) {
  return {
    id: def.id,
    label: def.label,
    preset: def.preset,
    kind: def.format?.kind ?? "text",
    display: def.display ?? { type: "text" },
    format: def.format ?? {},
    status: "loading",
    text: "\u2014",
    fetchedAt: null
  };
}
var Scheduler = class {
  now;
  backoffMs;
  minIntervalMs;
  entries;
  /** @param {{now?: () => number, minIntervalMs?: number, backoffMs?: number[]}} [options] */
  constructor(options = {}) {
    this.now = options.now ?? (() => Date.now());
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF;
    this.minIntervalMs = options.minIntervalMs ?? 18e4;
    this.entries = /* @__PURE__ */ new Map();
  }
  /** @param {number} value - minimum upstream interval in milliseconds. */
  setMinInterval(value) {
    if (Number.isInteger(value) && value > 0) this.minIntervalMs = value;
  }
  entryFor(key, presetId) {
    let entry = this.entries.get(key);
    if (entry === void 0) {
      entry = { key, presetId, defs: [], metrics: /* @__PURE__ */ new Map(), lastAt: 0, lastAttemptAt: 0, failures: 0, inFlight: null, error: null };
      this.entries.set(key, entry);
    }
    return entry;
  }
  /**
   * @param {Array<Record<string, any>>} defs - definitions in display order.
   * @param {Map<string, Record<string, any>>} presetsById
   * @returns {{metrics: object[], sources: object[]}}
   */
  snapshot(defs, presetsById) {
    const metrics = [];
    const groups = /* @__PURE__ */ new Map();
    for (const def of defs) {
      const preset = presetsById.get(def.preset);
      if (preset === void 0) {
        metrics.push({ ...blankLoading(def), status: "error", error: { code: "unknown-preset", message: "unknown preset" } });
        continue;
      }
      const key = `${def.preset}|${preset.sourceKey(def)}`;
      const entry = this.entryFor(key, def.preset);
      if (!entry.defs.includes(def)) entry.defs.push(def);
      if (!groups.has(key)) groups.set(key, entry);
      const cached = entry.metrics.get(def.id);
      metrics.push(cached ?? blankLoading(def));
    }
    const sources = [...groups.values()].map((entry) => ({
      key: entry.key,
      preset: entry.presetId,
      status: entry.inFlight !== null ? "loading" : entry.error !== null ? entry.lastAt > 0 ? "stale" : "error" : entry.lastAt > 0 ? "ok" : "idle",
      fetchedAt: entry.lastAt > 0 ? entry.lastAt : null,
      error: entry.error
    }));
    return { metrics, sources };
  }
  /**
   * Refresh every source that is due, then return a snapshot.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} presetsById
   * @param {Record<string, any>} env
   * @param {{force?: boolean, signal?: AbortSignal}} [options]
   */
  async refresh(defs, presetsById, env, options = {}) {
    const force = options.force === true;
    const groups = /* @__PURE__ */ new Map();
    for (const def of defs) {
      const preset = presetsById.get(def.preset);
      if (preset === void 0) continue;
      const key = `${def.preset}|${preset.sourceKey(def)}`;
      if (!groups.has(key)) groups.set(key, { defs: [], preset });
      groups.get(key).defs.push(def);
    }
    await Promise.all([...groups.entries()].map(async ([key, group]) => {
      const entry = this.entryFor(key, group.preset.id);
      entry.defs = group.defs;
      if (entry.inFlight !== null) {
        await entry.inFlight;
        return;
      }
      const now = this.now();
      const reference = entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt;
      if (!force && reference > 0) {
        if (now - reference < this.minIntervalMs) return;
        if (entry.failures > 0) {
          const delay = this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)];
          if (now - reference < delay) return;
        }
      }
      entry.lastAttemptAt = now;
      entry.inFlight = (async () => {
        try {
          const result = await group.preset.read(group.defs, env, options.signal);
          for (const [id, metric] of result) entry.metrics.set(id, metric);
          entry.lastAt = this.now();
          entry.failures = 0;
          entry.error = null;
        } catch (error) {
          entry.failures += 1;
          entry.error = { code: error.code ?? "source-failed", message: error.message ?? "source failed" };
          for (const def of group.defs) {
            const cached = entry.metrics.get(def.id);
            if (cached === void 0) {
              entry.metrics.set(def.id, {
                ...blankLoading(def),
                status: "error",
                error: entry.error
              });
            } else {
              entry.metrics.set(def.id, { ...cached, stale: true, error: entry.error });
            }
          }
        } finally {
          entry.inFlight = null;
        }
      })();
      await entry.inFlight;
    }));
    return this.snapshot(defs, presetsById);
  }
};

// src/host/stores/layout-store.ts
import { join as join2 } from "node:path";

// src/host/core/atomic.ts
import { copyFileSync, existsSync, mkdirSync as mkdirSync2, readFileSync, renameSync, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname } from "node:path";
function quarantine(file) {
  const target = `${file}.corrupt-${Date.now()}`;
  try {
    renameSync(file, target);
    return target;
  } catch {
    return void 0;
  }
}
function readJsonFile(file) {
  if (!existsSync(file)) return { missing: true };
  try {
    return { value: JSON.parse(readFileSync(file, "utf8")) };
  } catch (error) {
    return { error, corruptPath: quarantine(file) };
  }
}
function writeJsonFile(file, value) {
  mkdirSync2(dirname(file), { recursive: true });
  if (existsSync(file)) {
    try {
      copyFileSync(file, `${file}.bak`);
    } catch {
    }
  }
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync2(temp, `${JSON.stringify(value, null, 2)}
`, "utf8");
  renameSync(temp, file);
}

// src/host/stores/layout-store.ts
function defaultZones() {
  return {
    "top-left": { offsetX: 16, offsetY: 16 },
    "top-right": { offsetX: 16, offsetY: 16 },
    "bottom-left": { offsetX: 16, offsetY: 16 },
    "bottom-right": { offsetX: 16, offsetY: 16 },
    "composer-dock": { offsetX: 16, offsetY: 16 }
  };
}
function defaultLayout() {
  return { version: 1, revision: 1, zones: defaultZones(), cards: [], seeded: false };
}
var LayoutStore = class {
  dir;
  file;
  state;
  corruptPath;
  /** @param {string} dir - data directory. */
  constructor(dir) {
    this.dir = dir;
    this.file = join2(dir, "layout.json");
    this.state = void 0;
    this.corruptPath = void 0;
  }
  load() {
    if (this.state !== void 0) return this.state;
    const result = readJsonFile(this.file);
    if (result.missing === true) {
      this.state = defaultLayout();
      return this.state;
    }
    if (result.error !== void 0) {
      this.corruptPath = result.corruptPath;
      this.state = defaultLayout();
      return this.state;
    }
    const checked = validateLayout(result.value);
    if (!checked.ok) {
      this.corruptPath = quarantine(this.file);
      this.state = defaultLayout();
      return this.state;
    }
    const zones = defaultZones();
    for (const zone of ZONES) {
      if (result.value.zones[zone] !== void 0) {
        zones[zone] = {
          offsetX: result.value.zones[zone].offsetX ?? 16,
          offsetY: result.value.zones[zone].offsetY ?? 16
        };
      }
    }
    this.state = {
      version: 1,
      revision: Number.isInteger(result.value.revision) ? result.value.revision : 1,
      zones,
      cards: result.value.cards,
      seeded: result.value.seeded === true
    };
    return this.state;
  }
  /** @param {Record<string, any>} card */
  seed(card) {
    const current = this.load();
    if (current.seeded === true || current.cards.length > 0) return false;
    const next = {
      version: 1,
      revision: current.revision + 1,
      zones: current.zones,
      cards: [...current.cards, card],
      seeded: true
    };
    writeJsonFile(this.file, next);
    this.state = next;
    return true;
  }
  /**
   * Save a whole layout against the revision the client last read.
   * @param {number} expectedRevision - revision the client mutated.
   * @param {unknown} layout - candidate layout.
   * @returns {{ok: true, layout: object}|{conflict: true, layout: object}}
   */
  save(expectedRevision, layout) {
    const current = this.load();
    if (expectedRevision !== current.revision) return { conflict: true, layout: current };
    const checked = validateLayout(layout);
    if (!checked.ok) {
      const error = new Error(checked.error.message);
      error.code = checked.error.code;
      error.field = checked.error.field;
      throw error;
    }
    const next = {
      version: 1,
      revision: current.revision + 1,
      zones: checked.layout.zones,
      cards: checked.layout.cards,
      seeded: current.seeded === true
    };
    writeJsonFile(this.file, next);
    this.state = next;
    return { ok: true, layout: next };
  }
};

// src/host/stores/metrics-store.ts
import { join as join3 } from "node:path";
var DEFAULT_SETTINGS = {
  refreshMinIntervalMs: 18e4,
  timeoutMs: 8e3,
  maxResponseBytes: 262144,
  allowHttp: false
};
var StoreError = class extends Error {
  code;
  field;
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code, field, message) {
    super(message);
    this.code = code;
    this.field = field;
  }
};
function defaultState() {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, defs: [], secretRefs: [], seeded: false };
}
function normalizeState(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const settings = { ...DEFAULT_SETTINGS };
  if (raw.settings !== null && typeof raw.settings === "object" && !Array.isArray(raw.settings)) {
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (raw.settings[key] !== void 0) settings[key] = raw.settings[key];
    }
  }
  const defs = Array.isArray(raw.defs) ? raw.defs.filter((def) => def !== null && typeof def === "object" && !Array.isArray(def)) : [];
  const state = { version: 1, settings, defs, secretRefs: [], seeded: raw.seeded === true };
  state.secretRefs = collectRefs(state);
  return state;
}
function collectRefs(state) {
  const refs = /* @__PURE__ */ new Set();
  for (const def of state.defs) {
    const ref = def?.request?.auth?.ref;
    if (typeof ref === "string") refs.add(ref);
  }
  return [...refs].sort();
}
function mergeSettings(patch, base) {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) {
    throw new StoreError("invalid-settings", "settings", "settings must be an object");
  }
  const next = { ...base };
  const integer = (key, min, max) => {
    if (patch[key] === void 0) return;
    if (!Number.isInteger(patch[key]) || patch[key] < min || patch[key] > max) {
      throw new StoreError("invalid-settings", key, `${key} must be an integer within ${min}..${max}`);
    }
    next[key] = patch[key];
  };
  integer("refreshMinIntervalMs", 6e4, 36e5);
  integer("timeoutMs", 1e3, 3e4);
  integer("maxResponseBytes", 1024, 1048576);
  if (patch.allowHttp !== void 0) {
    if (typeof patch.allowHttp !== "boolean") throw new StoreError("invalid-settings", "allowHttp", "allowHttp must be a boolean");
    next.allowHttp = patch.allowHttp;
  }
  return next;
}
var MetricsStore = class {
  dir;
  file;
  state;
  corruptPath;
  /** @param {string} dir - data directory. */
  constructor(dir) {
    this.dir = dir;
    this.file = join3(dir, "metrics.json");
    this.state = void 0;
    this.corruptPath = void 0;
  }
  /** @returns {ReturnType<typeof defaultState>} loaded state. */
  load() {
    if (this.state !== void 0) return this.state;
    const result = readJsonFile(this.file);
    if (result.missing === true) {
      this.state = defaultState();
      return this.state;
    }
    if (result.error !== void 0) {
      this.corruptPath = result.corruptPath;
      this.state = defaultState();
      return this.state;
    }
    const normalized = normalizeState(result.value);
    if (normalized === void 0) {
      this.corruptPath = quarantine(this.file);
      this.state = defaultState();
      return this.state;
    }
    this.state = normalized;
    return this.state;
  }
  get defs() {
    return this.load().defs;
  }
  get settings() {
    return this.load().settings;
  }
  persist() {
    const state = this.load();
    state.secretRefs = collectRefs(state);
    writeJsonFile(this.file, state);
  }
  /** @param {Array<Record<string, any>>} defs */
  seed(defs) {
    const state = this.load();
    if (state.seeded === true || state.defs.length > 0) return false;
    state.defs = defs;
    state.seeded = true;
    this.persist();
    return true;
  }
  /** @param {Record<string, any>} def */
  define(def) {
    const state = this.load();
    state.defs.push(def);
    this.persist();
    return def;
  }
  /** @param {string} id @param {Record<string, any>} def */
  update(id, def) {
    const state = this.load();
    const index = state.defs.findIndex((entry) => entry.id === id);
    if (index < 0) throw new StoreError("missing-id", "id", "definition does not exist");
    state.defs[index] = def;
    this.persist();
    return def;
  }
  /** @param {string} id */
  remove(id) {
    const state = this.load();
    const next = state.defs.filter((entry) => entry.id !== id);
    if (next.length === state.defs.length) throw new StoreError("missing-id", "id", "definition does not exist");
    state.defs = next;
    this.persist();
    return { removed: id };
  }
  /** @param {unknown} patch */
  setSettings(patch) {
    const state = this.load();
    state.settings = mergeSettings(patch, state.settings);
    this.persist();
    return state.settings;
  }
  toJSON() {
    const state = this.load();
    return { version: 1, settings: state.settings, defs: state.defs, secretRefs: state.secretRefs, seeded: state.seeded };
  }
};

// src/index.ts
var inject = ["webServer", "connection"];
function apply(ctx, config = {}) {
  const pluginDir = dirname2(dirname2(fileURLToPath(import.meta.url)));
  const pkg = JSON.parse(readFileSync2(join4(pluginDir, "package.json"), "utf8"));
  const dataDir = resolveDataDir({ configured: config?.dataDir, pluginDir });
  const store = new MetricsStore(dataDir.dir);
  const layout = new LayoutStore(dataDir.dir);
  store.seed(seedDefs());
  layout.seed(seedCard());
  const presets = createPresets();
  const scheduler = new Scheduler({ minIntervalMs: store.settings.refreshMinIntervalMs });
  const buildEnv = (locale) => ({
    locale,
    version: pkg.version,
    getAccount: () => ctx.get("deepseekAccount"),
    resolveCredential: (ref) => ctx.get("credentials")?.resolve(ref),
    accountMetadata: () => ({
      version: pkg.version,
      locale,
      timezoneOffsetSeconds: -(/* @__PURE__ */ new Date()).getTimezoneOffset() * 60
    }),
    fetchPolicy: {
      timeoutMs: store.settings.timeoutMs,
      maxResponseBytes: store.settings.maxResponseBytes,
      allowHttp: store.settings.allowHttp
    }
  });
  const handler = createHandlers({
    store,
    layout,
    scheduler,
    presets,
    buildEnv,
    dataDir: { path: dataDir.dir, source: dataDir.source, reasons: dataDir.reasons }
  });
  ctx.inject(["webServer", "connection"], (sub) => {
    registerInfoCardRoute(sub, handler);
  });
}
export {
  apply,
  inject
};

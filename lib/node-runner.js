// src/host/node-runner.ts
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// src/host/core/node-loader.ts
var NODE_LOADER_FILENAME = ".dsh-info-card-runtime.mjs";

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

// src/host/core/script-format-helpers.ts
function fail(code, field, message, unconfigured = false) {
  const error = new Error(message);
  error.code = code;
  error.field = field;
  if (unconfigured) error.unconfigured = true;
  return error;
}
function formatHelper(kind, args) {
  const value = args[0];
  if (kind === "currency") {
    const symbol = typeof args[1] === "string" && args[1] !== "" ? args[1] : "\xA5";
    const formatted = formatCurrency(toNumber(value), symbol);
    if (formatted === void 0) throw fail("invalid-value", "value", "currency value must be numeric");
    return formatted;
  }
  if (kind === "compact") {
    const number = toNumber(value);
    if (number === void 0) throw fail("invalid-value", "value", "compact value must be numeric");
    return formatCompact(number);
  }
  if (kind === "percent") {
    const number = toNumber(value);
    if (number === void 0) throw fail("invalid-value", "value", "percent value must be numeric");
    return formatPercent(number, typeof args[1] === "number" ? args[1] : 0);
  }
  if (kind === "template") {
    const template = typeof args[0] === "string" ? args[0] : "";
    const fields = args[1] !== null && typeof args[1] === "object" ? args[1] : {};
    if (!template.includes("{value}")) throw fail("invalid-format", "template", "template needs a {value} slot");
    const leftover = template.replace(/\{value\}/g, "").replace(/\{limit\}/g, "");
    if (leftover.includes("{") || leftover.includes("}") || template.length > 64) {
      throw fail("invalid-format", "template", "template has an unknown placeholder");
    }
    return template.replace(/\{(value|limit)\}/g, (_match, key) => {
      const entry = fields[key];
      if (entry === void 0 || entry === null) throw fail("invalid-value", key, `template needs ${key}`);
      return String(entry);
    });
  }
  throw fail("invalid-format", "kind", `unknown format helper: ${String(kind)}`);
}

// src/host/core/script-guest-utils.ts
var NUMBER_SOURCE = "(?<![A-Za-z0-9_.])[+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?|(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
var ESCAPE_SOURCE = "[.*+?^${}()|[\\]\\\\]";
var ESCAPE_REPLACEMENT = "\\$&";
function guestError(name, message) {
  const error = new Error(message);
  error.name = name;
  error.code = name;
  return error;
}
function guestMaybeNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return void 0;
}
function guestNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value.trim());
    if (Number.isFinite(number)) return number;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  throw guestError("invalid-value", "the value is not a number");
}
function guestText(value) {
  if (value === void 0 || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}
function guestBoolean(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["true", "1", "on", "yes"].includes(text)) return true;
    if (["false", "0", "off", "no", ""].includes(text)) return false;
  }
  throw guestError("invalid-value", "the value is not a boolean");
}
function guestExtract(root, segments, path) {
  let current = root;
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(current) || segment >= current.length) throw guestError("invalid-path", `path not found: ${path}`);
      current = current[segment];
    } else if (segment !== null && typeof segment === "object") {
      if (!Array.isArray(current)) throw guestError("invalid-path", `path not found: ${path}`);
      const selector = segment.select;
      let match;
      for (const entry of current) {
        if (entry === null || typeof entry !== "object") continue;
        if (String(entry[selector.field]) === selector.value) {
          match = entry;
          break;
        }
      }
      if (match === void 0) throw guestError("invalid-path", `path not found: ${path}`);
      current = match;
    } else {
      if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, segment)) {
        throw guestError("invalid-path", `path not found: ${path}`);
      }
      current = current[segment];
    }
  }
  return current;
}
function compileRegex(pattern, flags) {
  try {
    return new RegExp(guestText(pattern), guestText(flags));
  } catch (error) {
    throw guestError("invalid-regex", `invalid regular expression: ${error?.message ?? String(error)}`);
  }
}
function allMatches(text, regex) {
  const matches = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    matches.push(match[0]);
    if (match[0] === "") regex.lastIndex += 1;
  }
  return matches;
}
function createGuestRegex() {
  return {
    test: (value, pattern, flags) => compileRegex(pattern, flags).test(guestText(value)),
    match: (value, pattern, flags) => {
      const match = compileRegex(pattern, flags).exec(guestText(value));
      return match === null ? "" : match[0];
    },
    matchAll: (value, pattern, flags) => {
      const rawFlags = guestText(flags);
      const globalFlags = rawFlags.includes("g") ? rawFlags : `${rawFlags}g`;
      return allMatches(guestText(value), compileRegex(pattern, globalFlags));
    },
    groups: (value, pattern, flags) => {
      const match = compileRegex(pattern, flags).exec(guestText(value));
      if (match === null || match.groups === void 0) return void 0;
      return { ...match.groups };
    },
    replace: (value, pattern, replacement, flags) => guestText(value).replace(compileRegex(pattern, flags), guestText(replacement)),
    split: (value, pattern, flags) => guestText(value).split(compileRegex(pattern, flags)),
    numbers: (value) => {
      const numbers = [];
      for (const token of allMatches(guestText(value), new RegExp(NUMBER_SOURCE, "g"))) {
        const number = Number(token.replace(/,/g, ""));
        if (Number.isFinite(number)) numbers.push(number);
      }
      return numbers;
    },
    escape: (value) => guestText(value).replace(new RegExp(ESCAPE_SOURCE, "g"), ESCAPE_REPLACEMENT)
  };
}

// src/host/node-runner.ts
var pending = /* @__PURE__ */ new Map();
var nextCall = 1;
var settled = false;
function send(message) {
  return new Promise((resolve, reject) => {
    const send2 = process.send;
    if (typeof send2 !== "function") {
      reject(guestError("script-error", "the Node runner has no IPC channel"));
      return;
    }
    try {
      send2.call(process, message, (error) => {
        if (error) reject(error);
        else resolve();
      });
    } catch (error) {
      reject(error);
    }
  });
}
function callHost(capability, args) {
  return new Promise((resolve, reject) => {
    const id = nextCall;
    nextCall += 1;
    pending.set(id, { resolve, reject });
    send({ type: "call", id, capability, args }).catch((error) => {
      if (pending.delete(id)) reject(error);
    });
  });
}
function serializeError(error) {
  const name = typeof error?.name === "string" && error.name !== "" ? error.name : "Error";
  let code = typeof error?.code === "string" && error.code !== "" ? error.code : name !== "Error" ? name : "script-error";
  const text = error?.message === void 0 || error?.message === null ? String(error) : String(error.message);
  return {
    name,
    code,
    message: text.length > 2e3 ? `${text.slice(0, 2e3)}\u2026` : text,
    ...typeof error?.field === "string" ? { field: error.field } : {},
    ...error?.unconfigured === true ? { unconfigured: true } : {}
  };
}
function restoreError(info) {
  const error = new Error(typeof info?.message === "string" ? info.message : "script failed");
  if (typeof info?.name === "string") error.name = info.name;
  if (typeof info?.code === "string") error.code = info.code;
  if (typeof info?.field === "string") error.field = info.field;
  if (info?.unconfigured === true) error.unconfigured = true;
  return error;
}
function invalidScript(message) {
  return guestError("invalid-script", message);
}
function compileForValidation(source) {
  let fn;
  try {
    fn = new Function(`return (${source}
);`)();
  } catch (error) {
    throw invalidScript(error?.message ?? "invalid JavaScript");
  }
  if (typeof fn !== "function") throw invalidScript("the script must be a JavaScript function expression");
  return fn;
}
function makeProxy(handler) {
  return new Proxy(/* @__PURE__ */ Object.create(null), handler);
}
function putPath(root, path, value) {
  const segments = path.split(".");
  let current = root;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const key = segments[index];
    if (current[key] === null || typeof current[key] !== "object") current[key] = {};
    current = current[key];
  }
  current[segments[segments.length - 1]] = value;
}
function createRemoteContext(payload) {
  const model = payload.host ?? {};
  const paramKeys = model.paramKeys !== null && typeof model.paramKeys === "object" ? model.paramKeys : {};
  const platformIds = new Set(Array.isArray(model.platformIds) ? model.platformIds : []);
  const systemFields = new Set(Array.isArray(model.systemFields) ? model.systemFields : []);
  const env = payload.env !== null && typeof payload.env === "object" ? payload.env : {};
  const paramsCache = /* @__PURE__ */ new Map();
  const paramsOf = (platformId) => {
    if (paramsCache.has(platformId)) return paramsCache.get(platformId);
    const keys = Array.isArray(paramKeys[platformId]) ? paramKeys[platformId] : [];
    const proxy = makeProxy({
      get(_target, key) {
        if (typeof key !== "string" || !keys.includes(key)) return void 0;
        return callHost("param", [platformId, key]);
      }
    });
    paramsCache.set(platformId, proxy);
    return proxy;
  };
  const util = {};
  const integration = {};
  const ctx = {
    params: paramsOf(model.platformId),
    platforms: makeProxy({
      get(_target, id) {
        if (typeof id !== "string" || !platformIds.has(id)) return void 0;
        return { params: paramsOf(id) };
      }
    }),
    env: makeProxy({
      get(_target, name) {
        if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(env, name)) return void 0;
        return env[name];
      }
    }),
    system: makeProxy({
      get(_target, name) {
        if (typeof name !== "string" || !systemFields.has(name)) return void 0;
        return callHost("system", [name]);
      }
    }),
    request: (options) => callHost("request", [options === null || options === void 0 ? {} : options]),
    util,
    integration
  };
  const functionPaths = model.functionPaths !== null && typeof model.functionPaths === "object" ? model.functionPaths : {};
  for (const [id, path] of Object.entries(functionPaths)) {
    if (typeof path !== "string" || path === "") continue;
    putPath(ctx, path, (...args) => callHost("call", [id, args]));
  }
  util.format = {
    currency: (value, symbol) => formatHelper("currency", [value, symbol]),
    compact: (value) => formatHelper("compact", [value]),
    percent: (value, decimals) => formatHelper("percent", [value, decimals]),
    template: (template, fields) => formatHelper("template", [template, fields])
  };
  util.error = guestError;
  util.maybeNumber = guestMaybeNumber;
  util.number = guestNumber;
  util.text = guestText;
  util.boolean = guestBoolean;
  util.extract = guestExtract;
  util.regex = createGuestRegex();
  util.requireParam = async (name) => {
    const value = await ctx.params[name];
    if (value === void 0) throw guestError("missing-param", `parameter is not configured: ${name}`);
    return value;
  };
  util.requireEnv = (name) => {
    const value = env[name];
    if (value === void 0) throw guestError("missing-env", `environment variable is not set: ${name}`);
    return value;
  };
  return ctx;
}
function createNodeCapability(requireFromModuleDir, importFromModuleDir) {
  return new Proxy(/* @__PURE__ */ Object.create(null), {
    get(_target, property) {
      if (property === "require") return requireFromModuleDir;
      if (property === "import") return importFromModuleDir;
      if (property === "then") return void 0;
      return globalThis[property];
    },
    has(_target, property) {
      return property === "require" || property === "import" || property in globalThis;
    },
    ownKeys() {
      return [.../* @__PURE__ */ new Set(["require", "import", ...Reflect.ownKeys(globalThis)])];
    },
    getOwnPropertyDescriptor(_target, property) {
      if (property === "require" || property === "import") {
        return { configurable: true, enumerable: true, value: property === "require" ? requireFromModuleDir : importFromModuleDir };
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(globalThis, property);
      return descriptor === void 0 ? void 0 : { ...descriptor, configurable: true };
    }
  });
}
async function handleRun(payload) {
  if (payload?.action === "validate") {
    try {
      compileForValidation(String(payload.source ?? ""));
      await finish({ type: "done", ok: true, value: true });
    } catch (error) {
      await finish({ type: "done", ok: false, error: serializeError(error) });
    }
    return;
  }
  try {
    const moduleDir = typeof payload?.moduleDir === "string" ? payload.moduleDir : process.cwd();
    const loaderUrl = pathToFileURL(join(moduleDir, NODE_LOADER_FILENAME)).href;
    const loader = await import(loaderUrl);
    let fn;
    try {
      fn = loader.compileUserFunction(String(payload.source ?? ""));
    } catch (error) {
      throw invalidScript(error?.message ?? "invalid JavaScript");
    }
    if (typeof fn !== "function") throw invalidScript("the script must be a JavaScript function expression");
    const ctx = createRemoteContext(payload);
    const node = createNodeCapability(loader.requireFromModuleDir, loader.importFromModuleDir);
    const result = payload.kind === "color" ? await fn(payload.value, ctx, node) : await fn(ctx, node);
    await finish({ type: "done", ok: true, value: result });
  } catch (error) {
    await finish({ type: "done", ok: false, error: serializeError(error) });
  }
}
async function finish(message) {
  if (settled) return;
  settled = true;
  try {
    await send(message);
  } catch (error) {
    if (message?.ok === true) {
      try {
        await send({ type: "done", ok: false, error: serializeError(error) });
      } catch {
      }
    }
  } finally {
    process.exit(0);
  }
}
process.on("message", (message) => {
  if (message?.type === "reply") {
    const pendingCall = pending.get(message.id);
    if (pendingCall === void 0) return;
    pending.delete(message.id);
    if (message.ok === true) pendingCall.resolve(message.value);
    else pendingCall.reject(restoreError(message.error));
    return;
  }
  if (message?.type === "run") void handleRun(message.payload);
});
process.on("uncaughtException", (error) => {
  if (!settled) void finish({ type: "done", ok: false, error: serializeError(error) });
});
process.on("unhandledRejection", (error) => {
  if (!settled) void finish({ type: "done", ok: false, error: serializeError(error) });
});
process.on("disconnect", () => {
  process.exit(0);
});

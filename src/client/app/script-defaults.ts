/** Starter function bodies shown when a script field is created or empty. */

export const DEFAULT_VALUE_SCRIPT = 'async function (ctx, node) {\n  return "";\n}'

export const DEFAULT_PARAM_SCRIPT = 'async function (ctx) {\n  return "";\n}'

export const DEFAULT_COLOR_SCRIPT = 'async function (value, ctx, node) {\n  return null;\n}'

export const NODE_VALUE_SCRIPT = "async function (ctx, node) {\n  return node.require('node:os').platform() + ' / ' + process.version;\n}"

export const NODE_COLOR_SCRIPT = 'async function (value, ctx, node) {\n  return "default";\n}'

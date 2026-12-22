export const SCRIPT_LIMITS = Object.freeze({
  maxSourceLength: 16 * 1024,
  memoryLimitBytes: 32 * 1024 * 1024,
  cpuLimitMs: 1000,
  wallLimitMs: 30_000,
  maxResultBytes: 64 * 1024,
  maxConcurrent: 4,
})

/**
 * Node scripts run in a real V8 process, so only the process-level limits that
 * can be enforced reliably are listed here. Source/result limits stay shared.
 */
export const NODE_SCRIPT_LIMITS = Object.freeze({
  wallLimitMs: 30_000,
  memoryLimitBytes: 256 * 1024 * 1024,
  maxConcurrent: 2,
})

export const SCRIPT_LIMITS = Object.freeze({
  maxSourceLength: 16 * 1024,
  memoryLimitBytes: 32 * 1024 * 1024,
  cpuLimitMs: 1000,
  wallLimitMs: 30_000,
  maxResultBytes: 64 * 1024,
  maxConcurrent: 4,
})

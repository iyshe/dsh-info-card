/** Crash-safe JSON documents: temp file + rename, one `.bak`, quarantined corruption. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Move an unreadable document aside so the plugin can start empty.
 * @param {string} file - document path.
 * @returns {string|undefined} quarantine path.
 */
export function quarantine(file) {
  const target = `${file}.corrupt-${Date.now()}`
  try {
    renameSync(file, target)
    return target
  } catch {
    return undefined
  }
}

/**
 * Read one JSON document.
 * @param {string} file - document path.
 * @returns {{missing?: true}|{error: unknown, corruptPath?: string}|{value: unknown}}
 */
export function readJsonFile(file) {
  if (!existsSync(file)) return { missing: true }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (error) {
    return { error, corruptPath: quarantine(file) }
  }
}

/**
 * Write one JSON document atomically, keeping the previous bytes as `.bak`.
 * @param {string} file - document path.
 * @param {unknown} value - JSON-serializable value.
 */
export function writeJsonFile(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  if (existsSync(file)) {
    try {
      copyFileSync(file, `${file}.bak`)
    } catch {
      // A missing or locked backup never blocks the current write.
    }
  }
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(temp, file)
}
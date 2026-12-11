/** Data directory resolution: configured, plugin-local, then profile data. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** @returns {string} effective profile directory. */
export function defaultProfileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  const profile = process.env.DSH_PROFILE || 'desktop'
  return join(homedir(), '.dsh', 'profiles', profile)
}

/**
 * Probe one directory by creating it and writing a short-lived file.
 * @param {string} dir - candidate.
 * @returns {boolean} whether the directory accepts writes.
 */
export function probeWritable(dir) {
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.probe-${process.pid}-${Date.now()}`)
    writeFileSync(probe, '')
    rmSync(probe)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the effective data directory.
 * @param {{configured?: string, pluginDir: string, profileRoot?: string}} input
 * @returns {{dir: string, source: 'config'|'plugin'|'profile', reasons: string[]}}
 */
export function resolveDataDir({ configured, pluginDir, profileRoot }: { configured?: string, pluginDir: string, profileRoot?: string }) {
  const reasons = []
  if (typeof configured === 'string' && configured.trim() !== '') {
    if (probeWritable(configured)) return { dir: configured, source: 'config', reasons }
    reasons.push('configured dataDir is not writable')
  }
  const pluginData = join(pluginDir, 'data')
  if (probeWritable(pluginData)) return { dir: pluginData, source: 'plugin', reasons }
  reasons.push('plugin directory is not writable')
  const profileData = join(profileRoot ?? defaultProfileDir(), 'data', 'info-card')
  probeWritable(profileData)
  return { dir: profileData, source: 'profile', reasons }
}
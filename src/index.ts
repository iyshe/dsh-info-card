/** Host half of the info card bundle: data collection and the local panel route. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandlers } from './host/channel/handlers.ts'
import { registerInfoCardRoute } from './host/channel/route.ts'
import { migrateBalanceDefinitions, pruneBuiltinCollisions } from './host/catalog.ts'
import { isCredentialRef } from './host/core/credential.ts'
import { migrateDataV2, migrateDataV3, migrateDataV4, migrateDataV5, migrateDataV6, migrateDataV7, mergeDeepseekPlatform } from './host/core/migrate.ts'
import { normalizeLegacyScripts } from './host/core/script-legacy.ts'
import { resolveDataDir } from './host/core/paths.ts'
import { createSystemUsageSampler } from './host/core/functions.host.ts'
import { createPresets } from './host/presets/index.ts'
import { installPresetPlatforms } from './host/presets/install.ts'
import { installAgentSurface } from './host/agent/tools.ts'
import { createManagement } from './host/management.ts'
import { seedCard, seedDefs } from './host/seeds.ts'
import { Scheduler } from './host/scheduler.ts'
import { LayoutStore } from './host/stores/layout-store.ts'
import { MetricsStore } from './host/stores/metrics-store.ts'

/**
 * `deepseekAccount` and `credentials` are read through `ctx.get` so the plugin
 * still loads in a composition that lacks either service; credentials are
 * resolved per request, never copied into plugin files.
 */
export const inject = ['webServer', 'connection']

export async function apply(ctx: any, config: { dataDir?: string } = {}) {
  // The Host entry is built to lib/index.js, so the plugin root is two levels up.
  const pluginDir = dirname(dirname(fileURLToPath(import.meta.url)))
  const pkg = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'))
  const dataDir = resolveDataDir({ configured: config?.dataDir, pluginDir })
  migrateDataV2(dataDir.dir)
  // Version 3 moves the request definition into each metadata item.
  migrateDataV3(dataDir.dir)
  // Version 4 turns platforms into parameter namespaces and values into sources.
  migrateDataV4(dataDir.dir)
  // Version 5 turns function values into expressions and drops preinstalled Ark metadata.
  migrateDataV5(dataDir.dir)
  // Version 6 retires the built-in weather platform and seeds the wttr user platform.
  migrateDataV6(dataDir.dir)
  // Version 7 converts legacy expressions and requests into JS function scripts.
  migrateDataV7(dataDir.dir)

  const store = new MetricsStore(dataDir.dir)
  const layout = new LayoutStore(dataDir.dir)
  // Built-in metadata now comes from the catalog, so a stored definition with the
  // same id is a leftover from an older seed: prune it, and let cards resolve the id
  // against the catalog. Idempotent: no collision means no write.
  pruneBuiltinCollisions(store)
  // The DeepSeek platform merged into DSH: stored references follow it.
mergeDeepseekPlatform(store)
// Older v7 builds copied a helper prelude and used top-level ctx function
// paths; rewrite those scripts to the util/integration namespaces in place.
// Idempotent.
normalizeLegacyScripts(store)
store.seed(seedDefs())
  layout.seed(seedCard())
  // Older accounts may still keep DeepSeek balance as a user metadata item
  // (often with a generated id); move it onto the built-in entry and remap cards.
  migrateBalanceDefinitions(store, layout)
  // Bundled preset platforms are materialized once per installation, before
  // the panel route becomes available. Failures write nothing and retry on
  // the next startup without blocking the rest of the plugin.
  try {
    await installPresetPlatforms(store)
  } catch (error) {
    console.warn('[dsh-info-card] preset platform installation failed:', error?.message ?? error)
  }
  const presets = () => createPresets(store.platforms)
  const scheduler = new Scheduler()
  const credentials = () => {
    try {
      return ctx.get('credentials')
    } catch {
      return undefined
    }
  }

  const account = () => {
    try {
      return ctx.get('deepseekAccount')
    } catch {
      return undefined
    }
  }

  const systemUsage = createSystemUsageSampler()
  const buildEnv = (locale: string) => ({
    locale,
    version: pkg.version,
    systemUsage,
    getAccount: account,
    getPlatformSession: () => account()?.getPlatformSession?.(),
    resolveCredential: async (ref: string) => {
      if (!isCredentialRef(ref)) return undefined
      const resolved = await credentials()?.resolve(ref)
      return resolved?.value
    },
    accountMetadata: () => ({
      version: pkg.version,
      locale,
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }),
    fetchPolicy: {
      timeoutMs: store.settings.timeoutMs,
      maxResponseBytes: store.settings.maxResponseBytes,
      allowHttp: store.settings.allowHttp,
    },
  })

  const management = createManagement({
    store,
    layout,
    scheduler,
    presets,
    buildEnv,
    dataDir: { path: dataDir.dir, source: dataDir.source, reasons: dataDir.reasons },
  })

  const handler = createHandlers({
    store,
    layout,
    scheduler,
    presets,
    buildEnv,
    credentials,
    dataDir: { path: dataDir.dir, source: dataDir.source, reasons: dataDir.reasons },
    management,
  })

  ctx.inject(['webServer', 'connection'], (sub: any) => {
    registerInfoCardRoute(sub, handler)
    installAgentSurface(sub, management)
  })
}

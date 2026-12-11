/** Host half of the info card bundle: data collection and the local panel route. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandlers } from './host/channel/handlers.ts'
import { registerInfoCardRoute } from './host/channel/route.ts'
import { resolveDataDir } from './host/core/paths.ts'
import { createPresets } from './host/presets/index.ts'
import { seedCard, seedDefs } from './host/seeds.ts'
import { Scheduler } from './host/scheduler.ts'
import { LayoutStore } from './host/stores/layout-store.ts'
import { MetricsStore } from './host/stores/metrics-store.ts'

export const inject = ['webServer', 'connection']

export function apply(ctx: any, config: { dataDir?: string } = {}) {
  // The Host entry is built to lib/index.js, so the plugin root is two levels up.
  const pluginDir = dirname(dirname(fileURLToPath(import.meta.url)))
  const pkg = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'))
  const dataDir = resolveDataDir({ configured: config?.dataDir, pluginDir })

  const store = new MetricsStore(dataDir.dir)
  const layout = new LayoutStore(dataDir.dir)
  store.seed(seedDefs())
  layout.seed(seedCard())
  const presets = createPresets()
  const scheduler = new Scheduler({ minIntervalMs: store.settings.refreshMinIntervalMs })

  const buildEnv = (locale: string) => ({
    locale,
    version: pkg.version,
    getAccount: () => ctx.get('deepseekAccount'),
    resolveCredential: (ref: string) => ctx.get('credentials')?.resolve(ref),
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

  const handler = createHandlers({
    store,
    layout,
    scheduler,
    presets,
    buildEnv,
    dataDir: { path: dataDir.dir, source: dataDir.source, reasons: dataDir.reasons },
  })

  ctx.inject(['webServer', 'connection'], (sub: any) => {
    registerInfoCardRoute(sub, handler)
  })
}
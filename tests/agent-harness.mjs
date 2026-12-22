import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore } from '../src/host/stores/layout-store.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { createPresets } from '../src/host/presets/index.ts'
import { createManagement } from '../src/host/management.ts'
import { createHandlers } from '../src/host/channel/handlers.ts'
import { createAgentTools } from '../src/host/agent/tools.ts'

/** Shared fixture for management, Agent-tool and approval tests. */
export function createAgentHarness(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-agent-'))
  const store = new MetricsStore(dir)
  const layout = new LayoutStore(dir)
  const scheduler = new Scheduler()
  const presets = () => createPresets(store.platforms)
  const vault = new Map()
  const credentials = () => ({
    async describe(ref) {
      const value = vault.get(ref)
      return { configured: value !== undefined, writable: true, masked: value === undefined ? undefined : '****' }
    },
    async set(ref, value) { vault.set(ref, value) },
    async unset(ref) { vault.delete(ref) },
    async resolve(ref) {
      const value = vault.get(ref)
      return value === undefined ? undefined : { value, source: 'file' }
    },
  })
  const buildEnv = (locale = 'en') => ({
    locale,
    version: '0.1.0',
    getAccount: () => undefined,
    getPlatformSession: () => undefined,
    resolveCredential: async ref => vault.get(ref),
    accountMetadata: () => ({ version: '0.1.0', locale, timezoneOffsetSeconds: 0 }),
    fetchPolicy: { timeoutMs: 8000, maxResponseBytes: 262_144, allowHttp: false },
    fetchImpl: options.fetchImpl ?? (async () => new Response(JSON.stringify({ data: { value: 7 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })),
    lookupImpl: async () => [{ address: '93.184.216.34' }],
  })
  const dataDir = { path: dir, source: 'plugin', reasons: [] }
  const deps = { store, layout, scheduler, presets, buildEnv, dataDir }
  const management = createManagement(deps)
  const handler = createHandlers({ ...deps, credentials, management })

  const approvalRequests = []
  let approvalOutcome = options.approvalOutcome ?? 'allowed-once'
  let approvalAvailable = options.approvalAvailable !== false
  const approvalService = {
    async request(request) {
      approvalRequests.push(request)
      return typeof approvalOutcome === 'function' ? approvalOutcome(request) : approvalOutcome
    },
  }
  const getApproval = () => approvalAvailable ? approvalService : undefined
  const tools = createAgentTools(management, { getApproval })
  const byName = new Map(tools.map(tool => [tool.name, tool]))

  async function callTool(name, args, execOverrides = {}) {
    const tool = byName.get(name)
    if (tool === undefined) throw new Error(`no tool named ${name}`)
    const exec = {
      agent: { id: 'test-agent' },
      callId: 'test-call',
      signal: new AbortController().signal,
      ...execOverrides,
    }
    return await tool.execute(args, exec)
  }

  return {
    dir,
    store,
    layout,
    scheduler,
    management,
    handler,
    tools,
    byName,
    vault,
    approvalRequests,
    callTool,
    setApprovalOutcome(value) { approvalOutcome = value },
    setApprovalAvailable(value) { approvalAvailable = value === true },
  }
}

/** A minimal user platform + metadata pair for tool tests. */
export const demoPlatform = {
  id: 'demo',
  label: 'Demo',
  params: [{ key: 'region', label: 'Region', type: 'text', value: 'cn' }],
}

export const demoDef = {
  id: 'demo-metric',
  label: 'Demo metric',
  platform: 'demo',
  display: { type: 'text' },
  script: 'async function (ctx) { return String(await ctx.params.region) }',
  refresh: { intervalSec: 300 },
}

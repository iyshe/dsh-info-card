/** Shared factory for platforms that only expose a usage-page link. */
import { linkMetrics } from '../metric-result.ts'

/**
 * @param {{id: string, label: import('./types.ts').LocalizedText, interfaceId: string, interfaceLabel: import('./types.ts').LocalizedText, usageUrl: string, capability?: string, status?: string, sourceKeyPrefix?: string}} config
 * @returns {import('./types.ts').Preset}
 */
export function createLinkPreset({ id, label, interfaceId, interfaceLabel, usageUrl, capability = 'link', status = 'unverified', sourceKeyPrefix = id }) {
  return {
    id,
    label,
    status,
    builtin: true,
    interfaces: [{ id: interfaceId, label: interfaceLabel, capability, status, fields: [] }],
    sourceKey: def => `${sourceKeyPrefix}:${def.link?.url ?? ''}`,
    async read(defs) {
      return linkMetrics(defs, Date.now(), usageUrl)
    },
  }
}
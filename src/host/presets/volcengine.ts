/** Volcengine Ark Coding Plan adapter (link-only until the quota endpoint is verified). */
import { createLinkPreset } from './link-preset.ts'

export const volcengine = createLinkPreset({
  id: 'volcengine',
  label: { en: 'Volcengine Ark', zh: '火山方舟' },
  interfaceId: 'coding-plan-quota',
  interfaceLabel: { en: 'Coding Plan quota', zh: 'Coding Plan 配额' },
  usageUrl: 'https://console.volcengine.com/ark',
})
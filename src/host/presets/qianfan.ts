/** Baidu Qianfan Token Plan adapter (link-only until the quota endpoint is verified). */
import { createLinkPreset } from './link-preset.ts'

export const qianfan = createLinkPreset({
  id: 'qianfan',
  label: { en: 'Baidu Qianfan', zh: '百度千帆' },
  interfaceId: 'token-plan-quota',
  interfaceLabel: { en: 'Token Plan quota', zh: 'Token Plan 配额' },
  usageUrl: 'https://console.bce.baidu.com/qianfan/resource/token-plan',
})
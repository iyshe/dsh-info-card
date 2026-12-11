/** DeepSeek account balance adapter. */
import { finalizeMetric } from '../core/extract.ts'
import { formatCurrency } from '../core/format.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

const DEEPSEEK_USAGE = 'https://platform.deepseek.com/usage'

/** @type {import('./types.ts').Preset} */
export const deepseek = {
  id: 'deepseek',
  label: { en: 'DeepSeek', zh: 'DeepSeek' },
  status: 'ready',
  builtin: true,
  async statusHook(env) {
    try {
      const account = env.getAccount?.()
      const state = await account?.getState?.()
      return state?.status === 'credential-stored' ? 'signed-in' : 'signed-out'
    } catch {
      return 'unknown'
    }
  },
  interfaces: [{
    id: 'account-balance',
    label: { en: 'Account balance', zh: '账户余额' },
    capability: 'balance',
    status: 'ready',
    fields: [{ id: 'includeBonus', label: { en: 'Include bonus credit', zh: '显示赠送余额' }, type: 'boolean' }],
  }],
  sourceKey: () => 'deepseek:account',
  async read(defs, env) {
    const at = Date.now()
    const account = env.getAccount?.()
    if (account === undefined) return unconfigured(defs, 'account-service-missing', at)
    let state
    try {
      state = await account.getState()
    } catch {
      return failed(defs, { code: 'account-state-failed', message: 'account state failed' }, at)
    }
    const link = state?.links?.usageUrl ?? DEEPSEEK_USAGE
    if (state === undefined || state === null || state.status !== 'credential-stored') {
      return unconfigured(defs, 'signed-out', at, link)
    }
    let balance
    try {
      balance = await account.getBalance(env.accountMetadata())
    } catch {
      return failed(defs, { code: 'account-read-failed', message: 'account balance failed' }, at)
    }
    if (balance === null || balance === undefined) return unconfigured(defs, 'signed-out', at, link)
    if (balance.status === 'failed') return failed(defs, { code: 'balance-failed', message: 'platform balance query failed' }, at)
    const wallets = Array.isArray(balance.value) ? balance.value : []
    const bonus = Array.isArray(balance.bonusWallets) ? balance.bonusWallets : []
    const wallet = wallets.find(entry => entry.currency === 'CNY') ?? wallets[0]
    if (wallet === undefined) return failed(defs, { code: 'no-wallet', message: 'no wallet in the response' }, at)
    const positiveBonus = bonus.filter(entry => Number(entry.balance) > 0)
    const note = positiveBonus.length === 0
      ? undefined
      : `赠 ${positiveBonus.map(entry => formatCurrency(entry.balance, entry.currency === 'USD' ? '$' : '¥')).join(' · ')}`
    const map = new Map()
    for (const def of defs) {
      try {
        const metric = finalizeMetric(def, { value: wallet.balance, currency: wallet.currency, link }, at)
        if (def.fields?.includeBonus !== false && note !== undefined) (metric as any).note = note
        map.set(def.id, metric)
      } catch (error: any) {
        map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'invalid-value', message: error.message } }))
      }
    }
    return map
  },
}
/** Five Host tools that expose dsh-info-card management to DSH Agents. */
import { isRecord } from '../core/path.ts'
import { secretRefForParam } from '../core/credential.ts'
import { scriptRuntimeOf } from '../core/script-mode.ts'
import { requestApproval } from './approval.ts'
import { agentReference, createAgentSkill } from './guide.ts'

function fail(code: string, field: string, message: string): never {
  const error: any = new Error(message)
  error.name = 'InfoCardToolError'
  error.code = code
  error.field = field
  throw error
}

function asToolError(error: any) {
  if (error === null || error === undefined) return new Error('info-card tool failed')
  if (typeof error.code === 'string') {
    const field = typeof error.field === 'string' && error.field !== '' ? ` (${error.field})` : ''
    const wrapped: any = new Error(`${error.code}${field}: ${error.message ?? 'request failed'}`)
    wrapped.code = error.code
    wrapped.field = error.field
    return wrapped
  }
  return error instanceof Error ? error : new Error(String(error))
}

function guarded(run: (args: any, exec: any) => any) {
  return async (args: any, exec: any) => {
    try {
      return await run(isRecord(args) ? args : {}, exec ?? {})
    } catch (error) {
      throw asToolError(error)
    }
  }
}

function localeOf(args: any) {
  return typeof args.locale === 'string' && args.locale !== '' ? args.locale : 'en'
}

function actionOf(args: any) {
  if (args.action !== 'create' && args.action !== 'update' && args.action !== 'delete') {
    fail('bad-request', 'action', 'action must be create, update or delete')
  }
  return args.action as 'create' | 'update' | 'delete'
}

function idOf(args: any) {
  if (typeof args.id !== 'string' || args.id === '') fail('bad-request', 'id', 'id is required')
  return args.id
}

function clone(value: any) {
  return JSON.parse(JSON.stringify(value))
}

function rejectSecretValues(platform: any) {
  if (!Array.isArray(platform?.params)) return
  for (const param of platform.params) {
    if (param !== null && typeof param === 'object' && param.type === 'secret' && Object.prototype.hasOwnProperty.call(param, 'value')) {
      fail('invalid-params', `platform.params.${String(param.key ?? '?')}.value`, 'secret parameters cannot carry a value through Agent tools; use a credential reference')
    }
  }
}

function fillSecretRefs(platform: any) {
  const next = clone(platform)
  if (!Array.isArray(next.params)) return next
  for (const param of next.params) {
    if (param !== null && typeof param === 'object' && param.type === 'secret' && param.ref === undefined
      && typeof next.id === 'string' && next.id !== '' && typeof param.key === 'string' && param.key !== '') {
      param.ref = secretRefForParam(next.id, param.key)
    }
  }
  return next
}

function needsNodeApproval(def: any) {
  if (!isRecord(def)) return false
  return (typeof def.script === 'string' && scriptRuntimeOf(def.script, 'value') === 'node')
    || (typeof def.colorScript === 'string' && scriptRuntimeOf(def.colorScript, 'color') === 'node')
}

async function approveNode({ getApproval, exec, toolName, def }: {
  getApproval?: () => any
  exec: any
  toolName: string
  def: any
}) {
  const id = typeof def?.id === 'string' && def.id !== '' ? def.id : 'metadata'
  const label = typeof def?.label === 'string' && def.label.trim() !== '' ? def.label.trim() : id
  await requestApproval({
    getApproval,
    exec,
    toolName,
    reason: `Approve the Node-runtime script for metadata "${label}" (${id}). The script declares the node parameter and has the plugin host's full permissions.`,
    displayReason: {
      en: `Allow the Node-runtime script for "${label}"? It has the plugin host's full permissions and can read files, run commands, and access the network.`,
      zh: `允许运行或保存「${label}」的 Node 脚本吗？它将拥有插件宿主的完整权限，可以读取文件、运行命令和访问网络。`,
    },
  })
}

function cardLabel(card: any) {
  return typeof card?.label === 'string' && card.label.trim() !== '' ? card.label : card?.id ?? 'card'
}

function cardListText(cards: any[]) {
  return cards.length === 0 ? 'none' : cards.map(card => `${card.id}${card.label ? ` (${card.label})` : ''}`).join(', ')
}

function renderJson(_args: any, value: any) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

const objectOutput = {
  schema: { type: 'object', additionalProperties: true },
  render: renderJson,
}

const localeParameter = {
  type: 'string',
  description: 'Optional locale for built-in labels and reference text, for example "zh-CN" or "en". Defaults to "en".',
}

const idParameter = {
  type: 'string',
  description: 'Target object id. Required for delete; for update it may also come from the object itself.',
}

export function createAgentTools(management: any, options: { getApproval?: () => any } = {}) {
  const getApproval = options.getApproval

  const catalogTool = {
    name: 'info_card_catalog',
    description: 'Inspect dsh-info-card. Call with no arguments first for a compact overview of platforms, metadata, cards and templates. Pass kind and id for one full editable object, or reference: true for the script API and management constraints. Use this before writing scripts or changing existing objects.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['platform', 'metadata', 'card'], description: 'Object kind for a detail lookup.' },
        id: { type: 'string', description: 'Object id for a detail lookup; requires kind.' },
        reference: { type: 'boolean', description: 'When true, return the on-demand script API and usage reference.' },
        locale: localeParameter,
      },
      additionalProperties: false,
    },
    output: objectOutput,
    execute: guarded(async (args: any) => {
      const locale = localeOf(args)
      if (args.reference === true) {
        return { catalogRevision: management.catalogRevision(), reference: agentReference(locale) }
      }
      if (args.kind !== undefined && !['platform', 'metadata', 'card'].includes(args.kind)) {
        fail('bad-request', 'kind', 'kind must be platform, metadata or card')
      }
      if (args.id !== undefined) {
        if (typeof args.id !== 'string' || args.id === '') fail('bad-request', 'id', 'id must be a non-empty string')
        if (args.kind === undefined) fail('bad-request', 'kind', 'kind is required with id')
        return management.catalogDetail(args.kind, args.id, locale)
      }
      return management.catalog(locale)
    }),
  }

  const testTool = {
    name: 'info_card_test_metadata',
    description: 'Validate and evaluate one metadata definition draft without saving it. Returns status, values (label, display, value, color) and any error. A draft whose value or color function declares the node parameter asks the user for approval before evaluation. No metadata, platform or card is created or changed by this tool.',
    parameters: {
      type: 'object',
      properties: {
        def: { type: 'object', additionalProperties: true, description: 'Complete metadata definition: id, label, platform, display, script, optional colorScript and refresh.' },
        locale: localeParameter,
      },
      required: ['def'],
      additionalProperties: false,
    },
    output: objectOutput,
    execute: guarded(async (args: any, exec: any) => {
      if (!isRecord(args.def)) fail('bad-request', 'def', 'def is required')
      const locale = localeOf(args)
      const payload = { def: args.def, locale }
      await management.validateMetadataDraft(payload)
      if (needsNodeApproval(args.def)) {
        await approveNode({ getApproval, exec, toolName: 'info_card_test_metadata', def: args.def })
      }
      return await management.testMetadata(payload, exec.signal)
    }),
  }

  const platformTool = {
    name: 'info_card_platform',
    description: 'Create, update or delete a dsh-info-card platform (a named parameter set). create/update need platform as the complete object; update also needs id (args.id or platform.id). Delete needs id and, after user approval, removes only the platform (its metadata remains). Built-in platforms are read-only. Secret parameters carry only a credential ref; never pass their value.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'delete'] },
        id: idParameter,
        platform: { type: 'object', additionalProperties: true, description: 'Platform object: id, label and optional params. For update pass the complete replacement object.' },
        locale: localeParameter,
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: objectOutput,
    execute: guarded(async (args: any, exec: any) => {
      const action = actionOf(args)
      const locale = localeOf(args)
      if (action === 'delete') {
        const id = idOf(args)
        const impact = management.platformImpact(id, locale)
        if (impact.builtin === true) fail('builtin-platform', 'id', 'built-in platforms are read-only')
        await requestApproval({
          getApproval,
          exec,
          toolName: 'info_card_platform',
          reason: `Delete platform "${impact.label}" (${id})? It has ${impact.affected.length} metadata item(s), ${impact.affectedParams} external parameter reference(s), ${impact.affectedItems} affected cross-platform metadata item(s), and ${impact.cardCount} card(s) / ${impact.cellCount} cell(s) referencing affected metadata. Affected metadata: ${impact.affected.join(', ') || 'none'}. Affected cards: ${cardListText(impact.cards)}. Metadata, other platforms and card cells are not deleted automatically.`,
          displayReason: {
            en: `Delete platform "${impact.label}" (${id})? ${impact.affected.length} metadata item(s) and ${impact.cardCount} card(s) are affected. It does not delete metadata or card cells automatically.`,
            zh: `删除平台「${impact.label}」（${id}）？它影响 ${impact.affected.length} 条元信息和 ${impact.cardCount} 张卡片；不会自动删除元信息或卡片格子。`,
          },
        })
        return await management.deletePlatform({ id, locale }, impact)
      }
      if (!isRecord(args.platform)) fail('bad-request', 'platform', 'platform is required')
      rejectSecretValues(args.platform)
      const platform = fillSecretRefs(args.platform)
      if (action === 'create') {
        return await management.platformDefine({ platform, locale })
      }
      const id = typeof args.id === 'string' && args.id !== '' ? args.id : platform.id
      if (typeof id !== 'string' || id === '') fail('bad-request', 'id', 'id is required for update')
      if (platform.id === undefined) platform.id = id
      return await management.platformUpdate({ id, platform, locale })
    }),
  }

  const metadataTool = {
    name: 'info_card_metadata',
    description: 'Create, update or delete a metadata item (a reading/fetch definition). create/update need def as the complete definition; update also needs id (args.id or def.id). Test a draft first with info_card_test_metadata. Node-runtime scripts require user approval before test or save. Delete needs id, asks the user, and removes only the metadata (card cells remain and show a missing reference). Built-in metadata only accepts colorScript or gauge size overrides and cannot be deleted.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'delete'] },
        id: idParameter,
        def: { type: 'object', additionalProperties: true, description: 'Complete metadata definition: id, label, platform, display, script, optional colorScript and refresh.' },
        locale: localeParameter,
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: objectOutput,
    execute: guarded(async (args: any, exec: any) => {
      const action = actionOf(args)
      const locale = localeOf(args)
      if (action === 'delete') {
        const id = idOf(args)
        const impact = management.metadataImpact(id, locale)
        if (impact.locked === true) fail('builtin-readonly', 'id', 'built-in metadata cannot be deleted')
        await requestApproval({
          getApproval,
          exec,
          toolName: 'info_card_metadata',
          reason: `Delete metadata "${impact.label}" (${id})? ${impact.cardCount} card(s) / ${impact.cellCount} cell(s) reference it: ${cardListText(impact.cards)}. Only the metadata is removed; card cells remain and show a missing reference.`,
          displayReason: {
            en: `Delete metadata "${impact.label}" (${id})? ${impact.cardCount} card(s) / ${impact.cellCount} cell(s) reference it. Card cells are kept and will show a missing reference.`,
            zh: `删除元信息「${impact.label}」（${id}）？有 ${impact.cardCount} 张卡片、${impact.cellCount} 个格子引用它。卡片格子会保留并显示引用缺失。`,
          },
        })
        return await management.deleteMetadata({ id, locale }, impact)
      }
      if (!isRecord(args.def)) fail('bad-request', 'def', 'def is required')
      let id: string | undefined
      if (action === 'update') {
        id = typeof args.id === 'string' && args.id !== '' ? args.id : (typeof args.def.id === 'string' ? args.def.id : '')
        if (id === '') fail('bad-request', 'id', 'id is required for update')
        if (args.def.id === undefined) args.def.id = id
      }
      const payload = action === 'create' ? { def: args.def, locale } : { id, def: args.def, locale }
      await management.validateMetadataSave(action, payload)
      if (needsNodeApproval(args.def)) {
        await approveNode({ getApproval, exec, toolName: 'info_card_metadata', def: args.def })
      }
      return action === 'create'
        ? await management.defineMetadata(payload)
        : await management.updateMetadata(payload)
    }),
  }

  const cardTool = {
    name: 'info_card_card',
    description: 'Create, update or delete a dsh-info-card card. create needs card with rows of cells (each cell needs an existing metadata id); id, size and position are optional (auto size, top-right floating). update needs id and the complete card object; delete needs id and asks the user. Card update should use the full object returned by info_card_catalog kind + id. Deleting a card keeps its metadata.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'delete'] },
        id: idParameter,
        card: { type: 'object', additionalProperties: true, description: 'Card object: optional id, label, rows of cells with metric ids, optional contentLayout/display label, width, height, anchor, colors and appearance flags.' },
        locale: localeParameter,
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: objectOutput,
    execute: guarded(async (args: any, exec: any) => {
      const action = actionOf(args)
      const locale = localeOf(args)
      if (action === 'delete') {
        const id = idOf(args)
        const detail = management.catalogDetail('card', id, locale)
        const label = cardLabel(detail.item)
        await requestApproval({
          getApproval,
          exec,
          toolName: 'info_card_card',
          reason: `Delete card "${label}" (${id})? Only the card is removed; its metadata items stay available.`,
          displayReason: {
            en: `Delete card "${label}" (${id})? Only this card is removed; its metadata items stay available.`,
            zh: `删除卡片「${label}」（${id}）？只会移除这张卡片，它的元信息仍会保留。`,
          },
        })
        return await management.deleteCard({ id, locale }, detail.item)
      }
      if (!isRecord(args.card)) fail('bad-request', 'card', 'card is required')
      if (action === 'create') return await management.createCard({ card: args.card, locale })
      const id = typeof args.id === 'string' && args.id !== '' ? args.id : (typeof args.card.id === 'string' ? args.card.id : '')
      if (id === '') fail('bad-request', 'id', 'id is required for update')
      return await management.updateCard({ id, card: args.card, locale })
    }),
  }

  return [catalogTool, testTool, platformTool, metadataTool, cardTool]
}

/** Register tools and the optional runtime skill on an injected DSH Host context. */
export function installAgentSurface(sub: any, management: any) {
  const read = (name: string) => {
    if (sub === null || sub === undefined) return undefined
    if (typeof sub.get === 'function') {
      try {
        const service = sub.get(name)
        if (service !== undefined) return service
      } catch {}
    }
    return sub[name]
  }

  const tools = read('tools')
  if (tools !== undefined && tools !== null && typeof tools.register === 'function') {
    const acquire = () => read('approval')
    for (const tool of createAgentTools(management, { getApproval: acquire })) {
      const register = () => tools.register(tool)
      if (typeof sub.effect === 'function') sub.effect(register, `info-card: agent tool ${tool.name}`)
      else register()
    }
  }

  const skills = read('skills')
  if (skills !== undefined && skills !== null && typeof skills.register === 'function') {
    const register = () => skills.register(createAgentSkill())
    if (typeof sub.effect === 'function') sub.effect(register, 'info-card: agent skill')
    else register()
  }
}

/** Agent-facing workflow text and on-demand script reference for dsh-info-card. */
import { scriptApiCatalog } from '../core/script-api.ts'

export const AGENT_SKILL_NAME = 'manage-info-cards'

const SKILL_CONTENT = [
  '# dsh-info-card',
  '',
  'Use the info_card_* tools to inspect and manage the dsh-info-card plugin\'s platforms, metadata and cards. Never edit its data files directly.',
  '',
  '## Workflow',
  '1. Call info_card_catalog first to see existing platforms, metadata, cards and templates. Call it with reference: true when you need the script API and constraints.',
  '2. A platform is a named parameter set (not a server or account). Create or reuse one with info_card_platform. Metadata references its platform id and reads parameters with ctx.params.<key>.',
  '3. Draft a metadata definition and call info_card_test_metadata until it returns a value. Then save it with info_card_metadata (action create, or update after reading the full current object with info_card_catalog kind + id).',
  '4. Create a card with info_card_card (action create) from metadata ids. Omitted size and position default to auto and the top-right floating corner.',
  '5. Delete actions ask the user for approval. Deletions never cascade: deleting metadata leaves card cells showing a missing reference, and deleting a platform leaves its metadata pointing at a missing platform. Report affected ids to the user.',
  '',
  '## Rules',
  '- A value or color script is a function expression. async function (ctx) runs in QuickJS. A trailing parameter named node (async function (ctx, node) / async function (value, ctx, node)) opts into the full Node runtime. The user must approve Node probes and saves; prefer QuickJS.',
  '- Read platform parameters with await ctx.params.<key>, make HTTP requests with ctx.request, and use ctx.integration helpers when available.',
  '- Displays: text and badge return a string; bar and gauge return a finite number in 0..1; switch returns a boolean. A gauge may set display.size to mini, small, default or large.',
  '- Refresh interval is refresh.intervalSec, an integer from 5 through 86400 seconds (default 300).',
  '- Platform ids and metadata ids use lowercase letters, digits and hyphens (1-32 chars). Metadata ids starting with sys- or dsh- are reserved.',
  '- Never send a real credential value. Create a secret parameter with a credential ref (or omit ref to let the tool derive one) and ask the user to set the value in the plugin UI. Tool results never expose credential values.',
  '- Updates replace the whole object; built-in metadata only accepts a color function or gauge-size override. Do not delete built-in platforms or metadata.',
].join('\n')

export function createAgentSkill() {
  return {
    name: AGENT_SKILL_NAME,
    description: 'Create, test, update and delete dsh-info-card platforms, metadata items and cards with the info_card_* tools.',
    whenToUse: 'Use when the user asks to add, change or remove an information card, one of its readings, or the platform parameters that feed it.',
    content: SKILL_CONTENT,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'runtime',
  }
}

export function agentReference(locale = 'en') {
  return {
    tools: [
      { name: 'info_card_catalog', use: 'No arguments: compact platforms, metadata, cards and templates. kind + id: full object. reference: true: this guide and the script API.' },
      { name: 'info_card_test_metadata', use: 'Validate and evaluate a metadata draft without saving it.' },
      { name: 'info_card_platform', use: 'action create/update/delete a user platform.' },
      { name: 'info_card_metadata', use: 'action create/update/delete a metadata item.' },
      { name: 'info_card_card', use: 'action create/update/delete a card.' },
    ],
    workflow: [
      'Call info_card_catalog before writing anything.',
      'Create or reuse a platform; then test a metadata draft; then save the metadata; then create a card referencing existing metadata ids.',
      'Read the full object before update and send the complete replacement.',
      'Deletion requires user approval and reports affected cards or metadata. It never cascades.',
    ],
    scriptApi: scriptApiCatalog(locale),
    displays: [
      { type: 'text', returns: 'string' },
      { type: 'badge', returns: 'string' },
      { type: 'bar', returns: 'finite number in 0..1' },
      { type: 'gauge', returns: 'finite number in 0..1', sizes: ['mini', 'small', 'default', 'large'] },
      { type: 'switch', returns: 'boolean' },
    ],
    colors: ['default', 'primary', 'secondary', 'danger', 'warn', 'success', 'or #rgb / #rrggbb'],
    limits: {
      idPattern: '1-32 lowercase letters, digits or hyphens',
      reservedMetadataPrefixes: ['sys-', 'dsh-'],
      refreshIntervalSec: { min: 5, max: 86400, default: 300 },
      maxPlatforms: 16,
      maxPlatformParams: 24,
      maxCards: 24,
      maxRowsPerCard: 4,
      maxCellsPerRow: 4,
      maxCellsPerCard: 8,
    },
    conditional: {
      secret: 'A secret platform parameter stores only a credential ref, never a value; the user sets the value in the plugin UI.',
      node: 'Value/color scripts with a trailing parameter named node use full Node runtime. Approval is requested before every probe or save; without approval the script does not run and nothing is written.',
    },
    cards: {
      createDefaults: { width: 'auto', height: 'auto', anchor: { kind: 'floating', zone: 'top-right' } },
      cellLayouts: ['inline', 'stacked'],
      references: 'Cells must reference existing metadata ids.',
    },
    deletion: 'Deleting metadata keeps card cells (shown as a missing reference); deleting a platform keeps its metadata (shown as platform missing); deleting a card keeps metadata. All delete calls are approved by the user first.',
    examples: {
      quickjs: 'async function (ctx) { const region = await ctx.params.region; const data = await ctx.request({ method: "GET", url: "https://api.example.com/status?region=" + region }); return String(data.status) }',
      node: 'async function (ctx, node) { const os = await node.import("node:os"); return String(os.hostname()) }',
    },
  }
}

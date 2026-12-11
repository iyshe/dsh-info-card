/** UI dictionary and locale resolver. */

export const DICT = {
  zh: {
    drag: '拖动', moveUp: '上移', moveDown: '下移', edit: '在插件页编辑', remove: '删除',
    refresh: '刷新', refreshAll: '全部刷新', details: '详情', close: '关闭', settings: '设置',
    loading: '加载中', unconfigured: '未配置', unavailable: '不可用', invalidMetric: '元信息已失效',
    usage: '用量页', updated: '更新于', justNow: '刚刚', minutesAgo: '分钟前', hoursAgo: '小时前',
    daysAgo: '天前', stale: '数据已过期', readOnly: '只读', noCards: '还没有卡片',
    metrics: '元信息', cards: '卡片', general: '设置', newMetric: '新建元信息', newCard: '新建卡片',
    save: '保存', cancel: '取消', label: '名称', preset: '平台', interfaceName: '接口',
    includeBonus: '显示赠送余额', linkUrl: '用量页链接', url: '接口地址', method: '方法',
    authType: '认证方式', authRef: '凭证引用', headerName: '头部/参数名', valuePath: '取值路径',
    limitPath: '上限路径', resetsPath: '重置时间路径', currencyPath: '币种路径',
    derive: '派生方式', dataKind: '数据语义', displayType: '展示形式', decimals: '小数位',
    barHeight: '条高', thresholds: '阈值(逗号分隔)', showRemaining: '显示剩余',
    showReset: '显示倒计时', onLabel: '开启文案', offLabel: '关闭文案', test: '试取',
    testResult: '试取结果', shape: '字段形状', credentials: '凭证', configured: '已配置',
    notConfigured: '未配置', saveKey: '保存密钥', deleteConfirm: '删除后引用它的卡片会显示“元信息已失效”，确定删除？',
    affectedCards: '受影响的卡片', zone: '区域', order: '顺序', offsets: '偏移',
    dataDir: '数据目录', refreshInterval: '最小刷新间隔（秒）', timeout: '超时（毫秒）',
    allowHttp: '允许 HTTP', exportConfig: '导出', importConfig: '导入', configJson: '配置 JSON',
    noMetrics: '还没有元信息', zoneTopLeft: '左上角', zoneTopRight: '右上角', zoneBottomLeft: '左下角',
    zoneBottomRight: '右下角', zoneDock: '输入框下方', unknownDisplay: '未知展示形式，已按文本显示',
    metricCount: '项元信息', pickMetrics: '选择 1–4 项元信息', rows: '逐行', inline: '并排',
    mainTab: '元信息', cardsTab: '卡片', settingsTab: '设置', add: '新建', modeCreate: '新建',
    modeEdit: '编辑', metaCreateTitle: '新建元信息', metaEditTitle: '编辑元信息', deleteMetricTitle: '删除元信息',
    cardCreateTitle: '新建卡片',
    discardTitle: '放弃未保存的修改？', discardContent: '关闭后本次编辑的内容不会保存。', discardOk: '放弃', keepEditing: '继续编辑',
    saveFailed: '保存失败', testFailed: '试取失败', reload: '重试', preview: '预览',
    panelTitle: '信息卡片', panelSubtitle: '展示一切可查询的信息：余额、时间、公网 IP、token 用量与自定义接口。',
    anchor: '锚定', anchorFloating: '悬浮', anchorSlot: '固定到区域', fallback: '区域不可用时',
    fallbackHide: '隐藏', fallbackFloat: '改为悬浮', fallbackBottom: '移到底栏', editCard: '编辑卡片',
    slotZones: '可固定区域', available: '可用', slotSessionOnly: '需要打开会话',
    slotBottom: '底栏', slotInputDock: '输入框上方', slotComposerDock: '输入框下方', slotSidebarFooter: '侧栏底部',
    freePosition: '自由位置', pinHere: '固定到', dropFree: '自由放置',
    dragHint: '拖到高亮区域固定，松手自由放置',
    width: '宽度', widthAuto: '自动', widthPx: '像素', widthPercent: '百分比',
    height: '高度', heightAuto: '自动', heightPx: '像素',
    autoPreset: '自动', autoFillWidth: '填满宽', autoContentWidth: '内容宽', autoContentHeight: '内容高',
    presetSidebarRail: '侧栏底部 · 窄栏',
    alignment: '对齐', alignLeft: '居左', alignCenter: '居中', alignRight: '居右',
    alignTop: '居上', alignMiddle: '垂直居中', alignBottom: '居下',
    background: '背景色', textColor: '文字色', followTheme: '跟随主题',
    cardCount: '张卡片', shownMetrics: '展示元信息', cardStyle: '卡片外观',
    positionHint: '卡片位置可在主界面直接拖动调整。', emptyCardHint: '选择 1–4 项元信息后保存。',
    layout: '排布', cardNoMetrics: '未选择元信息', deleteCardConfirm: '删除这张卡片？',
    summaryMetrics: '项元信息', summaryCards: '张卡片', summaryAttention: '项异常',
    cardSummaryItems: '项', tabsLabel: '页签', rowActions: '更多操作',
    statusOk: '正常', statusUnconfigured: '未配置', statusError: '取数失败', statusIdle: '未取数',
    statusLoading: '取数中', statusLink: '链接', saved: '已保存', dirtyHint: '有未保存的修改',
    noAttention: '没有需要处理的元信息', showAll: '显示全部',
    sectionRefresh: '刷新策略', sectionConfig: '配置',
  },
  en: {
    drag: 'Drag', moveUp: 'Move up', moveDown: 'Move down', edit: 'Edit on plugin page', remove: 'Remove',
    refresh: 'Refresh', refreshAll: 'Refresh all', details: 'Details', close: 'Close', settings: 'Settings',
    loading: 'Loading', unconfigured: 'Not configured', unavailable: 'Unavailable', invalidMetric: 'Metadata is missing',
    usage: 'Usage page', updated: 'Updated', justNow: 'just now', minutesAgo: 'm ago', hoursAgo: 'h ago',
    daysAgo: 'd ago', stale: 'Data is stale', readOnly: 'Read-only', noCards: 'No cards yet',
    metrics: 'Metadata', cards: 'Cards', general: 'Settings', newMetric: 'New metadata item', newCard: 'New card',
    save: 'Save', cancel: 'Cancel', label: 'Label', preset: 'Platform', interfaceName: 'Interface',
    includeBonus: 'Include bonus credit', linkUrl: 'Usage page URL', url: 'Endpoint URL', method: 'Method',
    authType: 'Authentication', authRef: 'Credential reference', headerName: 'Header / parameter name',
    valuePath: 'Value path', limitPath: 'Limit path', resetsPath: 'Reset-time path', currencyPath: 'Currency path',
    derive: 'Derivation', dataKind: 'Data semantics', displayType: 'Display form', decimals: 'Decimals',
    barHeight: 'Bar height', thresholds: 'Thresholds (comma separated)', showRemaining: 'Show remaining',
    showReset: 'Show countdown', onLabel: 'On label', offLabel: 'Off label', test: 'Test',
    testResult: 'Test result', shape: 'Field shape', credentials: 'Credential', configured: 'Configured',
    notConfigured: 'Not configured', saveKey: 'Save key', deleteConfirm: 'Removing it makes referencing cards show “Metadata is missing”. Continue?',
    affectedCards: 'Affected cards', zone: 'Zone', order: 'Order', offsets: 'Offsets',
    dataDir: 'Data directory', refreshInterval: 'Minimum refresh interval (s)', timeout: 'Timeout (ms)',
    allowHttp: 'Allow HTTP', exportConfig: 'Export', importConfig: 'Import', configJson: 'Configuration JSON',
    noMetrics: 'No metadata yet', zoneTopLeft: 'Top left', zoneTopRight: 'Top right', zoneBottomLeft: 'Bottom left',
    zoneBottomRight: 'Bottom right', zoneDock: 'Below composer', unknownDisplay: 'Unknown display form, shown as text',
    metricCount: 'metadata items', pickMetrics: 'Pick 1-4 metadata items', rows: 'Rows', inline: 'Inline',
    mainTab: 'Metadata', cardsTab: 'Cards', settingsTab: 'Settings', add: 'New', modeCreate: 'New',
    modeEdit: 'Edit', metaCreateTitle: 'New metadata item', metaEditTitle: 'Edit metadata item', deleteMetricTitle: 'Delete metadata item',
    cardCreateTitle: 'New card',
    discardTitle: 'Discard unsaved changes?', discardContent: 'Your edits will not be saved.', discardOk: 'Discard', keepEditing: 'Keep editing',
    saveFailed: 'Save failed', testFailed: 'Test failed', reload: 'Retry', preview: 'Preview',
    panelTitle: 'Info card', panelSubtitle: 'Show anything you can query: balances, time, public IP, token usage and custom endpoints.',
    anchor: 'Anchor', anchorFloating: 'Floating', anchorSlot: 'Pin to region', fallback: 'When the region is unavailable',
    fallbackHide: 'Hide', fallbackFloat: 'Float instead', fallbackBottom: 'Move to bottom bar', editCard: 'Edit card',
    slotZones: 'Pinnable regions', available: 'Available', slotSessionOnly: 'Needs an open session',
    slotBottom: 'Bottom bar', slotInputDock: 'Above composer', slotComposerDock: 'Below composer', slotSidebarFooter: 'Sidebar foot',
    freePosition: 'Free position', pinHere: 'Pin to', dropFree: 'Drop freely',
    dragHint: 'Drop on a highlighted region to pin, or anywhere to float',
    width: 'Width', widthAuto: 'Auto', widthPx: 'Pixels', widthPercent: 'Percent',
    height: 'Height', heightAuto: 'Auto', heightPx: 'Pixels',
    autoPreset: 'Auto', autoFillWidth: 'Fill width', autoContentWidth: 'Content width', autoContentHeight: 'Content height',
    presetSidebarRail: 'Sidebar foot · rail',
    alignment: 'Alignment', alignLeft: 'Left', alignCenter: 'Center', alignRight: 'Right',
    alignTop: 'Top', alignMiddle: 'Middle', alignBottom: 'Bottom',
    background: 'Background', textColor: 'Text color', followTheme: 'Follow theme',
    cardCount: 'cards', shownMetrics: 'Shown metadata', cardStyle: 'Card appearance',
    positionHint: 'Drag a card on the main view to change its position.', emptyCardHint: 'Pick 1-4 metadata items, then save.',
    layout: 'Layout', cardNoMetrics: 'No metadata selected', deleteCardConfirm: 'Delete this card?',
    summaryMetrics: 'metadata items', summaryCards: 'cards', summaryAttention: 'need attention',
    cardSummaryItems: 'items', tabsLabel: 'Tabs', rowActions: 'More actions',
    statusOk: 'OK', statusUnconfigured: 'Not configured', statusError: 'Fetch failed', statusIdle: 'Not fetched',
    statusLoading: 'Fetching', statusLink: 'Link', saved: 'Saved', dirtyHint: 'Unsaved changes',
    noAttention: 'Nothing needs attention', showAll: 'Show all',
    sectionRefresh: 'Refresh policy', sectionConfig: 'Configuration',
  },
}

export function makeT(active) {
  const dict = String(active).toLowerCase().startsWith('zh') ? DICT.zh : DICT.en
  return key => dict[key] ?? DICT.en[key] ?? key
}

/** Dictionary key for a metadata status; unknown states fall back to "not fetched". */
export function statusKey(status: string | undefined): string {
  if (status === 'ok') return 'statusOk'
  if (status === 'unconfigured') return 'statusUnconfigured'
  if (status === 'error') return 'statusError'
  if (status === 'loading') return 'statusLoading'
  if (status === 'link') return 'statusLink'
  return 'statusIdle'
}

/** Localized label for a metadata status. */
export function statusLabel(t: (key: string) => string, status: string | undefined): string {
  return t(statusKey(status))
}

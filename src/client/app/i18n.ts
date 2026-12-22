/** UI dictionary and locale resolver. */

export const DICT = {
  zh: {
    drag: '拖动', edit: '编辑', remove: '删除', sortedTo: '已移至位置',
    refresh: '刷新', refreshAll: '全部刷新', details: '详情', close: '关闭', settings: '设置',
    loading: '加载中', unconfigured: '未配置', unavailable: '不可用', invalidMetric: '元信息已失效',
 updated: '更新于', justNow: '刚刚', minutesAgo: '分钟前', hoursAgo: '小时前',
    daysAgo: '天前', stale: '数据已过期', readOnly: '只读', noCards: '还没有卡片',
    metrics: '元信息', cards: '卡片', general: '设置', newMetric: '新建元信息', newCard: '新建卡片',
    save: '保存', cancel: '取消', label: '名称', cardTitle: '标题', cellLabel: '显示名', cellLabelFallback: '留空使用：', cellLabelEmptyPlaceholder: '显示名（可选）',
    platformTemplate: '平台模板', selectTemplate: '选择模板', blankPlatform: '空白平台', helpPlatformTemplate: '选择模板会预填参数，并在创建平台时自动创建关联的元信息。', templateLocked: '模板参数的键名与类型已锁定，显示名和值可修改。', templateWillCreate: '将自动创建元信息：',
    preset: '平台',

 authRef: '凭证引用',

    displayType: '展示形式', gaugeSize: '仪表盘尺寸',

 test: '试取',
    testResult: '试取结果', credentials: '凭证', configured: '已配置',
    notConfigured: '未配置', saveKey: '保存密钥', deleteConfirm: '删除后引用它的卡片会显示“元信息已失效”，确定删除？',
    affectedCards: '受影响的卡片', zone: '区域', order: '顺序', offsets: '偏移',
    dataDir: '数据目录', refreshInterval: '刷新间隔（秒）', timeout: '超时（毫秒）',
    allowHttp: '允许 HTTP', exportConfig: '导出', importConfig: '导入', configJson: '配置 JSON',
    noMetrics: '还没有元信息', zoneTopLeft: '左上角', zoneTopRight: '右上角', zoneBottomLeft: '左下角',
    zoneBottomRight: '右下角', zoneDock: '输入框下方',
    metricCount: '项元信息', pickMetrics: '选择 1–4 项元信息', rows: '逐行', inline: '并排',
    credentialUnavailable: '宿主凭证服务不可用', clearKey: '清除密钥',
    mainTab: '元信息', cardsTab: '卡片', settingsTab: '设置', add: '新建', modeCreate: '新建',
    modeEdit: '编辑', metaCreateTitle: '新建元信息', metaEditTitle: '编辑元信息', deleteMetricTitle: '删除元信息',
    cardCreateTitle: '新建卡片',
    discardTitle: '放弃未保存的修改？', discardContent: '关闭后本次编辑的内容不会保存。', discardOk: '放弃', keepEditing: '继续编辑',
    saveFailed: '保存失败', testFailed: '试取失败', reload: '重试', preview: '预览',
    panelTitle: '信息卡片', panelSubtitle: '展示一切可查询的信息：余额、时间、公网 IP、token 用量与自建 HTTP 平台。',
    anchor: '锚定', anchorFloating: '悬浮', anchorSlot: '固定到区域', fallback: '区域不可用时',
    fallbackHide: '隐藏', fallbackFloat: '改为悬浮', fallbackBottom: '移到底栏', editCard: '编辑卡片',
    slotZones: '可固定区域', available: '可用', slotSessionOnly: '需要打开会话',
    slotBottom: '底栏', slotInputDock: '输入框上方', slotComposerDock: '输入框下方', slotSidebarFooter: '侧栏底部',
    freePosition: '自由位置', windowEdge: '窗口边框', pinHere: '固定到', dropFree: '自由放置',
    dragHint: '拖到高亮区域固定，松手自由放置',
    width: '宽度', widthAuto: '自动', widthPx: '像素', widthPercent: '百分比',
    height: '高度', heightAuto: '自动', heightPx: '像素',
    autoPreset: '自动', autoFillWidth: '填满宽', autoContentWidth: '内容宽', autoContentHeight: '内容高',
    presetSidebarRail: '侧栏底部 · 窄栏',
    alignment: '对齐', alignLeft: '居左', alignCenter: '居中', alignRight: '居右',
    alignTop: '居上', alignMiddle: '垂直居中', alignBottom: '居下',
    background: '背景色', textColor: '文字色', followTheme: '跟随主题', hideBackground: '隐藏背景', compactMode: '紧凑模式',
    cardCount: '张卡片', shownMetrics: '展示元信息', cardStyle: '卡片外观',
    emptyCardHint: '选择元信息后保存。',
    layout: '排布', cardNoMetrics: '未选择元信息', deleteCardConfirm: '删除这张卡片？',
    contentLayout: '内容布局', contentLayoutInline: '左右', contentLayoutStacked: '上下',
    refreshCard: '刷新卡片',
    summaryMetrics: '项元信息', summaryCards: '张卡片', summaryAttention: '项异常',
    builtinGroup: '内置', mineGroup: '我的', lockedHint: '颜色与仪表盘尺寸可编辑',
    builtinColorOnlyHint: '内置元信息只能编辑颜色函数，其余内容由插件固定。',
    builtinGaugeHint: '内置元信息只能编辑颜色函数与仪表盘尺寸，其余内容由插件固定。',
    noMetadataMatch: '没有匹配的元信息',
    referencePlaceholder: '输入固定值，或从下拉选择元信息',
    referenceHint: '输入任意文本作为固定值；从下拉选择一条元信息即保存为引用。',
    referenceCurrent: '当前值',
    referenceMissing: '引用已失效', referenceUnavailable: '引用的元信息不可用',
    summaryRefs: '引用', affectedRefs: '被引用的元信息',


    displayText: '文本', displayBar: '进度条', displayBadge: '徽章', displayGauge: '仪表盘', displaySwitch: '开关',
    builtinPlatformHint: '内置平台只读；预置平台随插件预先创建，可编辑、可删除；新建平台后，到元信息页新建元信息并定义它的取值函数。',
    tabsLabel: '页签', rowActions: '更多操作',
    statusOk: '正常', statusUnconfigured: '未配置', statusError: '取数失败', statusIdle: '未取数',
    statusLoading: '取数中', saved: '已保存', dirtyHint: '有未保存的修改',
    noAttention: '没有需要处理的元信息', showAll: '显示全部',
    sectionRefresh: '刷新策略', sectionConfig: '配置', sectionBasic: '基本信息', sectionContent: '内容',
    sectionAppearance: '外观', sectionSize: '尺寸', sectionSource: '数据来源', sectionValue: '取值',
    sectionDisplay: '展示', sectionRefreshMeta: '刷新',
    helpPlatformName: '显示在平台列表里的名字，可随时修改。',
    helpPlatformId: '技术标识，创建后不可改；元信息通过它引用平台，只能用小写字母、数字和连字符。',







    helpMetaName: '这条元信息在卡片上显示的标签。',
    helpMetaPlatform: '选择从哪个平台取数。',

















    helpMetaRefresh: '多久重新取一次数（5 秒到 24 小时）；同一刷新波次内的相同请求只取一次。',

    helpDisplayType: '文本、徽章、进度条、仪表盘或开关。',
    helpGaugeSize: '仅在展示形式为仪表盘时显示，可选 mini、small、default、large，默认 small。',












    helpCardTitle: '显示在卡片顶部；留空则不显示，也不占位。',
    helpCardBackground: '卡片背景色；留空跟随宿主主题。',
    helpHideBackground: '开启后隐藏卡片背景、边框与毛玻璃；颜色值会保留，关闭后恢复。',
    helpCompactMode: '开启后隐藏槽位条的滚动条，并将卡片和内容区的内边距设为 0；仍可滚动。',
    helpCardTextColor: '卡片文字色；留空跟随宿主主题。',
    helpCardWidth: '自动按位置预设；像素/百分比为固定宽度，不会被槽位收缩。',
    helpCardHeight: '自动按内容高度；固定像素会让卡片从顶部裁剪超出内容。',
    helpCardAuto: '自动轴按卡片当前位置的预设尺寸解析。',
    addRow: '添加行', addCell: '添加格子', removeRow: '删除行', removeCell: '删除格子',
    moveRowUp: '上移行', moveRowDown: '下移行', rowLabel: '行', chooseMetadata: '选择元信息',
    cardRows: '行与格', incompleteCells: '还有格子未选择元信息', back: '返回',
    platformsTab: '平台', newPlatform: '新建平台', editPlatform: '编辑平台', platformDetail: '平台详情',
    deletePlatformTitle: '删除平台', deletePlatformConfirm: '删除后引用它的元信息会显示「平台已失效」，确定删除？',
    platformParams: '平台参数', addParam: '添加参数', paramKey: '参数名', paramLabel: '显示名', paramValue: '参数值',
 platformId: '标识', choosePlatform: '选择平台', platformMissing: '平台已失效',
    builtin: '内置', builtinReadonly: '内置平台只读', presetPlatform: '预置',




    statusSignedIn: '已登录', statusSignedOut: '未登录', statusNoCredentials: '无需凭证',
    statusUnverified: '未验证', statusReady: '就绪', statusUnknown: '未知', statusMissingCredentials: '凭据未配置',
    reasonSignedOut: '登录后读取', reasonNoCredentials: '凭据未配置', reasonNoPlan: '无可用套餐',
    reasonNoWindow: '套餐中没有该窗口', reasonMissingKey: '需要 Key 标识',
    reasonUnknownReadout: '读取项已失效', reasonMissingInput: '引用的值不存在', reasonReferenceCycle: '引用形成循环',
    reasonMissingParam: '参数未配置', reasonMissingEnv: '环境变量未设置', reasonMissingCredentials: '凭证未配置', reasonMissingArgument: '函数参数缺失', reasonUnknownReference: '引用的内容已失效',
    errorArkCredentials: '请检查 AK/SK 与方舟只读权限', errorArkRateLimited: '方舟限流，请稍后重试',
 noPlatforms: '还没有平台',
    paramType: '类型', typeText: '文本', typeBoolean: '布尔', typeSelect: '选项', typeSecret: '密钥', typeEnv: '环境变量', typeScript: '函数',
    scriptLabel: '取值函数', colorScriptLabel: '颜色函数（可选）', previewHint: '点击“试取”查看当前展示形式的结果。',
    formatScript: '格式化', formatting: '格式化中…', formatFailed: '格式化失败',
    helpScriptLabel: 'JavaScript 函数源码，接收 ctx，返回当前展示形式需要的值；默认函数 async function (ctx, node) { ... } 使用完整 Node 运行时，移除 node 参数则改用沙箱。',
    helpColorScriptLabel: '可选函数：默认 async function (value, ctx, node) { ... } 使用完整 Node 运行时，移除 node 参数则改用沙箱；返回主题色名（default、primary、secondary、danger、warn、success）或 #hex，失败时回退默认色。',
    helpParamScript: 'JavaScript 函数源码，参数为 ctx；可读取其它平台参数、环境变量或调用内置函数。',
    useNodeValueExample: '填入 Node 取值示例',
    useNodeColorExample: '填入 Node 颜色示例',
    nodeImportTitle: '导入包含 Node 函数',
    nodeImportWarning: '配置中的函数将以 Node 模式运行，可读写本机文件、启动进程并直接访问网络，等同插件宿主权限。确定继续导入？',
    nodeImportOk: '导入并允许 Node',



    deleteParamTitle: '删除参数', deleteParamConfirm: '删除后引用它的元信息会显示未配置，确定删除？',
    paramOptions: '选项（逗号分隔）', paramEnvName: '环境变量名', paramRef: '凭证引用',






    helpParamType: '文本/布尔/选项直接给值；密钥只存引用；环境变量读进程环境；函数参数用 JavaScript 函数源码（async function (ctx) { ... }）。',

 duplicateParamKey: '参数名重复',
  },
  en: {
    drag: 'Drag', edit: 'Edit', remove: 'Remove', sortedTo: 'Moved to position',
    refresh: 'Refresh', refreshAll: 'Refresh all', details: 'Details', close: 'Close', settings: 'Settings',
    loading: 'Loading', unconfigured: 'Not configured', unavailable: 'Unavailable', invalidMetric: 'Metadata is missing',
 updated: 'Updated', justNow: 'just now', minutesAgo: 'm ago', hoursAgo: 'h ago',
    daysAgo: 'd ago', stale: 'Data is stale', readOnly: 'Read-only', noCards: 'No cards yet',
    metrics: 'Metadata', cards: 'Cards', general: 'Settings', newMetric: 'New metadata item', newCard: 'New card',
    save: 'Save', cancel: 'Cancel', label: 'Label', cardTitle: 'Title', cellLabel: 'Display label', cellLabelFallback: 'Leave blank to use: ', cellLabelEmptyPlaceholder: 'Display label (optional)',
    platformTemplate: 'Platform template', selectTemplate: 'Choose template', blankPlatform: 'Blank platform', helpPlatformTemplate: 'Choosing a template fills in the parameters and creates its related metadata with the platform.', templateLocked: 'Template parameter keys and types are locked; display labels and values remain editable.', templateWillCreate: 'Metadata items created with the platform: ',
    preset: 'Platform',

 authRef: 'Credential reference',

    displayType: 'Display form', gaugeSize: 'Gauge size',

 test: 'Test',
    testResult: 'Test result', credentials: 'Credential', configured: 'Configured',
    notConfigured: 'Not configured', saveKey: 'Save key', deleteConfirm: 'Removing it makes referencing cards show “Metadata is missing”. Continue?',
    affectedCards: 'Affected cards', zone: 'Zone', order: 'Order', offsets: 'Offsets',
    dataDir: 'Data directory', refreshInterval: 'Refresh interval (s)', timeout: 'Timeout (ms)',
    allowHttp: 'Allow HTTP', exportConfig: 'Export', importConfig: 'Import', configJson: 'Configuration JSON',
    noMetrics: 'No metadata yet', zoneTopLeft: 'Top left', zoneTopRight: 'Top right', zoneBottomLeft: 'Bottom left',
    zoneBottomRight: 'Bottom right', zoneDock: 'Below composer',
    metricCount: 'metadata items', pickMetrics: 'Pick 1-4 metadata items', rows: 'Rows', inline: 'Inline',
    credentialUnavailable: 'Host credential service is unavailable', clearKey: 'Clear key',
    mainTab: 'Metadata', cardsTab: 'Cards', settingsTab: 'Settings', add: 'New', modeCreate: 'New',
    modeEdit: 'Edit', metaCreateTitle: 'New metadata item', metaEditTitle: 'Edit metadata item', deleteMetricTitle: 'Delete metadata item',
    cardCreateTitle: 'New card',
    discardTitle: 'Discard unsaved changes?', discardContent: 'Your edits will not be saved.', discardOk: 'Discard', keepEditing: 'Keep editing',
    saveFailed: 'Save failed', testFailed: 'Test failed', reload: 'Retry', preview: 'Preview',
    panelTitle: 'Info card', panelSubtitle: 'Show anything you can query: balances, time, public IP, token usage and your own HTTP platforms.',
    anchor: 'Anchor', anchorFloating: 'Floating', anchorSlot: 'Pin to region', fallback: 'When the region is unavailable',
    fallbackHide: 'Hide', fallbackFloat: 'Float instead', fallbackBottom: 'Move to bottom bar', editCard: 'Edit card',
    slotZones: 'Pinnable regions', available: 'Available', slotSessionOnly: 'Needs an open session',
    slotBottom: 'Bottom bar', slotInputDock: 'Above composer', slotComposerDock: 'Below composer', slotSidebarFooter: 'Sidebar foot',
    freePosition: 'Free position', windowEdge: 'Window edge', pinHere: 'Pin to', dropFree: 'Drop freely',
    dragHint: 'Drop on a highlighted region to pin, or anywhere to float',
    width: 'Width', widthAuto: 'Auto', widthPx: 'Pixels', widthPercent: 'Percent',
    height: 'Height', heightAuto: 'Auto', heightPx: 'Pixels',
    autoPreset: 'Auto', autoFillWidth: 'Fill width', autoContentWidth: 'Content width', autoContentHeight: 'Content height',
    presetSidebarRail: 'Sidebar foot · rail',
    alignment: 'Alignment', alignLeft: 'Left', alignCenter: 'Center', alignRight: 'Right',
    alignTop: 'Top', alignMiddle: 'Middle', alignBottom: 'Bottom',
    background: 'Background', textColor: 'Text color', followTheme: 'Follow theme', hideBackground: 'Hide background', compactMode: 'Compact mode',
    cardCount: 'cards', shownMetrics: 'Shown metadata', cardStyle: 'Card appearance',
    emptyCardHint: 'Pick metadata items, then save.',
    layout: 'Layout', cardNoMetrics: 'No metadata selected', deleteCardConfirm: 'Delete this card?',
    contentLayout: 'Content layout', contentLayoutInline: 'Side by side', contentLayoutStacked: 'Stacked',
    refreshCard: 'Refresh card',
    summaryMetrics: 'metadata items', summaryCards: 'cards', summaryAttention: 'need attention',
    builtinGroup: 'Built-in', mineGroup: 'Mine', lockedHint: 'Color and gauge size editable',
    builtinColorOnlyHint: 'Built-in metadata only allows editing the color function; the rest is fixed by the plugin.',
    builtinGaugeHint: 'Built-in metadata only allows editing the color function and gauge size; the rest is fixed by the plugin.',
    noMetadataMatch: 'No matching metadata',
    referencePlaceholder: 'Type a fixed value, or pick metadata',
    referenceHint: 'Type any text to use a fixed value; pick a metadata item to store a reference.',
    referenceCurrent: 'Current value',
    referenceMissing: 'Reference is missing', referenceUnavailable: 'Referenced metadata is unavailable',
    summaryRefs: 'refs', affectedRefs: 'Referenced by',


    displayText: 'Text', displayBar: 'Bar', displayBadge: 'Badge', displayGauge: 'Gauge', displaySwitch: 'Switch',
    builtinPlatformHint: 'Built-in platforms are read-only. Preset platforms come with the plugin and stay editable and deletable. After creating a platform, add a metadata item on the Metadata tab and define its value function.',
    tabsLabel: 'Tabs', rowActions: 'More actions',
    statusOk: 'OK', statusUnconfigured: 'Not configured', statusError: 'Fetch failed', statusIdle: 'Not fetched',
    statusLoading: 'Fetching', saved: 'Saved', dirtyHint: 'Unsaved changes',
    noAttention: 'Nothing needs attention', showAll: 'Show all',
    sectionRefresh: 'Refresh policy', sectionConfig: 'Configuration', sectionBasic: 'Basics', sectionContent: 'Content',
    sectionAppearance: 'Appearance', sectionSize: 'Size', sectionSource: 'Data source', sectionValue: 'Value',
    sectionDisplay: 'Display', sectionRefreshMeta: 'Refresh',
    helpPlatformName: 'The name shown in the platform list; you can rename it later.',
    helpPlatformId: 'Technical id used by metadata items; fixed after creation, lowercase letters, digits and hyphens.',







    helpMetaName: 'The label this metadata item shows on a card.',
    helpMetaPlatform: 'Choose which platform this item reads from.',

















    helpMetaRefresh: 'How often to refresh (5 seconds to 24 hours); identical requests in the same refresh wave are fetched once.',

    helpDisplayType: 'Text, badge, bar, gauge or switch.',
    helpGaugeSize: 'Shown only for the gauge display: mini, small, default or large; the default is small.',












    helpCardTitle: 'Shown at the top of the card; leave blank to hide it without taking up space.',
    helpCardBackground: 'Card background; empty follows the host theme.',
    helpHideBackground: 'Hides the card background, border and blur; the colours are kept and return when this is turned off.',
    helpCompactMode: 'Hides the slot strip scrollbar and removes the padding from the card and its content area; scrolling still works.',
    helpCardTextColor: 'Card text colour; empty follows the host theme.',
    helpCardWidth: 'Auto follows the placement preset; px/% are fixed and never shrunk by a slot.',
    helpCardHeight: 'Auto follows the content height; a fixed px height clips content from the top.',
    helpCardAuto: 'The auto axis resolves against the card placement preset.',
    addRow: 'Add row', addCell: 'Add cell', removeRow: 'Remove row', removeCell: 'Remove cell',
    moveRowUp: 'Move row up', moveRowDown: 'Move row down', rowLabel: 'Row', chooseMetadata: 'Pick metadata',
    cardRows: 'Rows and cells', incompleteCells: 'Some cells have no metadata', back: 'Back',
    platformsTab: 'Platforms', newPlatform: 'New platform', editPlatform: 'Edit platform', platformDetail: 'Platform details',
    deletePlatformTitle: 'Delete platform', deletePlatformConfirm: 'Metadata items using it will show "Platform is missing". Continue?',
    platformParams: 'Platform parameters', addParam: 'Add parameter', paramKey: 'Key', paramLabel: 'Label', paramValue: 'Value',
 platformId: 'ID', choosePlatform: 'Pick platform', platformMissing: 'Platform is missing',
    builtin: 'Built-in', builtinReadonly: 'Built-in platforms are read-only', presetPlatform: 'Preset',




    statusSignedIn: 'Signed in', statusSignedOut: 'Signed out', statusNoCredentials: 'No credentials',
    statusUnverified: 'Unverified', statusReady: 'Ready', statusUnknown: 'Unknown', statusMissingCredentials: 'Credentials not configured',
    reasonSignedOut: 'Sign in to read', reasonNoCredentials: 'Credentials not configured', reasonNoPlan: 'No plan',
    reasonNoWindow: 'Window not in the plan', reasonMissingKey: 'Key ID required',
    reasonUnknownReadout: 'Readout is missing', reasonMissingInput: 'Referenced value is missing', reasonReferenceCycle: 'Reference cycle',
    reasonMissingParam: 'Parameter not configured', reasonMissingEnv: 'Environment variable not set', reasonMissingCredentials: 'Credentials not configured', reasonMissingArgument: 'Function argument missing', reasonUnknownReference: 'Referenced item is missing',
    errorArkCredentials: 'Check the AK/SK and Ark read permission', errorArkRateLimited: 'Ark rate limit; try again later',
 noPlatforms: 'No platforms yet',
    paramType: 'Type', typeText: 'Text', typeBoolean: 'Boolean', typeSelect: 'Select', typeSecret: 'Secret', typeEnv: 'Environment', typeScript: 'Function',
    scriptLabel: 'Value function', colorScriptLabel: 'Color function (optional)', previewHint: 'Click Test to preview the current display form.',
    formatScript: 'Format', formatting: 'Formatting…', formatFailed: 'Format failed',
    helpScriptLabel: 'JavaScript function source receiving ctx and returning the value required by the display form. The default async function (ctx, node) { ... } uses the full Node runtime; removing the node parameter uses the sandbox.',
    helpColorScriptLabel: 'Optional function: the default async function (value, ctx, node) { ... } uses the full Node runtime; removing the node parameter uses the sandbox. Return a theme color name (default, primary, secondary, danger, warn, success) or #hex; failures fall back to the default color.',
    helpParamScript: 'JavaScript function source receiving ctx; it can read other platform parameters, environment variables or call built-in functions.',
    useNodeValueExample: 'Use Node value example',
    useNodeColorExample: 'Use Node color example',
    nodeImportTitle: 'Import contains Node functions',
    nodeImportWarning: 'Functions in this configuration will run in Node mode with local file, process and network access and the same permissions as the plugin host. Continue importing?',
    nodeImportOk: 'Import with Node access',



    deleteParamTitle: 'Delete parameter', deleteParamConfirm: 'Metadata items using it will show Not configured. Continue?',
    paramOptions: 'Options (comma separated)', paramEnvName: 'Environment variable', paramRef: 'Credential reference',






    helpParamType: 'Text, boolean and select hold values; secret stores only a reference; env reads the process environment; script parameters hold JavaScript function source (async function (ctx) { ... }).',

 duplicateParamKey: 'Duplicate parameter key',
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
  return 'statusIdle'
}

/** Localized label for a metadata status. */
export function statusLabel(t: (key: string) => string, status: string | undefined): string {
  return t(statusKey(status))
}

const PLATFORM_STATUS_KEYS = {
  'signed-in': 'statusSignedIn',
  'signed-out': 'statusSignedOut',
  'no-credentials': 'statusNoCredentials',
  'missing-credentials': 'statusMissingCredentials',
  unverified: 'statusUnverified',
  ready: 'statusReady',
}

/** Localized label for a platform status; unknown states fall back to "unknown". */
export function platformStatusLabel(t: (key: string) => string, status: string | undefined): string {
  return t(PLATFORM_STATUS_KEYS[status] ?? 'statusUnknown')
}

const REASON_KEYS = {
  'signed-out': 'reasonSignedOut',
  'no-credentials': 'reasonNoCredentials',
  'no-plan': 'reasonNoPlan',
  'no-window': 'reasonNoWindow',
  'missing-key': 'reasonMissingKey',
  'unknown-readout': 'reasonUnknownReadout',
  'missing-input': 'reasonMissingInput',
  'reference-cycle': 'reasonReferenceCycle',
  'param-cycle': 'reasonReferenceCycle',
  'missing-param': 'reasonMissingParam',
  'missing-env': 'reasonMissingEnv',
  'missing-credential': 'reasonMissingCredentials',
  'missing-credentials': 'reasonMissingCredentials',
  'unknown-param': 'reasonUnknownReference',
  'unknown-platform': 'reasonUnknownReference',
  'unknown-arg': 'reasonMissingArgument',
  'missing-arg': 'reasonMissingArgument',
  'account-service-missing': 'reasonMissingCredentials',
}

/** Localized reason for a `unconfigured` metric; unknown reasons stay generic. */
export function reasonLabel(t: (key: string) => string, reason: string | undefined): string {
  if (typeof reason !== 'string' || reason === '') return t('unconfigured')
  return t(REASON_KEYS[reason] ?? 'unconfigured')
}

const ERROR_KEYS = {
  'ark-invalid-access-key': 'errorArkCredentials',
  'ark-signature': 'errorArkCredentials',
  'ark-access-denied': 'errorArkCredentials',
  'ark-rate-limited': 'errorArkRateLimited',
}

/** Localized hint for a failed metric; only codes with an actionable hint change the label. */
export function errorLabel(t: (key: string) => string, code: string | undefined): string {
  if (typeof code !== 'string' || code === '') return t('unavailable')
  return t(ERROR_KEYS[code] ?? 'unavailable')
}

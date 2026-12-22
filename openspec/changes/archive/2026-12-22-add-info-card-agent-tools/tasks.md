# Tasks

## 1. 共享管理操作层

- [x] 1.1 新增 Host 管理操作层（如 `src/host/management.ts`），接收现有的 `store`、`layout`、`scheduler`、`presets`、`buildEnv` 依赖，提供目录摘要、对象详情、依赖/影响查询、元信息试取。让 `createHandlers` 的 `definitions`、`test` 等读/试取端点委托给它，保持原响应字段和 `{ ok, value }` 包装；验证：现有 `tests/handlers.test.mjs` 通过，并新增对照测试确认同一 payload 的响应不变。
- [x] 1.2 把用户平台的创建、更新、删除以及元信息的创建、更新、删除迁入管理操作层，复用 `validatePlatform`、`validateDef`、`validateScripts`、`forgetObservedDependencies` 和 store 方法，保留预置平台 `preset` 标记、内置只读与内置颜色/仪表盘覆盖规则；验证：在 `tests/management.test.mjs` 覆盖预置平台更新、内置拒绝、依赖失效，及既有 `handlers.test.mjs`。
- [x] 1.3 在管理操作层加入卡片的创建、更新、删除：校验整份布局、生成唯一卡片 ID、应用默认尺寸与右上角悬浮位置、拒绝不存在的元信息引用、删除只移除目标卡片。布局写入用当前 revision 调用 `layout.save`；验证：新增测试覆盖默认值、未知元信息、只删目标卡片及原布局其他卡片不变，并跑 `tests/store.test.mjs`、`tests/validate.test.mjs`。
- [x] 1.4 抽出删除影响查询：复用 `collectScriptDependencies` 与布局卡片数据，为平台返回受影响的元信息/参数/卡片计数，为元信息返回引用它的卡片和格子数量；验证：新增 fixture 覆盖本平台、跨平台参数引用与多张卡片引用，确认面板的删除提示和后续工具结果可复用同一数字。
- [x] 1.5 在 Host 实例级加入写操作串行队列，把面板路由与操作层的平台/元信息/卡片写操作都包进去；读取、试取和等待审批不持锁。卡片写入在队列内重读布局并使用当前 revision，冲突时重读重试至多一次；验证：并发创建两张卡片的测试两张都保留、revision 增加两次，过期布局写入不覆盖已成功的面板修改，现有 handler 写测试仍通过。

## 2. Host 工具与权限闸门

- [x] 2.1 在 `src/host/agent/tools.ts` 用普通 `ToolDefinition` 对象实现 `info_card_catalog`：无参返回平台、元信息、卡片、模板摘要；`kind` + `id` 返回完整对象；`reference: true` 返回脚本与操作参考。只投影 secret 参数的类型/引用并去掉 `value`；在存在 `tools` 服务时通过 `ctx.tools.register` 注册，服务缺失时插件仍可加载；验证：新增 `tests/agent-tools.test.mjs` 检查目录/详情/引用/脱敏，并检查注册工具名单及无 tools 服务的加载路径。
- [x] 2.2 实现 `info_card_test_metadata`，将 `def` 交给管理操作层的试取路径并返回状态、展示值、颜色或带字段名的错误；确认试取不产生持久化写入；验证：新增测试覆盖成功、语法错误、执行失败，并比较试取前后 `metrics.json`、`layout.json` 与目录结果。
- [x] 2.3 实现 `info_card_platform`、`info_card_metadata`、`info_card_card` 的 `create`/`update`/`delete` 动作：创建/更新使用显式全量对象（内置元信息的更新只接受颜色函数/仪表盘尺寸覆盖），重复 ID 与不存在 ID 明确失败，返回值包含保存后的对象或删除结果；卡片工具可省略 ID。把操作层的字段错误转成模型可读的带 code/字段的 error message；验证：三类对象的创建、更新、删除、重复/缺失 ID 和无效引用测试全部通过。
- [x] 2.4 实现 Node 模式审批：在元信息试取/保存、以及内置元信息 Node 颜色覆盖保存前，用 `scriptRuntimeOf` 判断取值与颜色函数，先做结构/语法校验再通过 `ctx.approval.request` 请求本次批准，仅 `allowed-once` 才继续。拒绝、取消、`never` 策略或审批服务缺失都不执行脚本、不写入；QuickJS 不额外审批；验证：`tests/agent-approval.test.mjs` 覆盖允许、拒绝、取消、审批不可用、QuickJS 路径，并断言被拒绝测试没有运行脚本。
- [x] 2.5 实现删除审批：三种 delete 在调用 Store 前请求 `ctx.approval`，审批文案包含对象类型、标识、显示名与 1.4 的影响数量；批准后在串行队列内重新确认目标与影响再删除，状态已变化则返回冲突。删除不级联，结果返回受影响引用；验证：覆盖元信息被卡片引用、用户拒绝、审批不可用、目标在等待审批时消失、卡片删除成功，并确认只有元信息被删时卡片格子仍在。
- [x] 2.6 落实密钥边界：工具入口拒绝在 `secret` 参数中携带 `value` 或真实密钥，错误/结果不回显该值；创建新 secret 参数只接受/生成凭证引用（可复用 `secretRefForParam`），不新增凭证读写工具；验证：测试目录不返回密钥、带 `value` 的平台创建被拒且未落盘、只带 ref 可保存且凭据由测试 vault 配置后元信息可试取成功。

## 3. Agent 指引与面板实时性

- [x] 3.1 通过可选的 `skills` 服务注册运行时指引（如 `manage-info-cards`），包含「先读目录 → 建平台 → 试取 → 建元信息 → 建卡片」流程、删除需确认、Node 签名与权限、密钥引用和影响提示；把详细规则放进 catalog `reference`（复用 `scriptApiCatalog`，补充展示形式返回值、刷新范围、ID 规则和卡片默认值）。验证：存在 skills 服务时技能可被列出并读取，缺少该服务 / tools 服务时插件仍加载；测试断言参考包含上述关键约束。
- [x] 3.2 在管理操作层维护运行态 `catalogRevision`，平台/元信息增删改和内置覆盖变化时递增；让 `snapshot` 与 `definitions` 都返回它。客户端在 `loadSnapshot` 发现与已加载 definitions 的 revision 不同就调用一次 `loadDefinitions`，布局继续由现有 layout revision 触发 `loadLayout`。验证：客户端纯函数/状态测试覆盖 revision 变化会重读目录、不变化不重复请求；创建卡片或元信息后模拟下一次 snapshot 能看到新卡片或新目录项。
- [x] 3.3 更新 `README.md` 的 Agent 使用说明与 `docs/DETAIL.md`：工具清单和调用顺序、可复制的用户提示示例、删除/Node 审批、密钥只在界面填写、工具不可用时仍可从面板操作；验证：检查文档中出现的工具名与实现注册名一致，示例引用的字段符合当前 schema，并在本地阅读/拼写检查中无断链。

## 4. 集成验证与发布准备

- [x] 4.1 添加跨工具集成测试（临时数据目录 + 真实 store/handlers + mock `ctx.tools`/`ctx.approval`/`ctx.skills`）：目录 → 创建平台 → 试取失败后再试取成功 → 创建元信息 → 创建卡片 → 更新 → 经审批删除全部；同时断言工具与对应面板 handler 的最终 `metrics.json` / `layout.json` 状态一致、无凭证泄漏；验证：该测试与全量 `npm test` 通过。
- [x] 4.2 运行 `npm run typecheck`、`npm test`、`npm run build`、`npm run build:check`，确认 Host 工具代码被打进 `lib/index.js`、客户端改动打进 `lib/client.js`，且没有新增运行时依赖或数据文件格式变化；验证：四条命令成功，`git diff` 只包含本变更预期的源码、构建产物、测试和文档。
- [x] 4.3 在真实 DSH 会话中验证端到端体验：加载插件后确认五个工具出现，用一句话让 Agent 创建一张卡片，确认目录/元信息/卡片写入并在已打开面板的下一次刷新出现；触发一次删除确认与一次 Node 草稿试取确认，拒绝时状态不变，允许时成功；验证：记录工具调用、审批与最终卡片截图，结束后清理测试对象或恢复测试 profile。
  - 验证记录（2026-12-22）：重载插件后已在真实 DSH 会话确认五个工具与 manage-info-cards 技能出现，并用工具创建了平台、元信息和卡片；当前会话审批策略为 never，Node 草稿试取与删除均返回 approval-rejected 且状态不变。因为 CUA 访问桌面窗口的审批未通过，未取得最终卡片截图，也未在真实会话走通 allowed-once 路径（该路径由 automation 测试覆盖）。本次测试对象已用测试前备份恢复。
  - 2026-12-22 用户确认：以自动化测试覆盖收尾，不主动操控其电脑；因此不补真实面板截图与 allowed-once 实测。
- [x] 4.4 做回归检查：内置平台/元信息仍只读，预置平台来源标记保留，原有 `/info-card` 路由与导入导出格式兼容，`openspec validate "add-info-card-agent-tools" --type change --strict` 通过；验证：相关既有测试与命令输出。

## Workflow follow-up

- 实现完成并经用户确认后，再通过 `/openspec-archive-change` 归档本变更。

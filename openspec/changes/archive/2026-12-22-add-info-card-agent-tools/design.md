# Design

## Context

动机见 `proposal.md`；行为契约见 `specs/info-card-agent-management/spec.md`。当前约束：

- 平台、元信息、卡片的创建、更新、试取和删除逻辑都在 `src/host/channel/handlers.ts` 的 `createHandlers` 闭包里。它持有 `store`、`layout`、`scheduler`、`buildEnv`、`presets` 等依赖，HTTP 路由只接受 owner Peer。
- `MetricsStore` 把状态缓存在内存中；`LayoutStore` 保存带 `revision` 的整份布局，并通过 `save(expectedRevision, layout)` 做乐观并发检查。直接编辑数据文件不会可靠地进入运行态。参数依赖另有 `forgetObservedDependencies` 等失效逻辑。
- Host 端可以取得 DSH 的 `tools` 服务（`ctx.tools.register(ToolDefinition)`）；审批通过可选的 `ctx.approval.request({ agent, toolName, callId, reason, signal })` 请求，结果 `allowed-once` 才表示允许。`skills` 服务可注册运行时技能。
- 客户端每 5–60 秒调用一次 `refresh`，布局 `revision` 改变时会重新读取布局；目录（`definitions`）目前只在启动等少数时机读取。`handlers.ts` 的 `definitions` 响应已经包含平台目录、合并后的元信息、模板、`scriptApiCatalog` 和依赖索引。
- 仓库已有 `scriptRuntimeOf`、`validateDef`/`validateScripts`/`validatePlatform`、`validateLayout`、`scriptApiCatalog`、模板目录和依赖收集，不需要新造校验规则。

## Goals / Non-Goals

**Goals:**

- 一个 Host 操作层同时服务现有面板路由和新 Agent 工具，保持现有返回结构和写入语义。
- 覆盖平台、元信息、卡片的目录、试取、创建、更新、删除闭环。
- 让权限边界落在宿主侧：删除经过 DSH 审批，Node 脚本在试取/保存前经过审批，密钥值不经过工具。
- 让写入与面板并发时安全，并让 Agent 的修改在已打开的面板中可观察。

**Non-Goals:**

- 不引入第二套存储、独立 HTTP/MCP 服务或进程。
- 不改变 `metrics.json` / `layout.json` 的持久化结构、内置目录或现有导入导出逻辑。
- 不增加设置、凭证写入、模板应用、配置导入导出、批量级联删除的 Agent 工具。
- 不改变 QuickJS/Node 执行语义本身；只在保存与试取入口增加权限确认。

## Decisions

### D1 — 共享操作层，而不是在工具里重写 CRUD

新增 `src/host/management.ts`（名字可变）接收与 `createHandlers` 相同的 store/layout/scheduler/env 依赖，提供：

- 读：目录摘要、对象详情、依赖/引用影响；
- 试取：`probeMetadata`（已是 handler 中 `test` 的逻辑）；
- 写：平台保存/删除、元信息保存/删除、卡片创建/更新/删除；
- 元数据缓存失效与 `catalogRevision` 递增；
- 所有写操作经过同一个 Host 级串行队列（见 D6）。

`createHandlers` 变成该层的 HTTP 适配器：保留 `/info-card` 的端点名、payload 和 `{ ok, value }` / `{ ok: false, error }` 包装以兼容客户端，但把校验、写入和依赖清理委托给操作层。工具直接调用操作层并以自己的结果形状返回。这样“试取走真实刷新同一路径”、字段校验错误、`preset` 来源标记保留、内置元信息只允许颜色/尺寸覆盖等既有语义不会分叉。

### D2 — 五个 Host 工具，按对象聚合动作

在 `src/host/agent/tools.ts` 注册以下工具（都带 `info_card_` 前缀）：

| 工具 | 输入 | 行为 |
|---|---|---|
| `info_card_catalog` | `kind?`、`id?`、`reference?: boolean` | 无参数返回平台、元信息、卡片摘要和模板摘要；`kind` + `id` 返回完整对象；`reference: true` 返回脚本 API 与操作参考 |
| `info_card_test_metadata` | `def`（元信息定义草稿） | 走与刷新相同的校验/运行时/试取路径，只返回状态、展示值、颜色或错误，不保存 |
| `info_card_platform` | `action: 'create' \| 'update' \| 'delete'`、`platform?`、`id?` | 平台创建/全量更新/删除 |
| `info_card_metadata` | `action: 'create' \| 'update' \| 'delete'`、`def?`、`id?` | 元信息创建/全量更新/删除 |
| `info_card_card` | `action: 'create' \| 'update' \| 'delete'`、`card?`、`id?` | 卡片创建/全量更新/删除 |

更新是显式的全量替换，不做猜测式 upsert：Agent 先用 `info_card_catalog` 读当前对象，再带完整对象和 `action: 'update'` 提交。`create` 遇到已存在 ID、`update` 遇到不存在 ID 都直接失败，不隐式改变语义。唯一例外是内置元信息：沿用面板允许的部分覆盖，只接受 `id` 加颜色函数或仪表盘尺寸，其余字段拒绝。卡片创建可以省略 `id`，由 Host 生成唯一 ID；未给尺寸/位置时采用面板默认值（`auto` 尺寸、右上角悬浮）。卡片写入前额外检查每个 `cell.metric` 存在于当前目录，避免 Agent 造出破损引用；这条检查由管理操作层执行。

目录和详情不得返回任何解析后的凭证值。对 `secret` 参数只投影类型、`ref` 等元数据，并去掉可能残留的 `value` 字段；模板/参考同理。工具不提供凭证读写入口。

工具定义使用普通 `ToolDefinition` 对象（`name`、`description`、`parameters`、`output`、`execute`）并从 `ctx.tools.register` 注册，不新增对 `@deepseek-ai/dsh-tools` 的运行时依赖。预期域错误（校验失败、缺对象、重复 ID、审批拒绝）转成带 `code`、字段和可读原因的 error message 抛出；操作层不写入。`output` 用简单对象 schema 并渲染为文本，避免把整个目录无差别灌入上下文。

### D3 — 目录、参考与技能：让模型知道怎么调用

除工具描述外，插件通过可选的 `skills` 服务注册一个运行时技能（例如 `manage-info-cards`），说明：先读目录 → 需要时建平台 → 试取元信息草稿 → 保存元信息 → 创建卡片 → 报告结果；以及删除会请求确认、Node 需要额外确认、密钥不能粘贴进对话。技能正文保持短，把详细参考留在按需读取的 `info_card_catalog` `reference` 结果中。

参考内容由现有 `scriptApiCatalog(locale)` 加上流程约束组成：可用 `ctx` 成员、颜色名、展示形式/返回值、刷新间隔范围、ID 规则、密钥引用、QuickJS 与 `node` 签名差异、卡片默认值和删除不级联。`tools` 注册在子上下文中，没有 `tools` 服务时插件照旧只提供面板；没有 `skills` 服务时引用仍可从 catalog 获取。

### D4 — Node 模式审批与删除审批都是宿主侧闸门

审批用可选的 `ctx.approval`：

- **Node 脚本**：在元信息试取或保存、以及内置元信息 Node 颜色覆盖保存前，用 `scriptRuntimeOf(source, kind)` 判定是否有 `node` 签名。先做语法/结构校验，再请求一次审批；只有 `allowed-once` 才试取或保存。拒绝、取消、`never` 策略或审批服务不可用都不得执行脚本或落盘。QuickJS 脚本不触发额外审批。平台参数脚本仍只支持 QuickJS。
- **删除**：平台、元信息、卡片三种删除动作在调用任何 Store 方法前请求审批；审批文本包含对象类型、标识、显示名和受影响引用（例如「2 张卡片引用」「3 条元信息」，以及平台参数/跨平台引用数）。内置对象在请求前就被拒绝。批准后在串行写队列中重新确认目标与影响仍然有效，再执行删除；不再有效则返回冲突而不落盘。
- **不级联**：删除元信息只删定义，删除平台只删平台，删除卡片只删卡片。引用缺失继续交由现有的「元信息缺失 / 平台缺失」展示语义处理。删除后的结果返回受影响卡片/元信息数量与必要的 ID，供 Agent 告知用户并按需继续清理。

审批调用放在工具执行内部而不是全局 `tools/pre-execute` 策略：只有信息卡片工具会触发，不影响其他工具；也不写“已确认”状态，每次删除/每次 Node 试取或保存各自请求，防止一次批准被重放。

### D5 — 面板刷新用目录 revision，不改文件格式

在插件运行态维护一个单调递增的 `catalogRevision`（不落盘），当平台/元信息新增、更新、删除或内置颜色/仪表盘尺寸覆盖改变时递增。`snapshot` 与 `definitions` 响应都带上它（新增字段，不改旧字段）。客户端在 `loadSnapshot` 时发现与已加载 definitions 的 revision 不同，就调用一次 `loadDefinitions`；布局继续走现有 `revision` → `loadLayout`。客户端已有最长 60 秒的调度上限，因此不需要新增推送通道，也不要求重启插件或刷新页面。布局写入仍由 `LayoutStore` 的 revision 保护。

### D6 — 写入的原子性与并发

同一个 Host 实例里的所有 info-card 写操作（HTTP 路由与工具）都进入同一个串行队列；校验和写入在一个临界区内完成，避免异步脚本校验期间另一条写入插入。读、试取、等待审批不占队列。删除在审批后重新进入队列检查状态再写；卡片写入在队列内重新读当前布局、用当前 revision 校验保存，遇到 revision 冲突先重读再应用本次意图，超过一次重试就返回冲突而不覆盖。

单次工具调用只修改一个对象族（平台或元信息或卡片），依赖现有 `writeJsonFile` 的原子落盘并要求先校验后写入，所以一次失败的调用不会留下半个对象。跨工具的多步流程（平台成功、随后元信息失败）不提供分布式事务；工具结果会清楚返回已成功的对象，Agent 负责报告并用删除工具清理。

### D7 — 审计与可观察性

工具调用本来就会进入 DSH 会话日志与审计；`ctx.approval.request` 还会按 DSH 约定记录 `approval/asked` / `approval/decided`。操作结果给出 id、类型和影响的引用数，不返回凭证值。面板的目录 revision 刷新不新增会话事件。

## Risks / Trade-offs

- [模型生成错误脚本或错误字段] → 保存前复用 `validateDef`/`validateScripts`，试取走真实求值路径；错误带 code 和字段，工具描述和 catalog reference 提供约束。
- [Agent 通过 Node 脚本获得完整宿主权限] → 显式审批每个可能执行的调用，默认推荐 QuickJS；拒绝即不执行、不落盘。审批缺失按 fail-closed 处理。
- [删除造成悬空引用] → 与面板现有语义一致，不级联；审批提示列出影响，删除结果返回计数，Agent 可以继续更新或删除相关对象。
- [面板仍显示旧目录或以旧布局覆盖 Agent 修改] → 未改文件格式的 `catalogRevision` 触发重读；所有写入共用串行队列并保留 revision 冲突检查。
- [目录/脚本 API 太大导致上下文膨胀] → 列表只返回摘要，完整脚本和参考必须按需用 ID 或 `reference` 获取。
- [每次删除都要点确认，自动感下降] → 这是有意的用户权限边界；用户可以在明确指令下连续批准，不能把确认改成模型可伪造的布尔参数。
- [取消、超时或工具被卸载时处于流程中间] → 审批和试取不写状态；写临界区只有同步落盘，失败不产生部分对象。

## Migration Plan

1. 先引入操作层和串行队列，让现有 HTTP 处理器改用它并通过原有 `handlers` / `route` 测试。
2. 添加工具、审批、参考/技能与目录 revision；工具注册失败或缺少 `tools` / `skills` 服务不影响面板。
3. 补工具与通知相关测试，更新 README 的 Agent 使用说明；发布时提升插件版本并重建 `lib/`。
4. 回滚只需撤回此变更的代码并恢复旧的 handler 实现；数据文件未改变，无需数据迁移，已经创建的平台/元信息/卡片仍然有效。若回退后不再有工具，Agent 的这些入口随之消失。

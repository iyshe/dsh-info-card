# Proposal

## Why

`dsh-info-card` 的取值函数和颜色函数目前只能在 QuickJS 沙箱中通过 `ctx` 获取能力，无法直接使用 Node 的文件系统、子进程、原生模块或 npm 生态。只在 `ctx` 上继续增加零散桥接既无法覆盖完整 Node 能力，也会把 Node 的同步/异步语义伪装成另一套 API。需要一种明确的、可选的 Node 执行方式，同时保留现有函数的沙箱默认值。

## What Changes

- 为取值函数和颜色函数增加完整的 Node 执行模式。函数通过末尾的 `node` 参数显式选择该模式：
  - 取值函数：`async function (ctx, node) { ... }`
  - 颜色函数：`async function (value, ctx, node) { ... }`
- Node 模式提供真实的 Node 运行时与标准全局对象，并额外接收 `node` 参数；该参数提供模块加载入口（`node.require`、`node.import`）以及 Node 运行时能力。Node 内置模块和已安装的兼容 npm 包均可使用。
- Node 函数在每次求值时运行于独立的 Node 子进程，由宿主通过 IPC 调用；支持超时、取消、并发和结果大小约束。它不把用户函数放进 DSH 主进程。
- 保留现有 `ctx` 能力。`ctx.params`、`ctx.platforms`、`ctx.system`、`ctx.request`、`ctx.integration` 仍由宿主实现并通过桥接调用，现有参数依赖记录、请求防护/去重和错误码保持有效。Node 自带的 `fetch`、`http`、`fs`、`child_process` 等不受这些 `ctx` 限制。
- 没有 `node` 参数的现有函数继续使用 QuickJS；参数函数本期仍只支持 QuickJS。未声明 `node` 的函数不会获得任何新的 Node 能力。
- 保存校验、编辑器提示/补全、测试预览、配置导入和文档需要识别两种执行模式；导入包含 Node 函数的配置前必须提示其完整宿主权限并要求确认。
- **BREAKING**：若已有函数恰好使用 `(ctx, node)` 或 `(value, ctx, node)` 签名，它将从本次版本开始被识别为 Node 函数。当前内置目录和项目数据中没有这种函数。

Node 模式是可信代码，不是沙箱：它与插件宿主使用同一操作系统用户权限，可读写本机文件、启动进程和绕过 `ctx.request` 直接访问网络。模式由源码中的显式 `node` 参数选择，默认保持 QuickJS。

## Capabilities

### New Capabilities

- `info-card-script-runtime`: 用户脚本的 Node 执行模式及其 `node` 能力参数，包括运行时选择、宿主能力桥接、子进程生命周期、资源约束和配置/界面反馈。

### Modified Capabilities

无。当前 OpenSpec 根目录没有已登记的能力规格。

## Impact

- 宿主脚本执行：`src/host/core/script-context.ts`、`script-runtime.ts`、`read.ts`、`script-limits.ts`、`validate.ts`、执行分发与同轮求值路径。运行模式由源码派生，现有按源码哈希的调度/共享身份无需新增字段。
- 新增 Node 子进程运行器及 IPC 协议；构建脚本需要把运行器打进发布产物，并验证 Desktop（Electron）和 CLI（Node）两种宿主。
- 客户端元信息编辑器、脚本编辑器、i18n、配置导入/导出和平台文档；模块解析使用现有插件数据目录下的专用 Node 脚本目录。
- 现有 QuickJS 路径保持默认；新增 Node 模式不会引入新的运行时依赖，使用宿主已有的 Electron/Node 可执行文件。

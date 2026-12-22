# info-card-script-runtime Specification

## Purpose

为 `dsh-info-card` 的取值函数和颜色函数提供一个显式、完整且不取代默认 QuickJS 沙箱的 Node 执行方式，并让现有宿主能力与既有展示语义在两种运行时下保持一致。

## Requirements

### Requirement: Node 签名的函数选择 Node 运行时

取值函数在参数列表的第二个位置声明名为 `node` 的参数、或颜色函数在第三个位置声明名为 `node` 的参数时，宿主 MUST 以 Node 运行时执行该函数；函数 MUST 收到对应的 `node` 实参。没有该参数的取值函数和颜色函数 MUST 继续在 QuickJS 中执行。参数函数本期 MUST 继续使用 QuickJS，其声明 `node` 参数 MUST NOT 选择 Node 运行时。

#### Scenario: 取值函数通过参数选择 Node

- **GIVEN** 取值函数为 `async function (ctx, node) { return process.version; }`
- **WHEN** 该元信息取数
- **THEN** 函数在 Node 运行时执行并返回 Node 版本字符串

#### Scenario: 颜色函数通过参数选择 Node

- **GIVEN** 颜色函数为 `async function (value, ctx, node) { return value > 0 ? 'success' : 'default'; }`
- **WHEN** 取值成功并执行颜色函数
- **THEN** 函数收到取值结果、`ctx` 和 `node`，且颜色按返回值生效

#### Scenario: 未声明 node 参数仍为沙箱

- **GIVEN** 取值函数为 `async function (ctx) { return typeof process; }`
- **WHEN** 该元信息取数
- **THEN** 函数仍在 QuickJS 中执行，`process` 不可用，宿主进程不受影响

#### Scenario: 参数脚本不获得 Node 模式

- **GIVEN** 一个 `script` 类型平台参数的函数声明为 `async function (ctx, node) { return typeof process; }`
- **WHEN** 解析该平台参数
- **THEN** 该函数仍按 QuickJS 执行，不会仅因同名参数获得 Node 能力

### Requirement: 完整 Node 运行时与 node 能力参数

Node 函数 MUST 在真实的 Node 运行时中执行，能够使用 Node 标准全局对象、全部内置模块和兼容的已安装模块。传入的 `node` 参数 MUST 提供 `node.require(id)` 与 `node.import(id)` 模块加载入口，并可访问 Node 标准运行时能力。模块解析 MUST 有确定的文件系统基准，能够加载内置模块以及专用 Node 脚本目录中安装的包；源码仍为函数表达式，顶层静态 `import` 不属于该契约，函数体内可使用动态 `import()`。

#### Scenario: 通过 node 参数加载内置模块

- **GIVEN** 取值函数为 `async function (ctx, node) { const fs = await node.import('node:fs/promises'); return await fs.readFile('some-file.txt', 'utf8'); }`
- **WHEN** 该元信息取数
- **THEN** 函数通过真实 Node 文件系统读取文件并返回内容

#### Scenario: 通过 node 参数使用子进程

- **GIVEN** 取值函数为 `async function (ctx, node) { const { execFileSync } = node.require('node:child_process'); return execFileSync(process.execPath, ['--version'], { encoding: 'utf8' }).trim(); }`
- **WHEN** 该元信息取数
- **THEN** 函数能启动 Node 子进程并返回其版本输出

#### Scenario: 使用 Node 标准全局与 npm 包

- **GIVEN** 专用 Node 脚本目录中安装了兼容的 npm 包，且函数声明了 `node` 参数
- **WHEN** 函数读取标准 `process`、`Buffer`、`fetch` 等 Node 全局，并通过 `node.require` 或 `node.import` 加载该包
- **THEN** 这些 Node 能力均可正常使用

### Requirement: Node 函数保留 ctx 宿主能力

Node 函数 MUST 仍接收现有 `ctx` 对象，并按既有语义使用参数、其他平台参数、系统信息、`ctx.request` 和集成函数。通过 `ctx` 读取参数 MUST 继续记录依赖；`ctx.request` MUST 继续遵守现有的协议、地址、大小、超时和同轮请求共享规则。Node 原生 `fetch`、`http`、`fs` 和子进程等能力 MUST NOT 被描述为受这些 `ctx` 限制。

#### Scenario: Node 函数混用 ctx 与 Node 模块

- **GIVEN** 取值函数为 `async function (ctx, node) { const os = await node.import('node:os'); return (await ctx.params.city) + ' / ' + os.hostname(); }`
- **WHEN** 该元信息取数
- **THEN** 函数能读取当前平台参数与 Node 系统信息，并返回组合结果

#### Scenario: ctx 请求仍受防护

- **GIVEN** Node 函数调用 `ctx.request` 访问被现有请求守护禁止的地址
- **WHEN** 该元信息取数
- **THEN** `ctx.request` 仍按现有规则失败，不会因为脚本使用 Node 模式而放宽

#### Scenario: Node 原生网络不受 ctx 规则保护

- **GIVEN** Node 函数直接使用原生 `fetch` 或 `http` 发起请求
- **WHEN** 该元信息取数
- **THEN** 请求按 Node 自身行为执行，不套用 `ctx.request` 的私网、大小或共享规则

### Requirement: Node 求值的进程隔离与资源约束

每次 Node 求值 MUST 在独立 Node 子进程中执行并在结束、超时或取消时被回收。子进程抛错、主动退出或崩溃 MUST NOT 终止 DSH 宿主或阻止其他元信息刷新。运行时 MUST 限制源码长度、返回值大小与并发数，并对总执行时间和内存施加约束；这些约束用于可靠性保护，不构成安全隔离。

#### Scenario: Node 死循环可被终止

- **GIVEN** 取值函数为 `async function (ctx, node) { while (true) {} }`
- **WHEN** 该元信息到期取数并超过 Node 执行时限
- **THEN** 该次求值的子进程被终止，元信息显示稳定的超时错误，其他元信息继续刷新

#### Scenario: 子进程退出不终止宿主

- **GIVEN** Node 取值函数调用 `process.exit(1)` 或让子进程崩溃
- **WHEN** 该元信息取数
- **THEN** 该元信息显示取数失败，DSH 宿主继续运行

#### Scenario: 取消与结果过大

- **GIVEN** Node 函数正在等待或返回超过限制的数据
- **WHEN** 宿主取消本次刷新或收到过大的结果
- **THEN** 子进程被回收，该次求值分别产生取消或结果过大错误

### Requirement: Node 函数遵循既有返回与错误契约

Node 模式的展示值、颜色值与错误的可观察语义 MUST 与 QuickJS 模式一致。取值结果 MUST 继续按展示形式校验类型与非有限数；非法结果、异常、超时和子进程失败 MUST 映射为稳定错误码。颜色函数失败 MUST 只回退展示形式默认色，MUST NOT 改变已经取得的展示值。Node 特有的返回对象不能绕过这些校验。

#### Scenario: Node 取值返回非法类型

- **GIVEN** 文本展示形式的 Node 取值函数返回对象而不是字符串
- **WHEN** 该元信息取数
- **THEN** 该元信息显示取数失败，而不是把对象隐式转成文本

#### Scenario: Node 颜色函数失败

- **GIVEN** Node 颜色函数抛出错误、超时或返回非法颜色
- **WHEN** 取值已经成功
- **THEN** 展示值保持成功结果，颜色回退为展示形式的默认色

#### Scenario: Node 函数抛出带码错误

- **GIVEN** Node 函数抛出带有稳定 `code` 的错误，或读取缺失的 `ctx` 参数
- **WHEN** 宿主收到失败
- **THEN** 元信息保留对应错误码与截断后的原因，并按现有规则区分未配置与失败

### Requirement: 编辑器与保存校验识别执行模式

保存和试取 MUST 先识别函数所需的运行时，再用同一运行时对应的规则校验语法与函数形态，MUST NOT 将 Node 函数交给 QuickJS 校验。编辑器 MUST NOT 显示 QuickJS/沙箱或 Node 的运行模式标签，也 MUST NOT 在编辑对话框中显示 Node 权限或模块目录提示；函数签名中的 `node` 参数本身就是模式指示。新建元信息默认的取值函数与颜色函数 MUST 使用带 `node` 参数的模板。试取 MUST 走与真实刷新相同的运行时路径。

#### Scenario: Node 函数保存前走 Node 校验

- **GIVEN** 编辑器中含有仅 Node 运行时接受的函数语法并声明了 `node` 参数
- **WHEN** 用户点击保存或试取
- **THEN** 宿主按 Node 规则校验并通过，而不是报 QuickJS 语法错误

#### Scenario: 无效 Node 函数阻止保存

- **GIVEN** 一个声明了 `node` 参数的取值函数存在语法错误
- **WHEN** 用户点击保存
- **THEN** 弹框保持打开并指出出错的脚本字段

#### Scenario: 编辑器不显示运行标签或权限提示

- **GIVEN** 用户编辑声明了 `node` 参数的函数
- **WHEN** 编辑器渲染
- **THEN** 界面不显示 QuickJS 或 Node 的模式标签，也不显示权限或模块目录提示；保存和试取仍由宿主按 Node 模式执行

#### Scenario: 默认模板使用 Node 参数

- **GIVEN** 用户打开新建元信息对话框
- **WHEN** 编辑器渲染默认的取值函数与颜色函数
- **THEN** 两个默认函数分别以 `(ctx, node)` 和 `(value, ctx, node)` 为签名，界面不显示模式标签或权限警告

#### Scenario: 未声明 node 参数时不显示沙箱标签

- **GIVEN** 用户编辑不带 `node` 参数的 `async function (ctx)` 或 `async function (value, ctx)`
- **WHEN** 编辑器渲染
- **THEN** 界面不显示 QuickJS 或沙箱运行环境的模式标签，但保留既有编辑和格式化操作

### Requirement: 配置导入在 Node 函数生效前确认

导入的配置包含任何 Node 函数时，宿主 MUST 在执行或写入前明确提示其完整宿主权限并要求确认；用户取消时 MUST 不应用本次导入。没有 Node 函数的配置 MUST 保持现有导入行为。导出 MUST 保留函数源码与 `node` 参数，不要求额外的运行模式字段；内置元信息的 Node 颜色覆盖也属于需要确认的 Node 函数。

#### Scenario: 取消导入 Node 配置

- **GIVEN** 剪贴板中的配置包含一个带 `node` 参数的取值函数
- **WHEN** 用户点击导入并取消权限确认
- **THEN** 本次配置的任何部分都不会写入或执行

#### Scenario: 导入并确认 Node 配置

- **GIVEN** 同一份配置且用户确认 Node 权限提示
- **WHEN** 导入完成
- **THEN** 函数被保存，并在下一次取数时使用 Node 运行时

#### Scenario: 内置颜色覆盖可通过 node 参数使用 Node

- **GIVEN** 用户把某个内置元信息的颜色函数改成带 `node` 参数的函数
- **WHEN** 保存并刷新
- **THEN** 该颜色函数在 Node 模式执行，无需新增持久化模式字段

### Requirement: 执行模式由当前源码一致决定

保存校验、试取、正常刷新和配置导入 MUST 都从当前函数签名推导执行模式，MUST NOT 依赖会与源码不一致的独立模式字段。增加或移除 `node` 参数并保存后，下一次试取或刷新 MUST 使用新模式，不能复用上一模式的结果或沿用缓存的旧模式判断。

#### Scenario: 增加 node 参数后切换模式

- **GIVEN** 一条成功运行的 QuickJS 取值函数原本为 `async function (ctx) { return 1; }`
- **WHEN** 用户将其改为 `async function (ctx, node) { return process.version; }` 并保存后刷新
- **THEN** 该函数在 Node 模式执行，不沿用 QuickJS 的旧结果

#### Scenario: 移除 node 参数后回到沙箱

- **GIVEN** 一条元信息的取值函数原本声明了 `node` 参数
- **WHEN** 用户移除该参数并保存后刷新
- **THEN** 该函数改用 QuickJS 执行，不会复用上一模式的结果

#### Scenario: 试取与真实刷新使用同一模式

- **GIVEN** 编辑器中的函数声明了 `node` 参数
- **WHEN** 用户先试取，再保存并真实刷新
- **THEN** 两次执行都选择 Node 模式

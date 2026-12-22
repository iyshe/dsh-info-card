# dsh-info-card · 信息卡片

**把一切可查询的信息，变成 DeepSeek Harness 工作区里常驻的卡片。**

`dsh-info-card` 是 **DeepSeek Harness** 的插件。它把分散在系统、Harness 和第三方接口中的只读信息，统一做成悬浮或停靠的卡片：DeepSeek 余额与今日用量、时间日期、公网 IP、主机资源、DSH 版本、天气、GitHub 仓库统计、火山方舟 Coding Plan 额度，以及你自己接入的 HTTP JSON 数据。

它不是一组写死的挂件。**平台**声明参数，**元信息**用一小段运行在 Host 中的 JavaScript 函数取值（函数签名不含 `node` 参数时在 QuickJS 沙箱内，含 `node` 参数时使用完整 Node 运行时），**卡片**负责把选中的元信息按行与格展示出来。三者都可以在界面里维护，不需要为了接入一个新接口而修改或重新构建插件。

![效果1](./images/1.png)![效果2](./images/2.png)

![效果3](./images/3.png)

![效果3](./images/4.png)

![效果5](./images/5.png)

## 目录

- [功能特点](#功能特点)
- [基础概念](#基础概念)
- [安装与启用](#安装与启用)
- [使用教程](#使用教程)
- [Agent 工具](#agent-工具)
- [脚本 API 速查](#脚本-api-速查)
- [目录结构](#目录结构)

## 功能特点

- **开箱即用**：内置 23 条元信息（系统 11 条、DSH 12 条），涵盖时钟、日期、星期、公网 IP、主机名、本地 IP、系统、时区、公网 IP 所在城市、CPU/内存使用率，以及 DSH 版本、运行 profile、安装目录、运行时长、内存、Node/Electron 版本、DeepSeek 余额和今日消费/Tokens。新安装还会带一张默认卡片（时间、DeepSeek 余额、公网 IP）。
- **天气预置**：首次启动时一次性创建 `wttr` 天气平台及 7 条可编辑的天气元信息（当前温度、体感、湿度、风、天气状况、今日与明日高低温）。删除后不会在下次启动时自动重建。
- **平台模板**：新建平台时可以从「天气」或「火山方舟」模板创建一整套平台与关联元信息，也可以从空白平台开始手动声明参数。
- **函数式数据源**：每条元信息由 JavaScript 函数表达式取值，支持 `async/await`。函数签名不含 `node` 参数时用 QuickJS 执行，只能通过 `ctx` 使用白名单能力，不暴露 Node.js、文件系统或 `fetch`；包含 `node` 参数时在独立 Node 子进程中执行，可使用完整 Node 原生能力和已安装的兼容 npm 包。新建元信息的默认模板已直接包含 `node` 参数。
- **五种展示形式**：文本、徽章、进度条、仪表盘、开关；进度条和仪表盘的取值统一为 `0..1` 的比例，仪表盘支持四种尺寸。
- **可选取色函数**：根据值动态返回主题语义色或十六进制颜色；取色失败只影响颜色，不影响显示值。
- **灵活的卡片结构**：卡片由 1–4 行、每行 1–4 格、合计最多 8 个格子组成；每格可选一条元信息、覆盖显示名，并切换左右或上下布局。卡片标题、宽高、背景色、文字色、隐藏背景和紧凑模式都可配置。
- **自由摆放与停靠**：支持四角悬浮、窗口四边吸附、自由坐标、底栏、输入框上方、输入框下方、侧栏底部；在条带内可以拖拽排序，位置在宿主窗口尺寸变化时仍保持可用。
- **主题与双语**：跟随 DSH 的明暗主题；界面提供简体中文和英文；颜色使用宿主主题 token，卡片默认是半透明的玻璃层样式。
- **按元信息刷新**：每条元信息有自己的刷新间隔（5 秒–24 小时，默认 300 秒）；同一轮刷新中，相同的请求会合并，同一平台上的相同脚本只求值一次；窗口隐藏时暂停轮询，重新可见时追平；失败时保留旧值并标记过期，按退避策略重试。
- **带辅助的脚本编辑器**：CodeMirror 6 提供 JavaScript 高亮、`ctx` 与 `node` 成员补全、悬停说明、签名提示和「格式化」，「试取」使用与正式刷新相同的取值链路，原始响应不会离开 Host。
- **可控的 `ctx` 外部访问**：`ctx.request` 默认只允许 HTTPS 公网地址，拒绝回环、内网、链路本地和元数据地址，不跟随重定向，校验 JSON 响应并有超时与大小上限。Node 模式直接使用 `fetch`、`http`、`fs` 或子进程时不受这些规则限制。
- **方便备份迁移**：设置页可以导出/导入配置 JSON；写盘采用临时文件 + 原子重命名并保留 `.bak` 备份。

## 基础概念

五个关键词的关系可以先记成一句话：

> **平台**声明参数并充当命名空间；**元信息**隶属于一个平台，用取值函数产出可展示的值；**卡片**把元信息排成行与格。

| 概念 | 说明 | 主要维护位置 |
|---|---|---|
| 平台 Platform | 参数命名空间，同时是元信息的分组与归属 | 「平台」页 |
| 元信息 Metadata | 一条可展示的数据项，包含取值函数、展示形式和刷新间隔；代码和数据结构中常称为 `Metric` / `def` | 「元信息」页 |
| 卡片 Card | 由行与格组成的展示容器，引用 1–8 条元信息（同一元信息可在多个格子中重复使用） | 「卡片」页与主界面拖拽 |

### 平台（Platform）

平台**只声明参数和命名空间**，本身不携带 base URL、认证头、接口类型或请求定义。真正的取数逻辑属于元信息的取值函数；平台参数通过 `ctx.params` 注入当前平台，也可以用 `ctx.platforms.<id>.params.<key>` 读取其他平台。

平台分三类：

| 类型 | 示例 | 来源与生命周期 | 能否编辑 |
|---|---|---|---|
| 内置平台 | `system`、`dsh` | 由插件代码提供，不写入 `metrics.json`，清空数据目录后仍然存在 | 只读 |
| 预置平台 | `wttr` | 全新安装时由预置安装器一次性落盘，带服务端维护的 `preset` 标记；编辑后仍保留标记，删除后不会再次自动创建 | 可编辑、可删除 |
| 自定义平台 | `my-github`、从模板创建的 `wttr-2` / `ark` | 用户创建或由模板展开，属于普通用户数据，没有模板来源标记 | 可编辑、可删除 |

平台参数支持以下类型：

| 参数类型 | 含义 |
|---|---|
| 文本 `text` | 普通字符串，例如天气城市、GitHub 仓库名 |
| 布尔 `boolean` | `true` / `false` |
| 选项 `select` | 从预定义选项中选择 |
| 密钥 `secret` | 只保存对宿主凭证服务的**引用**，真实值不写入插件数据文件 |
| 环境变量 `env` | 运行时从进程环境变量读取 |
| 函数 `script` | 一段接收 `ctx` 的 JavaScript 函数源码，其结果作为参数值 |

平台可以有零条或多条元信息，也可以先保存平台、之后再添加元信息。界面中平台 ID 创建后不可修改，只能使用小写字母、数字和连字符；显示名和参数值可随时调整。

### 元信息（Metadata）

元信息是展示和刷新的基本单位。一条元信息包含：

- 所属平台 `platform`；
- 显示名称 `label`；
- **取值函数** `script`：接收 `ctx`，返回当前展示形式要求的值；声明第二个参数 `node`（`async function (ctx, node)`）时改用完整 Node 运行时；
- 可选**颜色函数** `colorScript`：接收 `(value, ctx)`，或声明第三个参数 `node`（`async function (value, ctx, node)`）使用 Node；返回颜色名或十六进制颜色；
- **展示形式** `display`：`text`、`badge`、`bar`、`gauge` 或 `switch`；
- **刷新间隔** `refresh.intervalSec`：用户元信息允许 5 秒到 24 小时，缺省 300 秒；
- 仪表盘可额外选择尺寸：`mini`、`small`（默认）、`default`、`large`。

取值函数的返回值必须与展示形式匹配：

| 展示形式 | 返回值 | 效果 |
|---|---|---|
| 文本 `text` | 字符串 | 普通读数 |
| 徽章 `badge` | 字符串 | 带徽章样式的读数 |
| 进度条 `bar` | 有限数字，且在 `0..1` 内 | 横条加百分比读数 |
| 仪表盘 `gauge` | 有限数字，且在 `0..1` 内 | 环形进度，可选择尺寸 |
| 开关 `switch` | 布尔值 | 只读的开关状态，不可点击 |

取值失败时不要伪造 `0` 或空字符串：应抛出错误，让卡片显示「未配置」「取数失败」或保留旧值并标记过期。例如，未登录 DeepSeek 账号时会显示 `Not configured`，而不是余额为零。

**内置元信息**是插件代码目录的一部分，条目只读、不可删除，只有颜色函数和内置仪表盘的尺寸以覆盖值的形式持久化。当前内置目录共 23 条：`system` 平台 11 条，`dsh` 平台 12 条。时间、日期、星期三条是 `live` 类型，由浏览器按本地时间每秒渲染，没有网络刷新间隔。

**预置与模板**的区别：`wttr` 是预置平台，安装时同时创建 7 条天气元信息；`ark` 只在用户新建平台并选择火山方舟模板时创建，包含 5 小时、本周、本月三个额度的进度条，不会随插件预装。模板只负责在创建时填入初始内容，之后与普通自定义平台一样编辑和管理。

### 卡片（Card）

卡片是纯展示容器，由行和格构成：

- **标题**：可选，显示在卡片上边框。界面里叫「标题」，数据字段是 `card.label`；留空或全为空白时不显示，也不保留空间。
- **行与格**：至少 1 行、至多 4 行；每行 1–4 格；整张卡片最多 8 格。每格选择一条元信息，并可以单独设置显示名；显示名留空时使用元信息名称。
- **格内布局**：`inline`（默认，左右排列：名称在左、读数在右）或 `stacked`（上下排列）。同一行的格子等宽。
- **尺寸**：宽度支持 `auto`、像素（24–1600px）或百分比（5–100%）；高度支持 `auto` 或像素（40–800px）。自动轴遵循当前位置的布局预设，显式尺寸在各位置都保持精确值。
- **固定高度的行为**：卡片从顶部开始显示内容，超出部分被裁剪，不会在卡片内部滚动。选择 `auto` 高度可避免内容被截断。
- **外观**：默认使用主题的半透明背景和边框；可以设置背景色、文字色；「隐藏背景」会移除底色、边框、毛玻璃和标题底片但保留尺寸、内边距与交互；「紧凑模式」去掉卡片及内容区内边距，并隐藏槽位条滚动条，但条带仍然可滚动。紧凑模式在有悬停能力的设备上不显示悬停操作按钮，键盘焦点与触屏仍可访问。
- **数量上限**：最多 24 张卡片。

卡片不响应普通点击跳转；默认情况下，悬停或聚焦时会显示刷新按钮和 `⋯` 菜单（紧凑模式的例外见上）。`⋯` 中可「编辑」或「删除」，删除需要确认。卡片编辑对话框不提供摆放位置、偏移和槽位选项——位置通过在主界面上拖动来修改。

### 取值函数与颜色函数

取值脚本是一个**函数表达式**，不是整段程序。同步函数或异步函数均可：

```js
async function (ctx) {
  return 'hello'
}
```

颜色函数也是函数表达式，第一个参数是取值函数的结果：

```js
async function (value, ctx) {
  if (value >= 0.9) return 'danger'
  if (value >= 0.7) return 'warn'
  return 'success'
}
```

颜色函数可以返回主题语义色 `default`、`primary`、`secondary`、`danger`、`warn`、`success`，或 `#rgb` / `#rrggbb` 等十六进制颜色。`error` 是 `danger` 的别名，`warning` 是 `warn` 的别名。颜色函数可用于各种展示形式：进度条和仪表盘用它设置填充色与读数色，文本和徽章用它设置文字色，开关用它设置强调色。颜色函数失败或返回不认识的值时，只回退到默认颜色，不会改变取值结果。

### Node 模式（完整 Node 运行时）

函数签名决定执行模式，不需要额外的模式开关，也不会把模式写入配置：

- `async function (ctx)`：QuickJS 沙箱；
- `async function (ctx, node)`：完整 Node 运行时，新建元信息的默认取值函数使用此签名；
- `async function (value, ctx)`：QuickJS 颜色函数；
- `async function (value, ctx, node)`：Node 颜色函数，新建元信息的默认颜色函数使用此签名。

平台参数函数本期仍只支持 QuickJS，即使声明了 `node` 参数也不会进入 Node 模式。Node 函数每次求值都在新的独立 Node 子进程中运行，收到 `ctx` 和 `node`；可以使用标准 Node 全局对象、全部内置模块，以及安装在**有效数据目录的 `node/` 子目录**中的兼容 npm 包。`node` 参数是显式的 Node 能力入口：

- `node.require(id)`：同步加载 CommonJS 模块或内置模块（例如 `node.require('node:os')`）；
- `node.import(id)`：按 Node 的 ESM 规则加载模块（例如 `await node.import('node:fs/promises')`）；
- `node.process`、`node.Buffer`、`node.fetch` 等：当前 Node 运行时标准全局的实时视图；
- 同样的模块也可以直接用函数体内的动态 `import()` 或 `require()` 加载，解析基准仍是那个 `node/` 目录。

例如，在取值函数中调用 CLI：

```js
async function (ctx, node) {
  const { execFile } = node.require('node:child_process')
  const { promisify } = node.require('node:util')
  const run = promisify(execFile)
  const { stdout } = await run('git', ['--version'], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  })
  return stdout.trim()
}
```

源码仍然是函数表达式，因此不支持顶层静态 `import`；请使用 `node.require`、`node.import` 或函数体内的动态 `import()`。npm 包不会由插件自动安装；把依赖装到上述 `node/` 目录即可。带原生 `.node` 扩展的包还必须与当前 Electron/Node 的 ABI 匹配。

Node 模式是**可信代码**，不是沙箱：脚本拥有和插件宿主相同的操作系统用户权限，可以读写本机文件、启动进程、读取环境变量和直接访问网络。Node 原生的 `fetch`/`http` 不受 `ctx.request` 的地址、大小或共享规则保护；只有通过 `ctx.request` 发出的请求才沿用防护。导入含 Node 函数的配置前会要求确认。

Node 模式与 QuickJS 共用展示值和颜色的校验/错误语义；颜色函数失败仍只回退默认色。它使用独立的限额：墙钟时限约 30 秒、V8 堆上限 256 MiB、最多同时运行 2 个 Node 子进程，源码和结果大小仍受限。内存和时限是可靠性约束，不限制脚本派生并脱离的子孙进程；CPU 也没有 QuickJS 那样的 1 秒中断限制。全局变量和模块缓存不会跨刷新保留。

### 刷新与快照

- 刷新间隔属于**元信息**，不是平台或全局设置。用户元信息默认 300 秒，允许 5 秒–24 小时；内置项的间隔由插件决定（例如 CPU/内存使用率 5 秒，公网 IP 300 秒，位置 1 小时，时间/日期/星期由浏览器每秒渲染）。
- 每轮刷新按平台和来源分组：同一平台上的相同脚本只求值一次，相同最终 `ctx.request` 的请求在同轮中共享一次网络请求，失败结果也共享。
- Host 在快照中返回 `nextDueAt`；客户端据此安排下一次刷新，并把等待时间限制在 5–60 秒。浏览器页面隐藏时暂停，恢复可见后立即追平。
- 页面顶部的「刷新」会强制刷新全部来源（不管是否到期）；卡片悬停/聚焦后的刷新按钮只强制刷新**这张卡片引用的来源**。如果卡片只包含时钟等实时项，则不显示刷新按钮。
- 刷新失败时，已取到过旧值的元信息会保留旧值并标记为过期（stale），从未成功取到值时显示错误；后续按退避间隔重试。

### 锚点与槽位

卡片的位置由 `anchor` 决定，界面上的操作方式如下：

| 位置 | 说明 |
|---|---|
| 四角悬浮 | 左上、右上、左下、右下；浮层覆盖在界面上，不占用布局空间；同一角落的卡片纵向堆叠 |
| 自由位置 | 精确坐标；拖到窗口边缘附近时会吸附成边缘停靠 |
| 窗口边框 | 上、下、左、右边缘；贴边的轴固定，另一轴可沿边拖动；同样是浮层，不占布局空间 |
| 底栏 `shell.bottom` | 全宽底部条，自动宽度按内容、显式尺寸保持精确；内容超出时条带滚动而非压缩卡片 |
| 输入框上方 `conversation.input.dock` | 会话打开时才显示；自动宽度填满输入区宽度；内容超出时条带滚动 |
| 输入框下方 `conversation.composer.dock` | 会话打开时才显示；自动宽度按内容，超出时条带滚动 |
| 侧栏底部 `sidebar.footer.action` | 位于侧栏 Settings 上方的全宽区块；侧栏收成窄栏时显示为圆点入口 |

会话专用的两个槽位在会话关闭时按卡片的 `fallback` 处理：`hide`（默认隐藏）、`float`（回到原来的角标）或 `bottom`（移到底栏）。新卡片默认以悬浮方式放在右上角。

拖动卡片主体即可移动；在条带内拖动会实时排序并显示落点占位，拖出条带后会显示可停靠的窗口边缘和槽位目标。卡片获得焦点后，也可以用 `Alt+↑` / `Alt+↓` 在所属角标或槽位中调整顺序。位置由主界面操作并立即保存，不能在「卡片」页的编辑对话框中修改。

## 安装与启用

### 环境要求

- 支持插件的 DeepSeek Harness，且当前界面为 Web/Desktop 的 DSH Web 界面（Client 半注册的是 `web` 平台槽位）。
- 运行插件需要 DSH Host 提供 `webServer` 和 `connection` 服务；`credentials`、`deepseekAccount` 服务不存在时插件仍能加载，相关账号能力会以「未配置」降级。
- 作为使用者，**不需要**自行构建：仓库已包含构建好的 `lib/index.js`（Host）、`lib/client.js`（Client）和 `lib/node-runner.js`（Node 模式子进程）。只有修改 `src/` 后才需要重新构建。

### 安装步骤

1. 在 DeepSeek Harness 中打开「添加插件」。
2. 安装源选择「npm 官方源」或「中国大陆镜像源」，输入包名 `@rookie123456/dsh-info-card` 并安装。镜像源会自动同步 npm 官方源，刚发布时可能需要等待几分钟。
3. 也可以继续通过 Git 仓库安装：输入 `https://github.com/iyshe/dsh-info-card.git`。

## 使用教程

以下步骤使用中文界面文案；英文界面的字段一一对应。

### 教程一：用内置元信息搭第一张卡片

1. 点击左侧栏「信息卡片」进入管理页。页面有四个页签：**平台 → 元信息 → 卡片 → 设置**，顶部还会显示「N 项元信息 · M 张卡片 · K 项异常」的概要。
2. 切到「卡片」页，点击「+ 新建卡片」。
3. 填写标题，例如「我的工作台」。
4. 在第一行第一格打开「元信息」选择器，选择「时间」；点击「+ 添加格子」或「+ 添加行」，再加入「DeepSeek 余额」和「公网 IP」等条目。
5. 需要更紧凑时，点击格子右上角的布局按钮在左右/上下之间切换；需要改读数的名称时填写该格的「显示名」，留空则使用元信息原名。
6. 在对话框里调整宽度、高度、背景色、文字色，以及「隐藏背景」「紧凑模式」。对话框内的预览会实时显示效果。
7. 点击「保存」。新卡片默认从右上角悬浮出现。

之后可以直接在主界面上把卡片拖到左下角、底栏或侧栏底部；在卡片上悬停或聚焦，可以点刷新按钮强制取数，或通过 `⋯` 选择编辑/删除。时钟等纯实时项不需要手动刷新。

> DeepSeek 余额和用量依赖 DSH 当前登录的账号。未登录或宿主没有账号服务时，卡片会显示 `Not configured` 或失败状态，而不是显示 0。

### 教程二：把天气位置改到指定城市

1. 到「平台」页，找到带「预置」标记的「天气（wttr.in）」。它和自定义平台一样可以编辑。
2. 编辑参数「城市（留空按 IP 定位）」，例如填写 `Shanghai`，然后保存。
3. 该平台下的所有天气元信息都通过 `await ctx.params.city` 读取同一个值，因此城市变化后 7 条天气会一起按新城市取数。
4. 到「卡片」页新建一张卡片，选择「当前温度」「今日高低温」等天气元信息并保存。

留空城市时由 wttr.in 按访问出口 IP 定位；使用代理或 VPN 时，结果可能与你实际所在城市不同，所以需要固定城市时请直接填写参数。天气来自 `wttr.in` 公共接口，接口可用性或字段变化可能影响取数；当前页面不提供天气图标。

### 教程三：接入 GitHub 仓库星标数（新建平台、元信息和卡片）

这个例子不需要 API Key，用内置的 GitHub 集成函数读取公开仓库的星标数，完整走一遍三个概念。

**1. 建平台**

1. 在「平台」页点击「+ 新建平台」。
2. 在「平台模板」中选择「空白平台」——模板选择器只在新建时出现。
3. 名称填「我的 GitHub」，标识填 `my-github`。
4. 添加一个参数：

   | 字段 | 值 |
   |---|---|
   | 参数名 | `repo` |
   | 显示名 | 仓库 |
   | 类型 | 文本 |
   | 参数值 | `facebook/react`（也可以换成任意公开的 `owner/repo`） |

5. 保存平台。此时不需要为它填写 URL、认证头或接口类型。

**2. 建元信息**

1. 切到「元信息」页，点击「+ 新建元信息」。
2. 名称填「GitHub 星标」，平台选择「我的 GitHub」。
3. 展示形式选择「文本」；刷新间隔可设为 `600` 秒。
4. 在「取值函数」中填入：

   ```js
   async function (ctx) {
     const repo = await ctx.params.repo
     const stars = await ctx.integration.github.stars(repo)
     return ctx.util.format.compact(stars)
   }
   ```

   `ctx.integration.github.stars()` 接受 `owner/repo` 或 `/owner/repo`，返回数字；`ctx.util.format.compact()` 把它格式化成 `12.4K` 一类的紧凑文本。同一集成对象还提供 `watchers(repo)` 和 `forks(repo)`。
5. 点击「试取」，确认预览出现星标数而不是报错，再点击「保存」。试取使用与正式刷新相同的求值路径。

**3. 建卡片**

回到「卡片」页，新建卡片并添加一个格子，元信息选择「GitHub 星标」，保存后即可在主界面看到并拖放。

这个示例使用 GitHub 公开 REST API，未认证请求有每小时 60 次的额度限制；同一轮刷新内的同一仓库只发一次请求，不要把刷新间隔设得过短。仓库路径无效、限流或网络失败时会显示错误，而不是 0。

### 教程四：做一个进度条或仪表盘

把元信息的展示形式设为「进度条」或「仪表盘」后，脚本必须返回 `0..1` 的数字。下面是一个读取某接口用量比例的示例（将 URL 和字段换成你的接口；示例中的 `token` 应是平台里的「密钥」类型参数，不要把真实密钥写进脚本）：

```js
async function (ctx) {
  const token = await ctx.params.token
  const data = await ctx.request({
    method: 'GET',
    url: 'https://api.example.com/v1/usage',
    headers: { Authorization: `Bearer ${token}` },
    query: { window: 'today' },
  })
  const used = Number(data?.used)
  const limit = Number(data?.limit)
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
    throw new Error('usage response has no valid limit')
  }
  return Math.min(1, Math.max(0, used / limit))
}
```

再给同一个元信息配置颜色函数，就可以让进度条或仪表盘按区间变色：

```js
async function (value, ctx) {
  if (value >= 0.9) return 'danger'
  if (value >= 0.7) return 'warn'
  return 'success'
}
```

若选择「仪表盘」，可以在展示形式下面继续选择 `mini`、`small`、`default`、`large`；默认是 `small`。`mini` 不显示环内百分比文字，其余尺寸会显示百分比。

### 移动、停靠与外观

- **移动**：直接拖卡片主体；轻点或短距离移动不会触发拖拽。
- **停靠**：拖出卡片所在条带后，界面会显示窗口四边的吸附带和所有可用槽位；把卡片拖到高亮目标上松手即可固定。把停靠的卡片向内侧拖离一定距离可解除该轴，再拖到任意位置自由放置。
- **排序**：在同一个底栏/停靠条带内拖动即可实时排序；角标与槽位中的卡片获得焦点后可用 `Alt+↑` / `Alt+↓` 调整顺序。
- **尺寸**：宽度/高度选「自动」时由位置预设决定；选像素或百分比后，移动到其他位置也不会被自动改变。`auto` 宽度的卡片从横向条带移到底栏、输入区或侧栏等纵向区域时，宽度可能按新预设变化。
- **外观**：默认背景跟随宿主主题；设置背景色只是给玻璃层染色，仍然半透明；设置文字色会覆盖标题、标签、读数和默认进度填充；清空颜色或点击「跟随主题」可恢复默认。隐藏背景不会删除已保存的颜色，关闭该开关后会恢复。
- **编辑入口**：卡片自身的 `⋯` →「编辑」会直接在悬浮层上打开编辑器，修改保存后立即生效；「卡片」页的预览格也有编辑和删除按钮。

### 设置与配置导入导出

「设置」页只有两部分：

- **刷新策略**：请求超时时间（毫秒）和「允许 HTTP」开关。刷新间隔不在这里设置，而是在每条元信息里设置。默认不允许 HTTP。
- **配置**：显示当前生效的数据目录和来源；「导出」会把配置 JSON 填入下方文本框，「导入」读取文本框里的 JSON 并应用。如果待导入内容含 Node 函数，会先单独提示完整宿主权限，取消则不会写入任何部分。

导出内容包括用户平台、用户元信息、内置颜色的覆盖、内置仪表盘尺寸的覆盖以及卡片布局；不包含内置平台/内置元信息的定义，也不包含预置安装记录 `appliedPresets`，也不新增运行模式字段。导入会跳过旧导出里可能携带的内置条目，按平台/元信息 ID 创建或覆盖已有项；如果导入的 JSON 带有 `layout`，还会整体替换当前布局。导入文件里没有的既有条目不会被删除。

> 导入会覆盖同 ID 的配置和现有布局。导入前建议先导出备份。

## Agent 工具

在 DSH 会话中，Agent 可以直接查看、试取并管理信息卡片，不需要你修改数据文件。只要当前宿主提供 `tools` 服务，插件就会注册以下五个 Host 工具，并附带可按需读取的 `manage-info-cards` 说明：

| 工具 | 作用 |
|---|---|
| `info_card_catalog` | 不带参数返回平台、元信息、卡片和模板摘要；`kind` + `id` 返回完整对象；`reference: true` 返回脚本 API、展示形式、约束和操作步骤 |
| `info_card_test_metadata` | 校验并试取一份元信息草稿，返回状态、值、颜色或错误，不保存任何内容 |
| `info_card_platform` | 对用户平台执行 `create` / `update` / `delete` |
| `info_card_metadata` | 对用户元信息执行 `create` / `update` / `delete` |
| `info_card_card` | 对卡片执行 `create` / `update` / `delete` |

直接说需求即可，例如：

> 帮我把 GitHub 仓库 `owner/repo` 的星标数做成一张卡片，放右上角，每 10 分钟刷新。

Agent 会先读目录，必要时建平台，试取元信息草稿，成功后再保存元信息、创建卡片。修改已有对象时，它会先按 ID 读取完整对象，再提交完整替换；内置平台和元信息保持只读（内置元信息仍可改颜色函数或仪表盘尺寸），删除内置对象的请求会被拒绝。

几个边界：

- **删除需要你确认**：`delete` 会通过 DSH 审批弹出对象类型、标识、显示名与受影响的卡片/元信息数量。删除不会级联删除其它对象或卡片格子：删元信息后卡片格子仍保留并显示引用缺失，删平台后它的元信息仍保留。先拒绝或取消不会改动任何内容。
- **Node 脚本需要你确认**：取值或颜色函数带 `node` 参数时，试取或保存前会单独请求批准，因为该脚本拥有完整宿主权限。QuickJS 脚本不会多问。
- **密钥不进对话**：`secret` 类型参数只保存凭证引用，Agent 不能携带或看到真实密钥值。新平台里需要密钥时，在平台页对应的密钥输入处填写；只带引用的平台可以先保存。
- **面板自动更新**：Agent 创建平台或元信息后，已经打开的面板会在下一次自动刷新时重新读取目录（客户端刷新间隔最长 60 秒）；新卡片也会在布局 revision 变化后出现，不需要重启插件或刷新页面。
- 当前 profile 没有 `tools` 服务时，Agent 工具和技能不会注册，面板功能不受影响；所有操作仍可手工完成。

## 脚本 API 速查

所有取值函数、颜色函数和「函数」类型参数都接收 `ctx`。下面列出常用能力；编辑器会对这些成员提供补全和悬停说明。声明 `node` 参数的取值函数/颜色函数还会额外接收一个 `node` 参数，完整 Node 能力见下文。

| 成员 | 说明 | 用法示例 |
|---|---|---|
| `ctx.params.<key>` | 当前元信息所属平台的参数；返回 Promise，用 `await` 读取 | `const city = await ctx.params.city` |
| `ctx.platforms.<id>.params.<key>` | 读取任意平台的参数（包括其他平台，也包括密钥参数） | `await ctx.platforms.wttr.params.city` |
| `ctx.env.<NAME>` | 读取 Host 进程的环境变量；不是异步 | `ctx.env.MY_TOKEN` |
| `ctx.system.<field>` | 读取系统与 DSH 事实，返回 Promise | `await ctx.system.version` |
| `ctx.request(options)` | 发出受保护的 HTTPS JSON 请求 | 见下方 |
| `ctx.util.*` | 工具函数：格式化、正则、哈希、编码、时间、数值/文本转换等 | `ctx.util.format.compact(n)` |
| `ctx.integration.*` | 插件提供的集成函数：GitHub、DeepSeek 余额/用量、方舟额度 | `await ctx.integration.github.stars('owner/repo')` |

`ctx.system` 可用字段：`ip`、`location`、`hostname`、`localIp`、`os`、`timezone`、`version`、`profile`、`home`、`uptime`、`memory`、`cpuUsage`、`memoryUsage`、`node`、`electron`、`locale`。其中 `cpuUsage`、`memoryUsage` 是 `0..1` 比例；`locale` 是界面当前语言代码。取不到的系统事实会显示缺失值（如 `—`）或失败状态，不会伪造为 0。

### `node` 能力（Node 模式）

Node 函数可使用 `node` 参数以及真实 Node 全局。常用入口：

| 成员 | 说明 | 用法示例 |
|---|---|---|
| `node.require(id)` | 从数据目录的 `node/` 解析并同步加载模块 | `node.require('node:child_process')` |
| `node.import(id)` | 以 ESM 规则加载模块，返回 Promise | `await node.import('node:fs/promises')` |
| `node.process`、`node.Buffer`、`node.fetch` 等 | 当前 Node 标准全局的实时视图 | `node.process.version` |
| `await import('./local.mjs')` | 函数体内的动态导入，基准为 `node/` 目录 | `await import('./local.mjs')` |

Node 标准全局（`process`、`Buffer`、`fetch`、`console`、定时器等）也直接可用。`node.require`/`node.import` 与动态 `import()` 的解析基准是有效数据目录下的 `node/` 子目录；把 `npm install` 的包放在这里即可加载，无需改插件源码。插件不自动安装包，也不自动重建原生模块。为了使用完整 Node 能力，Node 模式没有 `ctx.request` 的地址/大小保护，且不受 DSH 工具的文件沙箱或审批规则约束。

### `ctx.request(options)`

只支持 `GET` 和 `POST`；`url` 必须是绝对地址。支持的选项：

| 选项 | 说明 |
|---|---|
| `method` | `'GET'`（默认）或 `'POST'` |
| `url` | 绝对地址；默认要求 HTTPS 公网域名 |
| `headers` | 请求头对象（最多 16 项） |
| `query` | 查询参数对象（最多 16 项），会编码进 URL |
| `body` | 请求体；对象会 JSON 序列化，也可传字符串；大小有上限 |
| `acceptTextJson` | 设为 `true` 时，允许 `text/plain` 响应体包含有效 JSON（例如 wttr.in）；其他响应仍按 JSON 要求校验 |
| `sign` | 可选的签名配置：`{ scheme, credentials, options }`；支持 `volc-v4`、`aws-v4`、`hmac-auth`、`basic` |

请求安全的默认行为：

- 默认仅 HTTPS；只有在设置页勾选「允许 HTTP」后才接受 HTTP。打开此开关会降低安全性，只应在本机可信网络中临时使用。
- 发起前解析域名，拒绝回环地址、内网地址、链路本地地址和云元数据地址；不跟随重定向。
- 默认超时 8000 毫秒，默认响应体上限 256 KiB。
- 响应必须是 JSON（或显式允许的 `text/plain` 有效 JSON）。失败会抛出带稳定错误码的错误对象，例如 `missing-param`、`missing-credential`、`http-error`、`not-json`、`invalid-url`、`timeout`、`redirect`、`private-address`。
- 不要把凭据直接写进脚本。需要用密钥时，把平台参数声明为 `secret`，在脚本里用 `await ctx.params.<key>` 读取；凭据的真实值由宿主凭证服务保存。

### `ctx.integration`

| 集成 | 可用函数 | 说明 |
|---|---|---|
| GitHub | `ctx.integration.github.stars(repo)`、`watchers(repo)`、`forks(repo)` | 接收 `owner/repo` 或 `/owner/repo`，从 GitHub 公开 API 读取数字字段；未认证时每小时 60 次额度。`watchers` 使用 GitHub 的 `watchers_count` 兼容字段 |
| DeepSeek | `ctx.integration.dsh.balance(includeBonus?)`、`ctx.integration.dsh.usage(scope, window, metric, keyId?)` | 使用宿主已登录账号的会话读取余额和用量。用量 `scope` 可为 `account`（所有 Key）、`dsh`（Harness Key）或 `key`（单个 `tracking_id`，此时传入 `keyId`）；`window` 为 `today` 或 `month`；`metric` 为 `cost` 或 `tokens` |
| 火山方舟 | `ctx.integration.ark.codingPlanUsage(window, measure)` | `window` 为 `session`（5 小时）、`weekly` 或 `monthly`；`measure` 为 `used`（已用量）或 `remaining`（剩余量）；返回 `{ value, limit, resetsAt }`。需要方舟平台模板中的 AK/SK 控制面只读凭据 |

DeepSeek 的 `account` 范围**已经包含** Harness Key，两条读数不要相加，否则会重复计算。余额和用量属于账号会话能力：未登录会显示为未配置；用量接口是平台私有接口，可能随 DeepSeek 平台更新而变化。余额/今日消费为 0 和“读取失败”是两种不同状态。

### `ctx.util`

`ctx.util` 聚合了可在沙箱内直接调用的白名单工具：

- **格式化** `ctx.util.format`：`currency(value, symbol?)`、`compact(value)`、`percent(value, decimals?)`、`template(template, fields)`。
- **正则** `ctx.util.regex`：`test`、`match`、`matchAll`、`groups`、`replace`、`split`、`numbers`、`escape`。其中 `numbers(text)` 能从文本中提取带符号的整数、小数、千分位和科学计数法数字。
- **哈希/编码/时间**：`md5`、`sha256`、`hmac`、`base64`、`urlencode`、`formatTime`、`now`。
- **转换与集合**：`number`、`text`、`boolean`、`maybeNumber`、`sort`、`join`、`sum`、`randomInt`。
- **宿主快捷函数**：`ctx.util.getIp()`、`ctx.util.ipToLocation()`、`ctx.util.hostInfo(field)` 等；通常直接读取 `ctx.system.*` 更直观。
- 还有迁移兼容用的低层工具 `error`、`extract`、`requireParam`、`requireEnv`；新脚本可以优先使用平台参数读取和原生 JavaScript。



## 目录结构

```text
dsh-info-card/
├─ README.md                    README
├─ package.json                 包清单；入口、DSH 客户端与构建脚本
├─ cordis.patch.yml             Host 插件插入行（id: info-card）
├─ locale/                      中英文插件标题、描述和详情页入口
├─ docs/
│  ├─ DETAIL.md                 功能、设计与数据模型的详细说明
│  ├─ NODE-RUNTIME-VERIFICATION.md  Node 运行时与宿主验证记录
│  └─ PLATFORM-VERIFICATION.md  外部接口验证记录
├─ src/
│  ├─ index.ts                  Host 入口：迁移、预置安装、路由
│  ├─ host/                     存储、校验、调度、QuickJS/Node 运行时、请求守护、集成、模板
│  └─ client/                   Web 界面入口、页面、编辑器、卡片渲染、样式与 i18n
├─ lib/
│  ├─ index.js                  构建后的 Host 产物
│  ├─ client.js                 构建后的 Client 产物
│  └─ node-runner.js            构建后的 Node 子进程入口
├─ data/                        运行时数据目录（metrics.json、layout.json 及备份）
├─ scripts/                     构建与辅助脚本
└─ tests/                       Node 测试与 fixtures
```

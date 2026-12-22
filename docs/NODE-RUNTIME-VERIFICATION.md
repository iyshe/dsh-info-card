# Node runtime verification

Checked on 2026-12-22 on Windows.

## Available runtimes

- Desktop installation: `D:\app\deepseek-harness\install\DeepSeek Harness.exe`, Electron `44.11.5`, embedded Node `v24.22.3`.
- Plain Node CLI: `node` from `PATH`, `v24.19.0` (also the runtime used by `pnpm test`).

## Electron-as-Node probe

1. Launched an IPC probe through `DeepSeek Harness.exe` with `ELECTRON_RUN_AS_NODE=1`.
2. The probe forked the built `lib/node-runner.js` with `execArgv: ['--max-old-space-size=256']`, a JSON-compatible IPC channel, and the environment variable already set. The runner returned `{ type: 'done', ok: true, value: true }` for a compile-only validation request.
3. The probe then dynamically imported `src/host/core/node-script-runtime.ts` inside Electron's Node and ran a real value script through the host manager. It returned `v24.22.3 function` for a function using `process.version` and `typeof node.require`.
4. Plain Node runs the same Node-mode test suite, including `node.require`, `node.import`, direct dynamic import, `ctx` RPC, timeout/cancel and concurrency checks.

No shell is used for either launch path: the host passes the current executable and `ELECTRON_RUN_AS_NODE=1` for Electron, or uses the current Node executable directly.

## Real DSH CLI host

An isolated DSH profile (under the workspace's `.scratch` directory) was created from the default web profile, linked to this plugin, and configured with its own data directory. The DSH web host was started, and its private route was called with a browser session cookie:

1. `define` saved a `system` metadata item whose value function was `async function (ctx, node) { return process.version }` and whose Node color function returned `success`. The host reported the derived runtime as `node` for both functions.
2. `test` returned `status: ok`, value `v24.22.3`, color `success`.
3. A forced `refresh` returned the same value and color.
4. The host was stopped and started again. The persisted definition still reported both runtimes as `node`; a second refresh again returned `v24.22.3` and `success`.
5. The temporary item was removed and a final definitions response confirmed it was gone.

The real host listed `nodeModuleDir` as its isolated data directory's `node/` subdirectory. No live Desktop profile data was used for the Node definition; the Desktop GUI itself was not driven.

## Build and package

- `pnpm build` produced `lib/index.js`, `lib/client.js` and `lib/node-runner.js`.
- `pnpm build:check` passed.
- `npm pack --dry-run --json` includes `lib/node-runner.js`.
- `pnpm test` passed (569 tests), and `pnpm typecheck` passed after the runtime/editor changes.

## Limitation

The live Desktop GUI smoke test (saving a Node metric in the running window and reloading the app) could not be performed because Computer Use access to the DeepSeek Harness application was not granted. The Desktop runtime executable was exercised through Electron's Node mode and the real DSH CLI host completed the save/test/refresh/restart flow; browser/card presentation was covered by the existing render-smoke tests.

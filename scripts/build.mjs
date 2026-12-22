/**
 * Build both halves into lib/: the Host entry (ESM for Node) and the single
 * browser artifact the DSH client module system loads.
 *
 * Flags:
 *   --check   rebuild in memory and fail when either artifact is stale
 *   --watch   rebuild on source changes
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { watch } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { transform } from 'lightningcss'
import { findGlobalSelectors, processVendorCss } from './vendor-css.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const packagePath = join(root, 'package.json')
const hostEntry = join(root, 'src', 'index.ts')
const clientEntry = join(root, 'src', 'client', 'index.tsx')
const nodeRunnerEntry = join(root, 'src', 'host', 'node-runner.ts')
const libDir = join(root, 'lib')
const hostOut = join(libDir, 'index.js')
const clientOut = join(libDir, 'client.js')
const nodeRunnerOut = join(libDir, 'node-runner.js')
const srcDir = join(root, 'src')

const args = new Set(process.argv.slice(2))
const check = args.has('--check')
const watchMode = args.has('--watch')

/** Where the client factory ends; vendor styles are injected just before it. */
const CLIENT_FOOTER = '    return module.exports\n  },\n})\n'

/**
 * lightningcss reports each local class as a descriptor (`{ name, composes, … }`).
 * Consumers need the generated class name as a plain string, so map and sort the
 * keys here: a descriptor default export would turn every `className` into
 * `[object Object]`, and the unsorted map makes `--check` flaky between runs.
 */
export function classNamesFrom(exportsMap = {}) {
  return Object.fromEntries(
    Object.keys(exportsMap)
      .sort()
      .map(key => [key, exportsMap[key].name]),
  )
}

/** Compile `.module.css` to scoped classes plus the DSH style-ownership injection. */
export function cssModulesPlugin(pkgName) {
  return {
    name: 'dsh-css-modules',
    setup(build) {
      build.onLoad({ filter: /\.module\.css$/ }, async args => {
        const source = await readFile(args.path)
        const result = transform({
          filename: args.path,
          code: source,
          // Keep the plugin prefix and the readable local name so DOM review and
          // the substring checks in tests still work. `[local]` is required: a
          // pattern built only from `[name]`/`[hash]` collapses every class in a
          // file onto the same generated name.
          cssModules: { pattern: 'dsh-ip-[local]-[hash]' },
          minify: false,
        })
        const relativePath = relative(root, args.path).split(sep).join('/')
        const tagId = `${pkgName}/${relativePath}`
        return {
          loader: 'js',
          contents: `const css = ${JSON.stringify(result.code.toString())}
const tagId = ${JSON.stringify(tagId)}
if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') === null) {
  const tag = document.createElement('style')
  tag.dataset.plugin = ${JSON.stringify(pkgName)}
  tag.dataset.pluginCss = tagId
  tag.textContent = css
  document.head.appendChild(tag)
}
export default ${JSON.stringify(classNamesFrom(result.exports))}
`,
        }
      })
    },
  }
}

/**
 * Collect every stylesheet imported from node_modules so the client artifact
 * can inject one scoped stylesheet. Plain `.css` imports are otherwise loaded
 * as inert strings and never reach the document.
 */
function vendorCssPlugin(state) {
  return {
    name: 'dsh-vendor-css',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, async args => {
        if (!args.path.includes('node_modules')) return undefined
        state.files.set(args.path, await readFile(args.path, 'utf8'))
        return { loader: 'js', contents: 'export default ""' }
      })
    },
  }
}

/**
 * Build the injected vendor-stylesheet snippet, scoped to the plugin.
 * Files are concatenated in path order so the artifact stays byte-identical
 * across runs; module discovery order is not stable enough for `--check`.
 * @throws when a selector would still style the whole document
 */
export function vendorInjection(pkgName, files) {
  const scoped = processVendorCss([...files.keys()]
    .sort()
    .map(path => files.get(path))
    .join('\n'))
  const css = scoped.trim() === '' ? '' : transform({
    filename: 'vendor-arco.css',
    code: Buffer.from(scoped),
    minify: true,
  }).code.toString()
  if (css.trim() === '') return ''
  const offenders = findGlobalSelectors(css)
  if (offenders.length > 0) {
    throw new Error(`vendor css would style the whole document: ${offenders.slice(0, 5).join(', ')}`)
  }
  const tagId = `${pkgName}/vendor/arco.css`
  return `    /* vendor stylesheet, scoped by scripts/vendor-css.mjs */
    ;(function () {
      var css = ${JSON.stringify(css)}
      var tagId = ${JSON.stringify(tagId)}
      if (typeof document === 'undefined' || typeof document.createElement !== 'function' || document.head === undefined) return
      if (document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') !== null) return
      var tag = document.createElement('style')
      tag.dataset.plugin = ${JSON.stringify(pkgName)}
      tag.dataset.pluginCss = tagId
      tag.textContent = css
      document.head.appendChild(tag)
    })()
`
}

/** Insert the vendor stylesheet before the end of the client module factory. */
export function injectVendorStyles(pkgName, clientText, files) {
  const injection = vendorInjection(pkgName, files)
  if (injection === '') return clientText
  const marker = CLIENT_FOOTER.trimEnd()
  const index = clientText.lastIndexOf(marker)
  if (index < 0) {
    throw new Error('client bundle no longer ends with the expected factory footer')
  }
  const rest = clientText.slice(index + marker.length)
  return `${clientText.slice(0, index)}${injection}${marker}${rest}`
}

function configs(pkg, vendorState) {
  return [
    {
      absWorkingDir: root,
      entryPoints: [hostEntry],
      outfile: hostOut,
      bundle: true,
      write: false,
      platform: 'node',
      format: 'esm',
      target: ['node22'],
      legalComments: 'none',
      logLevel: 'silent',
      sourcemap: false,
    },
    {
      absWorkingDir: root,
      entryPoints: [clientEntry],
      outfile: clientOut,
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'cjs',
      target: ['chrome120'],
      jsx: 'automatic',
      minify: true,
      loader: { '.css': 'text' },
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [cssModulesPlugin(pkg.name), vendorCssPlugin(vendorState)],
      external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
      legalComments: 'none',
      logLevel: 'silent',
      sourcemap: false,
      banner: {
        js: `/* generated by scripts/build.mjs - do not edit; edit src/client/** and run pnpm build */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports`,
      },
      footer: { js: CLIENT_FOOTER },
    },
    {
      absWorkingDir: root,
      entryPoints: [nodeRunnerEntry],
      outfile: nodeRunnerOut,
      bundle: true,
      write: false,
      platform: 'node',
      format: 'esm',
      target: ['node22'],
      legalComments: 'none',
      logLevel: 'silent',
      sourcemap: false,
    },
  ]
}

/** Build all artifacts in memory and return their final text. */
async function generateAll() {
  const pkg = JSON.parse(await readFile(packagePath, 'utf8'))
  const vendorState = { files: new Map() }
  const [host, client, nodeRunner] = configs(pkg, vendorState)
  const [hostResult, clientResult, nodeRunnerResult] = await Promise.all([build(host), build(client), build(nodeRunner)])
  return {
    host: hostResult.outputFiles[0].text,
    client: injectVendorStyles(pkg.name, clientResult.outputFiles[0].text, vendorState.files),
    nodeRunner: nodeRunnerResult.outputFiles[0].text,
  }
}

async function writeAll() {
  const generated = await generateAll()
  await mkdir(libDir, { recursive: true })
  await Promise.all([
    writeFile(hostOut, generated.host),
    writeFile(clientOut, generated.client),
    writeFile(nodeRunnerOut, generated.nodeRunner),
  ])
  console.log(`built lib/index.js (${generated.host.length} bytes), lib/client.js (${generated.client.length} bytes), and lib/node-runner.js (${generated.nodeRunner.length} bytes)`)
}

async function checkAll() {
  const generated = await generateAll()
  let failed = false
  await Promise.all([
    ['lib/index.js', hostOut, generated.host],
    ['lib/client.js', clientOut, generated.client],
    ['lib/node-runner.js', nodeRunnerOut, generated.nodeRunner],
  ].map(async ([label, file, expected]) => {
    let current
    try {
      current = await readFile(file, 'utf8')
    } catch {
      console.error(`${label} is missing; run pnpm build`)
      failed = true
      return
    }
    if (current !== expected) {
      console.error(`${label} is stale: run pnpm build`)
      failed = true
    }
  }))
  if (failed) {
    process.exitCode = 1
    return
  }
  console.log('lib/index.js, lib/client.js and lib/node-runner.js are up to date')
}

const isCli = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  if (check) {
    await checkAll()
  } else if (watchMode) {
    await writeAll()
    let timer = null
    const schedule = () => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        writeAll().catch(error => console.error(`build failed: ${error.message}`))
      }, 150)
    }
    watch(srcDir, { recursive: true }, (_event, name) => {
      if (name && name.includes('node_modules')) return
      schedule()
    })
    console.log('watching src/index.ts and src/client')
  } else {
    await writeAll()
  }
}

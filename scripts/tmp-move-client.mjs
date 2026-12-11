import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const clientRoot = join(root, 'src', 'client')
const toPosix = value => value.split(sep).join('/')

const moves = {
  'src/client/cards/CardPopover.tsx': 'src/client/components/CardPopover/index.tsx',
  'src/client/cards/CardView.tsx': 'src/client/components/CardView/index.tsx',
  'src/client/cards/DockEntry.tsx': 'src/client/components/DockEntry/index.tsx',
  'src/client/cards/InfoPanel.tsx': 'src/client/components/InfoPanel/index.tsx',
  'src/client/cards/Metric.tsx': 'src/client/components/Metric/index.tsx',
  'src/client/cards/SlotStrip.tsx': 'src/client/components/SlotStrip/index.tsx',
  'src/client/cards/Stack.tsx': 'src/client/components/Stack/index.tsx',
  'src/client/cards/style.ts': 'src/client/components/style.ts',
  'src/client/CredentialField.tsx': 'src/client/components/CredentialField/index.tsx',
  'src/client/constants.ts': 'src/client/app/constants.ts',
  'src/client/format.ts': 'src/client/app/format.ts',
  'src/client/hooks.ts': 'src/client/app/hooks.ts',
  'src/client/i18n.ts': 'src/client/app/i18n.ts',
  'src/client/store.ts': 'src/client/app/store.ts',
  'src/client/styles.ts': 'src/client/app/styles.ts',
  'src/client/main.tsx': 'src/client/index.tsx',
  'src/client/pages/BuilderSection.tsx': 'src/client/pages/BuilderPage/index.tsx',
  'src/client/pages/MetricsPage.tsx': 'src/client/pages/MetricsPage/index.tsx',
  'src/client/pages/CardsPage.tsx': 'src/client/pages/CardsPage/index.tsx',
  'src/client/pages/SettingsPage.tsx': 'src/client/pages/SettingsPage/index.tsx',
  'src/client/pages/PanelPage.tsx': 'src/client/pages/PanelPage/index.tsx',
}

const files = [...Object.keys(moves), 'src/client/ui/Boundary.tsx', 'src/client/ui/controls.tsx', 'src/client/ui/preview.ts']
const oldToNew = new Map(Object.entries(moves))
const allOld = new Set(files)
const importPattern = /(['"])(\.{1,2}\/[^'"]+)\1/g

function resolveSpecifier(fromFile, specifier) {
  return toPosix(resolve(dirname(join(root, fromFile)), specifier).slice(root.length + 1))
}

function rewrite(source, oldFile, newFile) {
  return source.replace(importPattern, (match, quote, specifier) => {
    const oldTarget = resolveSpecifier(oldFile, specifier)
    if (!allOld.has(oldTarget) && !oldToNew.has(oldTarget)) return match
    const newTarget = oldToNew.get(oldTarget) ?? oldTarget
    let next = toPosix(relative(dirname(join(root, newFile)), join(root, newTarget)))
    if (!next.startsWith('.')) next = `./${next}`
    return `${quote}${next}${quote}`
  })
}

for (const oldFile of files) {
  if (!oldToNew.has(oldFile)) continue
  const newFile = oldToNew.get(oldFile)
  const source = await readFile(join(root, oldFile), 'utf8')
  const output = rewrite(source, oldFile, newFile)
  const target = join(root, newFile)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, output, 'utf8')
  if (oldFile !== newFile) await unlink(join(root, oldFile))
  console.log(`${oldFile} -> ${newFile}`)
}

for (const oldFile of files) {
  if (oldToNew.has(oldFile)) continue
  const source = await readFile(join(root, oldFile), 'utf8')
  const output = rewrite(source, oldFile, oldFile)
  if (output !== source) {
    await writeFile(join(root, oldFile), output, 'utf8')
    console.log(`rewrote imports in ${oldFile}`)
  }
}

// Tests and build config reference the old paths; map them as well.
for (const relativeFile of ['scripts/build.mjs']) {
  const file = join(root, relativeFile)
  const source = await readFile(file, 'utf8')
  let output = source.replace("'src', 'client', 'main.tsx'", "'src', 'client', 'index.tsx'")
  await writeFile(file, output, 'utf8')
}
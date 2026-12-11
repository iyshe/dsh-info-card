import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const root = process.cwd()
const client = join(root, 'src', 'client')
const css = await readFile(join(client, 'app', 'global.css'), 'utf8')

async function walk(dir, found = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) await walk(file, found)
    else if (entry.name.endsWith('.tsx')) found.push(file)
  }
  return found
}

const usage = new Map()
for (const file of await walk(client)) {
  if (file.includes('Boundary')) continue
  const text = await readFile(file, 'utf8')
  for (const match of text.matchAll(/dsh-ip-[a-zA-Z0-9-]+/g)) {
    if (!usage.has(match[0])) usage.set(match[0], new Set())
    usage.get(match[0]).add(relative(client, file))
  }
}

const rules = []
for (const line of css.split(/\r?\n/)) {
  const trimmed = line.trim()
  if (trimmed === '') continue
  const classes = [...trimmed.matchAll(/\.(dsh-ip-[a-zA-Z0-9-]+)/g)].map(item => item[1])
  if (classes.length === 0) continue
  const files = new Set()
  for (const name of classes) for (const file of usage.get(name) ?? []) files.add(file)
  rules.push({ line, selector: trimmed.split('{')[0].trim(), classes, files, atRule: trimmed.startsWith('@') })
}

const global = new Set()
for (const rule of rules) {
  if (rule.atRule || rule.files.length !== 1) for (const name of rule.classes) global.add(name)
}
let changed = true
while (changed) {
  changed = false
  for (const rule of rules) {
    if (!rule.classes.some(name => global.has(name))) continue
    for (const name of rule.classes) {
      if (!global.has(name)) { global.add(name); changed = true }
    }
  }
}

const byFile = new Map()
for (const rule of rules) {
  if (rule.atRule || rule.classes.some(name => global.has(name))) continue
  const file = rule.files[0]
  if (!byFile.has(file)) byFile.set(file, [])
  byFile.get(file).push(rule)
}

for (const [file, list] of [...byFile].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`\n## ${file} (${list.length})`)
  for (const rule of list) console.log(`   ${rule.line}`)
}
console.log('\nglobal classes:', [...global].sort().join(', '))
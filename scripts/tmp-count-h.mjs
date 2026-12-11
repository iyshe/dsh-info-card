import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const root = process.cwd()
const client = join(root, 'src', 'client')

async function walk(dir, found = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) await walk(file, found)
    else if (/\.(js|ts|tsx)$/.test(entry.name)) found.push(file)
  }
  return found
}

for (const file of await walk(client)) {
  const text = await readFile(file, 'utf8')
  const count = (text.match(/\bh\(/g) ?? []).length
  if (count > 0) console.log(`${relative(client, file)}: ${count}`)
}
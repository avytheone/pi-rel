import { mkdir, realpath, symlink } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const project = await realpath(process.argv[2] ?? '.')
const dir = join(project, '.pi', 'extensions')
const target = join(dir, 'pi-rel')
const src = resolve(import.meta.dirname, '../src')
await mkdir(dir, { recursive: true })
try {
  await symlink(relative(await realpath(dir), src), target, 'dir')
} catch (error) {
  if (error.code !== 'EEXIST' || (await realpath(target)) !== src) throw error
}
console.log(`pi-rel: ${target} -> ${src}`)
console.log('Run in the project: pi -e ./.pi/extensions/pi-rel')

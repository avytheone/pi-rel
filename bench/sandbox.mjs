import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { mkdtempSync, openSync, writeFileSync, closeSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

// Classic seccomp BPF on Linux x86-64. Only allow new AF_UNIX sockets.
// Reject non-native syscall architectures, x32, and io_uring_setup.
function filter() {
  if (process.arch !== 'x64' || process.platform !== 'linux') throw Error('Need Linux x86-64')
  const instructions = [
    [32, 0, 0, 4],
    [21, 1, 0, 0xc000003e],
    [6, 0, 0, 0x80000000],
    [32, 0, 0, 0],
    [53, 4, 0, 0x40000000],
    [21, 3, 0, 425],
    [21, 0, 3, 41],
    [32, 0, 0, 16],
    [21, 1, 0, 1],
    [6, 0, 0, 0x50001],
    [6, 0, 0, 0x7fff0000],
  ]
  const b = Buffer.alloc(instructions.length * 8)
  instructions.forEach(([op, t, f, k], i) => {
    b.writeUInt16LE(op, i * 8)
    b[i * 8 + 2] = t
    b[i * 8 + 3] = f
    b.writeUInt32LE(k, i * 8 + 4)
  })
  return b
}
export function isolated(work, mounts, env, args, seconds) {
  const tmp = mkdtempSync(join(tmpdir(), 'rel-bpf-')),
    file = join(tmp, 'filter')
  writeFileSync(file, filter())
  const fd = openSync(file, 'r')
  rmSync(tmp, { recursive: true })
  const flags = [
    '--unshare-pid',
    '--unshare-ipc',
    '--die-with-parent',
    '--new-session',
    '--ro-bind',
    '/usr',
    '/usr',
    '--symlink',
    'usr/bin',
    '/bin',
    '--symlink',
    'usr/lib',
    '/lib',
    '--symlink',
    'usr/lib64',
    '/lib64',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    '--dir',
    '/home',
    '--ro-bind',
    process.execPath,
    '/bin-node/node',
    ...(env.REL_VERIFY ? ['--ro-bind'] : ['--bind']),
    work,
    '/work',
    ...mounts.flatMap(([src, dst]) => [
      ['/home', '/agent'].includes(dst) ? '--bind' : '--ro-bind',
      src,
      dst,
    ]),
    '--seccomp',
    '3',
    '--chdir',
    '/work',
    '--',
    '/bin-node/node',
    ...args,
  ]
  const child = spawn('timeout', ['-k', '3s', seconds + 's', 'bwrap', ...flags], {
    env: { PATH: '/bin-node:/usr/bin:/bin', HOME: '/home', LANG: 'C.UTF-8', ...env },
    stdio: ['ignore', 'pipe', 'pipe', fd],
  })
  closeSync(fd)
  return new Promise((resolve, reject) => {
    let out = '',
      err = ''
    child.stdout.setEncoding('utf8').on('data', (s) => {
      if (out.length < 12e6) out += s
    })
    child.stderr.setEncoding('utf8').on('data', (s) => {
      if (err.length < 12000) err += s
    })
    child.on('error', reject)
    child.on('close', (exit) => resolve({ out, err, exit }))
  })
}

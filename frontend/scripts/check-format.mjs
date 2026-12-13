import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import prettier from 'prettier'
import batches from '../format-deferred.json' with { type: 'json' }

// Include local additions before staging. A clean CI checkout only has tracked files.
const roots = ['src', 'scripts', 'e2e', 'vite.config.ts', 'playwright.config.ts', 'eslint.config.js']
const files = new Set(
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => /\.(ts|vue|m?js)$/.test(file)),
)

const deferred = new Set()
for (const { batch, reason, files: paths } of batches) {
  if (!batch?.trim() || !reason?.trim() || !paths.length) throw Error('暂缓项需要批次、原因和文件')
  for (const file of paths) {
    if (!files.has(file) || deferred.has(file)) throw Error('无效或重复的暂缓路径 ' + file)
    deferred.add(file)
  }
}

const counts = {}
for (const file of files) {
  const key = (file.includes('/') ? file.split('/')[0] : 'config') + ' ' + extname(file)
  const row = (counts[key] ??= { total: 0, checked: 0, deferred: 0 })
  row.total++
  // Git may check out LF blobs as CRLF on Windows.
  const source = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n')
  const formatted = await prettier.check(source, { ...(await prettier.resolveConfig(file)), filepath: file })
  if (deferred.has(file)) {
    row.deferred++
    if (!formatted) continue
    console.error('文件已符合规范，请从 format-deferred.json 移除 ' + file)
  } else {
    row.checked++
    if (formatted) continue
    console.error('Prettier 格式不符 ' + file)
  }
  process.exitCode = 1
}
console.table(counts)
console.log('Prettier 检查 %d 个文件，暂缓 %d 个', files.size - deferred.size, deferred.size)

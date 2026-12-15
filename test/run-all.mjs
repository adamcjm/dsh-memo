// npm test — run every test file sequentially in clean child processes.
//
// Existing host tests use fixed /tmp directories, and the browser tests create real
// jsdom/Chrome instances, so sequential isolation avoids collisions while still
// covering every test *.mjs in this directory (including client-precheck.mjs).
import { readdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const files = (await readdir(HERE))
  .filter((file) => file.endsWith('.mjs') && file !== 'run-all.mjs')
  .sort()

function runOne(file) {
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(process.execPath, [join(HERE, file)], {
      cwd: ROOT,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', (error) => {
      resolve({ file, code: 1, signal: null, ms: Date.now() - started, stdout, stderr: stderr + '\n' + error.message })
    })
    child.on('close', (code, signal) => {
      resolve({ file, code: code ?? 1, signal, ms: Date.now() - started, stdout, stderr })
    })
  })
}

let totalPassed = 0
let totalFailed = 0
let failedFiles = 0
let skippedTests = 0
const rows = []

for (const file of files) {
  const result = await runOne(file)
  const matches = [...result.stdout.matchAll(/(\d+)\s*通过\s*\/\s*(\d+)\s*失败/g)]
  const last = matches.at(-1)
  const passed = last ? Number(last[1]) : 0
  const failed = last ? Number(last[2]) : 0
  totalPassed += passed
  totalFailed += failed
  const skipped = !last && result.code === 0 && /跳过|skip/i.test(result.stdout)
  if (skipped) skippedTests++
  if (result.code !== 0 || failed > 0) failedFiles++
  rows.push({ file, code: result.code, passed, failed, skipped, ms: result.ms })

  console.log(`\n===== ${file} =====`)
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.code !== 0) console.log(`[runner] ${file} exited with code ${result.code}${result.signal ? ' signal ' + result.signal : ''}`)
}

console.log('\n' + '='.repeat(64))
console.log('测试汇总')
for (const row of rows) {
  const status = row.code === 0 && row.failed === 0 ? (row.skipped ? '跳过' : '通过') : '失败'
  const detail = row.skipped ? '环境缺少可选依赖' : `${row.passed} 项通过 / ${row.failed} 项失败`
  console.log(`  ${status}  ${row.file.padEnd(30)} ${detail}  (${(row.ms / 1000).toFixed(1)}s)`)
}
console.log(`\n共 ${files.length} 个测试文件：${files.length - failedFiles - skippedTests} 通过，${skippedTests} 跳过，${failedFiles} 失败`)
console.log(`断言/检查合计：${totalPassed} 通过 / ${totalFailed} 失败`)
process.exit(failedFiles === 0 && totalFailed === 0 ? 0 : 1)

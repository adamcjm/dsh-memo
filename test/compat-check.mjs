// DSH 0.4.0-alpha.1 compatibility contract for @adamcjm/dsh-memo 0.3.1
//
// Covers the surfaces this plugin relies on in DSH 0.4.0-alpha.1:
//   - engines.dsh / package metadata and the actual SemVer matching behavior
//   - host plugin still injects webServer and registers both prefix routes with
//     explicit auth: 'required' (WebServer defaults to required since 0.2.2-rc.2)
//   - client manifest/exports point at the zero-build loader bundle
import { readFile, access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { apply } from '../lib/index.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

let pass = 0
let fail = 0
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' → ' + extra : ''}`) }
}

console.log('DSH 0.4.0-alpha.1 compatibility contract\n')

console.log('[1] Package metadata / engines.dsh')
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
const lock = JSON.parse(await readFile(join(ROOT, 'package-lock.json'), 'utf8'))
check('package version is 0.3.1', pkg.version === '0.3.1', pkg.version)
check('package-lock root version is 0.3.1', lock.version === '0.3.1' && lock.packages[''].version === '0.3.1')
check('engines.dsh declares ^0.4.0-alpha.1', pkg.engines?.dsh === '^0.4.0-alpha.1', pkg.engines?.dsh)
check('Node engine retained for node:sqlite', pkg.engines?.node === '>=22.5.0', pkg.engines?.node)
check('npm test script is wired', typeof pkg.scripts?.test === 'string' && pkg.scripts.test.length > 0, pkg.scripts?.test)
check('runtime remains dependency-free', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0)

const range = pkg.engines?.dsh || ''
const accepted = ['0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0', '0.4.9']
const rejected = ['0.4.0-alpha.0', '0.4.1-alpha.1', '0.3.0-rc.2', '0.3.0', '0.3.9', '0.5.0-alpha.1', '0.5.0']
check('SemVer accepts 0.4.0-alpha.1, later 0.4.0 prereleases and 0.4.x releases',
  accepted.every((v) => semver.satisfies(v, range)), accepted.map((v) => `${v}:${semver.satisfies(v, range)}`).join(' '))
check('SemVer rejects older prereleases, 0.4.1 prereleases, 0.3.x and 0.5.x',
  rejected.every((v) => !semver.satisfies(v, range)), rejected.map((v) => `${v}:${semver.satisfies(v, range)}`).join(' '))

console.log('\n[2] Bundle / Client manifest')
check('host main and client exports retained',
  pkg.main === 'lib/index.js' && pkg.exports?.['.'] === './lib/index.js' && pkg.exports?.['./client'] === './lib/client.js')
check('dsh bundle patch export retained', pkg.dsh?.bundle?.patch === './cordis.patch.yml' && pkg.exports?.['./cordis.patch.yml'] === './cordis.patch.yml')
check('dsh.client still targets web with empty external inject', pkg.dsh?.client?.platform === 'web' && Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.length === 0)
await access(join(ROOT, 'lib', 'client.js'))
await access(join(ROOT, 'cordis.patch.yml'))
check('manifest targets exist on disk', true)
const clientCode = await readFile(join(ROOT, 'lib', 'client.js'), 'utf8')
check('client registers through window.__ModuleLoader__.load({ id, factory })',
  /window\.__ModuleLoader__\.load\(\{/.test(clientCode) && /id:\s*'@adamcjm\/dsh-memo'/.test(clientCode) && /factory:\s*\(require\)/.test(clientCode))
check('client plugin injects only slots + locale (theme comes from CSS variables)',
  /exports\.inject = \['slots', 'locale'\]/.test(clientCode))

console.log('\n[3] Host routes / WebServer 0.4.0-alpha.1 contract')
const routes = []
const disposers = []
let routeEffectCaptured = false
apply({
  logger: { info() {}, warn() {}, error() {} },
  webServer: {
    register(route) {
      routes.push(route)
      return () => {
        const index = routes.indexOf(route)
        if (index >= 0) routes.splice(index, 1)
      }
    },
  },
  effect(fn) {
    // Only materialize the first effect (route registration), staying completely offline.
    if (!routeEffectCaptured) {
      routeEffectCaptured = true
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    }
    return () => {}
  },
}, { dataDir: '/tmp/dsh-memo-compat-not-created', repo: '', pushDebounceMs: 0 })

check('apply() injects webServer and registers exactly two routes', routes.length === 2, `got ${routes.length}`)
const apiRoute = routes.find((route) => route.path === '/memo/api')
const attachRoute = routes.find((route) => route.path === '/memo/attach')
check('API route is prefix /memo/api with handler', apiRoute?.kind === 'prefix' && typeof apiRoute?.handler === 'function')
check('attachment route is prefix /memo/attach with handler', attachRoute?.kind === 'prefix' && typeof attachRoute?.handler === 'function')
check('API route explicitly declares auth: required (DSH 0.4.0-alpha.1 WebRoute)', apiRoute?.auth === 'required', String(apiRoute?.auth))
check('attachment route explicitly declares auth: required (DSH 0.4.0-alpha.1 WebRoute)', attachRoute?.auth === 'required', String(attachRoute?.auth))

for (const dispose of disposers.reverse()) {
  try { dispose() } catch { /* isolated route cleanup */ }
}
check('disposing the effect releases both routes', routes.length === 0, `left ${routes.length}`)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)

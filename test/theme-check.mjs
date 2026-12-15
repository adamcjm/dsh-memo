// DSH 0.3.0-rc.2 双主题回归（jsdom + React 真实挂载，不需要运行 DSH / Chrome）
//
// 注入的 token 值来自安装版 @deepseek-ai/dsh-client-ui-theme@0.3.0-rc.2 的
// design-platform.css / gradient-shadow-text.css / focus.css（见 fixtures）。
// 本测试会：
//   1. 加载真实 lib/client.js，渲染侧边栏主面板、卡片、输入框、标签、按钮、
//      toast、编辑态、modal、图片预览、拖拽态等关键 UI；
//   2. 在 light 与 dark 下分别解析实际生效的 CSS 变量、color-mix 与透明叠加，
//      使用 WCAG 2.x 公式计算文字与控件对比度；
//   3. 不重挂载面板，只切换宿主发布的 body[data-ds-dark-theme] / token，验证同一
//      DOM 节点与同一个 <style> 标签会即时换色，确保未缓存主题或写死配色。
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const req = createRequire(import.meta.url)

let JSDOM
try { ({ JSDOM } = req('jsdom')) } catch {
  console.error('需要 jsdom 才能运行双主题测试；请先执行 npm install')
  process.exit(2)
}

let React, ReactDOMClient
try {
  React = req('react')
  ReactDOMClient = req('react-dom/client')
} catch (error) {
  console.error('需要 react / react-dom 才能运行双主题测试；请先执行 npm install')
  process.exit(2)
}

const THEME = JSON.parse(await readFile(join(HERE, 'fixtures', 'dsh-0.3.0-rc.2-theme.json'), 'utf8'))
const CODE = await readFile(join(HERE, '..', 'lib', 'client.js'), 'utf8')
const DEMOS = await Promise.all(['docs/demo.html', 'docs/demo-en.html'].map(async (file) => ({
  file,
  html: await readFile(join(HERE, '..', file), 'utf8'),
})))

let pass = 0
let fail = 0
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' → ' + extra : ''}`) }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* ------------------------------------------------------------------ *
 * CSS 颜色解析：var() / color-mix(in srgb) / rgb(a) / 透明叠加 / WCAG 对比度
 * ------------------------------------------------------------------ */

function splitTopLevel(text, delimiter = ',') {
  const parts = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === delimiter && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function closingParen(text, openIndex) {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  throw new Error('unbalanced parentheses in: ' + text)
}

function resolveVars(value, env, stack = []) {
  let out = ''
  let i = 0
  while (i < value.length) {
    const at = value.indexOf('var(', i)
    if (at < 0) { out += value.slice(i); break }
    out += value.slice(i, at)
    const end = closingParen(value, at + 3)
    const inner = value.slice(at + 4, end)
    const comma = (() => {
      let depth = 0
      for (let k = 0; k < inner.length; k++) {
        if (inner[k] === '(') depth++
        else if (inner[k] === ')') depth--
        else if (inner[k] === ',' && depth === 0) return k
      }
      return -1
    })()
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim()
    const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim()
    if (stack.includes(name)) throw new Error('cyclic CSS var: ' + name)
    let replacement = env[name]
    if (replacement === undefined) {
      if (fallback === undefined) throw new Error('unresolved CSS var: ' + name)
      replacement = fallback
    }
    out += resolveVars(replacement, env, stack.concat(name))
    i = end + 1
  }
  return out
}

const rgba = (r, g, b, a = 1) => ({ r, g, b, a })

function parseColor(value, env) {
  const s = resolveVars(value, env).trim()
  const lower = s.toLowerCase()
  if (lower === 'transparent') return rgba(0, 0, 0, 0)
  if (lower === 'white') return rgba(255, 255, 255, 1)
  if (lower === 'black') return rgba(0, 0, 0, 1)
  if (s.startsWith('#')) {
    let hex = s.slice(1)
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((c) => c + c).join('')
    const n = (i) => parseInt(hex.slice(i, i + 2), 16)
    return rgba(n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1)
  }
  if (/^rgba?\(/i.test(s)) {
    const inner = s.slice(s.indexOf('(') + 1, -1).trim()
    let channels
    let alphaText
    if (inner.includes('/')) {
      ;[channels, alphaText] = inner.split('/').map((x) => x.trim())
    } else {
      channels = inner
    }
    const nums = channels.split(/[\s,]+/).filter(Boolean)
    if (alphaText === undefined && nums.length === 4) alphaText = nums.pop()
    const alpha = alphaText === undefined
      ? 1
      : alphaText.endsWith('%') ? parseFloat(alphaText) / 100 : parseFloat(alphaText)
    return rgba(Number(nums[0]), Number(nums[1]), Number(nums[2]), alpha)
  }
  if (/^color-mix\(/i.test(s)) {
    const inner = s.slice(s.indexOf('(') + 1, -1)
    const parts = splitTopLevel(inner).map((x) => x.trim())
    if (!/^in\s+srgb$/i.test(parts[0]) || parts.length !== 3) throw new Error('unsupported color-mix: ' + s)
    const parseStop = (stop) => {
      const pct = stop.match(/\s+([0-9.]+)%\s*$/)
      if (!pct) return { color: stop.trim(), weight: undefined }
      return { color: stop.slice(0, pct.index).trim(), weight: Number(pct[1]) }
    }
    const a = parseStop(parts[1])
    const b = parseStop(parts[2])
    let wa = a.weight
    let wb = b.weight
    if (wa === undefined && wb === undefined) { wa = 50; wb = 50 }
    else if (wa === undefined) wa = 100 - wb
    else if (wb === undefined) wb = 100 - wa
    const sum = wa + wb
    if (!(sum > 0)) throw new Error('invalid color-mix weights: ' + s)
    const ca = parseColor(a.color, env)
    const cb = parseColor(b.color, env)
    const ka = wa / sum
    const kb = wb / sum
    const alpha = ca.a * ka + cb.a * kb
    if (alpha === 0) return rgba(0, 0, 0, 0)
    const premul = (x, y) => (x * ca.a * ka + y * cb.a * kb) / alpha
    return rgba(premul(ca.r, cb.r), premul(ca.g, cb.g), premul(ca.b, cb.b), alpha)
  }
  throw new Error('unsupported color: ' + s)
}

function composite(fg, bg) {
  const a = fg.a
  return rgba(
    fg.r * a + bg.r * (1 - a),
    fg.g * a + bg.g * (1 - a),
    fg.b * a + bg.b * (1 - a),
    1,
  )
}

function luminance(c) {
  const lin = (v) => {
    const x = v / 255
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
}

function contrastRatio(fg, bg) {
  const top = fg.a < 1 ? composite(fg, bg) : fg
  const l1 = luminance(top)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/* ------------------------------------------------------------------ *
 * DOM 与真实样式表
 * ------------------------------------------------------------------ */

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
const { document } = window
const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
define('window', window)
define('document', document)
define('navigator', window.navigator)
define('HTMLElement', window.HTMLElement)
define('Element', window.Element)
define('Node', window.Node)
define('getComputedStyle', window.getComputedStyle.bind(window))
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0)
globalThis.cancelAnimationFrame = (id) => clearTimeout(id)

const tokenCss = (map) => Object.entries(map)
  .filter(([name]) => name.startsWith('--dsw-'))
  .map(([name, value]) => `${name}:${value}`)
  .join(';')

// 与 DSH ui-theme 相同的发布方式：浅色值在 body，深色值挂在 body[data-ds-dark-theme]。
const hostTheme = document.createElement('style')
hostTheme.id = 'host-theme-0.3.0-rc.2'
hostTheme.textContent = `body{${tokenCss(THEME.light)}}body[data-ds-dark-theme]{${tokenCss(THEME.dark)}}`
document.head.appendChild(hostTheme)

const today = new Date().toISOString()
const IMAGE = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#4d6bfe"/></svg>')
const ITEMS = [
  {
    id: 'memo-pinned', body: '置顶待处理备忘录 #需求变更', done: false, pinned: true, source: '', dueAt: '',
    createdAt: today, updatedAt: today, rev: 1, tags: ['需求变更'],
    attachments: [{ id: 'att-1', name: 'shot.svg', url: IMAGE, mime: 'image/svg+xml' }],
  },
  {
    id: 'memo-done', body: '已经完成的备忘录 #归档', done: true, pinned: false, source: '', dueAt: '',
    createdAt: today, updatedAt: today, rev: 1, tags: ['归档'], attachments: [],
  },
  {
    id: 'memo-open', body: '普通待处理备忘录', done: false, pinned: false, source: '', dueAt: '',
    createdAt: today, updatedAt: today, rev: 1, tags: [], attachments: [],
  },
]
const TAGS = [{ name: '需求变更', count: 1 }, { name: '归档', count: 1 }]
let syncMode = 'ok'
let listShouldFail = false

define('fetch', async (url) => {
  const method = String(url).split('/memo/api/')[1]
  const ok = (value) => ({ ok: true, json: async () => ({ ok: true, value }) })
  if (method === 'bootstrap') {
    return ok({
      items: ITEMS,
      tags: TAGS,
      stats: { total: 3, todo: 2, done: 1, withImage: 1 },
      sync: { hasToken: false, repo: '', lastError: '', lastPushAt: '' },
      config: { repo: '' },
      defaultTags: [],
    })
  }
  if (method === 'list') {
    if (listShouldFail) return { ok: true, json: async () => ({ ok: false, error: '模拟读取失败' }) }
    return ok({ items: ITEMS })
  }
  if (method === 'tags') return ok({ tags: TAGS })
  if (method === 'sync') {
    if (syncMode === 'err') return { ok: true, json: async () => ({ ok: false, error: '模拟同步失败' }) }
    return ok({ sync: { hasToken: false, repo: '', lastError: '', lastPushAt: '' }, result: { committed: true, pushed: false } })
  }
  return ok({})
})

let registered = null
window.__ModuleLoader__ = { load: (mod) => { registered = mod } }
new Function('window', 'document', 'fetch', CODE)(window, document, globalThis.fetch)
if (!registered) throw new Error('dsh-memo client bundle did not register a factory')

const ex = registered.factory((name) => {
  if (name === 'react') return React
  throw new Error('unexpected module request: ' + name)
})
const registrations = []
let dictionary = null
const effectDisposers = []
ex.apply({
  effect: (fn) => {
    const dispose = fn()
    if (typeof dispose === 'function') effectDisposers.push(dispose)
    return dispose
  },
  locale: {
    register: (ns, dict) => { dictionary = dict; return () => {} },
    bind: () => (key) => (dictionary && dictionary.zh && dictionary.zh[key]) || key,
  },
  slots: {
    inject: (name, cb) => { cb(); return () => {} },
    register: (options, Component) => { registrations.push({ options, Component }); return () => {} },
  },
})
const Panel = registrations.find((entry) => entry.options.name === 'main')?.Component
if (!Panel) throw new Error('dsh-memo did not register the main panel')

const pluginStyle = document.querySelector('style[data-dsh-memo]')
if (!pluginStyle) throw new Error('dsh-memo did not install its stylesheet')
const PLUGIN_CSS = pluginStyle.textContent

const root = ReactDOMClient.createRoot(document.getElementById('root'))
root.render(React.createElement(Panel))

async function waitFor(predicate, label, timeout = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (predicate()) return true
    await sleep(20)
  }
  throw new Error('timeout waiting for ' + label)
}

await waitFor(() => document.querySelectorAll('.dm-card').length === 3, 'memo cards')

const currentEnv = () => document.body.hasAttribute('data-ds-dark-theme') ? THEME.dark : THEME.light
const q = (selector) => document.querySelector(selector)
const requireEl = (selector) => {
  const el = q(selector)
  if (!el) throw new Error('missing element ' + selector)
  return el
}

function effectiveColor(el, env) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const raw = window.getComputedStyle(node).getPropertyValue('color').trim()
    if (raw && raw !== 'inherit' && !/^currentcolor$/i.test(raw) && raw !== 'canvastext' && raw !== 'buttontext') {
      return parseColor(raw, env)
    }
  }
  throw new Error('no color resolved for ' + el.className)
}

function effectiveBackground(el, env) {
  const chain = []
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) chain.unshift(node)
  const canvas = parseColor(env['--dsw-alias-bg-base'], env)
  let bg = canvas
  for (const node of chain) {
    const st = window.getComputedStyle(node)
    let raw = st.getPropertyValue('background').trim()
    if (!raw || raw === 'none') raw = st.getPropertyValue('background-color').trim()
    if (!raw || raw === 'none' || raw === 'initial') continue
    if (/gradient\(|url\(/i.test(raw)) continue
    const layer = parseColor(raw, env)
    bg = composite(layer, bg)
  }
  return bg
}

const textRatio = (el, env) => contrastRatio(effectiveColor(el, env), effectiveBackground(el, env))

// 逐条解析插件 CSS，供 jsdom 不完整支持的 border/伪元素/禁用态断言使用。
const RULES = []
for (const line of PLUGIN_CSS.split('\n')) {
  if (!line || line.startsWith('@')) continue
  const brace = line.indexOf('{')
  if (brace < 0) continue
  const body = line.slice(brace + 1, -1)
  const decls = {}
  for (const part of body.split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    decls[part.slice(0, colon).trim()] = part.slice(colon + 1).trim()
  }
  for (const selector of splitTopLevel(line.slice(0, brace))) {
    const clean = selector.trim()
    if (!clean) continue
    if (/:{1,2}(?:hover|focus|focus-within|focus-visible|active|after|before|placeholder)/.test(clean)) continue
    RULES.push({ selector: clean, decls, order: RULES.length })
  }
}

function matchedRules(el) {
  return RULES.filter((rule) => {
    try { return el.matches(rule.selector) } catch { return false }
  })
}

function cssColorFor(el, props, env) {
  let raw = null
  for (const rule of matchedRules(el)) {
    for (const [prop, value] of Object.entries(rule.decls)) {
      if (props.includes(prop)) raw = value
    }
  }
  if (raw === null) throw new Error('no matching CSS declaration for ' + props.join('/') + ' on ' + el.className)
  const source = raw.trim() === 'transparent' ? 'transparent' : (() => {
    const at = raw.search(/var\(|color-mix\(|rgba?\(|#[0-9a-f]/i)
    if (at < 0) throw new Error('no color in declaration: ' + raw)
    return raw.slice(at).trim()
  })()
  return parseColor(source, env)
}

function borderColor(el, env) {
  return cssColorFor(el, ['border-color', 'border', 'border-top'], env)
}

function cssRuleDecls(selectorPrefix) {
  const line = PLUGIN_CSS.split('\n').find((item) => item.startsWith(selectorPrefix))
  if (!line) throw new Error('missing CSS rule ' + selectorPrefix)
  const body = line.slice(line.indexOf('{') + 1, -1)
  const out = {}
  for (const part of body.split(';')) {
    const colon = part.indexOf(':')
    if (colon >= 0) out[part.slice(0, colon).trim()] = part.slice(colon + 1).trim()
  }
  return out
}

function resolvedStyle(el, prop, env) {
  const raw = window.getComputedStyle(el).getPropertyValue(prop).trim()
  return resolveVars(raw, env).trim()
}

const formatRatio = (n) => n.toFixed(2) + ':1'

function auditRatios(title, items, min, env) {
  const failures = []
  for (const [label, getter] of items) {
    try {
      const ratio = getter()
      const ok = Number.isFinite(ratio) && ratio + 1e-9 >= min
      console.log(`    ${ok ? '✓' : '✗'} ${label} ${formatRatio(ratio)} (要求 ≥ ${min.toFixed(1)})`)
      if (!ok) failures.push(`${label}=${formatRatio(ratio)}`)
    } catch (error) {
      console.log(`    ✗ ${label} → ${error.message}`)
      failures.push(`${label}: ${error.message}`)
    }
  }
  check(`${title}（${items.length} 项）`, failures.length === 0, failures.join('; '))
}

function textItems(env, selectors) {
  return selectors.map(([label, selector]) => [label, () => textRatio(requireEl(selector), env)])
}

function placeholderRatio(inputSelector, env) {
  const decl = cssRuleDecls('.dm-ta::placeholder,')
  const color = parseColor(decl.color, env)
  return contrastRatio(color, effectiveBackground(requireEl(inputSelector), env))
}

function themeIntro(title) {
  console.log('\n' + title)
}

const originalWrap = q('.dm-wrap')
const originalPluginStyle = pluginStyle

function assertPluginContract() {
  themeIntro('[1] 样式契约：0.3.0-rc.2 token、无硬编码颜色/暗色 fallback')
  check('fixture 对应 DSH 0.3.0-rc.2', THEME.dshVersion === '0.3.0-rc.2')

  const used = [...new Set([...PLUGIN_CSS.matchAll(/--dsw-[a-z0-9-]+/g)].map((m) => m[0]))].sort()
  const optional = '--dsw-focus-ring-color'
  const defined = (map) => used.filter((name) => name !== optional && !map[name])
  const missingLight = defined(THEME.light)
  const missingDark = defined(THEME.dark)
  check('所有 plugin token 在 light 有真实定义', missingLight.length === 0, missingLight.join(', '))
  check('所有 plugin token 在 dark 有真实定义', missingDark.length === 0, missingDark.join(', '))
  check('唯一的可选 token 是 focus-ring-color 且带业务色 fallback',
    !THEME.light[optional] && !THEME.dark[optional] &&
    PLUGIN_CSS.includes(`var(${optional}, var(--dsw-alias-state-business-primary))`) &&
    !!THEME.light['--dsw-alias-state-business-primary'] && !!THEME.dark['--dsw-alias-state-business-primary'])

  const literals = PLUGIN_CSS.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) || []
  check('插件 CSS 没有字面颜色（全部走语义 token / color-mix）', literals.length === 0, literals.join(', '))
  const staticRules = PLUGIN_CSS.split('\n').filter((line) => line && !line.startsWith('@'))
  const badOpacity = staticRules.flatMap((line) => [...line.matchAll(/opacity\s*:\s*([^;}]+)/g)].map((m) => `${line.slice(0, 36)}…=${m[1].trim()}`))
    .filter((entry) => !entry.endsWith('=1'))
  check('静态 UI 没有用 opacity 压暗文字/禁用按钮', badOpacity.length === 0, badOpacity.join(' | '))
  check('CSS 不含主题分支 / 系统配色查询', !/data-ds-dark-theme|prefers-color-scheme|matchMedia|ctx\.theme|getTheme/.test(PLUGIN_CSS))

  const withoutCss = CODE.replace(/var CSS = \[[\s\S]*?\]\.join\('\\n'\)/, '')
  check('客户端 JS 不读取或缓存主题状态', !/data-ds-dark-theme|prefers-color-scheme|matchMedia|ctx\.theme|getTheme|setTheme|theme\/change/.test(withoutCss))
  for (const demo of DEMOS) {
    check(`${demo.file} 的插件 CSS 与 lib/client.js 原样同步`, demo.html.includes(PLUGIN_CSS))
    check(`${demo.file} 跟随系统浅/深主题`, /@media \(prefers-color-scheme: dark\)/.test(demo.html))
  }
}

function auditBase(themeName, env) {
  themeIntro(`[${themeName}] 基础面板 / 卡片 / 复选框 / 标签 / 按钮`)
  const items = textItems(env, [
    ['面板标题（primary / bg-base）', '.dm-head h2'],
    ['计数（secondary / bg-base）', '.dm-count'],
    ['同步徽标（secondary / layer-1）', '.dm-sync'],
    ['立即同步按钮（secondary / layer-1）', '.dm-syncbtn'],
    ['搜索框文字（primary / layer-1）', '.dm-search'],
    ['记录框文字（primary / layer-1）', '.dm-ta'],
    ['记录框提示（secondary / layer-1）', '.dm-hint'],
    ['筛选 chip 默认（secondary / layer-1）', '.dm-filters .dm-chip:not(.on)'],
    ['筛选 chip 选中（brand / brand 16% mix）', '.dm-filters .dm-chip.on'],
    ['排序 chip（secondary / layer-1）', '.dm-sortdir'],
    ['标签 chip（secondary / layer-1）', '.dm-tagbox .dm-chip'],
    ['标签引导文字', '.dm-taglead'],
    ['置顶卡片正文（primary / layer-1）', '.dm-card.pinned .dm-txt'],
    ['置顶标记（brand / layer-1）', '.dm-pinrow'],
    ['标签胶囊（secondary / layer-2）', '.dm-card.pinned .dm-tag'],
    ['卡片操作按钮默认（secondary / layer-2）', '.dm-card.pinned .dm-act .dm-ib:not(.on)'],
    ['卡片操作按钮高亮（brand / brand 12% mix）', '.dm-card.pinned .dm-act .dm-ib.on'],
    ['已完成正文（secondary / card-fill）', '.dm-card.done .dm-txt'],
    ['已完成元信息（secondary / card-fill）', '.dm-card.done .dm-meta'],
    ['完成圆钮（primary / success-tertiary）', '.dm-card.done .dm-cb'],
  ])
  items.push(['搜索框 placeholder（secondary / layer-1）', () => placeholderRatio('.dm-search', env)])
  items.push(['记录框 placeholder（secondary / layer-1）', () => placeholderRatio('.dm-ta', env)])
  auditRatios(`${themeName.toUpperCase()} 文本对比度 · 基础`, items, 4.5, env)

  const nonText = [
    ['未完成复选框边框（secondary / card-fill，非文本 3:1）', () => {
      const el = requireEl('.dm-card:not(.done):not(.editing) .dm-cb')
      return contrastRatio(borderColor(el, env), effectiveBackground(el.parentElement, env))
    }],
    ['已完成复选框边框（success mix / card-fill，非文本 3:1）', () => {
      const el = requireEl('.dm-card.done .dm-cb')
      return contrastRatio(borderColor(el, env), effectiveBackground(el.parentElement, env))
    }],
    ['已完成复选框边框（对 success-tertiary 填充，非文本 3:1）', () => {
      const el = requireEl('.dm-card.done .dm-cb')
      return contrastRatio(borderColor(el, env), effectiveBackground(el, env))
    }],
    ['主按钮填充（对 layer-1，非文本 3:1）', () => {
      const el = requireEl('.dm-row .dm-btn.pri')
      return contrastRatio(effectiveBackground(el, env), effectiveBackground(el.parentElement, env))
    }],
    ['焦点边框业务色（对 layer-1，非文本 3:1）', () => contrastRatio(parseColor(env['--dsw-alias-state-business-primary'], env), parseColor(env['--dsw-alias-bg-layer-1'], env))],
    ['主按钮 hover 文本（label-primary-foreground / button-primary-hover）', () => contrastRatio(parseColor(env['--dsw-alias-label-primary-foreground'], env), parseColor(env['--dsw-alias-button-primary-hover'], env))],
    ['次按钮 hover 文本（primary / interactive hover over layer-1）', () => {
      const layer1 = parseColor(env['--dsw-alias-bg-layer-1'], env)
      const hoverBg = composite(parseColor(env['--dsw-alias-interactive-bg-hover'], env), layer1)
      return contrastRatio(parseColor(env['--dsw-alias-label-primary'], env), hoverBg)
    }],
  ]
  auditRatios(`${themeName.toUpperCase()} 对比度 · 控件状态`, nonText, 3, env)
}

async function auditEdit(themeName, env) {
  themeIntro(`[${themeName}] 编辑态 / 缩略图 / modal / toast / 图片预览 / 拖拽态`)
  requireEl('.dm-card.pinned .dm-act .dm-ib').click()
  await waitFor(() => q('.dm-edit') && q('.dm-edit-ta'), 'edit state')

  const items = textItems(env, [
    ['编辑正文（primary / layer-1）', '.dm-edit-ta'],
    ['编辑提示（secondary / layer-1）', '.dm-edit .dm-hint'],
    ['编辑态图片按钮（secondary / layer-1）', '.dm-edit-row .dm-btn:not(.pri)'],
    ['缩略图删除按钮（primary / bg-overlay）', '.dm-thumb button'],
  ])
  items.push(['编辑框 placeholder（secondary / layer-1）', () => placeholderRatio('.dm-edit-ta', env)])
  auditRatios(`${themeName.toUpperCase()} 文本对比度 · 编辑态`, items, 4.5, env)
  check(`${themeName.toUpperCase()} 编辑区圆环使用业务色`, /\.dm-edit\{[^}]*state-business-primary/.test(PLUGIN_CSS))
  check(`${themeName.toUpperCase()} 缩略图删除按钮有主题化底色`, resolveVars(window.getComputedStyle(requireEl('.dm-thumb button')).getPropertyValue('background').trim(), env) === env['--dsw-alias-bg-overlay'])
  const editBtns = Array.from(document.querySelectorAll('.dm-edit-row .dm-btn:not(.pri)'))
  editBtns[editBtns.length - 1].click()
  await waitFor(() => !q('.dm-edit'), 'leave edit state')

  requireEl('.dm-head .dm-ib').click()
  await waitFor(() => q('.dm-dlg'), 'config modal')
  const modalItems = textItems(env, [
    ['modal 标题（primary / layer-2）', '.dm-dlg h3'],
    ['modal 说明（secondary / layer-2）', '.dm-dlg .sub'],
    ['modal 字段标签（secondary / layer-2）', '.dm-field label'],
    ['modal 输入框文字（primary / layer-1）', '.dm-field input'],
    ['modal 帮助文字（secondary / layer-2）', '.dm-field .help'],
    ['modal 关闭按钮（secondary / layer-2）', '.dm-dlgfoot .dm-btn:not(.pri)'],
    ['modal 保存按钮（foreground / primary-fill）', '.dm-dlgfoot .dm-btn.pri'],
  ])
  modalItems.push(['modal 输入框 placeholder（secondary / layer-1）', () => placeholderRatio('.dm-field input', env)])
  auditRatios(`${themeName.toUpperCase()} 文本对比度 · modal`, modalItems, 4.5, env)
  const dlg = requireEl('.dm-dlg')
  check(`${themeName.toUpperCase()} modal 位于 layer-2 且使用 prominent elevation`,
    resolveVars(window.getComputedStyle(dlg).getPropertyValue('background').trim(), env) === env['--dsw-alias-bg-layer-2'] &&
    resolveVars(window.getComputedStyle(dlg).getPropertyValue('box-shadow').trim(), env) === env['--dsw-elevation-prominent'])
  const modal = requireEl('.dm-modal')
  check(`${themeName.toUpperCase()} modal 遮罩使用 bg-mask-1 token`,
    resolveVars(window.getComputedStyle(modal).getPropertyValue('background').trim(), env) === env['--dsw-alias-bg-mask-1'])
  requireEl('.dm-dlgfoot .dm-btn:not(.pri)').click()
  await waitFor(() => !q('.dm-dlg'), 'close config modal')

  syncMode = 'ok'
  requireEl('.dm-syncbtn').click()
  await waitFor(() => q('.dm-toast.ok'), 'ok toast')
  await waitFor(() => !q('.dm-syncbtn').disabled, 'sync button enabled after ok')
  const okToast = requireEl('.dm-toast.ok')
  check(`${themeName.toUpperCase()} 成功 toast 文案对比度`, textRatio(okToast, env) >= 4.5, formatRatio(textRatio(okToast, env)))
  check(`${themeName.toUpperCase()} 成功 toast 描边对比度`, contrastRatio(borderColor(okToast, env), effectiveBackground(okToast, env)) >= 3,
    formatRatio(contrastRatio(borderColor(okToast, env), effectiveBackground(okToast, env))))
  syncMode = 'err'
  requireEl('.dm-syncbtn').click()
  await waitFor(() => q('.dm-toast.err'), 'error toast')
  const errToast = requireEl('.dm-toast.err')
  check(`${themeName.toUpperCase()} 失败 toast 文案仍用 toast-label`, textRatio(errToast, env) >= 4.5, formatRatio(textRatio(errToast, env)))
  check(`${themeName.toUpperCase()} 失败 toast 描边对比度`, contrastRatio(borderColor(errToast, env), effectiveBackground(errToast, env)) >= 3,
    formatRatio(contrastRatio(borderColor(errToast, env), effectiveBackground(errToast, env))))
  check(`${themeName.toUpperCase()} toast 阴影使用 shadow-lv3 token`,
    resolveVars(window.getComputedStyle(errToast).getPropertyValue('box-shadow').trim(), env) === env['--dsw-shadow-lv3'])
  syncMode = 'ok'

  requireEl('.dm-imgs img').click()
  await waitFor(() => q('.dm-view'), 'image preview')
  const view = requireEl('.dm-view')
  const previewImg = requireEl('.dm-view img')
  check(`${themeName.toUpperCase()} 图片预览遮罩使用 bg-mask-photo token`,
    resolveVars(window.getComputedStyle(view).getPropertyValue('background').trim(), env) === env['--dsw-alias-bg-mask-photo'])
  check(`${themeName.toUpperCase()} 图片预览卡片使用 prominent elevation`,
    resolveVars(window.getComputedStyle(previewImg).getPropertyValue('box-shadow').trim(), env) === env['--dsw-elevation-prominent'])
  view.click()
  await waitFor(() => !q('.dm-view'), 'close image preview')

  if (!q('.dm-err')) {
    listShouldFail = true
    document.querySelectorAll('.dm-filters .dm-chip')[1].click()
    await waitFor(() => q('.dm-err'), 'error banner')
    listShouldFail = false
    document.querySelectorAll('.dm-filters .dm-chip')[0].click()
    await waitFor(() => q('.dm-filters .dm-chip.on') === document.querySelectorAll('.dm-filters .dm-chip')[0], 'all filter')
  }
  const errBanner = requireEl('.dm-err')
  check(`${themeName.toUpperCase()} 错误条文字对比度`, textRatio(errBanner, env) >= 4.5, formatRatio(textRatio(errBanner, env)))
  check(`${themeName.toUpperCase()} 错误条描边对比度`, contrastRatio(borderColor(errBanner, env), effectiveBackground(errBanner, env)) >= 3,
    formatRatio(contrastRatio(borderColor(errBanner, env), effectiveBackground(errBanner, env))))

  // 拖拽态与禁用态由 Sortable/React 在真实交互中临时挂上；这里克隆真实 DOM 节点并加上同样的类/属性。
  const cleanup = []
  try {
    const fallback = requireEl('.dm-card:not(.editing)').cloneNode(true)
    fallback.classList.remove('done', 'pinned')
    fallback.classList.add('dm-drag-fallback')
    document.body.appendChild(fallback)
    cleanup.push(() => fallback.remove())
    const fallbackText = fallback.querySelector('.dm-txt')
    check(`${themeName.toUpperCase()} 拖拽浮起卡片正文对比度`, textRatio(fallbackText, env) >= 4.5, formatRatio(textRatio(fallbackText, env)))
    check(`${themeName.toUpperCase()} 拖拽浮起卡片使用 prominent elevation`,
      resolveVars(window.getComputedStyle(fallback).getPropertyValue('box-shadow').trim(), env) === env['--dsw-elevation-prominent'])
    check(`${themeName.toUpperCase()} 拖拽浮起卡片描边对比度`, contrastRatio(borderColor(fallback, env), effectiveBackground(fallback, env)) >= 3,
      formatRatio(contrastRatio(borderColor(fallback, env), effectiveBackground(fallback, env))))

    const ghost = requireEl('.dm-card:not(.editing)').cloneNode(true)
    ghost.classList.remove('done', 'pinned')
    ghost.classList.add('dm-drag-ghost')
    requireEl('.dm-cards').appendChild(ghost)
    cleanup.push(() => ghost.remove())
    check(`${themeName.toUpperCase()} 拖拽原位虚线对比度`, contrastRatio(borderColor(ghost, env), effectiveBackground(ghost, env)) >= 3,
      formatRatio(contrastRatio(borderColor(ghost, env), effectiveBackground(ghost, env))))

    const disabledPri = requireEl('.dm-row .dm-btn.pri').cloneNode(true)
    disabledPri.disabled = true
    requireEl('.dm-row').appendChild(disabledPri)
    cleanup.push(() => disabledPri.remove())
    check(`${themeName.toUpperCase()} 禁用主按钮文字对比度`, textRatio(disabledPri, env) >= 4.5, formatRatio(textRatio(disabledPri, env)))

    const disabledSync = requireEl('.dm-syncbtn').cloneNode(true)
    disabledSync.disabled = true
    requireEl('.dm-head').appendChild(disabledSync)
    cleanup.push(() => disabledSync.remove())
    check(`${themeName.toUpperCase()} 禁用同步按钮文字对比度`, textRatio(disabledSync, env) >= 4.5, formatRatio(textRatio(disabledSync, env)))
  } finally {
    cleanup.forEach((fn) => fn())
  }
}

assertPluginContract()
auditBase('LIGHT', THEME.light)
await auditEdit('LIGHT', THEME.light)

themeIntro('[2] 运行时主题切换（不刷新、不重挂载）')
const beforeBg = effectiveBackground(originalWrap, THEME.light)
document.body.setAttribute('data-ds-dark-theme', '')
await sleep(20)
check('宿主切换 data-ds-dark-theme 后，同名 DOM 节点仍在（未重挂载）',
  q('.dm-wrap') === originalWrap && q('style[data-dsh-memo]') === originalPluginStyle)
const afterBg = effectiveBackground(q('.dm-wrap'), THEME.dark)
check('宿主深色 token 即时生效：面板底色变深', beforeBg.r > 200 && afterBg.r < 60, `light=${JSON.stringify(beforeBg)} dark=${JSON.stringify(afterBg)}`)
check('同一 CSS 规则仍引用语义变量（未写死两套颜色）',
  window.getComputedStyle(q('.dm-wrap')).getPropertyValue('background').trim().includes('--dsw-alias-bg-base'))
check('深色与浅色主题的 key token 确实不同',
  THEME.light['--dsw-alias-bg-base'] !== THEME.dark['--dsw-alias-bg-base'] &&
  THEME.light['--dsw-alias-label-primary'] !== THEME.dark['--dsw-alias-label-primary'] &&
  THEME.light['--dsw-alias-card-fill'] !== THEME.dark['--dsw-alias-card-fill'] &&
  THEME.light['--dsw-alias-toast-bg'] !== THEME.dark['--dsw-alias-toast-bg'])

auditBase('DARK', THEME.dark)
await auditEdit('DARK', THEME.dark)

themeIntro('[3] 跟随系统（宿主解析成 light/dark 后复用同一路径）')
document.body.removeAttribute('data-ds-dark-theme')
await sleep(20)
check('系统回到浅色时，同一节点即时恢复浅色 token', q('.dm-wrap') === originalWrap && effectiveBackground(q('.dm-wrap'), THEME.light).r > 200)
check('插件没有自己的 prefers-color-scheme 分支（由宿主负责解析 system）', !/prefers-color-scheme|matchMedia/.test(PLUGIN_CSS) && !/prefers-color-scheme|matchMedia/.test(CODE.replace(/var CSS = \[[\s\S]*?\]\.join\('\\n'\)/, '')))

root.unmount()
await sleep(30)
effectDisposers.splice(0).reverse().forEach((dispose) => { try { dispose() } catch { /* effect 已释放 */ } })
check('卸载后样式节点随插件 effect 一起移除', !document.querySelector('style[data-dsh-memo]'))

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)

// node boundary-test.mjs <a directory that has playwright in node_modules>
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const { chromium, firefox, webkit } = createRequire(resolve(process.argv[2], 'x.js'))('playwright')
const src = resolve(import.meta.dirname, '../../src')
const files = {
  hono: 'index.ts',
  'hono/jsx': 'jsx/index.ts',
  'hono/jsx/jsx-runtime': 'jsx/jsx-runtime.ts',
  'hono/jsx/dom': 'jsx/dom/index.ts',
  'hono/jsx/signal': 'jsx/signal/index.ts',
  SIG: 'jsx/signal/index.ts',
  'hono/jsx/streaming': 'jsx/streaming.ts',
}
const out = await mkdtemp(join(tmpdir(), 'boundary-'))
const bundle = (entry, outfile, server) =>
  build({
    entryPoints: [join(import.meta.dirname, entry)],
    outfile,
    bundle: true,
    format: server ? 'esm' : 'iife',
    platform: server ? 'node' : 'browser',
    jsx: 'automatic',
    jsxImportSource: 'hono/jsx',
    define: { SERVER: String(server) },
    plugins: [
      {
        name: 'hono',
        setup: (b) =>
          b.onResolve({ filter: /^(hono(\/|$)|SIG$)/ }, ({ path }) => ({ path: join(src, files[path]) })),
      },
    ],
  })
await Promise.all([
  bundle('boundary-server.tsx', join(out, 'server.mjs'), true),
  bundle('boundary-client.tsx', join(out, 'client.js'), false),
])
const pending = new Map()
const { createApp } = await import(pathToFileURL(join(out, 'server.mjs')))
const app = createApp((id) => new Promise((r) => pending.set(id, () => r('data'))))
const client = await readFile(join(out, 'client.js'))
const server = createServer(async (req, res) => {
  if (req.url === '/client.js') {
    return res.writeHead(200, { 'content-type': 'text/javascript' }).end(client)
  }
  const response = await app.request(req.url)
  res.writeHead(response.status, Object.fromEntries(response.headers))
  for await (const chunk of response.body ?? []) {
    res.write(chunk)
  }
  res.end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

// [app, mode, is the server done before the hydration, is the data of the client ready]
const cases = [
  ...['counter', 'form', 'list', 'text', 'effect', 'textDiff', 'tagDiff', 'extra', 'fewer'],
  ...['attrDiff', 'svg', 'html', 'title', 'show', 'table'],
].map((name) => [name, 'html'])
cases.push(
  ['ok', 'html'],
  ['ok', 'stream', true],
  ['bothFail', 'html'],
  ['serverFails', 'html'],
  ['clientFails', 'html'],
  ['later', 'html'],
  ['portal', 'html'],
  ...['suspense', 'nested'].flatMap((name) => [
    [name, 'html', true, true],
    [name, 'html', true, false],
    [name, 'stream', true, true],
    [name, 'stream', true, false],
    [name, 'stream', false, true],
    [name, 'stream', false, false],
  ])
)
const failures = []
const run = async (type) => {
  const check = (fn) => {
    try {
      fn()
    } catch (e) {
      failures.push(`${type.name()} ${e.message}`)
    }
  }
  const browser = await type.launch()
  const results = {}
  try {
    for (const [name, mode, done = true, ready = false] of cases) {
      const label = `${name} ${mode}${/suspense|nested/.test(name) ? ` server:${done ? 'done' : 'loading'} client:${ready ? 'ready' : 'loading'}` : ''}`
      const id = `${type.name()}-${label}`
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const release = () => pending.get(id)?.()
      const load = page.goto(`${origin}/${mode}/${name}?id=${encodeURIComponent(id)}`)
      if (done) {
        while (/suspense|nested/.test(name) && !pending.has(id)) {
          await new Promise((r) => setImmediate(r))
        }
        release()
        await load
      }
      await page.waitForFunction(() => window.start)
      const typed = await page.evaluate(() => {
        const input = document.querySelector('input')
        if (input) input.value = 'typed'
        return !!input
      })
      const before = await page.evaluate(() => window.view())
      await page.evaluate(([n, r]) => window.start(n, r), [name, ready])
      const after = await page.evaluate(() => window.view())
      if (!done) {
        release()
        await load
      }
      const r = { before, after }
      const [actual, expected] = await page.evaluate((n) => window.compare(n, window.data), name)
      // known: an attribute only in the HTML of the server is left
      const known = actual
        .replace(' title="only server"', '')
        .replace('<select id="pick" value="a">', '<select id="pick">')
      check(() => assert.equal(known, expected, label))
      if (/suspense|nested/.test(name) && !ready) {
        await page.evaluate(() => window.resolveData())
        await page.locator('#root b').waitFor()
      }
      if (name === 'later') await page.locator('#root b').click()
      if (await page.locator('#root button').count()) {
        check(() => assert.match(after, /<button\*>/, `${label}: the button was replaced`))
        await page.locator('#root button').click()
        await page.waitForFunction(() => document.querySelector('#root button').textContent === '1')
      }
      r.final = await page.evaluate(() => window.view())
      r.mismatches = await page.evaluate(() => window.mismatches)
      r.flash = typed && (await page.evaluate(() => window.texts.some((t) => t.includes('loading'))))
      r.outside = await page.evaluate(() =>
        [...document.body.children].slice(2).map((e) => e.localName).join(',')
      )
      r.errors = errors
      check(() => assert.deepEqual(errors, [], label))
      // known: the content of the server is lost when the client is still loading
      check(() => assert.equal(r.flash, /server:done client:loading/.test(label), `${label}: flash`))
      results[label] = r
      await page.close()
    }
  } finally {
    await browser.close()
  }
  return [type.name(), results]
}
const norm = (r) => JSON.stringify(r).replace(/<!--E:\d+-->/g, '')
try {
  const [[, base], ...others] = await Promise.all([chromium, firefox, webkit].map(run))
  for (const [label, r] of Object.entries(base)) {
    console.log(`\n## ${label}`)
    for (const [k, v] of Object.entries(r)) console.log(`  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    for (const [browser, results] of others) {
      if (norm(results[label]) !== norm(r)) console.log(`  DIFFERENT in ${browser}: ${JSON.stringify(results[label])}`)
    }
  }
  console.log(`\n${Object.keys(base).length} cases, ${failures.length} failures`)
  failures.forEach((f) => console.log(`FAIL ${f}`))
  process.exitCode = failures.length ? 1 : 0
} finally {
  server.close()
  await rm(out, { recursive: true })
}

import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => server.close())
const load = path => server.ssrLoadModule(path)
const { decodeSquadFromUrl: decode, encodeSquadToUrl } = await load('/src/utils/shareSquad.ts')
const { decodeSquadParam: meta } = await load('/api/squadMeta.ts')
const { PLAYERS } = await load('/src/data/players.ts')
const { FORMATIONS, createEmptyStartingXI } = await load('/src/utils/squadRules.ts')
const keepers = PLAYERS.filter(p => p.position === 'GK').map(p => p.id)
const outfield = PLAYERS.filter(p => p.position !== 'GK').map(p => p.id)
const [gk] = keepers
const custom = { i: 'custom:abc', n: 'José Test', p: 'MID', sp: 'CM' }
const base = { f: '4-3-3', s: [gk, custom.i], xi: { gk }, c: custom.i, cp: [custom] }
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')

const { default: preview } = await load('/api/share-preview.ts')
const { default: image } = await load('/api/og.ts')
const request = query => new Request('https://lionxi.co/api/share-preview?' + query)

test('canonical links use quoted absolute URLs for home, squad and page previews', async () => {
  const squad = encodeURIComponent(encode(base))
  for (const [query, expected] of [
    ['', 'https://lionxi.co/'],
    ['s=broken', 'https://lionxi.co/'],
    ['s=' + squad, 'https://lionxi.co/?s=' + squad],
    ['page=stats', 'https://lionxi.co/stats'],
    ['page=blog&slug=test-post', 'https://lionxi.co/blog/test-post'],
  ]) {
    const html = await (await preview(request(query))).text()
    const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]*)"\s*\/>/g)]
    assert.equal(canonical.length, 1, 'Expected one quoted canonical link for ' + query)
    assert.equal(canonical[0][1], expected)
  }
})

test('partial drafts and Unicode custom picks work in both previews', () => {
  const state = decode(encode(base))
  assert.equal(state.startingXI.gk, gk)
  assert.equal(state.startingXI.lb, null)
  assert.deepEqual(decode(encodeSquadToUrl(state)), state)
  assert.equal(meta(encode(base)).captainLabel, custom.n)
  assert.ok(decode(encode({ f: base.f, s: [] })))
})

test('full squads round-trip in all formations', () => {
  const selectedIds = [...keepers.slice(0, 3), ...outfield.slice(0, 23)]
  for (const formation of FORMATIONS) {
    const startingXI = createEmptyStartingXI(formation)
    Object.keys(startingXI).forEach((key, index) => {
      startingXI[key] = index ? outfield[index - 1] : gk
    })
    const state = { formation, startingXI, selectedIds, captainId: gk }
    assert.deepEqual(decode(encodeSquadToUrl(state)), state)
    assert.equal(meta(encodeSquadToUrl(state)).starterLabels.length, 11)
  }
})

test('both previews reject malformed links, rosters, lineups and custom data', () => {
  const invalid = [
    { f: 'unknown' }, { s: [gk, gk, custom.i] }, { s: [...base.s, 1] },
    { s: [...base.s, 'constructor'] }, { s: [...base.s, 'unknown'] },
    { s: [...base.s, ...outfield.slice(0, 25)] }, { s: [...keepers.slice(0, 4), custom.i] },
    { c: outfield[0] }, { xi: { gk, lb: gk } }, { xi: { bad: null } },
    { xi: { gk: keepers[1] } }, { xi: [] }, { xi: null },
    { cp: [] }, { cp: [custom, custom] }, { cp: null },
    { cp: [{ ...custom, i: gk }] }, { cp: [{ ...custom, n: ' ' }] },
    { cp: [{ ...custom, sp: 'GK' }] }, { cp: [{ ...custom, p: 'FWD', sp: 'X' }] },
  ]
  for (const value of ['!', 'A'.repeat(8193), encode(null), ...invalid.map(p => encode({ ...base, ...p }))]) {
    assert.equal(decode(value), null)
    assert.equal(meta(value), null)
  }
})

test('public pages have individual previews on the canonical domain', async () => {
  const cards = new Set()
  for (const page of ['stats', 'leaderboard', 'about', 'privacy', 'terms', 'contact', 'blog']) {
    const req = request('page=' + page + '&origin=https://example.com&s=bad')
    const html = await (await preview(req)).text()
    assert.ok(html.includes('property="og:url" content="https://lionxi.co/' + page + '"'))
    assert.ok(html.includes('https://lionxi.co/api/og?page=' + page))
    assert.doesNotMatch(html, /example\.com|s=bad|http-equiv="refresh"/)
    const response = await image(req)
    assert.equal(response.headers.get('content-type'), 'image/png')
    const png = Buffer.from(await response.arrayBuffer())
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16), 1200)
    assert.equal(png.readUInt32BE(20), 630)
    cards.add(png.toString('base64'))
  }
  assert.equal(cards.size, 7)
})

test('only valid squad links are retained in social metadata', async () => {
  const valid = encodeURIComponent(encode(base))
  const html = await (await preview(request('s=' + valid))).text()
  assert.ok(html.includes('https://lionxi.co/?s=' + valid))
  assert.ok(html.includes(custom.n))
  const fallback = await (await preview(request('s=broken'))).text()
  assert.doesNotMatch(fallback, /broken/)
})

test('blog cards escape published text and fall back safely for unavailable posts', async t => {
  const original = process.env
  process.env = { ...original, VITE_SUPABASE_URL: 'https://test.invalid', VITE_SUPABASE_ANON_KEY: 'test' }
  t.after(() => { process.env = original })
  const post = { slug: 'test-post', title: 'A & B', excerpt: '"><script>', published: true }
  let enabled = true
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('get_contest_settings')) return Response.json({ blog_enabled: enabled })
    assert.equal(JSON.parse(options.body).p_slug, post.slug)
    return Response.json(post)
  })
  const req = request('page=blog&slug=test-post')
  const html = await (await preview(req)).text()
  assert.match(html, /<title>A &amp; B<\/title>/)
  assert.match(html, /&quot;&gt;&lt;script&gt;/)
  assert.match(html, /og:type" content="article"/)
  assert.match(html, /lionxi.co\/blog\/test-post/)
  post.published = false
  assert.doesNotMatch(await (await preview(req)).text(), /A &amp; B/)
  await preview(request('page=blog&slug=../invalid'))
  assert.equal(fetch.mock.callCount(), 4)
  enabled = false
  post.published = true
  assert.doesNotMatch(await (await preview(req)).text(), /A &amp; B/)
  assert.equal(fetch.mock.callCount(), 5)
})

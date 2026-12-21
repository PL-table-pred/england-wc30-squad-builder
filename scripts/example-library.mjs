import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createServer } from 'vite'

const directory = 'supabase/seeds/lionxi-examples-v1'
const manifestPath = directory + '/manifest.json'
const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null } })
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { generateBotBatch, seededRandom, BOT_STYLES } = await load('lib/generateBotSquad')
  const { createQaPersonas } = await load('lib/qaDisplayNames')
  const { filterPlayersBySettings, DEFAULT_SITE_SETTINGS } = await load('lib/playerPool')
  const { decodeCompletePrediction } = await load('utils/shareSquad')
  if (process.argv.includes('--write')) {
    if (existsSync(manifestPath)) throw new Error('Manifest already exists. Reuse its exact batch IDs and payloads; do not regenerate a published release.')
    // These pool settings were checked against production before preparing this release.
    const settings = { ...DEFAULT_SITE_SETTINGS }
    const seed = 'lionxi-examples-v1-150'
    const { candidates, warnings } = generateBotBatch(filterPlayersBySettings(settings), 150, seed, { library: true })
    assert.equal(candidates.length, 150, warnings.join('; '))
    const countries = {
      balanced: [...Array(45).fill('GB'), 'BG','BG','IE','DE','FR'],
      youth: [...Array(45).fill('GB'), 'BG','BG','ES','NL','IT'],
      experienced: [...Array(45).fill('GB'), 'BG','PT','US','CA','AU'],
    }
    const random = seededRandom(seed + '-personas')
    for (const style of BOT_STYLES) {
      for (let i = countries[style].length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[countries[style][i], countries[style][j]] = [countries[style][j], countries[style][i]]
      }
    }
    const personas = createQaPersonas(candidates.map(candidate => countries[candidate.style].pop()), random)
    const payload = candidates.map((candidate, index) => ({
      bot_name: personas[index].displayName, squad_param: candidate.squadParam,
      bot_style: candidate.style, bot_country_code: personas[index].countryCode,
    }))
    mkdirSync(directory, { recursive: true })
    const batches = [0,1,2].map(index => ({ batchId: randomUUID(), file: 'batch-' + (index + 1) + '.json' }))
    for (let index = 0; index < batches.length; index++) {
      writeFileSync(directory + '/' + batches[index].file, JSON.stringify(payload.slice(index * 50, (index + 1) * 50), null, 2) + '\n', { flag: 'wx' })
    }
    writeFileSync(manifestPath, JSON.stringify({ release: 'lionxi-examples-v1', seed, settings, batches }, null, 2) + '\n', { flag: 'wx' })
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const payload = manifest.batches.flatMap(batch => JSON.parse(readFileSync(directory + '/' + batch.file, 'utf8')))
  assert.equal(payload.length, 150)
  assert.equal(new Set(payload.map(bot => bot.bot_name)).size, 150)
  const rosters = payload.map(bot => {
    const state = decodeCompletePrediction(bot.squad_param)
    assert.ok(state, bot.bot_name)
    return [...state.selectedIds].sort().join(',')
  })
  assert.equal(new Set(rosters).size, 150)
  const styles = Object.fromEntries(BOT_STYLES.map(style => [style, payload.filter(bot => bot.bot_style === style).length]))
  assert.deepEqual(Object.values(styles), [50,50,50])
  const countries = {}
  for (const bot of payload) countries[bot.bot_country_code] = (countries[bot.bot_country_code] ?? 0) + 1
  assert.equal(countries.GB, 135)
  assert.equal(countries.BG, 5)
  assert.equal(Object.keys(countries).length, 12)
  console.log(JSON.stringify({ release: manifest.release, count: payload.length, styles, countries, batches: manifest.batches }, null, 2))
} finally { await server.close() }

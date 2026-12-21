import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createServer } from 'vite'

const directory = 'supabase/seeds/lionxi-personas-v2'
const manifestPath = directory + '/manifest.json'
const originalDirectory = 'supabase/seeds/lionxi-examples-v1'
const originalManifest = JSON.parse(readFileSync(originalDirectory + '/manifest.json','utf8'))
const originals = originalManifest.batches.flatMap(batch => JSON.parse(readFileSync(originalDirectory + '/' + batch.file,'utf8')))
const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null } })
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { generateBotBatch, seededRandom } = await load('lib/generateBotSquad')
  const { createQaPersonas } = await load('lib/qaDisplayNames')
  const { filterPlayersBySettings } = await load('lib/playerPool')
  const { decodeCompletePrediction } = await load('utils/shareSquad')
  const roster = encoded => [...decodeCompletePrediction(encoded).selectedIds].sort().join(',')
  if (process.argv.includes('--write')) {
    assert.ok(!existsSync(manifestPath),'Reuse the immutable release; do not regenerate it.')
    // Production pool settings were verified before preparing this release.
    const settings = originalManifest.settings
    const seed = 'lionxi-personas-v2-23'
    const needed = { balanced: 8, youth: 8, experienced: 7 }
    const used = new Set(originals.map(bot => roster(bot.squad_param)))
    const candidates = []
    for (let attempt=0; candidates.length<23 && attempt<10; attempt++) {
      for (const candidate of generateBotBatch(filterPlayersBySettings(settings),50,seed+'-'+attempt).candidates) {
        const key = roster(candidate.squadParam)
        if (!needed[candidate.style] || used.has(key)) continue
        needed[candidate.style]--; used.add(key); candidates.push(candidate)
      }
    }
    assert.equal(candidates.length,23)
    const countries = [...Array(21).fill('GB'),'BG','IE']
    const personas = createQaPersonas(countries,seededRandom(seed+'-names'),originals.map(bot => bot.bot_name))
    const bots = candidates.map((candidate,index) => ({ bot_name: personas[index].displayName,
      squad_param: candidate.squadParam, bot_style: candidate.style, bot_country_code: personas[index].countryCode }))
    mkdirSync(directory,{recursive:true})
    writeFileSync(directory+'/batch-1.json',JSON.stringify(bots,null,2)+'\n',{flag:'wx'})
    writeFileSync(manifestPath,JSON.stringify({release:'lionxi-personas-v2',seed,settings,
      batches:[{batchId:randomUUID(),file:'batch-1.json'}]},null,2)+'\n',{flag:'wx'})
  }
  const manifest = JSON.parse(readFileSync(manifestPath,'utf8'))
  const additions = manifest.batches.flatMap(batch => JSON.parse(readFileSync(directory+'/'+batch.file,'utf8')))
  const all = [...originals,...additions]
  assert.equal(additions.length,23)
  assert.equal(new Set(all.map(bot => bot.bot_name)).size,173)
  assert.equal(new Set(all.map(bot => roster(bot.squad_param))).size,173)
  const count = key => Object.fromEntries([...new Set(all.map(bot => bot[key]))].map(value => [value,all.filter(bot => bot[key]===value).length]))
  assert.deepEqual(count('bot_style'),{experienced:57,balanced:58,youth:58})
  assert.equal(count('bot_country_code').GB,156)
  assert.equal(count('bot_country_code').BG,6)
  assert.equal(count('bot_country_code').IE,2)
  console.log(JSON.stringify({release:manifest.release,additions:additions.length,total:all.length,
    styles:count('bot_style'),countries:count('bot_country_code'),batches:manifest.batches},null,2))
} finally { await server.close() }

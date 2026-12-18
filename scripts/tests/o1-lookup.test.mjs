// O(1) lookup contract: an agent with a concrete task must reach the ONE page that
// answers it via a router row (or the quick path), and the pages sized for always-in
// context must stay small enough to be loaded without crowding it.
//
// These fixtures are the regression net for the documentation architecture itself:
// if a router row is dropped or a compact index balloons, this fails before push.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

test('all pre-reorganization router destinations remain directly reachable', () => {
  const baseline = JSON.parse(read('scripts/router-baseline.json'))
  assert.equal(baseline['bounded-backend/SKILL.md'].length, 33)
  assert.equal(baseline['bounded-onchain/SKILL.md'].length, 11)
  for (const [router, targets] of Object.entries(baseline)) {
    const source = read(router)
    for (const target of targets) {
      assert.ok(source.includes(`](${target}`), `${router}: lost baseline route ${target}`)
      assert.ok(existsSync(path.resolve(path.dirname(path.join(root, router)), target)), `${router}: missing ${target}`)
    }
  }
})

test('high-value pre-reorganization guidance remains at full fidelity', () => {
  const trading = read('bounded-onchain/docs/onchain-trading.md')
  for (const expected of [
    '`@DeFiPlugin.getMeteoraSwapQuote` is offchain-only',
    'quote in a function or on the client',
    'write the resulting minimum as a document field',
    'have `rules` constrain it',
    'The Phoenix read helpers are offchain-only source functions',
    'currently unsupported on devnet',
  ]) {
    assert.ok(trading.includes(expected), `onchain-trading.md lost guidance: ${expected}`)
  }
  assert.ok(!trading.includes('every documented plugin `source`/owner argument'))
  assert.ok(trading.includes("only when that function's existing manifest description lists"))

  const onchainSkill = read('bounded-onchain/SKILL.md')
  assert.ok(onchainSkill.includes('`onchain: false` for anything calling an offchain-only plugin'))
  assert.ok(!onchainSkill.includes('until standalone chain-query execution is fixed'))
  assert.ok(onchainSkill.includes('discovery, deployed-runtime support, and live-network verification as three independent states'))
  assert.ok(onchainSkill.includes('`_hook_completed == _transaction_hash`'))
  assert.ok(onchainSkill.includes('before the first deposit'))
  assert.ok(onchainSkill.includes('`delete: "false"` locks rent forever'))

  const cheatSheet = read('bounded-backend/docs/policy-cheat-sheet.md')
  assert.ok(cheatSheet.includes('## Policy Design Checklist'))
  assert.ok(cheatSheet.includes('`Bytes`'))
  assert.ok(cheatSheet.includes('`isPassthrough: true`'))

  const genGuide = read('bounded-backend/docs/policy-generation-guide.md')
  assert.ok(!genGuide.includes('no built-in role system'))
  assert.ok(genGuide.includes('@const.X'))

  const custody = read('bounded-onchain/docs/custody-and-pdas.md')
  assert.ok(custody.includes('validator statically rejects `@AccountPlugin.getAccountAddress(id)` in signer-position arguments'))
  assert.ok(custody.includes('The id string is the signing capability.'))
})

// task keywords -> the router file that must map them -> the one target page.
// Keywords must appear in the SAME router row (a single table line) as the link.
const FIXTURES = [
  // custody / PDA class (the CCA failure class)
  { router: 'bounded-onchain/SKILL.md', keywords: ['isPassthrough', 'delete', 'keepRecordOnDelete'], target: 'docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['custody', 'named PDA'], target: 'docs/custody-and-pdas.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['signature', 'manifest argument'], target: 'docs/plugins.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['escrow', 'vault', 'treasury'], target: 'docs/examples.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['rent', 'transaction limits'], target: 'docs/onchain-troubleshooting.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['Auction', 'permissionless crank', 'lazy claim'], target: 'docs/policy-native-state-machines.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['Randomness', 'VRF'], target: 'docs/randomness.md' },
  { router: 'bounded-onchain/SKILL.md', keywords: ['Pump.fun'], target: 'docs/pump-fun.md' },
  // policy authoring class
  { router: 'bounded-backend/SKILL.md', keywords: ['field types', 'operators'], target: 'docs/policy-cheat-sheet.md' },
  { router: 'bounded-backend/SKILL.md', keywords: ['owner-only', 'membership'], target: 'docs/access-patterns.md' },
  { router: 'bounded-backend/SKILL.md', keywords: ['examples by intent'], target: 'docs/examples.md' },
  { router: 'bounded-backend/SKILL.md', keywords: ['rollingSum', 'conserve'], target: 'docs/invariants.md' },
  { router: 'bounded-backend/SKILL.md', keywords: ['Queries', 'pagination'], target: 'docs/queries.md' },
]

test('every task fixture resolves through one router row to one existing page', () => {
  for (const { router, keywords, target } of FIXTURES) {
    const rows = read(router).split('\n').filter((line) => line.startsWith('|'))
    const hit = rows.filter((line) =>
      keywords.every((k) => line.toLowerCase().includes(k.toLowerCase()))
      && line.includes(`(${target})`))
    assert.equal(hit.length, 1,
      `${router}: expected exactly one row matching ${JSON.stringify(keywords)} -> ${target}, found ${hit.length}`)
    const filePart = target.split('#')[0]
    assert.ok(existsSync(path.join(root, path.dirname(router), filePart)), `${filePart} missing`)
  }
})

// Compact layers must stay compact: these are the pages meant to be loaded
// speculatively, so their size is part of their contract.
const BUDGETS = [
  ['bounded-backend/docs/quick-path.md', 30],
  ['bounded-backend/docs/policy-cheat-sheet.md', 110],
  ['bounded-onchain/docs/examples.md', 40],
  ['bounded-backend/docs/examples.md', 25],
  ['bounded-onchain/docs/plugins.md', 80],
  ['bounded-onchain/docs/custody-and-pdas.md', 120],
]

test('compact-layer pages stay within their line budgets', () => {
  for (const [rel, budget] of BUDGETS) {
    const lines = read(rel).split('\n').length
    assert.ok(lines <= budget, `${rel}: ${lines} lines exceeds its ${budget}-line budget`)
  }
})

// Always-loaded skill routers must stay lean so agents can route in O(1) without
// crowding their context window. Byte ceilings prevent silent prose bloat.
const ROUTER_BYTE_BUDGETS = [
  ['bounded/SKILL.md', 5500],
  ['bounded-backend/SKILL.md', 9500],
  ['bounded-frontend/SKILL.md', 5800],
  ['bounded-deploy/SKILL.md', 7500],
  ['bounded-onchain/SKILL.md', 12000], // <=12,000 B (-37% vs original 18,948 B), preserving passthrough/rent, Poofnet receipt, and pre-deposit custody rules
  ['openapps/SKILL.md', 8500],
]

test('always-loaded SKILL.md routers stay within their byte budgets and advertise progressive disclosure', () => {
  for (const [rel, maxBytes] of ROUTER_BYTE_BUDGETS) {
    const source = read(rel)
    const bytes = Buffer.byteLength(source, 'utf8')
    assert.ok(bytes <= maxBytes, `${rel}: ${bytes} bytes exceeds its ${maxBytes}-byte router budget`)
    assert.ok(
      source.includes('read lines 1-45 first'),
      `${rel}: missing progressive-disclosure instruction pointing agents to line-numbered Contents tables`,
    )
  }
})

test('sync-toc ignores code fences, disambiguates duplicate anchors, and computes exact post-insertion line ranges', async () => {
  const { syncTocText } = await import('../sync-toc.mjs')
  const filler = Array.from({ length: 145 }, (_, i) => `Body line ${i + 1}.`).join('\n')
  const sample = [
    '# Sample Doc',
    '',
    'Brief intro paragraph.',
    '',
    '## Overview',
    '',
    '```bash',
    '# Not a heading',
    '## Fake Section',
    '```',
    '',
    '### Details',
    '',
    filler,
    '',
    '## Overview',
    '',
    'Second overview body.',
    '',
  ].join('\n')

  const synced = syncTocText(sample)
  const tocBlock = synced.slice(synced.indexOf('<!-- toc:start -->'), synced.indexOf('<!-- toc:end -->'))
  assert.equal(syncTocText(synced), synced, 'syncTocText must be idempotent')
  assert.ok(!tocBlock.includes('Fake Section'), 'fenced code block headings must be ignored')
  assert.ok(tocBlock.includes('](#overview)'), 'first duplicate heading keeps base anchor')
  assert.ok(tocBlock.includes('](#overview-1)'), 'second duplicate heading gets -1 suffix')

  const lines = synced.split('\n')
  for (const line of lines) {
    const m = line.match(/^\| \[(.+?)\]\(#([^)]+)\) \| .+ \| L(\d+)-L(\d+) \|$/)
    if (!m) continue
    const startLine = Number(m[3])
    const endLine = Number(m[4])
    assert.match(lines[startLine - 1], /^## Overview$/, `start L${startLine} must match exact heading line`)
    assert.ok(lines[endLine - 1].trim().length > 0, `end L${endLine} must be non-blank`)
  }
})

test('policy-native financial state-machine guidance retains its cross-layer safety contract', () => {
  const page = read('bounded-onchain/docs/policy-native-state-machines.md')
  for (const expected of [
    'policy owns truth; functions and keepers',
    '`getAfter(/x)` reads final staged state',
    '`requiresInBatch`',
    '`requiresInBatch` is enforced by the realtime/client data plane',
    'bounded cursor',
    'independent differential oracle',
    'success is `_hook_completed == _transaction_hash`',
    'Every failed semantic receipt has a legal retry path',
    'retained target-network execution',
  ]) {
    assert.ok(page.includes(expected), `policy-native-state-machines.md lost guidance: ${expected}`)
  }
  assert.ok(page.split('\n').length <= 400, 'policy-native-state-machines.md exceeds the 400-line module budget')
})

test('the quick path names five builds and links only existing targets', () => {
  const page = read('bounded-backend/docs/quick-path.md')
  const rows = page.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Building') && !l.startsWith('|---'))
  assert.equal(rows.length, 5, `quick path must list exactly 5 builds, found ${rows.length}`)
  for (const match of page.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = path.resolve(path.join(root, 'bounded-backend/docs'), match[1])
    assert.ok(existsSync(target), `quick-path link target missing: ${match[1]}`)
  }
})

test('every example page embeds exactly one complete policy and stays readable', () => {
  const indexes = [
    ['bounded-onchain/docs/examples.md', 'bounded-onchain/docs'],
    ['bounded-backend/docs/examples.md', 'bounded-backend/docs'],
  ]
  const seen = new Set()
  for (const [index, base] of indexes) {
    for (const match of read(index).matchAll(/\]\((examples\/[^)]+\.md)\)/g)) {
      seen.add(path.join(base, match[1]))
    }
  }
  assert.ok(seen.size >= 10, `expected at least 10 example pages linked, found ${seen.size}`)
  for (const rel of seen) {
    const page = read(rel)
    const blocks = [...page.matchAll(/## Policy\n[\s\S]*?```json\n([\s\S]*?)\n```/g)]
    assert.equal(blocks.length, 1, `${rel}: expected exactly one "## Policy" json block`)
    assert.doesNotThrow(() => JSON.parse(blocks[0][1]), `${rel}: policy block is not valid JSON`)
    assert.ok(page.split('\n').length <= 200, `${rel}: exceeds the 200-line example budget`)
    for (const heading of ['## Operations', '## Why it holds']) {
      assert.ok(page.includes(heading), `${rel}: missing ${heading}`)
    }
  }
})

test('every example page has an e2e spec and every spec points at a real page', () => {
  const specsDir = path.join(root, 'scripts/policy-e2e/specs')
  const specs = readdirSync(specsDir).filter((f) => f.endsWith('.json'))
  const specPages = new Set()
  for (const file of specs) {
    const spec = JSON.parse(read(`scripts/policy-e2e/specs/${file}`))
    assert.ok(existsSync(path.join(root, spec.page)), `${file}: page ${spec.page} missing`)
    assert.ok((spec.tests ?? []).length >= 3, `${file}: fewer than 3 steps`)
    specPages.add(spec.page)
  }
  assert.ok(specs.length >= 10, `expected at least 10 e2e specs, found ${specs.length}`)
  const linkedPages = new Set()
  for (const [index, base] of [
    ['bounded-onchain/docs/examples.md', 'bounded-onchain/docs'],
    ['bounded-backend/docs/examples.md', 'bounded-backend/docs'],
  ]) {
    for (const match of read(index).matchAll(/\]\((examples\/[^)]+\.md)\)/g)) {
      linkedPages.add(path.join(base, match[1]))
    }
  }
  assert.deepEqual([...specPages].sort(), [...linkedPages].sort(), 'example pages and e2e specs must map one-to-one')
})

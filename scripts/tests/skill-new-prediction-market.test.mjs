import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// H004 + H005: the prediction-market example is a complete, copyable policy that
// was exploitable as written. H004 - creator resolution had no expiry gate and a
// zero-winner sweep could fire immediately, so a creator could resolve against
// their only trader and sweep the pot. H005 - the sell rule and hook read with
// get(), so two distinct sell paths in one batch each saw committed pre-batch
// state and both paid out, selling one position twice. These assert the fixes on
// the single-source-of-truth policy embedded in the page.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const page = readFileSync(path.join(root, 'bounded-onchain/docs/examples/prediction-market-amm.md'), 'utf8')
const policy = JSON.parse(page.match(/## Policy\s*```json\s*([\s\S]*?)```/)[1])

const resolveRule = policy['pmResolves/$marketId'].rules.create
const sweepRule = policy['pmWithdrawals/$marketId'].rules.create
const sell = policy['pmPositions/$marketId/holders/$holderId/sells/$orderId']
const sellRule = sell.rules.create
const sellHook = sell.hooks.onchain.create

test('H004: resolution is gated to [expiry, expiry + claimWindow]', () => {
  assert.match(
    resolveRule,
    /@time\.now >= get\(\/pmMarkets\/\$marketId\)\.expiryTs/,
    'resolve must require that expiry has passed, or a creator resolves early against a live market',
  )
  assert.match(
    resolveRule,
    /@time\.now <= get\(\/pmMarkets\/\$marketId\)\.expiryTs \+ get\(\/pmMarkets\/\$marketId\)\.claimWindowSec/,
    'resolve must be refused after the claim window closes, or a late resolution time-bars redemptions then sweeps',
  )
})

test('H004: the creator sweep requires the claim window fully closed, with no zero-winner shortcut', () => {
  assert.match(
    sweepRule,
    /@time\.now > get\(\/pmMarkets\/\$marketId\)\.expiryTs \+ get\(\/pmMarkets\/\$marketId\)\.claimWindowSec/,
    'sweep must require the claim window to have closed',
  )
  assert.doesNotMatch(
    sweepRule,
    /winningSupply == 0/,
    'the winningSupply == 0 sweep shortcut must be gone - a NO resolution sets it to 0 and would let the sweep race a live market',
  )
})

test('H005: the sell hook, not the rule, holds a second sell in the same batch', () => {
  // A rule never sees what an earlier write's hook staged; a hook's getAfter does.
  assert.match(
    sellHook,
    /^"?getAfter\(\/pmPositions\/\$marketId\/holders\/\$holderId\)\.yesBalance >= @newData\.yesIn && @TokenPlugin\.transfer/,
    'the sell hook must require the getAfter balance to cover the sell before it pays',
  )
  assert.match(
    sellHook,
    /getAfter\(\/pmPositions\/\$marketId\/holders\/\$holderId\)\.yesBalance - @newData\.yesIn/,
    'the sell hook must decrement from the getAfter balance',
  )
  assert.match(sellHook, /getAfter\(\/pmMarkets\/\$marketId\)\.collateralReserve/, 'the sell hook must quote from the getAfter reserve')
  // In the hook the mutable reserve/supply and balance are never read with a plain get()
  // (getAfter(...) does NOT contain the substring get(...)).
  assert.doesNotMatch(sellHook, /get\(\/pmMarkets\/\$marketId\)\.collateralReserve/, 'sell hook must not read reserve with plain get()')
  assert.doesNotMatch(sellHook, /get\(\/pmMarkets\/\$marketId\)\.yesSupply/, 'sell hook must not read yesSupply with plain get()')
  assert.doesNotMatch(sellHook, /get\(\/pmPositions\/\$marketId\/holders\/\$holderId\)\.yesBalance/, 'sell hook must not read yesBalance with plain get()')
  // The rule reads committed state: a getAfter there would suggest it sees an earlier sell, and it does not.
  assert.doesNotMatch(sellRule, /getAfter\(/, 'the sell rule must not read with getAfter')
  assert.match(sellRule, /get\(\/pmPositions\/\$marketId\/holders\/\$holderId\)\.yesBalance >= @newData\.yesIn/, 'the sell rule still requires the committed balance to cover the sell')
})

test('H005: the prose no longer presents a duplicate sell as acceptable', () => {
  assert.doesNotMatch(
    page,
    /but sells can, which is why sell payouts are AMM-priced against the reserve/,
    'the old text defending duplicate sells as intended must be removed',
  )
  assert.match(
    page,
    /if two writes in one batch could both spend the same balance, check and count it in the hook with `getAfter`, never only in the rule/,
    'the rule of thumb must put the guard in the hook',
  )
})

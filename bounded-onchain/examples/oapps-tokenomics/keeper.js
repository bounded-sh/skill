// Keeper: a scheduled function that writes rows into the permissionless claim
// collection, because fees do not auto-sweep.
// This write lands on Poofnet only. On devnet and mainnet ctx.bounded holds no key:
// sign with a service keypair kept in a function secret.
export default async function keeper(_args, ctx) {
  await ctx.bounded.set(`claims/cycle-${Date.now()}`, { note: 'keeper' });
  return true;
}

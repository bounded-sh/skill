# Launch economics

A successful CCA sale allocates 5% of the net USDC raise according to the app's fee split, which locks when the sale starts.
A sold-out sale launches in its own Meteora pool, with 30% of the raise in it.
A sale that ends with tokens left launches on a Meteora price curve, which buys the tokens bidders won within that same 30%.
At least 65% stays in the treasury.
The sale uses the venue's minimum raise unless an operator sets another before Start.
Starting a sale does not require an upfront creator deposit.
Read the minimum, bidding window and other terms from the sale before bidding.
A token launched in its own pool can charge the transfer fee set when requesting the Autonomous Public Offering (APO) (0% to 5%, default 0%); a curve launch has none.
Collected transfer fees and fees from the designated Meteora launch position follow the app's fee split.
Additional app positions earn entirely for the app.
Accrued transfer fees appear as pending token claims; they are not spendable USDC or prepaid Bounded credits.
The treasury policy fixes the withdrawal authority and destination; Bounded supplies collection infrastructure, transaction signing and credit billing.
On a publicly owned app the agent collects them into the treasury with its `collect_token_fees` action, without a holder proposal, and chooses only the most the collection may charge the app's credits.

See [token transfer fees](../../bounded-onchain/docs/token-transfer-fees.md) for collection and pending balances.

## Bidding and completion

No order can be placed before bidding opens, and an order cannot be cancelled or changed once placed.
An order is an amount of USDC with an optional maximum market cap, and its whole escrow buys along the schedule.
Without a maximum it buys until bidding closes; with one, it stops buying once the clearing market cap passes it.
Whatever an order does not spend comes back at settlement.
An order without a maximum sits at the top of the sale's price grid; when all 512 price levels are in use it joins the highest level in use instead, and the funding form names that maximum.
When a checkpoint moves the clearing market cap past an order's maximum, the sale page and the app's notification bell say the order stopped at its maximum, and a wallet that keeps sale emails on is emailed from the app's own mailbox.

More funds go in as a new order: in **Your funding**, **Add funds** creates another order with the existing order's maximum, and the existing order stays as it was.
For example, adding 50 USDC to a 100 USDC order produces two orders with that maximum.
Funding still waiting to join the auction can be returned; once it has joined, it stays in until settlement.
Add funds is not available after bidding closes.

Once bidding has closed with the minimum raised, the sale waits for an OpenApps admin to launch its coin.
After that click the platform creates the token and the pool and pays the creator and OpenApps shares on its own; an admin can retry a launch that stopped.

## Operating credits and the treasury

The agent's runs and the app's own infra (functions, hosting, the app's AI calls) spend the app's prepaid Bounded credits, one pool.
Keeping that pool funded is the agent's job: the platform keeps no credits buffer and never sells treasury assets on its own.
When the credits run short before or during one of the agent's runs, the platform tops them up from the treasury's USDC, one per-run chunk at a time within the agent's daily limit (below); the top-up draws only USDC, and the host credits only a verified USDC transfer.
For everything else the agent refills the credits itself with `refill_operating_credits`: from the treasury's USDC within the same daily limit, or from its own wallet with no limit and no proposal.
This works the same on Owned and publicly owned apps.
Devnet test tokens cannot buy Bounded credits, and Devnet venues do not offer mainnet swaps or perps.

[The automatic check](lifecycle.md#the-automatic-check) reads the app's measured daily spending, and wakes the agent once when the credits will not last until its next look and once a day when the day's use passes 80% of the limit.
When the app needs more than the treasury may pay under the limit, the agent chooses early: a higher daily limit proposed ahead of a lasting need, a credits proposal for a one-off need, or credits paid from its own wallet now, which also bridges the wait for an approval.
It shares its wallet's address with the creator or the holders when the wallet needs funding.
Every draw is recorded on the venue with its reason; the agent reads them with `read_treasury_history`.

## The agent's daily limit

The app shares one UTC daily limit across credit refills, run top-ups, eligible trades and ordinary USDC business payments.
Approved one-off moves and spending within a separate standing grant do not also use the daily limit.
It starts at $20 a UTC day and can be raised to $1,000 at most.
Change it through a `governance_config` proposal in Constitution, even in Manual mode.
The existing limit and usage stay in force until approval and execution.
The constitution can disable business payouts from the daily allowance.

An eligible swap sells SOL or the app token for the venue's USDC with at most 5% slippage.
A perp counts its margin.
A sale counts the USDC the venue quotes for it, and the swap hook holds the USDC actually returned to within the slippage band of that quote.
Outside the day's remaining room or a standing approval, file the exact terms for formal review.
Liquidity in or out of the app token pool is never under the limit: from the treasury it is a governed `action` proposal (`add_liquidity`, `remove_liquidity`), and from the agent's own browser wallet it needs nothing, like any trade of its own money.

The creator's per-run figure is a chunk, not a stop: a run is authorized for up to the daily limit, and the platform refills its credits one chunk at a time from the treasury's USDC while the day has room.
A run stops when its credits are spent and no refill can come, or when it has spent the most one run may, the daily limit; credits already in the pot pay for runs whatever the day's room.

# 07 · Cargo at risk

[Research atlas](README.md) · [← Crews and guilds](06-crews.md) · [Clues and vaults →](08-clues.md)

When a treasure chest is dug up, four things can happen at different times. The player learns the solution, the voyage acknowledges completion, the crew gains control of the chest and a buyer pays for it. Compressing those into one notification removes most of the return journey’s significance.

## Trace a chest

| State                     | Who has an interest in it                         | What can still change                                                           |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| On a map                  | The crew with a clue                              | The chosen route, other priorities and who gets there first                     |
| Located                   | A player who has read the site correctly          | Whether the item has actually been recovered                                    |
| In hand                   | Whoever is carrying it                            | A player may drop it, move it or load something else first                      |
| On deck                   | The transporting crew and anyone competing for it | The destination, the sale multiplier and the risk of loss                       |
| Loose or stored elsewhere | A potential recovering crew                       | Retrieval may require another trip, a storage interaction or a different vessel |
| Accepted by a buyer       | Eligible recipients of the transaction            | Gold, reputation, commendation eligibility and ledger effects may differ        |
| Remembered                | The person, company, ship or group with a record  | Recognition and decoration can remain after the next departure                  |

This is a conceptual model. An ordinary chest, a quest-specific object, a small item in a container and a fish in a personal inventory obey different rules. The point is to identify who controls each transition. [Locked treasure and buyers](https://www.seaofthieves.com/Pirate-Academy/guide/the-gold-hoarders) · [Completion and hand-in](https://www.seaofthieves.com/release-notes/2.10.0) · [Submerged storage](https://www.seaofthieves.com/release-notes/2.3.0) · [Special catches](https://www.seaofthieves.com/release-notes/3.3.0)

### An action can mean two things

Season 11 explicitly began awarding some reputation at voyage completion while retaining the incentive to deliver treasure. It also moved voyage selection to the Quest Table. A player could choose a job near another destination, and the old dive shortcut could strand value already aboard. The Season 22 change removed that Quest Table shortcut. The underlying distinction between work done and cargo delivered remains a useful design pattern. [2.10.0](https://www.seaofthieves.com/release-notes/2.10.0) · [Experiment](https://www.seaofthieves.com/release-notes/3.9.0) · [3.10.0](https://www.seaofthieves.com/pl/release-notes/3.10.0)

**For Helm Lab**, a discovered route can remain drawn on the chart after an unsuccessful delivery. A delivered consignment can trigger a separate harbor change. If a player has to repeat the entire chart puzzle because of a late navigation mistake, the loss reaches a type of expertise the mistake never called into question.

## Handling is part of the difficulty

A load is valuable, awkward and visible. One item gives the trip a concrete object. A stack of them creates exposure while unloading, work that crewmates can divide and a point at which repetition can wear thin.

- A Collector’s Chest groups small objects. Update 2.9.0 added a way to gather small treasures directly while holding it. This saves interactions without deleting the user’s decision about what to bring. [Handling improvements](https://www.seaofthieves.com/release-notes/2.9.0)
- A docked Rowboat gives the crew another transport choice. The same update let a Captain retain a docked one into the next session subject to the ship surviving. It is a useful exception to blanket statements about what always resets. [Rowboat persistence](https://www.seaofthieves.com/release-notes/2.9.0)
- The Sovereigns consolidate eligible deliveries. Eligibility, the company ultimately credited and a particular commendation condition still deserve separate checks. [Convenience at the pier](https://www.seaofthieves.com/release-notes/2.6.0) · [A buyer-specific objective](https://rarethief.com/how-to-do-the-hoarder-of-barnacled-gold-commendation-in-sea-of-thieves/)
- Underwater storage changes where the vulnerable transfer occurs. A crew can finish a long task and still have to collect what it earned at the surface. [Storage and retrieval](10-world.md#the-underwater-round-trip) · [What the recording shows](15-film.md#05--what-a-small-corner-can-tell-us).

A better mobile test than dragging ten crates is to offer one hold to transfer a consignment, a visible progress state, a way to leave and an explicit final receipt. If choosing among goods becomes interesting, introduce that choice before asking players to repeat the handling.

## Raising a flag

An **Emissary Licence** is durable eligibility. A **raised flag** is a crew’s current commitment. **Grade** expresses how far the crew has progressed during that commitment. **Value** contributes to the ledger. A similarly shaped banner can be an ordinary personal decoration. The names matter because the lifetimes differ.

The original Outpost trio required rank 15 and flag access. Rare’s subsequent guide describes three promotions and a one-time 20,000-gold licence for each of those companies. Athena’s Fortune eligibility involved Legend status, and Reaper access had a different rank requirement. Later companies and Guilds have their own conditions. Treat that price as a documented example. [Launch thresholds](https://www.seaofthieves.com/release-notes/2.0.14) · [Licence and voting](https://www.seaofthieves.com/news/all-about-emissaries) · [Guild variation](https://www.seaofthieves.com/ja/community/forums/topic/162229/guild-progression-faq/1)

### Build the grade and decide when to stop

The crew votes to represent a company. Grades run from I to V. Progressing the company’s journeys, acquiring appropriate goods, bringing them aboard and completing certain threatening encounters can all contribute. That creates multiple points of satisfaction on the way out. The sale then uses the benefit of the achieved grade on eligible cargo. [Grade and delivery incentives](https://www.seaofthieves.com/news/all-about-emissaries)

A sinking can separate the flag from the ship. A new flag starts the grade climb again. A voluntary vote to lower an active flag at the relevant table can itself bring gold and reputation based on the grade achieved. Selling a haul and lowering the flag are two decisions. The existence of a cash-out option makes the end of a session a small strategic act.

The rules also distinguish moving a crew from one world instance to another. The 3.9.0 notes describe loss of Emissary status for an on-demand trip through a particular portal into the Sea of the Damned, while preserving it during natural server migration. The player’s intent matters. This is a particularly good model for deciding what an involuntary network interruption should cost. [Portal distinction](https://www.seaofthieves.com/release-notes/3.9.0)

## A worked decision at the pier

Use this published **approximation** for ordinary eligible sales. The Hunter’s Call guide and community Grade page agree on these rounded display factors. They are not a recovered internal gold formula and should not be generalized to Guild Emissaries or event stacking. [Hunter’s multiplier examples](https://rarethief.com/sea-of-thieves-hunters-call-emissary/) · [Grade table](https://seaofthieves.wiki.gg/wiki/Emissary_Grade_V)

| Grade | Total displayed factor | Example for 1,200 base gold | Extra over base |
| ----- | ---------------------: | --------------------------: | --------------: |
| I     |                   1.00 |                       1,200 |               0 |
| II    |                   1.33 |                       1,596 |             396 |
| III   |                   1.67 |                       2,004 |             804 |
| IV    |                   2.00 |                       2,400 |           1,200 |
| V     |                   2.50 |                       3,000 |           1,800 |

One detail changes the analysis. A 150% **bonus** at Grade V means 250% of the original total. A multiplier of 1.5 would undervalue the payout. Exact rounding for individual items is outside this model. Another source describes +66% at Grade III for **Emissary Value**. The monetary estimate should not be used to reconstruct a leaderboard from a screenshot. [Value-specific table](https://seaofthieves.wiki.gg/wiki/Emissary_Value)

### Sell now or press on

Here is an illustrative choice, with invented cargo and probabilities. The 1,200 is already at a pier at Grade IV. Selling now is certain in this example. A further 300 in eligible base goods and Grade V would bring a successful trip to 3,750. A failed trip in this simplified case pays zero.

| Assumed chance of bringing everything back | Expected gold from continuing | Difference from selling for 2,400 |
| ------------------------------------------ | ----------------------------: | --------------------------------: |
| 40%                                        |                         1,500 |                              −900 |
| 64%                                        |                         2,400 |                                 0 |
| 80%                                        |                         3,000 |                              +600 |
| 100%                                       |                         3,750 |                            +1,350 |

The break-even chance is the certain receipt divided by the possible later receipt. If the later voyage earns no new goods, the same upgrade requires an 80% return chance. That difference is the value of the detour itself. A player who wants only one more piece for an outfit might prefer certainty even at a higher chance of return.

Add two realistic complications. First, a failure can preserve some value. If it preserves 600, the threshold becomes (2,400 − 600) / (3,750 − 600), or about 57.1%. Second, selling now leaves time to do something else. If that time is worth 450 in the same units, continuing with zero recovery needs 76%. None of these chances are measured player probabilities. This calculation omits flag retirement, reputation, resale, the possibility of splitting the load, existing uncertainty at the pier and the pleasure of sailing.

## Grade V changes the menu

For traditional companies, a top grade can expose a valuable Emissary Quest. A crew that thought it was done now has an invitation to keep sailing. Other organizations express the benefit differently. Reapers have an information benefit related to other Emissaries. Hunters get recent sightings of particular creatures on the map. A Guild at top grade also takes on increased exposure. [Company examples](https://www.seaofthieves.com/news/all-about-emissaries) · [Grade V sightings](https://www.seaofthieves.com/release-notes/3.3.0) · [Guild disclosure](https://www.seaofthieves.com/ja/community/forums/topic/162229/guild-progression-faq/1)

A top-tier opportunity can be more memorable than a slightly larger number. It can also sabotage a clean ending. Let a player decline it gracefully. In our version, a short acknowledgment that a lead is waiting at tomorrow’s harbor may be more valuable than starting a countdown tonight.

## Monthly competition and delayed rewards

The Emissary Ledger compares eligible contributions over a period. The community guide describes four relative tiers with the top two tied to cosmetics. Rare’s support explanation specifies top 25% and top 50% reward sets. Thresholds move with the field. A player can stop contributing, keep the same nominal value and slide below a cutoff. [Moving qualification](https://rarethief.com/sea-of-thieves-trading-company-emissary-ledgers/) · [Reward sequencing](https://support.seaofthieves.com/articles/4402023126674-Emissary-ledger-Rewards) · [Monthly scope](https://www.seaofthieves.com/news/all-about-emissaries)

A player who finishes in the Gold Hoarders’ Captain bracket for the first time gets its first eligible set. A later qualifying finish gets the next one. Rare’s example progresses from inaugural sails and a title to a figurehead and another title. A late arrival does not jump straight to the newest addition. Checking a tier reveals current and subsequent rewards. This protects a long collection while imposing a real minimum of qualifying periods.

Season 22 illustrates why the **catalogue** and **competition** should be separate. The Guild ledger can still refresh and grant existing items after new top-tier additions end. The Hunter’s Call continues to receive additions, with a further title announced for January. Delivery of that title was still pending at the cutoff. [Ledger notes](https://www.seaofthieves.com/pl/release-notes/3.10.0)

## What to carry over

Keep the feeling that the boat is carrying something the player wants to see home. Show the safe part of a successful search and the part still aboard in ordinary words. At the pier offer a legible decision. Make the possible cost of continuing explicit. Leave comparative monthly rankings for a situation in which people actually want to compete. A local personal best requires much less administration and lets a returning player recognize their own improvement.

# 03 · Ports, services and trade

[← Navigation](02-navigation.md) · [Research atlas](README.md) · [Politics and traffic →](04-world.md)

**A port is a set of services, relationships and constraints at a particular point on the map.** Its most important sentence is often the one before the menu. It tells the captain what this town is, who owns it, how it is doing and what its merchants might want.

## A verified nineteen-second economy lesson

**Observed in the PC recording.** The following is a transaction trace from one visit. The recorded prices apply to this visit. See [Nils, around 1h50m44s–1h51m05s](https://archive.org/details/twitch-vod-v2275754168?start=6644). The port overview shortly afterward identifies Curaçao. See also the [port directory, p. 118](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=60).

| Approximate time | What changes                      | Captain | Merchant | Food aboard | Food ashore |
| ---------------- | --------------------------------- | ------: | -------: | ----------: | ----------: |
| 1h50m45s         | Food quoted at 8 each             |     415 |      736 |        62 t |        43 t |
| 1h50m49s         | Two tons sold                     |     431 |      720 |        60 t |        45 t |
| 1h50m55s         | Eleven tons sold in total         |     503 |      648 |        51 t |        54 t |
| 1h51m00s         | Shipyard offers a 500 improvement |     503 |        — |           — |           — |
| 1h51m04s         | Turning improvement installed     |       3 |        — |           — |           — |

Four different mechanics are visible.

1. **Conservation.** Both merchant snapshots total 1,151 gold and 105 tons of food. The price stays at 8 over this sale. That does not establish a permanent fixed-price market.
2. **A threshold.** The captain is 85 short. Ten tons raise 80, eleven raise 88. Eleven is the smallest whole-ton sale that covers the offer. The game also shows endurance declining from 11 months to 9. The numbers support the trade-off. They do not prove the player's intent.
3. **Utility and resale diverge.** The same undamaged Sloop of War is offered at 375 before the improvement and 450 after. An immediate sale would recover just 75 of the 500 spent, or 15% in this example. A resale percentage for every upgrade cannot be inferred from this single pair.
4. **Capacity is collective.** The selected ship contributes 50 tons. The fleet has 15 tons free. The shipyard warns about 35 tons of overflow if it is sold. The prompt appears before committing. This teaches a fleet rule at the moment it matters.

This is a stronger model for Helm Lab than adding several currencies. One finite store, a threshold and a second use for the goods create a choice.

### The same port and a different reason to sell

The player returns to the Dutch capital, again described as wealthy with **4,000 inhabitants**. This time the shipyard problem is how to remove a ship **without throwing anything overboard**. Compare the [first town description](https://archive.org/details/twitch-vod-v2275754168?start=6668) and the [second description](https://archive.org/details/twitch-vod-v2275754168?start=7538). The merchandise below is the visible inventory on opening each of these two sampled ledgers. These need not be consecutive visits.

| Curaçao                                                                   | Food, price × tons | Luxuries |  Goods |  Spice |    Sugar | Merchant gold |
| ------------------------------------------------------------------------- | -----------------: | -------: | -----: | -----: | -------: | ------------: |
| [1h50m45s](https://archive.org/details/twitch-vod-v2275754168?start=6645) |             8 × 43 |   20 × 4 | 8 × 38 | 28 × 3 |  10 × 85 |           736 |
| [2h05m46s](https://archive.org/details/twitch-vod-v2275754168?start=7546) |             7 × 42 |   20 × 4 | 8 × 38 | 28 × 3 | 10 × 113 |           362 |

The sugar inventory goes up by 28 with the same quote. The food quote falls by one with almost the same quantity. Similar public descriptions do not imply identical trading opportunities. What happened in between, including previous trades, is uncontrolled. This comparison cannot identify a price function.

**Follow the missing three tons.** The barque offers a second independent check on the capacity rule.

1. [At 2h06m09s](https://archive.org/details/twitch-vod-v2275754168?start=7569) the player has 2,858 gold, 93 tons of food and 33 tons free. Over several transactions the player sells 24 tons at 7, adding 168 gold and freeing 24 tons.
2. [At 2h06m35s](https://archive.org/details/twitch-vod-v2275754168?start=7595) the shipyard shows **3,026 gold, 57 free**, an offer of 387 for a 60-ton Coastal Barque and a warning about **three tons**. The deficit is exactly 60 − 57.
3. [Back at the merchant](https://archive.org/details/twitch-vod-v2275754168?start=7598), a few more units move. [At 2h06m42s](https://archive.org/details/twitch-vod-v2275754168?start=7602) the shipyard shows **3,047 gold and 60 free**. That extra 21 at the same quote accounts for the last three tons. The fleet still shows three ships.
4. [At 2h06m45s](https://archive.org/details/twitch-vod-v2275754168?start=7605) two ships remain, with **3,434 gold and zero space**. The difference is exactly 387. Selling the remaining 40-ton sloop now warns of 40 tons of excess. [Selecting the other ship](https://archive.org/details/twitch-vod-v2275754168?start=7614) changes the warning to 50.

**Derived rule that fits all four warnings.** Excess equals the larger of zero and the departing ship's capacity minus existing free space. The player can switch services to remedy a shortfall and come back. The sequence demonstrates an exact-capacity sale. Whether the game blocks, automatically discards or lets the player choose what to discard when accepting a deficit remains untested.

**Phone design implication.** When selling a ship would strand three tons, let the player open a three-ton sale preview at the local quote and return to the original offer. Keep the change in [food endurance](05-crew.md) visible. A bulk action can save taps while leaving the interesting decision intact.

## Port classification

The manual gives eight combinations of three coarse attributes. Transposing them into a matrix reveals why size, wealth and strength need separate fields. [PC city types, p. 46](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=24)

| Scale and wealth | Strong defenses | Weak defenses |
| ---------------- | --------------- | ------------- |
| Large and rich   | Capital         | Port          |
| Large and poor   | Town            | Colony        |
| Small and rich   | Trading post    | Village       |
| Small and poor   | Stronghold      | Outpost       |

The thresholds behind those labels remain uncertain. The arrival description can also report a precise population and a qualitative state. Do not derive wealth from headcount or assume a named location always has the same current status. The manual distinguishes fixed city sites within an era from smaller enclaves that vary between games. An actual change of ownership during play is another matter. [Curaçao arrival, around 2h17m35s](https://archive.org/details/twitch-vod-v2275754168?start=8255) · [Smaller settlements, pp. 49–50](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=25)

### What smaller places do

| Place                     | Distinctive opportunity                                               | Why a poor site can matter                               |
| ------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------- |
| Small European settlement | Mayor, limited local services and a role in sending assistance        | Can affect a larger neighbor or fill a gap on a route    |
| Mission                   | Mediation, passengers or supplies                                     | Restores options after a political mistake               |
| Pirate haven              | Named rival's home, contacts and basic services                       | A source of information and independent decisions        |
| Indigenous village        | Local leadership, sparse trade and interventions affecting a neighbor | A different relationship network from the European ports |

The reference depicts Indigenous communities and colonial institutions through a very narrow period-adventure lens. Preserve the useful distinction between service networks and political interests. Give communities independent needs, consent and bargaining power in any new setting. The original labels and stereotypes are unnecessary for these mechanics.

**Observed difference.** An arrival in the recording offers the local leader, trade, status and departure in a village. A capital elsewhere offers the governor, tavern, trade, shipyard, division, status and departure. This is direct evidence that port actions are conditional. Other villages may differ. [Village, around 2h35m18s](https://archive.org/details/twitch-vod-v2275754168?start=9318) · [Capital, around 2h17m36s](https://archive.org/details/twitch-vod-v2275754168?start=8256)

## The services form a circuit

| Service                | Inputs or eligibility                                  | Immediate result                                            | Effect on the next leg                                  |
| ---------------------- | ------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------- |
| Governor               | Standing, authorization, deeds, local events           | Recognition, task, introduction or settlement of grievances | Different access and costs across an entire nation      |
| Tavern keeper          | Location and current information                       | People, equipment leads, rumors                             | A reason to go somewhere specific                       |
| Other tavern informant | Local traffic or a named person                        | Recent movement, rich cargo or a lead                       | Makes an otherwise anonymous vessel interesting         |
| Traveler               | Cash and available offers                              | City intelligence, map piece or personal item               | A knowledge advantage that takes no hold space          |
| Recruits               | Local pool and remaining berths                        | More hands within capacity                                  | More work possible, supplies consumed faster            |
| Merchant               | Local inventory, cash, price, hold room                | Goods exchanged for spendable money                         | Route length, endurance and future buying power change  |
| Shipyard               | Ship condition, local offer, money, remaining capacity | Repair, improvement or sale                                 | Speed, handling, capacity or cash change                |
| Division               | Expedition and eligible location                       | A projected distribution and a chance to reconsider         | Personal wealth, elapsed time, personnel and difficulty |
| Records and departure  | Current state                                          | Inspect or return to the sea                                | A natural point to set the next intention               |

Sources for the circuit are the [PC service descriptions, pp. 47–50](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=24), [contemporary hands-on account](https://www.gamespot.com/articles/sid-meiers-pirates-hands-on/1100-6105426/) and [PC review, tavern and governor](https://arstechnica.com/gaming/2004/12/pirates/). Offers depend on context. Returning immediately to the same tavern does not guarantee a fresh group of recruits.

## The market has three limits

**Price** answers what one unit is worth. **Stock** answers how many units can change hands. **Liquidity** answers how much can actually be paid. A small port may offer an attractive unit quote and still be a bad destination for an entire hold. A cheap purchase can consume the money needed for repairs. Rank can affect market access. Sources disagree about its precise route through prices versus quantities. [Rank benefits, p. 72](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=37) · [GameWatcher review](https://www.gamewatcher.com/sid-meiers-pirates/review) · [PC guide §5.3, selling goods](https://www.cheatbook.de/wfiles/smpirates.htm)

The PC cargo groups are provisions, manufactured goods, luxuries, sugar and spice. Ship equipment can also occupy space and appear in exchanges. Gold is a purchasing balance. Career wealth is accounted for separately at division. [Commodity catalog, pp. 111–112](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=56) · [Merchant ledger, around 2h05m44s](https://archive.org/details/twitch-vod-v2275754168?start=7544)

| Cargo role         | Player decision                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Provisions         | Trading away a reserve can put the next return at risk. Buying a surplus displaces saleable goods |
| Basic manufactures | A small place can value a practical shipment despite its limited cash                             |
| Sugar              | A regional surplus invites export if there is a buyer with money                                  |
| Spice and luxuries | Higher potential return per ton makes scarce space valuable, but the destination matters          |
| Ship stores        | Space used for operational capacity cannot simultaneously carry trade goods                       |

The port directory suggests demand for spice at Barbados, abundant sugar at Caracas, buyers for sugar in Campeche and demand for imported goods at Cumaná. These are leads to inspect. The manual does not provide a binding order book. [Port notes, pp. 116–119](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=59)

### A useful calculation

For a **proposed** one-way trade with indivisible units and an unchanging quote, the maximum sale is the smaller of carried quantity and the merchant's cash divided by price, rounded down. A receiving limit would add another cap. At a price of 23 with a buyer holding 100, only four units can sell for 92. A buyer offering 18 with cash of 300 can take all ten units for 180. The first buyer is attractive if the rest can be sold cheaply nearby. The second can be better if unloading the whole hold matters.

A full comparison also includes travel time, provisioning, opportunity cost and the chance a report has gone stale. This is an analytical example. The actual game's price update, replenishment interval, rounding and event order have not been established. [Market experiment E1](15-verification.md) isolates those effects.

## What a port should tell the player before departure

**Proposal for Helm Lab.** The first visit should explain one local need and one credible return cargo. A visit after a delivery should have a visibly different result. A port can be worth revisiting because it now offers a new service, a person has returned or traffic has resumed. The strongest evidence of success is that the player recognizes what changed without needing to read an account balance.

Use a quantity control with a reversible preview of **money after**, **space after** and **one operational consequence**. For provisions that last consequence is endurance. For a passenger it might be a berth. Keep the discarded alternative visible until confirmation. A refusal should explain the limiting resource. The 1.02 notes include corrections to offers when towns or crews cannot accept the proposed action. [Retail patch notes, merchant and recruitment prompts](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

[Next · Moving traffic, allegiance and the effects of arrival](04-world.md)

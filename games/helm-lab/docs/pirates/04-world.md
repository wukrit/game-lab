# 04 · A Caribbean that can change without the player

[← Ports](03-ports.md) · [Research atlas](README.md) · [Crew and plunder →](05-crew.md)

**A vessel has a purpose as well as a model.** A trader, a passenger service and a diplomatic courier could all use one hull. What makes them distinct is who cares, what is at stake while they travel and which fact about the world can change when they arrive.

## Four different relationships

The PC game has four major national powers. Each can disagree with the others and maintain its own opinion of the player. Pirate havens, missions, villages and individual contacts create additional relationships without necessarily implementing the same rank ladder. [PC manual, pp. 70–72](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=36) · [Contemporary account of changing allegiances](https://arstechnica.com/gaming/2004/12/pirates/)

| State                               | Example of a question it answers                           | Why it must be distinguishable                                    |
| ----------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Relations between two powers        | Are England and Spain at war today?                        | An event can be welcomed by several parties or by none            |
| A power's opinion of the captain    | Can I enter its ports on good terms?                       | A former sponsor can become hostile                               |
| Authority and permanent distinction | Am I commissioned, and what rank have I earned?            | Deeds can outlast a political falling-out                         |
| Local state and personal ties       | Who controls this port, who is here and what has happened? | Local access and an individual relationship can change separately |

**Reading an event.** If two powers share an enemy, a deed against that enemy can interest both governors. If peace intervenes, similar future conduct has a different political meaning. The log helps reconstruct the reaction. A letter of marque represents an official connection, normally obtained through a governor. The manual allows exceptional deeds to accelerate recognition. An estranged player may need amnesty, a payment, mediation or further service. The relationship can change over time. [Governors, p. 47](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=24) · [Recognition and loss of favor, pp. 70–71](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=36)

**An ambiguity that matters to designers.** Historical title, present benefits, access to a service and being pursued are four separate observations. The manual says lost favor can suspend benefits without destroying the title or its score. A detailed player guide reports retained benefits even under a bounty. A bounty is not, by itself, proof that the same relationship state was tested. [Experiment P1](15-verification.md) separates the variables. [PC guide §8.6](https://www.cheatbook.de/wfiles/smpirates.htm) · [Patch notes on rank and bounty display](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

## Eight promotions, four recurring needs

| Need         | Earlier distinction | Later distinction | What becomes easier                                 |
| ------------ | ------------------- | ----------------- | --------------------------------------------------- |
| People       | Captain, step 1     | Baron, step 5     | Recruiting locally                                  |
| Repair       | Major, step 2       | Count, step 6     | Reduced cost, then free work                        |
| Market       | Colonel, step 3     | Marquis, step 7   | More goods available, with a stronger later benefit |
| Improvements | Admiral, step 4     | Duke, step 8      | Reduced cost, then free improvements where offered  |

The benefits belong to the issuing nation. A new benefit can therefore change the best place to return to without changing the geography. Governors can also grant land. A promotion, an estate and a current cash award should be recorded separately. [Rank descriptions, pp. 71–72](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=36) · [PC review, recognition and trading](https://www.gamewatcher.com/sid-meiers-pirates/review)

**One appointment, four consequences.** In the recording the governor [addresses a captain](https://archive.org/details/twitch-vod-v2275754168?start=7624), restates a conflict, [recognizes a particular English ship](https://archive.org/details/twitch-vod-v2275754168?start=7632), then [grants Major and a national repair discount](https://archive.org/details/twitch-vod-v2275754168?start=7636). A second line [adds 100 acres](https://archive.org/details/twitch-vod-v2275754168?start=7642). A family member then [names Colonel as the condition for an invitation](https://archive.org/details/twitch-vod-v2275754168?start=7647). The interaction explains a past action, a benefit available now, a lasting asset and a reason to come back. The recent ship is acknowledged, but earlier credit is unknown. One recognition scene cannot establish a promotion threshold.

**Disputed arithmetic.** Players report small and large national reactions in the log, different thresholds by difficulty, the possibility of queued promotions and locally unfavorable reactions. A frequently repeated community table places the first promotion at two units on Apprentice and four on Swashbuckler. The same discussion includes counterexamples to treating every promotion as an independent fixed cost. The flags are useful evidence of direction and relative importance. They are weak evidence for a hidden integer balance. [Player reports and counterexamples](https://www.reddit.com/r/SidMeiersPirates/comments/dxgadf) · [PC guide §§5.4 and 8.6](https://www.cheatbook.de/wfiles/smpirates.htm)

### Another explanation with testable predictions

A more detailed player investigation by noloyolo reports a **nation value plus a city value** evaluated when speaking to the governor. It gives the first promotion a special test, national value alone at least three. It proposes subsequent cumulative thresholds of 6, 11, 16, 23, 30, 39 and 48 across the ranks above. It also reports that excess credit is removed from the national component on promotion, that local opinion can drift back toward neutral on monthly updates, and that some cities have exceptional resets. This is an independent proposed model. Treat its exact constants, unusual city exceptions and patch applicability as provisional. [Rank investigation, thresholds, conversion and monthly behavior](https://www.speedrun.com/sid_meiers_pirates_2004/guides/i83yk)

**Prediction.** Suppose a captain already holds Major with nine national units. One governor's city values the player at two, another at zero. A visit to the first should yield Colonel, the other should not. One extra national unit still leaves the second visit short of eleven. For a clean test, save before visiting either, restore between visits and avoid crossing a month boundary. The experiment could explain reports of variable thresholds without treating every anecdote as a separate difficulty rule. A second test can compare going directly to the governor with waiting through a month in a city with a reported reset.

## What is actually moving

The following groups organize observed or **reported** jobs by the variable they can change. The categories group outcomes. The internal class names and exact spawn algorithm remain unknown. Jobs may be ambient, generated by an offer or attached to a named character. A model alone does not prove the job.

| Traffic or event                    | What changes if it arrives or succeeds                            | Reliability and caveat                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Ordinary trade                      | Economic conditions on a connection                               | Independent accounts associate deliveries with growth. They disagree on the effect of a missed arrival |
| Smuggling                           | A commercial link across a political divide                       | Reported. Do not assume identical accounting to a regular merchant                                     |
| Local treasure shipment             | Concentrated portable value                                       | Distinct from a multi-stop fleet. Source and destination adjustments are uncertain                     |
| Treasure fleet                      | A sequence of moving high-value visits                            | Reports and timing matter more than an exact printed route                                             |
| New governor                        | Improvement to a receiving town's fortunes                        | Reported by players. Not equivalent to a change of national ownership                                  |
| Immigrants or refugees              | More inhabitants                                                  | Higher population can coexist with lower apparent prosperity                                           |
| Agricultural seedlings              | A chance to improve productive capacity                           | Reported as a special delivery. Secondary effects on population are unclear                            |
| Grain                               | Provisioning traffic                                              | Cargo is clearer than the exact town outcome                                                           |
| Troop transport                     | Reinforcement of an existing garrison                             | A town can change strength without switching flags                                                     |
| New naval vessel                    | Transfer or introduction of a ship                                | A reason for a rare hull to be traveling instead of stationed                                          |
| Payroll                             | A money-bearing service                                           | Anecdotal links to local wealth. Magnitudes are unknown                                                |
| Patrol or privateer                 | Regional pressure on other traffic                                | Can act without waiting for a player mission                                                           |
| Pursuer                             | Personal consequence of notoriety                                 | Distinguish a reaction to the player from ordinary traffic                                             |
| Pressure on a port                  | A possible setback to local conditions                            | Does not require an ownership change                                                                   |
| Invasion                            | Change of owner if successful                                     | Update the affected town, colors, benefits, allegiances and dependent offers                           |
| Pirate expedition                   | A local economic setback                                          | Can involve a haven leader and a nearby port                                                           |
| Village expedition                  | A different local setback, reportedly population loss             | Describes the game's abstraction only                                                                  |
| Peace proposal, ultimatum or pardon | An international relationship or the player's eligibility changes | Separate courier arrival from the political event and from the captain's reward                        |
| Named captain in transit            | An objective's location changes                                   | A report can be accurate when given and wrong when followed                                            |

Sources for the job families include [the PC contact rules](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=15), [non-city services](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=25), [mission and rival systems](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=37), [Butter's field inventory, §8.2](https://www.cheatbook.de/wfiles/smpirates.htm), [GameDev.net's economic example](https://gamedev.net/blogs/entry/2260422-looting-game-design-gold-from-sid-meier39s-pirates33), [player reports on moving assistance](https://steamcommunity.com/app/3920/discussions/0/4846525820988809696/) and [the discussion of post-takeover recovery](https://www.reddit.com/r/SidMeiersPirates/comments/194oh5p). The finer economic effects come principally from player documentation. Their numerical effects remain uncertain.

### A ship can arrive without you

**Interpretation.** The minimum convincing simulation has an origin, a destination, a reason to travel, a departure time, an arrival condition and a consequence. The boat on the water is evidence that the change is happening. A port message after arrival is evidence that it mattered. It is expensive and unnecessary to promise full player-grade physics for unseen journeys.

A useful diagnostic is to remove the player from the route and check whether anything changes. The 1.02 patch notes describe fixes for a privateer with no valid home, a recurring treasure fleet and AI activity at towns involved in personal objectives. Those are strong clues about the kinds of state these systems share. They do not establish how frequently remote ships are updated. [Patch details](https://www.codeweavers.com/compatibility/crossover/tips/sid-meiers-pirates-patch-102/patch-details) · [Contemporary patch report](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

### A town can recover in several ways

Imagine a new settlement leader succeeds in bringing 300 people to a 1,000-person town. If prosperity depends partly on resources per resident, unchanged total stores would yield about 77% of the previous stores per person. **This calculation uses invented inputs and a hypothetical model.** It explains how a successful passenger movement and a disappointing town label could coexist. It suggests recording cash, population, descriptions and services separately when testing.

A field report attributes the benefit of a merchant arrival to both ports. Another describes the missed trip as an actual loss to the origin but only a missed gain to the destination. To a player, a missed gain and an explicit debit can look identical. A comparison needs a no-departure control as well as an arrival and a loss. [Experiment W1](15-verification.md).

## A recurring convoy as a moving deadline

The PC guide reports a Spanish convoy entering near Trinidad, traveling west along the mainland, turning north toward Havana and leaving eastward. It describes cargo giving way to money along the journey. Tavern information can help locate the moving event. A ship carrying treasure and a member of that particular fleet need not be the same thing. [PC guide §7.8](https://www.cheatbook.de/wfiles/smpirates.htm) · [PC review, rumors of traffic](https://www.gamespot.com/reviews/sid-meiers-pirates-review/1900-6114066/) · [Respawn correction](https://www.codeweavers.com/compatibility/crossover/tips/sid-meiers-pirates-patch-102/patch-details)

**A useful contradiction.** The guide discusses an approximately two-year cadence, describes an odd-year rule and illustrates it with 1660 and 1662, both even. It also reports early replacements. Treat parity, the reset trigger and the meaning of departure versus arrival as unresolved. A reference calendar that promises the same convoy on the same date in every build would be misleading.

The design lesson is the changing reason to intercept or observe the route. The player can learn about an event early, arrive late and still find a meaningful next step. A local inquiry about the previous stop should give the player a direction to try while the convoy is still traveling.

## Seven questions for any Helm Lab traffic proposal

1. What fact about the destination is different after arrival?
2. Can the player see the trip before accepting anything?
3. Which fact is guaranteed and which is only a dated report?
4. Does the world advance if the player is elsewhere?
5. Can two requests refer to the same vessel without paying twice?
6. What happens if the destination or owner changes mid-trip?
7. Can the crew explain the outcome in a sentence a child could understand?

[Next · The expedition economy and why a crew wants to go home](05-crew.md)

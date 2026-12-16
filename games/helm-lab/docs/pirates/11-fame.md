# 11 · Fame, aging and endings

[← Hunts](10-hunts.md) · [Research atlas](README.md) · [Editions →](12-editions.md)

**The career page is a menu of ambitions.** A player can concentrate on one reputation, become widely decorated, find places, build a fortune or finish personal pursuits. The page recognizes all of those, but it does not value every activity equally. Its oddest edge case is that a perfect number can coexist with an unfinished journey.

## Audit the 126

The manual gives the principle of evaluating the career at retirement. The numerical reconstruction comes from PC guides, a player's game journal and a community that compares complete runs. Keep the categories separate even when one event advances several. [Retirement screen, p. 83](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=42) · [Butter, PC score categories, §8.7](https://www.cheatbook.de/wfiles/smpirates.htm) · [Game Journal, February 2006](https://mygamejournal.blogspot.com/2006/02/sid-meiers-pirates-scoring.html) · [Speedrun category and completion rulings](https://www.speedrun.com/sid_meiers_pirates_2004/news)

| Career entry        | Reported maximum | What is counted                                                    | What is easy to miscount                                   |
| ------------------- | ---------------: | ------------------------------------------------------------------ | ---------------------------------------------------------- |
| National titles     |               32 | Eight promotion steps for each of four nations                     | Bounty, present welcome and historical title are separate  |
| Personal wealth     |               24 | Secured personal money and land grants                             | Cash visible aboard is a different balance                 |
| Named rivals        |                9 | Distinct personal victories                                        | Moving up the ranking without resolving a rival            |
| Pirate hoards       |                9 | Nine finds, one each                                               | Defeating the owner need not discover the hoard            |
| Family              |               16 | Four searches worth up to four each                                | Map progress can already be credited before arrival        |
| Lost cities         |               16 | Four sites worth up to four each                                   | A complete drawing can fill the category                   |
| Relationship        |               10 | Best single result across multiple ongoing relationships           | Summing all visits or counting gifts twice                 |
| Principal adversary |               10 | Reportedly up to eight for map progress and two for the conclusion | Treating knowledge of the destination as a finished finale |
| **Total**           |          **126** | **32 + 24 + 9 + 9 + 16 + 16 + 10 + 10**                            | A score is insufficient as a save file                     |

**Design reading.** Titles and wealth together account for 56 of 126, about 44%. The nine famous rivals and their associated hoards account for another 18. A fully decorated wealthy captain who has also completed those two sets is still at 74, below the reported highest retirement threshold. The system pushes a player chasing the top occupation toward personal or exploration goals.

### Three careers with different missing pieces

These are arithmetic examples, independent of whether a particular generated world makes the combinations convenient.

| Example                                                      | Titles | Wealth | Rivals | Hoards | Family | Cities | Social | Finale |   Score |
| ------------------------------------------------------------ | -----: | -----: | -----: | -----: | -----: | -----: | -----: | -----: | ------: |
| Route builder with occasional discoveries                    |     18 |     15 |      2 |      4 |      4 |      0 |      5 |      0 |  **48** |
| Decorated collector who skips the final adversary            |     32 |     24 |      9 |      9 |     16 |     16 |      0 |      0 | **106** |
| Explorer with three cities visited and a complete fourth map |     32 |     24 |      9 |      9 |     16 |     16 |     10 |     10 | **126** |

The second example can reach the top job without finishing two tracks. The third describes a real scoring discrepancy. The speedrunning community recorded a maximum-score run without the last city, discussed whether that satisfied the spirit of completion and added a requirement to finish the career track. That is a **community rule**, separate from the game's own scoring. [Announcement and preceding 126-point discussion](https://www.speedrun.com/sid_meiers_pirates_2004/news)

### Wealth is the least resolved conversion

The source agreement is stronger on the inputs and ceiling than on the function. The PC guide reports diminishing returns and a large contribution from land. A commonly circulated alternative assumes a fixed gold amount per point and labels its own claim unconfirmed. Do not turn a speculative exchange rate into a design constraint. [Wealth notes, §8.7](https://www.cheatbook.de/wfiles/smpirates.htm) · [Community fame entry, 2004 section](https://sidmeierspirates.fandom.com/wiki/Fame) · [Observed importance of grants and division](https://mygamejournal.blogspot.com/2006/02/sid-meiers-pirates-scoring.html)

To test it, separate **the count of grants**, **acres**, **current cash**, **lifetime personal proceeds** and **number of divisions**. Record the wealth category before and after exactly one operation. A one-point jump near zero tells little about the threshold at 23. [Experiment R1](15-verification.md).

## How age constrains a career

The game charges different prices in calendar time for different actions. Travel spends time. A purchase or reading a ledger need not. The manual budgets roughly six months for a fresh expedition and describes confinement in months. Several short failed trips can consume more career than one long profitable outing. The manual associates age with harder personal challenges, stricter rhythm timing and recruitment difficulties. Medicine delays deterioration. [Time costs and aging, p. 82](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=42) · [Clock table](01-career-loop.md)

**A competing player model.** The guide describes an 18-year-old captain and eight health intervals. At three years per interval the critical age would be 42. At four and a half it would be 54. It attributes the difference to Medicine and the medicinal upgrades. The manual describes improved personal items replacing the old tier, so treating two item acquisitions as two simultaneous inventory slots is suspect. The arithmetic may describe cumulative benefit despite a single visible item. [Health and retirement, §§8.5 and 9](https://www.cheatbook.de/wfiles/smpirates.htm) · [Personal-item replacement](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=57) · [Discussion of playing through old age](https://steamcommunity.com/app/3920/discussions/0/38596748631552400/)

**Can you keep sailing?** The manual permits a very long career. Several players report that continuing an existing voyage stays possible after age would prevent a new one. The decision point may be _after dividing_. That distinction matters. A player can keep their current ship in motion and still be in their final expedition. A terminal outcome hidden behind an innocent-looking payout would be painful on a phone. [Test A1](15-verification.md). [Aging overview](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=41) · [Long-running voyage report](https://steamcommunity.com/app/3920/discussions/0/38596748631552400/) · [A player's health and retirement account](https://mygamejournal.blogspot.com/2006/02/sid-meiers-pirates-scoring.html)

## The retirement ladder

Occupation is an epilogue tied to fame. Below is a compact reading of the published PC player tables. The numerical boundaries are community evidence. A later revision resolves one overlap in the older guide. Another table disagrees by one point. [Older PC job list, §8.8](https://www.cheatbook.de/wfiles/smpirates.htm) · [Revised GameFAQs job ranges](https://gamefaqs.gamespot.com/pc/915017-sid-meiers-pirates/faqs/34143) · [GRYOnline retirement table, Polish](https://www.gry-online.pl/poradniki/sid-meiers-pirates-2004/zakonczenie-kariery/zd2c4d) · [Community job comparison across editions](https://sidmeierspirates.fandom.com/wiki/Retirement_Job)

| Points | Reported job | Points  | Reported job                       |
| ------ | ------------ | ------- | ---------------------------------- |
| 0      | Pickpocket   | 25–30   | Parson                             |
| 1      | Pauper       | 31–37   | Merchant                           |
| 2      | Clerk        | 38–44   | Innkeeper                          |
| 3–4    | Fisherman    | 45–52   | Shipwright                         |
| 5–7    | Mortician    | 53–61   | Fencing master                     |
| 8–10   | Bartender    | 62–69   | Magistrate                         |
| 11–14  | Constable    | 70–78   | Surgeon                            |
| 15–19  | Butler       | 79      | Disputed between surgeon and mayor |
| 20–24  | Farmer       | 80–91   | Mayor                              |
| 92–102 | Bishop       | 103–126 | Governor                           |

A 2006 play journal explicitly reports **92 → Bishop**. Several tables support **103 → Governor**, while the Polish list overlaps bishop and governor at 103–105. Earlier sources also overlap at 79–80. A later guide's narrower surgeon range is useful evidence for 79, but there is still disagreement. Preserve the exact final score and title in any future capture. [One player's 92-point result](https://mygamejournal.blogspot.com/2006/02/sid-meiers-pirates-scoring.html) · [Boundary discrepancies](https://www.gry-online.pl/poradniki/sid-meiers-pirates-2004/zakonczenie-kariery/zd2c4d) · [Test R2](15-verification.md)

## An ending for a short sailing session

**Helm Lab proposal.** Keep separate records for _learned_, _visited_, _changed_ and _remembered_. Award a chart entry when the player learns a bay exists. Mark it visited only after arrival. Write the persistent local change when a service is restored. On the next trip, let a person or a changed route acknowledge it. A player stopping after one delivery gets a real ending for that trip. A longer career can grow out of those memories without requiring a countdown or compulsory retirement.

[Next · The features that changed between releases](12-editions.md)

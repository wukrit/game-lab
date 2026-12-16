# 05 · Crew, food and dividing the proceeds

[← World](04-world.md) · [Research atlas](README.md) · [Fleet →](06-fleet.md)

**A recruit changes several budgets at once.** The newcomer can help run a larger fleet. They also eat, take up a berth and expect a share of the same money. A fast outbound trip can leave the player with a harder decision about coming home.

## The three balances

| Balance             | What changes it                                             | What to look at                                                    |
| ------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ |
| Expedition treasury | Trade, prizes, purchases and losses                         | Money available now, exposed to setbacks                           |
| Prospective shares  | Treasury, crew count, difficulty                            | Per-person expectations and the captain's cut on ending the voyage |
| Career wealth       | Committed proceeds and other recognized assets such as land | Personal record and final evaluation                               |

Personal wealth and the cash available on deck can diverge. The manual also says the next expedition starts with money equal to the captain's share. That does **not** establish that every subsequent division scores that same principal again. Tracking a cumulative award and tracking the cash left in hand are two different accounting problems. [Fame audit](11-fame.md) · [Division and restart, pp. 80–81](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=41) · [Career evaluation, p. 83](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=42)

## Staffing and supply

1. **Recruitment.** A tavern can supply people. Survivors of a resolved encounter may join. These are opportunities with limits. Past payouts can influence subsequent recruitment, and some national titles confer recruiting advantages. The detailed guide also associates availability with city size, competing local prosperity, recent visits and current morale. [Tavern services, p. 48](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=25) · [Titles and benefits, pp. 72–73](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=37) · [Butter, PC guide §5.1](https://www.cheatbook.de/wfiles/smpirates.htm)
2. **Allocation.** Each vessel needs a working complement. Followers consume personnel before the flagship can use the surplus. The player guide reports that a badly damaged addition needs more people and that changing flagship reallocates staff. This makes the crew displayed for the whole expedition a poor proxy for crew available in an encounter. [Fleet rules, p. 22](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=12) · [Community ship comparison](https://steamcommunity.com/sharedfiles/filedetails/?id=3184698457) · [PC guide, crew distribution](https://www.cheatbook.de/wfiles/smpirates.htm)
3. **Capacity.** A berth improvement and a cargo improvement would solve different problems. A sale can remove bunks as well as hold space. The guide reports excess people leaving when capacity disappears. Record both counts before and after a sale, especially when the crew has already exceeded the normal complement. [Ship limits, pp. 106–108](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=54) · [PC guide, crew caps](https://www.cheatbook.de/wfiles/smpirates.htm)
4. **Endurance.** The sailing display translates food into approximate months. Fleet details show the tonnage. The same stock can give a different estimate after recruiting. Time ashore on foot consumes provisions too. A long search has an opportunity cost even without an explicit deadline. [Hunger, p. 27](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=14) · [Land travel, pp. 54–55](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=28)
5. **Running out.** There is some grace before morale falls sharply. Resupplying halts that pressure. It does not guarantee that an old or unprofitable expedition suddenly feels worthwhile again. The manual associates ration efficiency with a cook in one place and preservation with a cooper in the specialist list. Keep those effects separate until tested. [Hunger and recovery](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=14) · [Cooper, p. 110](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=56)

**Example, invented numbers.** A fleet has 90 people available and two followers taking 10 each. Another captured ship needs 25. The expedition still lists 90, yet the flagship's potential complement falls from 70 to 45 before applying its own berth limit. Recruiting 25 restores those 70, raises consumption, and cuts the equal share of an unchanged 9,000 crew pool from 100 to about 78. The player has made three separate decisions by saying yes to one ship.

## Can the food display predict the size of the crew?

**An estimate to test.** A [community food reference](https://sidmeierspirates.fandom.com/wiki/Food) suggests one ordinary ton supports 20 people for a month. Suppose the merchant displays the whole months remaining, rounded down. For T tons and C people the prediction would be **floor(20 × T ÷ C)**. The 20 is reported. Rounding down is an assumption. The following reconstruction uses different screens of the same recording, leaving the crew count hidden until the check.

| Sample                                                                                  | Observed tons → months at a change | Crew consistent with both sides |
| --------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------: |
| [First visit, 1h50m47s](https://archive.org/details/twitch-vod-v2275754168?start=6647)  | 61 → 11, then 60 → 10              |                             110 |
| [Same sale, 1h50m51s](https://archive.org/details/twitch-vod-v2275754168?start=6651)    | 55 → 10, then 54 → 9               |                      109 or 110 |
| [Second visit, 2h06m09s](https://archive.org/details/twitch-vod-v2275754168?start=7569) | 92 → 12, then 91 → 11              |                      152 or 153 |
| [Same sale, 2h06m16s](https://archive.org/details/twitch-vod-v2275754168?start=7576)    | 84 → 11, then 83 → 10              |                      151 or 152 |

**How to reproduce the inference.** At 61 tons the captain has at least 11 months, so C ≤ 1,220 ÷ 11. At 60 tons the captain has less than 11, so C > 1,200 ÷ 11. Only 110 fits. The next change agrees. The [outbound display at 1h52m55s](https://archive.org/details/twitch-vod-v2275754168?start=6775) reads **110 crew**, nine months and three gold after the [refit](03-ports.md).

**A near miss worth keeping.** The intersection on the second visit predicts **152**. At [2h08m17s](https://archive.org/details/twitch-vod-v2275754168?start=7697) the merchant shows 66 tons and eight months. The [next recruitment offer](https://archive.org/details/twitch-vod-v2275754168?start=7701) explicitly counts **151** aboard and 18 available. [Back at sea](https://archive.org/details/twitch-vod-v2275754168?start=7742) the count is **169**, with seven months. The naïve estimate works for 66 tons both before and after recruitment but predicts 12 months for 91 tons with 151 people. The recorded label was 11.

A possible explanation is that the game rounds consumption to tenths of a ton before dividing. Under that hypothesis 151 people use 7.55 rounded to 7.6, and 91 ÷ 7.6 is just below 12. A headcount change before the tavern, different treatment of partly used stores or another modifier could also explain it. The crew count is read **later**, across a ship sale and other interactions. This is useful evidence against assuming exact arithmetic from a rounded display. See [test C3](15-verification.md).

**The specialist is a separate question.** The same community page implies 30 people per ton with a cooper. The [PC guide, §§5.1 and 8.4](https://www.cheatbook.de/wfiles/smpirates.htm) describes halving the consumption rate, which would imply 40 if the base is 20. At 60 people and six tons, those predictions are three and four months. A measured change in inventory over a known period would be more informative than another screenshot of an estimate.

## What “unhappy” means

The manual describes growing restlessness, a warning from the first mate, declining willingness to serve and eventual desertion. In port that can mean losing people. At sea a second vessel makes a materially different outcome possible when part of the expedition departs with it. The player can try to recover the boat. A small crew and one ship change the downside of prolonging a voyage. [Crew unrest, pp. 26–27](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=14) · [Reported consequences, §5.2](https://www.cheatbook.de/wfiles/smpirates.htm) · [A player's example of adding people late](https://steamcommunity.com/app/3920/discussions/0/3281443422927080525/)

### A falsifiable community model

The 2005 guide's rules of thumb were revised. Later versions and a player calculation describe the following candidate for a **well-fed** expedition. This is a reported reconstruction, with no independent executable check here. The later guide and players quoting it are one chain of evidence. [Butter, v1.5, morale](https://www.neoseeker.com/sid-meiers-pirates/faqs/99032-sm-pirates.html) · [Revised GameFAQs guide, crew happiness](https://gamefaqs.gamespot.com/pc/915017-sid-meiers-pirates/faqs/34143) · [Player calculation and discussion](https://www.reddit.com/r/SidMeiersPirates/comments/d63a53)

- Count pairs of elapsed months after a difficulty allowance. That allowance runs from four months on Apprentice down to zero on Swashbuckler, by one per step.
- Square the count, subtract zero, four or eight for the best instrument owned, then cap the result at 999. Call the result **pressure**.
- Use the current crew count plus 20, or plus one with a cook, as the **effective count**.
- The proposed minimum treasury for a band is **pressure × effective count × band − 500**. The four bands above mutiny run from one for unhappy through four for very happy. The relevant money is reportedly the expedition balance before division.

This reconstruction leaves short voyages where intermediate results are negative, rounding at odd months, hunger and the quartermaster's role unresolved. Avoid extrapolating it to those cases.

| Example on Adventurer, 60 people, cook, better instrument | Month 18 | Month 20 | At the cap |
| --------------------------------------------------------- | -------: | -------: | ---------: |
| Pressure                                                  |       56 |       73 |        999 |
| Minimum for band 1                                        |    2,916 |    3,953 |     60,439 |
| Minimum for band 3                                        |    9,748 |   12,859 |    182,317 |
| Extra gold for one more person at band 3                  |      168 |      219 |      2,997 |

**What the calculation explains.** With 11,000 gold and no further earnings, this crew can fall a band simply by waiting. At the cap, 1,000 per person gives 60,000, below even the predicted first threshold. A popular round number can fail by 439. The cap also predicts a sufficiently profitable expedition could last indefinitely on this dimension. The manual's narrative predicts eventual dissatisfaction. Those claims lead to different late games. See [C1 and C2](15-verification.md) and [players comparing long voyages](https://www.reddit.com/r/SidMeiersPirates/comments/1tjlvw8/the_most_demanding_crew_ive_ever_had/).

## Division is a decision with a preview

A settlement is enough in at least one recorded PC run. This resolves a useful ambiguity in the manual, which mentions cities and havens in its overview and cities and settlements in its instructions. [Where to divide, pp. 78–81](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=40) · [Middelburg settlement, 3h04m31s](https://archive.org/details/twitch-vod-v2275754168?start=11071)

- **Before accepting.** The screen offers a return to play. In the recording, a Journeyman captain sees 690 for a 10% cut, 112 for each sailor and the identity of the retained flagship. That is more information than a generic confirmation could carry. [Proceeds preview, 3h04m40s](https://archive.org/details/twitch-vod-v2275754168?start=11080)
- **Arithmetic check.** If the cut were exact and applied only to cash, 690 would imply 6,900 gross and 6,210 for the crew. Dividing by 55 gives roughly 112.91. The display is consistent with rounding down under those assumptions. Neither the exact pool nor the headcount follows uniquely from that one frame.
- **After accepting.** The next choice visibly offers the current tier, a lower tier or retirement. The manual ties the direction of an optional difficulty change to performance. One run does not identify the threshold. [Continuation choices, 3h04m47s](https://archive.org/details/twitch-vod-v2275754168?start=11087) · [Changing difficulty, p. 81](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=41)
- **Time passes.** Months go by, the flagship is refitted, and a smaller crew starts again. Previous payout satisfaction can influence the next crew. A calendar transition shows time passing, without resolving the total cost of every restart. [Calendar and return, 3h04m52s](https://archive.org/details/twitch-vod-v2275754168?start=11092) · [Next voyage, pp. 80–81](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=41)

**Why skilled players might skip the ceremony.** If dividing costs months of career time, strips away optional ships and requires rebuilding a good crew, a player able to manage morale may postpone it almost indefinitely. That makes the clearest reward screen the least attractive choice for an expert. An alternative for Helm Lab is a voluntary end-of-trip celebration with one permanent local change, available before dissatisfaction. A player doing a short evening sail should be able to finish happily.

[Next · Which ship, which equipment and which crew specialists](06-fleet.md)

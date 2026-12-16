# 08 · Walking, access and land scenes

[← Encounters](07-encounters.md) · [Research atlas](README.md) · [Society →](09-society.md)

**Going ashore changes the scale of the question.** From a ship the choice is which stretch of coastline to trust. On foot the choice becomes which small object matches a drawing. In a town it can shrink to a single door. A useful design distinction is what happens to _time_, _permission_ and _progress_ each time the scale changes.

## One coast, four different experiences

| Mode                  | Entry                                                                              | What carries over                                                 | Choice that ends it                                           |
| --------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------- |
| Normal port visit     | Approach a welcoming settlement                                                    | Local standing, fleet state, available leads                      | Finish services and depart                                    |
| Free walk             | Confirm landing on a stretch of coast                                              | Time, provisions, crew condition, clue set and the anchored fleet | Reach a place, return manually or recall the party            |
| Restricted town visit | Pursue a particular errand despite denied general entry, or resume after captivity | Access goal and possible time cost                                | Reach the offered destination, leave or face another delay    |
| Turn-based set piece  | Eligible town action or particular quest stage                                     | Group size, world context and objective                           | Complete the objective or return with a diminished expedition |

[Shore entry and return, pp. 52–55](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=27) · [Land overview, pp. 56–59](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=29) · [Town scenes, pp. 62–65](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=32) · [PC game modes in review](https://www.gamespot.com/reviews/sid-meiers-pirates-review/1900-6114066/)

### A useful asymmetry

The PC manual allows an immediate return command from deep inland. The player needs enough local knowledge to **find** a place, but can skip walking the same path back. A familiar clue becomes a landmark on the way in. On the way out it would mostly measure patience. Walking manually to the ship is still possible. [Embarking, p. 53](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=27)

A map can mix shapes visible from sea with objects that only become visible after landing. Near the right location, a marker makes the final interaction explicit. This is a handoff from deduction to confirmation. It limits the chance of searching the correct area, missing the last few pixels and concluding that the whole interpretation was wrong. Land travel still costs provisions and crew patience. [Map scale and local detail](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=27) · [On-foot HUD, markers and supplies](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=28)

**Three things to display before a landing.** Which party is leaving, where the vessel will wait and whether this is a real port. The last point matters for Helm Lab. A cove can be an excellent clue or shelter without promising a merchant or a settlement.

## A hostile town is a different kind of permission

The town minigame changes a general access problem into a specific errand. The documented destination buildings are the tavern and the governor's residence. Reaching one grants that interaction. Leaving it sends the captain back to the fleet. This does not imply a full tour of the shipyard, shops and other services. An escape has a different destination, the waiting crew. Capture can cost a portion of the career in confinement. [Reasons to enter, pp. 62–63](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=32) · [Objective buildings and return, pp. 64–65](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=33) · [PC town scene, §6.5](https://www.cheatbook.de/wfiles/smpirates.htm)

This creates a useful distinction between _the town welcomes this captain_, _a person inside will still deal with this captain_ and _the current job can be completed_. One Boolean for “friendly” struggles to express that. Time-loss mitigation can make an escape item meaningful without making it a universal key to every service.

### The scene can end a long way from where it started

Imagine a lead obtained at sea, a landing far from the ship, a town reached on foot, a limited visit, an unsuccessful local contest and eventual release. Which port owns the return point? Does the original lead still exist? Is the crew on land or on a ship? The retail patch history contains failures involving precisely these combinations, including leaving inland jails and a tavern loss after entering from land. [1.01 and 1.02 fixes covering chained scenes](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

A robust implementation would give each temporary scene its own entrance record and a valid fallback destination. Finish the current action once, validate the destination against the changed world, then restore a single active mode. A replayed result should never issue the reward or the penalty a second time.

## The turn-based diversion

**What was shipped on PC.** The manual describes a choice among three deployment locations, then alternating sides with selectable groups. A group can move, change facing, resolve an interaction or spend its action waiting. Changing selection preserves an unused action. That distinction matters on a small screen where people tap a piece just to inspect it. [Turn order and commands, p. 59](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=30)

- **Groups.** The player's crew becomes multiple units with three roles. Opposing and neutral participants have their own roster. Composition is largely assigned. The PC guide reports variation in group count and the occasional substitution of a much shorter character contest for the full scene. The exact thresholds need a controlled run. [Unit families, p. 58](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=30) · [Player observations, §6.3](https://www.cheatbook.de/wfiles/smpirates.htm)
- **Board.** Open ground, woodland, hills and impassable areas give the board structure. Occupancy, facing, position, variable group sizes and morale all matter. A frightened group can leave the contest before its personnel count reaches zero. [Board and morale, pp. 60–61](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=31)
- **Scoring.** Reaching the city can finish the scene. The result also depends on how completely the contest was won and the wealth available. A decisive result can give the player a choice of future national allegiance. A lesser success can yield a payout alone. A loss returns the expedition to the fleet with fewer people. [Victory, allegiance and loss](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=31) · [Contemporary PC account](https://arstechnica.com/gaming/2004/12/pirates/)
- **Propagation.** A change in owner should affect later visits, relationships, local opportunities and possibly existing objectives. Whether wealth, population and services recover together is an empirical question. [World model](04-world.md) · [Test W1](15-verification.md).

A separate player's land-scene study corroborates alternating sides and distinguishes the cash payout from eligibility to change the flag. It suggests the relative size of the parties matters to the latter outcome. The guide uses an approximate range. Treat the relationship as a test candidate alongside performance, city wealth and settlement type. [Yhabby, land-scene controls and outcomes](https://www.speedrun.com/sid_meiers_pirates_2004/guides/rnpek)

### A lesson in reading previews

Firaxis producer Dan Magaha describes a real-time prototype replaced by turn-based play after testing. An August preview uses simultaneous-turn language. The printed PC rules specify alternating sides. Those accounts document a changing design. Combining all three as shipped features would invent a fourth version. [Magaha on iterative development](https://www.gamespot.com/articles/sid-meiers-pirates-designer-diary-4/1100-6109151/) · [August 2004 preview](https://www.gamespot.com/articles/sid-meiers-pirates-updated-impressions-land-battles-and-more/1100-6104914/) · [Final manual](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=30)

**What to try first in Helm Lab.** A single walkable inlet or even a two-step shore inspection can answer the key design question. Can a player connect a shape on the existing chart to the 3D place, recognize a finer clue and come home satisfied? Test that before adding a second movement controller, a town navigation game or a tactical board. Keep an explicit way back to the ship on every temporary screen.

[Next · Invitations, dancing, relationships and social rewards](09-society.md)

# 14 · What belongs in Helm Lab

[← Feedback](13a-feedback.md) · [Research atlas](README.md) · [Passage study →](14a-passage.md)

**Recommendation. Give one existing crossing a second reason to sail it.** A player at Turtle Isle can see a need at Smugglers’ Key, recognize a chance to help someone on the way and arrive to find the harbor visibly changed. The [Lantern Run concept](../../VOYAGES.md) already contains the right places. First test whether the player makes an interesting choice. A full economy can wait.

This chapter contains **proposals**. It leaves characters, plot, tone and final rewards to the author. The game at revision [242532f](https://github.com/wukrit/game-lab/commit/242532fd9e2b0c19d5b9f147d277cd6575fcd077) is the baseline. The [current brief](../../GAME.md) explicitly leaves crew NPCs, an economy, mid-voyage saves, hostile ship AI, player sinking, multiplayer and streaming outside v2. The ideas below neither expand that scope by default nor claim that the proposed work has shipped.

## Keep these advantages

1. **The wind already matters.** The simulation has apparent wind, variable sea state, island shelter, currents and three distinct hulls. The proposed rescue route can change passage time simply by changing exposure to wind. [Measured comparison](14a-passage.md) · [Sail model](../../src/sim/sails.ts) · [Weather](../../src/sim/weather.ts)
2. **The chart is a playable instrument.** The current clue is solved by reconstructing two sight lines between real landmarks. Wrong attempts preserve earlier correct marks. Another hunt can change how evidence is interpreted without adding a whole new controller. [Voyage state](../../src/sim/voyage.ts) · [Chart](../../src/chart.ts)
3. **The first hunt already repays a promise.** Delivery restarts a visible ferry, unlocks the Two Shores pennant and offers a course for the crossing. That is a strong example of a result that matters beyond the reward screen. [Arrival card](../../src/arrival.ts) · [Voyage tests](../../tests/voyage.test.ts)
4. **Steering space is valuable.** The wheel, sail selection, secondary controls, configurable side and collapsible combat area already compete for one thumb. New decisions belong on the chart, on a dock card or in the existing contextual prompt. [Mobile controls](../../src/mobile-controls.ts) · [Layout](../../src/helm-layouts.css) · [Sail selection](../../src/sail-control.ts)
5. **A player can stop and think.** Opening the chart pauses the voyage. A moving objective that vanished while the player was reading would undo that accessibility choice. [Game loop](../../src/main.ts)

## How the reference maps to this game

| Reference question                     | Already available in Helm Lab                                  | Smallest informative experiment                                       | Larger dependency if it works                                             |
| -------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Where should I sail next?              | Twelve islands, visited marks, open-water pin, bearings        | A departure card with destination, likely wind and a reason to return | Reports with issue times and observed arrivals                            |
| Is a clue credible?                    | Four surveyed landmarks, retained ink, hints                   | Give two plausible coves and an observable discriminator              | Multiple independent maps and a placement validator                       |
| Is this a port?                        | Two physical jetties, distinct shorelines, speed-gated docking | Let an arrival card identify one service by the visible building      | More settled islands only where landmarks and approach water support them |
| What changes while I travel?           | Time, weather and a ferry after restoration                    | A named trip on an existing schedule with one arrival consequence     | A few route actors with jobs, destinations and independent records        |
| Is the detour worth it?                | Hands-on sailing, anchor, rowing, shallow water                | Add an optional stop to an existing passage                           | Berths, cargo capacity, time preferences                                  |
| What is this hull good for?            | Live presets with their own handling                           | Compare the same passage and optional stop on each                    | Distinct, earned utility fittings                                         |
| What do I bring home?                  | Chest, visible ferry, permanent pennant                        | Show who benefited on the next visit                                  | Collection, recap and a local log                                         |
| Will the same people remember me?      | Two port identities and a shared rescue outcome                | A local reaction tied to a completed job                              | Relationship state per contact and a policy for absence                   |
| What if I am late?                     | No expedition clock or job deadline                            | A missed departure leaves the next scheduled one available            | A calendar that can safely interact with saves and newer offers           |
| How do I pay for a longer trip?        | No market or crew upkeep                                       | Use one explicit space decision before introducing money              | Stock, liquidity, provisioning, recruitment and distribution              |
| What makes an encounter consequential? | Practice targets and optional combat controls                  | Compare towing, accepting cargo or bringing back a passenger          | Risk, condition, prize accounting, recovery and factions                  |
| What kind of captain am I?             | Shared keepsake across hulls                                   | Remember discovered routes, rescues and favorite hull separately      | Reputation, recognition and optional retirement                           |
| Is there a reason to replay?           | Seeded conditions, scenarios and a race concept                | Retry the same wind with an alternate path                            | Time trials, saved routes and a daily challenge                           |
| Do we need more minigames?             | Physical seamanship, map reasoning, anchoring and docking      | Let a successful route be an alternate path to information            | A social, town, rhythm or tactical mode only if it earns its interruption |

The question phrasing is deliberate. A two-port archipelago can reproduce a good _decision_ long before it needs hundreds of actors. Compare [what the crew system costs](05-crew.md), [what a prize can mean](07-encounters.md) and [why platform adaptations diverged](12-editions.md).

## The first playable experiment

**Existing premise.** The [Lantern Run](../../VOYAGES.md) already proposes a lighthouse supply trip and an optional stop. Keep the first version independent of the silver hunt. Do not make another job consume its letter, float, chart ink or gift.

| Beat      | Visible interaction                                                                           | Decision or failure to test                                                                           |
| --------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Offer     | At the fish market, show the destination and required action beside the familiar chart button | Can someone state what the destination needs and why sailing there will matter?                       |
| Plan      | Highlight the destination and allow a second optional mark                                    | Can the player compare a direct bearing with a sheltered or more exposed leg without accepting first? |
| Cast off  | Restore normal steering and one course arrow                                                  | Does the player keep control when leaving the card with a thumb already down?                         |
| Choice    | A recognizable marker appears near the proposed aid site. The chart can explain it            | A captain may stop, pass or continue. Avoid a hidden penalty for declining a favor                    |
| Stop      | Reuse the slow, anchored interaction pattern and show how to resume                           | Can all hulls approach without becoming trapped? Can a player change their mind before committing?    |
| Arrival   | Use the real berth, enforce the existing speed condition and settle once                      | Show the service or physical change and acknowledge the optional stop independently                   |
| Afterward | The view, chart and next visit agree on the new local state                                   | Will the player point to a difference in the world and choose another destination voluntarily?        |

**Start without a failure timer.** A longer line on the chart can be the faster route in this simulation. The [controlled passage study](14a-passage.md) shows why the optional turn is interesting and why an untested deadline could punish the wrong behavior. Offer the player's time in the recap for those who care. A later race can have explicit timing without putting the same pressure on every trip.

### Four branches worth implementing before new art

- **Decline.** Leave the harbor, return and find the same offer still valid unless the situation genuinely changed.
- **Accept, sail directly.** Delivery succeeds. The optional lead remains optional. The player can tell what they passed up.
- **Accept, help, deliver.** Both outcomes are acknowledged. The second action never overwrites the first destination.
- **Interrupt or revisit.** A chart inspection, a second dock tap or a hull change cannot duplicate the delivery, erase the other hunt or leave the captain with a dead course.

**A useful negative test.** Select another destination while carrying the delivery. The plotted course should change. The accepted job should remain. The captain does not have to promise to follow the line they happened to draw.

## Then add traffic with a reason to exist

Keep the current ferry as the example of a world change. Today its position is calculated from a route clock. An offset chooses the starting end. Each half-cycle lasts 150 seconds with a 136-second moving section and holds at the ends. The route advances at sea, pauses while docked and is independent of how many times a card is opened. [Route implementation](../../src/sim/voyage.ts) · [Departure and safety checks](../../tests/voyage.test.ts)

A next experiment could give **one** additional boat a single trip. Define a trip ID, origin, destination, departure tick, arrival tick, status and one observable load. A trip may be scheduled, underway, delayed or settled. The chart should distinguish a last sighting from an exact live position. Settle the trip once even when the player is looking away. Retrieve the same committed result on a revisit.

| Test case                                   | Expected behavior in a prototype                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| No intervention                             | The boat arrives, the sign or stock changes and a later report is consistent                               |
| Player helps                                | The help is credited once. The arrival can still matter independently                                      |
| Late report                                 | A dock tells the player when the news was true. It offers a useful next action if the ship already arrived |
| Missing or invalid destination              | Resolve to a known safe berth or postpone with an explanation. Avoid a permanently unfinishable job        |
| Two jobs use one landmark                   | Completing either removes only its own annotation                                                          |
| Calendar and player reach the dock together | Apply arrival and handoff in a defined order, then render the receipt once                                 |

## How much state is actually needed?

Separate these concerns even if a prototype stores them together.

| Lifetime                       | Current example                                     | Proposed next fact                              | Failure to avoid                                             |
| ------------------------------ | --------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| Gesture                        | Sail fan or steering drag                           | Press on a port action                          | A release leaks through and performs a second action         |
| Scene                          | Chart open, selected mark, arrival card             | Forecast of a trade or route                    | Looking at the offer commits it                              |
| Voyage                         | Visited flags, traced landmarks, chest, ferry clock | Accepted delivery, aid provided, arrival record | Reset leaves an old objective on a fresh map                 |
| Career, if introduced          | No general career save                              | Known routes, local trust, jobs completed       | A single number is used to reconstruct narrative state       |
| Browser preference or keepsake | Two Shores earned and flying state                  | Optional display of a keepsake                  | Starting over silently deletes the player's permanent reward |

Today [Keepsake](../../src/keepsake.ts) tolerates unavailable browser storage. Restart and reload begin a fresh voyage. Changing the hull can preserve voyage progress while resetting the physical vessel. Decide explicitly what that means for a job or timed route. For example, keep discoveries across a swap and mark any race as assisted. Do not silently turn a convenient sandbox feature into a shipment shortcut.

**Implementation boundary for later.** Keep the world facts and transitions in the deterministic simulation. Give each reward an identity scoped to its job and milestone. Have the chart, harbor, audio and 3D view read the same result. A future save needs a schema version, seed, clock, route progress, received rewards and character state. A debug snapshot intended for display is not sufficient for recovery.

### Three clocks to keep separate

- **Presentation.** Let the sun, moon, rain and lighting presets describe a scene. The existing [weather constants](../../src/sim/weather.ts) give a day 660 seconds and the lunar cycle eight days. A fixed sky for screenshots should never expire a job.
- **Sailing.** Use fixed steps at sea for movement, route progress and any declared sailing-time bonus. Follow the ferry precedent when the chart is open or the ship is docked. Reset the input on return without charging a backgrounded phone for elapsed real time.
- **Career.** If the game eventually charges days for refits or a new expedition, preview the time and affected arrivals, then advance the calendar as part of the accepted action. Keep job timeouts and notices deterministic when several arrivals share a date.

## An order that keeps the phone playable

1. **Another reason to cross.** One optional aid interaction, one meaningful handoff, a visible aftereffect. Reuse the current card and course marker.
2. **A small world with memory.** One scheduled traveler and one changing port fact. Add a journal page with a few dated events. Keep UI time and world time explicit.
3. **A market only if the choice is interesting.** Two destinations, one operational good, one attractive export, fixed quotes and limited buyer cash. Compare a predictable margin with the value of spare space. [Merchant evidence](03-ports.md).
4. **People and identity.** One helper with a specific capability and one contact who remembers prior work. A familiar face can do more than a new global meter.
5. **Longer careers.** Add durable storage, independent categories of achievement and a voluntary recap before considering recurring upkeep, factions or a second tactical mode. [Scoring pitfalls](11-fame.md).

### Playtest without telling the player the intended answer

Ask the player to choose a trip, open the chart while underway, return to steering, dock, then explain what changed. Repeat with the other hand and with audio disabled. Try a reload at the handoff and a declined offer. Listen for three unsolicited statements, **where I'm going**, **why I chose this route** and **what happened because I got there**. Record the first hesitation and the first action after the reward. Success is a player making a second plan of their own.

[Next · What the sailing simulation says about the proposed optional stop](14a-passage.md)

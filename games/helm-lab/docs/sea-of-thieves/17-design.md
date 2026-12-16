# 17 · A solo voyage plan

[Research atlas](README.md) · [← The Two Shores study](16-visibility.md) · [First collection specification →](18-collection.md)

**Start at the pier after the current hunt.** The player has rescued the silver, the ferry is running and the boat can wear a present. Ask them to put it away, leave, and show it to you on a different ship. This single trip tests ownership, display, navigation and the player's reason to come back. It needs no new island, adversary, plot or money.

The ideas below are proposals for Helm Lab. The [current game brief](../../GAME.md) excludes player sinking, hostile ship AI, an economy, crew NPCs, multiplayer and mid-voyage saving from v2. Everything through the first three trials can be explored within those constraints. The author keeps control of the setting and story.

## Two games pull in different directions

The [Pirates! book](../pirates/README.md) asked what would make a trip worth taking. This one also asks what makes that trip worth remembering. The games make different promises about the consequences of an evening at sea.

| Design question          | Sid Meier’s Pirates! (2004 PC)                                                   | Sea of Thieves                                                                                        | A useful compromise for Helm Lab                                                            |
| ------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| When should I stop?      | [Age, morale and the next division](../pirates/05-crew.md) make time valuable    | [Physical goods and a flag](07-loot.md) make a sale a moment of safety                                | Make a short complete delivery satisfying. Let players opt into a further risk at the pier. |
| What grows?              | [Ships and specialists](../pirates/06-fleet.md) can change what a captain can do | [Looks, access and records](03-captaincy.md) can grow while friends at different stages play together | Keep the three handling choices available. Reserve earned slots for expression.             |
| Why sail the same water? | [The political and economic situation](../pirates/04-world.md) can change        | [Crews and transient opportunities](10-world.md) interrupt familiar plans                             | Start with one visible harbor need and one optional interruption.                           |
| What is a map for?       | [Partial landmarks](../pirates/10-hunts.md) suggest a place                      | [Different clue grammars](08-clues.md) require different kinds of observation                         | Keep the chart. Change the inference a second visit asks for.                               |
| Why risk an encounter?   | [Prize taking](../pirates/07-encounters.md) can reshape the expedition           | [Reputation, a carried stake or a personal challenge](12-rivalry.md) can all motivate participation   | Offer a temporary wager with a clear exit. Keep previous awards.                            |
| What replaces applause?  | A [retirement record](../pirates/11-fame.md) turns a life into an outcome        | [Titles and displays](02-style.md) let others see personal history                                    | Let the player recognize the change at their own next departure.                            |

Consider the case of a faster sail awarded after a difficult passage. It could be an interesting strategic reward in a fleet game. In this game an attractive weave would become the correct speed choice, and players testing the wind with two different appearances would get different answers. Keep a performance choice in the hull or sailing setup, with its handling consequences explained there. The appearance can celebrate the choice without changing the result.

## Trial one · Make the gift come home

**Existing behavior.** The silver hunt resolves at either pier. The receipt, the gold sail on the returning ferry and the Two Shores pennant refer to the same achievement. The ferry and solved hunt belong to that voyage. The pennant can outlive it. Inspect the [quest transitions](../../src/sim/voyage.ts), [arrival card](../../src/arrival.ts), [chart behavior](../../src/chart.ts) and [stored flag](../../src/keepsake.ts).

**Proposed change.** Give the existing gift a home in the chart. A small sample of cloth and a plain explanation identify what happened. Show the worn state and offer one action to change it. The sample can stay in that space even after the next trip begins. If the player closes the chart before equipping, the item remains theirs. Keep sailing controls untouched.

Use the current arrival as a control. Give one group the existing outcome and another the same outcome plus the chart sample. On return, ask them to show what they earned, explain where it came from and choose whether to wear it. Distinguish “I prefer the original cloth” from “I have no idea where it went”. A high equip rate could reflect a hidden way to undo the change. The [pennant study](16-visibility.md) explains why checking the view comes first.

## Trial two · An observed coast

Reuse the current chart, anchoring affordance and existing shorelines. Put two small cropped coast drawings in a paused inspection sheet. Only one should match a visible feature on the actual coast. Supply equivalent written evidence describing the feature and the water beside it. Ask the player to pin a candidate and confirm it from safe water. A player can sail freely or change their mind.

1. Start with a dry run in the ordinary departure conditions. A plausible wrong candidate should survive the first glance and fail for an understandable reason.
2. Test the approach from both directions and each hull. Inspect foreground overlap, alternate zoom levels, lee drift, daylight, night and rain. If the distinguishing element disappears, either change the clue or give the player a way to inspect it again.
3. On a wrong observation preserve the negative evidence. A line such as “two stacks seen here” can be useful on the next attempt. Avoid an arbitrary penalty trip back to the same pier.
4. On a match, grant the Coast Print immediately. The harbor can later acknowledge it. The acknowledgment should not be required to retain the discovery.

For the first test, give the two coasts fixed identities. Let the test captain use hints and revisit both. A large pool of subtly impossible clues is an expensive way to discover that one of the source silhouettes reads poorly.

## Trial three · One load and one distraction

The [Lantern Run brief](../../VOYAGES.md) already specifies an outbound load and an optional stop. Give those elements different roles. The delivery earns its permanent look on a valid handoff. The rescue changes who is present at arrival or allows a further annotation in the current log. Missing the rescue leaves a complete delivery. A person who sees it late can decide to turn back without a hidden deadline.

| Moment                     | The question on a one-handed screen   | Proposed outcome                                                                                 |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| At Turtle Isle             | Where am I going and what will count? | The chart names the other pier and previews the appearance.                                      |
| Leaving shelter            | Why am I moving slowly?               | Keep the existing wind and boat feedback visible. Delay optional prompts.                        |
| Near the alternative route | Can I spare the detour?               | A single offer with a way to ignore it. Preserve the main heading.                               |
| During a stop              | Did I help?                           | Confirm the pickup once and restore the destination.                                             |
| On approach                | How do I hand this over?              | Use the familiar dock prompt. Postpone new offers.                                               |
| Alongside                  | What changed and what is mine?        | Show the light, the handoff and optional recognition together. Allow inspection after dismissal. |
| Next outing                | Why does my boat look different?      | Give the item a short origin note and a reversible choice.                                       |

The earlier [216 simulated passages](../pirates/14a-passage.md) complicate an easy assumption. The geometric detour was faster than the direct line in all 72 matched groups before a stop. With an eight-second stop, the comparison changed with the departure maneuver. Under an immediate turn it still won 33 of 36. After eight seconds straight it won 7 of 36. Extra meters are a poor price tag for an optional rescue. Start untimed. If most players always detour, ask what they expected to lose and what the wind actually did.

This also puts the two records in the right places. A **discovery** can count at the coast. A **delivery** counts at its intended destination. Showing the same completion message at pickup and handoff would obscure the decision about carrying the load farther.

## Trial four · Let the player choose trouble

Try a short challenge in an existing practice area before building a pursuing adversary. Let the player sail past, observe or explicitly enter. Preserve the previous route while the challenge runs. A recognizable start changes the scene. One temporary complication asks for a response. A visible interval without pressure lets the captain decide whether to finish or leave. A clear result returns the saved heading.

A simple version can use a scored passage followed by a voluntary second leg. Bank the first result or risk its **extra** flourish. Offer a matching quiet route with its own collectible. Existing controls keep their mirrored layout and cancellation behavior. If a gesture is cancelled, it must not spend the wager, begin a challenge, advance a tally or send the player to another camera.

Test the result with no countdown first. If players drift without understanding the objective, improve the invitation and exit. If they understand but the middle drags, test an announced change of phase. Record time to regain the intended course after a setback. That interval is a cost paid by the sailing game even if the contest was exciting. [Encounter reading](11-encounters.md) · [Rivalry and session cost](12-rivalry.md)

## What to postpone

- **A shop and exchange rates.** First learn whether two competing appearances make players choose. When everything can be earned directly from its source, every item is also a route suggestion.
- **A reputation ladder.** First ask whether the origin of a piece is legible a day later. Distinct harbor records can grow from remembered actions.
- **A live calendar.** Use conditions the player can revisit. A short trip in either light should do something worthwhile. A missed weekend should not leave a permanent gap.
- **A simulated crew and competitive service.** A single player can discover a trace, help a traveler or race a previous run. Friendship, improvisation, deceit and a shared audience have real social value. Be honest about what a local simulation can supply.
- **More permanent HUD.** Use the existing pause, chart, dock, arrival and contextual action first. A new status belongs in live play only when it changes the next action at sea.

If only one change survives review, keep the origin and reversible preview for the gift already in the game. It is the cheapest way to find out whether a player wants to build a collection.

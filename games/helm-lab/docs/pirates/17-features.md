# 17 · Feature index for a future build

[← Sources](16-sources.md) · [Research atlas](README.md) · [Helm Lab plan](14-helm-lab.md)

**Start with one decision you want a player to make.** Each feature name links to the section with its evidence and qualifications. The middle description summarizes the reference. The last column is a question for an original Helm Lab prototype. These 101 entries split some large systems into smaller decisions. They are an editorial count. The index creates no commitments for a release.

**What the test needs.** The labels describe the main requirement for testing the idea here. More than one can apply. Each row gives the most useful starting point.

- **Here** · Helm Lab already has a related interaction. Try the question on the current build. The two games may answer it differently.
- **Voyage** · Try a single crossing or expedition. A reset can clear this state.
- **World** · An independent actor, a changing place or more than one connected route matters.
- **Career** · Retain progress across departures, a reload or the end of an expedition.
- **Mode** · A separate interaction or presentation needs its own prototype. Test that independently before connecting it to a campaign.

A useful first pass is to choose one question under **Here**, try it on the sloop and the galleon, then choose one **Voyage** question that could make the return trip more interesting. The [measured passage](14a-passage.md) and [four branches of the first proposed trip](14-helm-lab.md#four-branches-worth-implementing-before-new-art) are examples.

## Starting a career and putting it down

| Feature                                                                               | In the reference                                                        | Test needs | Question for Helm Lab                                                  |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------- |
| [First run](01-career-loop.md#character-creation-changes-the-shape-of-the-map)        | A shared start reduces the number of choices before the first sail      | Voyage     | Can a first-time player cast off without understanding the setup menu? |
| [Captain identity](01-career-loop.md#character-creation-changes-the-shape-of-the-map) | A chosen name follows the captain into transactions and recognition     | Career     | Whose name appears on a receipt when the vessel changes?               |
| [Era](01-career-loop.md#the-five-starts)                                              | An opening date changes the distribution of friendly stops and services | World      | Can moving one service make a familiar crossing play differently?      |
| [Initial allegiance](01-career-loop.md#the-five-starts)                               | The first sponsor and starting location change the early circuit        | World      | Is the first friendly port identifiable from offshore?                 |
| [Personal specialty](01-career-loop.md#the-five-specialties)                          | A persistent aptitude makes one activity more forgiving or productive   | Career     | Can a benefit be felt on the first trip?                               |
| [Risk and return](01-career-loop.md#a-difficulty-selector-that-prices-risk)           | Difficulty changes the captain’s share as well as pressure during play  | Career     | Can someone request easier gestures without losing rewards?            |
| [Multiple clocks](01-career-loop.md#time-saves-and-interruption)                      | Different scenes consume different amounts of world time                | Voyage     | Does opening the chart or rotating the phone cost progress?            |
| [Manual save](01-career-loop.md#time-saves-and-interruption)                          | A player can interrupt a passage at selected times                      | Career     | Can a trip be resumed with the same wind, passengers and destination?  |
| [Automatic checkpoint](01-career-loop.md#time-saves-and-interruption)                 | An activity boundary creates a recovery point                           | Career     | Can a reload just after handoff issue the same reward twice?           |
| [Between expeditions](05-crew.md#division-is-a-decision-with-a-preview)               | A decision about the next expedition can change difficulty              | Career     | Are future terms visible before the player commits?                    |

## Reading the sea

| Feature                                                                              | In the reference                                                | Test needs | Question for Helm Lab                                                        |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------- |
| [Local and regional views](02-navigation.md#two-scales-of-attention)                 | The player moves between immediate steering and a regional plan | Here       | Can the chart reopen at the right place after a long crossing?               |
| [Point of sail](02-navigation.md#courses-and-time)                                   | Departure heading affects how quickly a destination is reached  | Here       | Will two players choose different routes to the same harbor?                 |
| [Weather and coast](02-navigation.md#courses-and-time)                               | Local conditions can make the shortest line inconvenient        | Here       | Can a player identify the reason for slowing down with all guides off?       |
| [Fleet pace](02-navigation.md#the-fleet-speed-dispute-matters)                       | The lead vessel, followers and staffing may affect travel       | Voyage     | Can a crew explain why the trip home takes longer?                           |
| [Sightings](02-navigation.md#contact-is-a-small-state-machine)                       | A passing silhouette can become an identified opportunity       | World      | How early can someone distinguish a scheduled arrival from an ordinary boat? |
| [Overlapping contacts](02-navigation.md#contact-is-a-small-state-machine)            | A nearby candidate must be identified before committing         | World      | Can the player switch between two boats without a mistaken selection?        |
| [Course planning](02-navigation.md#what-the-player-can-remember-outside-their-head)  | Chart information influences the next heading                   | Here       | Does a bearing still help while steering around an intervening island?       |
| [Ship log](02-navigation.md#what-the-player-can-remember-outside-their-head)         | Recent events explain news and reactions                        | Voyage     | Can the player reconstruct the last three changes without a recap prompt?    |
| [Active work](02-navigation.md#what-the-player-can-remember-outside-their-head)      | Leads and objectives are consultable during a trip              | Voyage     | Can a player keep a clue while following an unrelated course?                |
| [Fleet inspection](02-navigation.md#what-the-player-can-remember-outside-their-head) | Condition, appointments and ship actions share a manifest       | Voyage     | Can a player locate which ship owns an improvement?                          |
| [Contextual controls](13a-feedback.md#controls-and-identity-across-modes)            | The active scene changes the meaning of a small set of commands | Here       | After one-handed chart use, does the closing tap also steer or commit?       |

## Arriving and trading

| Feature                                                                        | In the reference                                                              | Test needs | Question for Helm Lab                                               |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| [Port identity](03-ports.md#port-classification)                               | A brief arrival description identifies the owner, prosperity and needs        | Voyage     | Can the player name one useful service after a glance?              |
| [Smaller settlements](03-ports.md#what-smaller-places-do)                      | Different kinds of places offer different subsets of services                 | World      | Can players predict what is available from the coastline?           |
| [Tavern](03-ports.md#the-services-form-a-circuit)                              | A visit can provide people, leads, an item or local conversation              | Voyage     | Does a second visit explain which offers have changed?              |
| [Governor](03-ports.md#the-services-form-a-circuit)                            | A visit settles past deeds and can open new opportunities                     | World      | Can the host name what the player did to earn a benefit?            |
| [Shipyard](03-ports.md#the-services-form-a-circuit)                            | The player can compare repair, improvement and sale on individual ships       | Voyage     | Can a quote survive visiting the merchant and coming back?          |
| [Cargo mix](03-ports.md#the-market-has-three-limits)                           | Goods compete with provisions and operational stores                          | Voyage     | Will someone leave space unused for the return trip?                |
| [Finite buyer cash](03-ports.md#the-market-has-three-limits)                   | The highest price can still leave goods unsold                                | World      | Does the preview stop at the affordable amount?                     |
| [Inventory and demand](03-ports.md#the-market-has-three-limits)                | Availability and quote can move independently                                 | World      | Is a stale quote clearly distinguished from what can be bought now? |
| [Unit transactions](03-ports.md#a-verified-nineteen-second-economy-lesson)     | Both parties’ balances and quantities change as the player trades             | Voyage     | Do both accounts reconcile after a bulk sale or cancellation?       |
| [Refit economics](03-ports.md#a-verified-nineteen-second-economy-lesson)       | Paying to improve a hull need not increase its resale price by the whole cost | Voyage     | Can the player see what is permanent and what can be recovered?     |
| [Overflow warning](03-ports.md#the-same-port-and-a-different-reason-to-sell)   | Losing capacity can force a second decision before a sale                     | Voyage     | Does the warning disappear at exactly zero excess?                  |
| [Switching services](03-ports.md#the-same-port-and-a-different-reason-to-sell) | A short trip back to the merchant can solve a shipyard constraint             | Voyage     | Can the player return to the previously selected hull in one tap?   |

## A world that keeps moving

| Feature                                                                    | In the reference                                                       | Test needs | Question for Helm Lab                                               |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| [International relations](04-world.md#four-different-relationships)        | An action can please several powers while angering another             | World      | What happens if peace is declared while a request is in progress?   |
| [Commission](04-world.md#four-different-relationships)                     | An official relationship can precede formal distinctions               | World      | Is permission to act separate from being paid?                      |
| [Hostility and pardon](04-world.md#four-different-relationships)           | Recent conduct can make an old sponsor inaccessible                    | World      | Can the player always find a way back into good standing?           |
| [Rank benefits](04-world.md#eight-promotions-four-recurring-needs)         | Distinctions affect hiring, repairs, trade and improvements            | Career     | Does a new benefit change the port chosen for the next return?      |
| [Local opinion](04-world.md#another-explanation-with-testable-predictions) | A reported city component may modify national credit                   | World      | Can two hosts respond differently while both decisions make sense?  |
| [Commercial traffic](04-world.md#what-is-actually-moving)                  | A merchant has a destination and a possible effect on local conditions | World      | Does a delivery arrive if the player stays elsewhere?               |
| [Passengers and supplies](04-world.md#what-is-actually-moving)             | Different loads can alter population or local resources                | World      | Can an increase in population coexist with a shortage?              |
| [Diplomatic courier](04-world.md#what-is-actually-moving)                  | A trip can change a political relationship                             | World      | Can a second report of the same arrival trigger a duplicate change? |
| [Ownership change](04-world.md#what-is-actually-moving)                    | A town can acquire a different government                              | World      | Do the flag, services and pending invitations agree after a change? |
| [Offscreen arrival](04-world.md#a-ship-can-arrive-without-you)             | A simulated trip can settle while the player is elsewhere              | World      | When the chart reopens, do the port and the last sighting agree?    |
| [Recovery](04-world.md#a-town-can-recover-in-several-ways)                 | An interruption to trade can affect the two endpoints differently      | World      | Can a missed benefit be told apart from an actual loss?             |
| [Recurring convoy](04-world.md#a-recurring-convoy-as-a-moving-deadline)    | A recurring event moves between ports and changes value                | World      | Does a late report give the player a useful next stop?              |

## People, supplies and ships

| Feature                                                                            | In the reference                                                           | Test needs | Question for Helm Lab                                                          |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| [Three accounts](05-crew.md#the-three-balances)                                    | Spending money, expected payouts and accumulated wealth differ             | Career     | Which total changes when a voyage ends?                                        |
| [Recruitment](05-crew.md#staffing-and-supply)                                      | A finite group can join a crew that is already aboard                      | Voyage     | Can a player see both the new headcount and what it costs to feed them?        |
| [Staff allocation](05-crew.md#staffing-and-supply)                                 | Followers need people who would otherwise work on the lead ship            | Voyage     | Is a staffing shortfall explained before accepting another ship?               |
| [Provision forecast](05-crew.md#can-the-food-display-predict-the-size-of-the-crew) | The same supplies can represent fewer months after recruitment             | Voyage     | Do adjacent quantities round predictably at the month boundary?                |
| [Unrest](05-crew.md#what-unhappy-means)                                            | A long voyage with too little reward can cost personnel or a ship          | Voyage     | Is there a clear chance to remedy a shortage before a loss?                    |
| [Shared incentives](05-crew.md#a-falsifiable-community-model)                      | Each recruit changes the amount available per person                       | Voyage     | Will an experienced player ever prefer a smaller crew?                         |
| [Division preview](05-crew.md#division-is-a-decision-with-a-preview)               | The captain sees expected personal and crew shares before deciding         | Voyage     | Can someone decline and resume without forfeiting anything?                    |
| [Fresh expedition](05-crew.md#division-is-a-decision-with-a-preview)               | Some assets survive the split and time advances                            | Career     | Does the player know what will stay before accepting?                          |
| [Adding a ship](06-fleet.md#the-acquisition-loop)                                  | A prize is a chance to acquire an asset from the world                     | Voyage     | What is offered when the last fleet slot is full?                              |
| [Changing leader](06-fleet.md#the-acquisition-loop)                                | One active ship can be selected from multiple owned vessels                | Voyage     | Can the player distinguish switching control from teleporting a hull?          |
| [Hull families](06-fleet.md#nine-families-twenty-seven-printed-entries)            | Different hulls make different trade-offs between speed and space          | Here       | Can the three existing hulls each make a useful trip the others struggle with? |
| [Crew limits](06-fleet.md#why-the-table-alone-can-mislead)                         | Damage and additions complicate nominal capacity                           | Voyage     | Can someone check usable capacity independently of the catalog?                |
| [Local refits](06-fleet.md#where-an-upgrade-lives)                                 | A visit improves one chosen vessel                                         | Voyage     | After switching vessels, is the change still attached to the right one?        |
| [Specialists](06-fleet.md#eight-specialists)                                       | A person with a distinct job can change the value of the entire expedition | Voyage     | Can one named helper replace a menu of passive bonuses?                        |
| [Personal gear](06-fleet.md#the-captains-equipment-collection)                     | A better item may replace a weaker one and a gift can be consumed          | Career     | What useful substitute appears if the player owns the item already?            |

## Encounters, loss and going ashore

| Feature                                                                           | In the reference                                                            | Test needs | Question for Helm Lab                                                       |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------- |
| [Mode transitions](07-encounters.md#a-chain-of-short-modes)                       | A local scene inherits conditions and returns an outcome to the map         | Mode       | Are position, condition and existing objectives preserved across the cut?   |
| [Pursuit](07-encounters.md#forced-contact-and-voluntary-commitment-differ)        | Some encounters begin because another actor is interested in the captain    | World      | Can players read that intent early enough to change plans?                  |
| [Recoverable flotsam](07-encounters.md#why-several-game-meters-coexist)           | Small pickups during a scene have their own accounting                      | Voyage     | Is a recovered object added once when the result screen opens?              |
| [Character contest](07-encounters.md#a-duel-runs-two-contests-in-parallel)        | Individual progress and a parallel crew contest can affect the same outcome | Mode       | Can both signals be read without watching two corners at once?              |
| [Prize settlement](07-encounters.md#the-prize-is-a-set-of-independent-decisions)  | Money, recruits, cargo and hull retention resolve separately                | Voyage     | Does declining cargo preserve an earned payment?                            |
| [Cost of keeping a ship](07-encounters.md#a-number-the-catalog-cannot-tell-you)   | The needed crew can exceed the nominal minimum                              | Voyage     | Is the remaining availability shown next to the choice?                     |
| [Loss with a reserve](07-encounters.md#failure-and-recovery-matrix)               | A follower can become the new lead vessel                                   | Voyage     | Can the player continue with the remaining supplies and objectives?         |
| [Loss of the last ship](07-encounters.md#failure-and-recovery-matrix)             | A forced recovery can cost time while preserving earlier achievements       | Career     | What is still true when play resumes?                                       |
| [Shore inspection](08-shore.md#one-coast-four-different-experiences)              | The chart leads into a separate search among recognizable terrain           | Mode       | Can someone identify the right cove without starting a second walking game? |
| [Quick return](08-shore.md#a-useful-asymmetry)                                    | The player can skip a solved return journey                                 | Voyage     | Once a landmark is recognized, what would a repeated walk add?              |
| [Restricted visits](08-shore.md#a-hostile-town-is-a-different-kind-of-permission) | An unfriendly destination offers a distinct access problem                  | Mode       | Can an unavailable service still give a useful alternative?                 |
| [Failure ashore](08-shore.md#the-scene-can-end-a-long-way-from-where-it-started)  | A failed visit can cost time and change where play resumes                  | Career     | Is the way back to a familiar port obvious after the cut?                   |
| [Turn-based shore scene](08-shore.md#the-turn-based-diversion)                    | Exploration can hand off to a different time model                          | Mode       | Can a new player understand whose turn it is and how to leave?              |

## Contacts, rhythm and discovery

| Feature                                                                               | In the reference                                                                   | Test needs | Question for Helm Lab                                                      |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------- |
| [Eligibility](09-society.md#invitations-depend-on-place-and-history)                  | An introduction can precede permission to participate                              | World      | Can a locked invitation name an achievable condition?                      |
| [Dance cues](09-society.md#the-rhythm-game-beat-by-beat)                              | Gestures reveal an upcoming movement before the beat                               | Mode       | Can the player tell what to do while the phone is muted?                   |
| [Timing and forgiveness](09-society.md#the-rhythm-game-beat-by-beat)                  | An accepted input and a flourish are different grades                              | Mode       | Can assist settings preserve access without obscuring a better result?     |
| [Returning relationships](09-society.md#a-relationship-is-a-sequence-of-visits)       | A repeated activity can mark a later step in a longer relationship                 | Career     | How will players know the story advanced when the scene looks familiar?    |
| [Gift and reunion](09-society.md#a-relationship-is-a-sequence-of-visits)              | Possession, offering a gift and fulfilling a later obligation are separate actions | World      | If a gift is declined, who still owns it?                                  |
| [Reward substitution](09-society.md#a-separate-reward-system)                         | A lead that has lost its value can be replaced by another clue                     | World      | What happens after a player has found everything in one category?          |
| [People and politics](09-society.md#when-the-world-changes-underneath-a-relationship) | A change of government can intersect with a personal commitment                    | World      | Is there an explicit way to finish a promise after a contact moves?        |
| [Treasure payoff](10-hunts.md#a-hunt-in-eighty-seconds)                               | A specific find produces a public reaction and visible changes                     | Here       | Will the player recognize the restored crossing on a later pass?           |
| [Escort](10-hunts.md#jobs-have-different-clocks)                                      | The traveling party’s arrival matters separately from the captain’s                | World      | What happens if the player arrives first?                                  |
| [Short job](10-hunts.md#jobs-have-different-clocks)                                   | A named place or person gives an excursion a concrete objective                    | Voyage     | Can someone skip one job without losing an unrelated lead?                 |
| [Stale report](10-hunts.md#information-is-perishable)                                 | A moving person can leave the place named in a tip                                 | World      | Does every report tell the player when it was true?                        |
| [Map fragments](10-hunts.md#fragments-reveals-and-quest-dependencies)                 | A purchase or reward can reveal more than one part of a chart                      | Voyage     | Can progress show what is known without miscounting the number of finds?   |
| [Parallel searches](10-hunts.md#fragments-reveals-and-quest-dependencies)             | Different activities can produce leads for the same search                         | World      | If two searches use one landmark, can both be completed in either order?   |
| [Named rivals](10-hunts.md#rivalry-has-three-ledgers)                                 | Standing, mobile wealth and a buried fortune can change separately                 | Career     | Does a find leave the owner and their other accomplishments accounted for? |
| [Ambiguous landmarks](10-hunts.md#how-a-promising-clue-goes-wrong)                    | Repeated silhouettes can leave several sites consistent with a clue                | Here       | How many reachable places satisfy every clue before the final reveal?      |

## Feedback, other editions and endings

| Feature                                                                                    | In the reference                                                           | Test needs | Question for Helm Lab                                                          |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| [Place and prosperity](13a-feedback.md#what-the-team-built)                                | An arrangement can change with the port’s circumstances                    | World      | Can a change of fortune be recognized without reopening the ledger?            |
| [Music and timing](13a-feedback.md#what-the-team-built)                                    | A separate volume control preserves a rhythm cue                           | Mode       | Can the player opt out of music and still act on time?                         |
| [One visit, many outcomes](13a-feedback.md#one-town-visit-as-an-interface-test)            | A meeting can acknowledge a past deed and point toward the next one        | Voyage     | Can a first-time player retell why they received a benefit?                    |
| [Ship identity](13a-feedback.md#controls-and-identity-across-modes)                        | A mark on the ship can express the captain’s identity                      | Here       | Does the pennant remain recognizable at sailing distance on all hulls?         |
| [Presentation settings](13a-feedback.md#controls-and-identity-across-modes)                | World detail and other graphics choices can vary independently of play     | Here       | Can every important landmark still be identified on a smaller screen?          |
| [Different final steps](12-editions.md#four-answers-to-i-think-the-treasure-is-here)       | Several ports of the game ask for different proof of a treasure location   | Mode       | Is the final interaction testing observation or just dexterity?                |
| [Gesture input](12-editions.md#2-gestures-work-differently-at-different-levels-of-urgency) | The iPad adaptation changes what the hand does in a timed scene            | Here       | Can a thumb reach the full motion and back out before committing?              |
| [Shared play](12-editions.md#4-a-multiplayer-reference-needs-a-very-specific-label)        | Some editions add a separate local contest                                 | Mode       | What can be enjoyed together without synchronizing two careers?                |
| [Several kinds of fame](11-fame.md#audit-the-126)                                          | Independent achievements contribute to one total                           | Career     | Does an explorer have a satisfying ending without excelling in every activity? |
| [Completion gaps](11-fame.md#three-careers-with-different-missing-pieces)                  | The same total can represent different unfinished objectives               | Career     | Can a recap name an undiscovered place even if its map is complete?            |
| [Personal fortune](11-fame.md#wealth-is-the-least-resolved-conversion)                     | Land grants and cash can outlive the current expedition                    | Career     | Are reinvested earnings credited only once?                                    |
| [Aging](11-fame.md#how-age-constrains-a-career)                                            | Health can affect present performance and the chance of another expedition | Career     | Can someone finish a preferred objective after a warning?                      |
| [Retirement](11-fame.md#the-retirement-ladder)                                             | A summary turns the record of play into a closing occupation               | Career     | Can a player tell which decisions led to the ending?                           |

[Return to the research atlas](README.md)

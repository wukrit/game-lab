# 08 · Clues and vaults

[Research atlas](README.md) · [← Cargo at risk](07-loot.md) · [Work on the water →](09-livelihoods.md)

A good treasure map is a question that can only be answered by looking at the world. A bad one is a small picture of a waypoint the player is about to follow anyway. The most transferable part of the research is **what information each clue withholds** and how a player can recover it.

## Six clue structures

| Form                | What the player knows                           | What is missing                                 | Productive action                                             |
| ------------------- | ----------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| Complete silhouette | Island outline, local marks and a target        | Island name or exact physical position          | Compare coastline to chart and use local references           |
| Sequential riddle   | A location and currently legible instruction    | Next instruction and final position             | Interpret a landmark and perform a contextual action          |
| Wayfinder           | A changing direction                            | The final picture, often assembled in fragments | Follow evidence and make a new estimate after each find       |
| Cropped chart       | A highly specific local shape and target        | The surrounding island                          | Identify the larger coastline that contains it                |
| Picture clue        | An artist’s view of several recognizable things | Where the observer stood                        | Recreate the relationship between foreground and background   |
| Inconsistent map    | A set of plausible observations                 | Which observation is false                      | Check the drawing against reality and explain the discrepancy |

The first three are documented by the [Gold Hoarders guide](https://www.seaofthieves.com/Pirate-Academy/guide/the-gold-hoarders) and [Vaults of the Ancients](https://www.seaofthieves.com/vaults-of-the-ancients). The last three appear in the [Legend of the Veil walkthrough](https://rarethief.com/sea-of-thieves-legend-of-the-veil-voyage-guide/) and its [recorded comparison around 5m30s](https://archive.org/details/youtube-8CTt8_NIzvo?start=330). The columns are an analysis of the player’s reasoning.

## Make a silhouette useful

The complete-chart exercise has three scales. First recognize the island in an archipelago. Then orient the paper with respect to the coast. Finally relate a small mark to a physical feature. A player can be good at one scale and bad at another. A single huge arrow resolves all three, including the parts they enjoyed.

A better assistance ladder is progressive. Offer the broad region first. Then suggest a distinct bay or nearby rock. Finally show a forgiving local search area. A good hint eliminates a plausible mistake without doing the entire task for the player.

In our [current chart](../../src/chart.ts) the cruise can stop while the player studies it. Keep that property. Let the player compare a clue with a north-up chart without requiring precise rotation of a second miniature paper. Preserve the selected clue and the current zoom when they briefly return to the deck. Flipping the HUD for the other hand should leave geography alone.

## A riddle is a sequence of confirmations

Rare describes riddles that disclose one step at a time. A line may require an action. A lantern can help trigger progress. A compass can count deliberate paces. The introduction specifically warns that more than one landmark may fit a description. [Riddle behavior](https://www.seaofthieves.com/Pirate-Academy/guide/the-gold-hoarders) · [Navigational tools](https://www.seaofthieves.com/pirate-academy/guide/navigational-tools)

A useful analysis separates the **referent** from the **confirmation**. Recognizing the right arch is an act of interpretation. Raising a light there demonstrates an intention. Revealing the next line confirms that both were correct. Without that last acknowledgment the player can make the right inference, stand slightly outside a trigger and spend ten minutes disproving their own good idea.

| Failure                                  | What the player might conclude | Fair response in an original mobile version                            |
| ---------------------------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| Several features answer to the same noun | “The writing is arbitrary”     | Add an orientation or relationship that distinguishes them             |
| Correct place, unexpected action         | “Nothing here works”           | Let the tool or chart acknowledge that the place is right              |
| Correct action just outside the volume   | “The clue is wrong”            | Give a near response and let recognition persist through a small drift |
| Correct geometry, obstructed view        | “The island has changed”       | Use an accessible sightline, an alternate angle or a chart fallback    |
| Interruption after a solved step         | “I have to start over”         | Preserve the ink and restate the active question                       |

The most important constraint at sea is motion. A person on land can stop with precision. A boat has inertia, leeway, wave motion and a turning radius. Translate a tiny point into a short passage through an area, a stable bearing or a deliberate choice to anchor. Avoid a requirement that three moving objects coincide on a single frame.

## The key is also an exit

Vaults of the Ancients links a directional instrument to fragments of a map, then to a key and the place it can open. The Gold Hoarders can accept the recovered key. The crew may instead take the key to the matching vault for a larger opportunity. [The fork described by Rare](https://www.seaofthieves.com/vaults-of-the-ancients) · [Introduction of the voyage](https://www.seaofthieves.com/release-notes/2.0.18)

A key normally tells the player to keep going. Giving it a sale value creates a legitimate short ending. It is also a better warning than a generic “danger” label. Players can see what they are giving up when they decide to consume it.

### What changes inside

A community account describes a short opening of roughly three minutes, several recoverable valuables and a further chamber puzzle. Three medallions can reveal three pillar images. A fourth image combines information from the preceding ones. Correct submission can reveal a particularly valuable chest. The available interval and exact layout should be verified for a particular vault and build. [Wayfinder and vault sequence](https://seaofthieves.wiki.gg/wiki/Wayfinder_Voyages)

This is a change of pace and a division of labor. One person can seek the evidence, a second reason about symbols and a third carry goods beyond the threshold. Greed competes with puzzle solving for the same interval. “Found the chamber”, “opened the prize” and “got the prize out” are separate successes. A direct transplant would make a solo player pay the time cost of all three roles.

For mobile play, offer a short safe salvage and a voluntary deeper search after the boat is secure. Time can pass in explicit selections. Taking the longer search might mean a different tide of opportunities on the return. If active time matters, explain exactly when it runs and suspend it while reading. A successful key sale deserves its own receipt and completed record.

## Three variations with the same island budget

The recorded Veil guide is particularly helpful because it changes the problem while showing the same book and travel interface. Its editing compresses travel. Use the timestamps to compare information, never to estimate average task length.

### Change the scale

Around [6m01s](https://archive.org/details/youtube-8CTt8_NIzvo?start=361) the book shows a fragment with a mark. The guide discusses matching it to the larger map. By [6m20s](https://archive.org/details/youtube-8CTt8_NIzvo?start=380) there is a find in the sand. The challenge is to recover missing context. A lone arc of yellow sand is poor evidence. An arc with an unusual bite out of it and a neighboring offshore rock can be enough.

For twelve islands, keep a list of every plausible match. Reject a crop that fits more than one at the actual printed size. Test mirrored-looking bays, two different rotations of a curved coastline and night lighting. A unique solution in the author’s high-resolution source is insufficient.

### Change the viewpoint

Around [6m31s](https://archive.org/details/youtube-8CTt8_NIzvo?start=391) an illustrated spread and a ground-level view are available together. At [6m52s](https://archive.org/details/youtube-8CTt8_NIzvo?start=412) the view opens up along a path. At [7m04s](https://archive.org/details/youtube-8CTt8_NIzvo?start=424) the illustration is back up for comparison. The rhythm is look, move, check. A clue interface that forgets its page interrupts the core interaction.

Use one stable far feature and one near feature. Ask whether the tower appears between two rocks, for example. Test both directions along the bearing. If the reverse bearing also works, add the horizon or the side of a headland as evidence. Leave enough lateral tolerance for a turning ship. Expect rigging and sail position to interfere in at least one camera.

### Change the truth condition

The Lying Map presents several apparent correspondences. A real rock painting disagrees with a symbol. Finding the mismatch identifies a search location. The guide’s [rock view at 7m22s](https://archive.org/details/youtube-8CTt8_NIzvo?start=442) and [map at 7m27s](https://archive.org/details/youtube-8CTt8_NIzvo?start=447) show why the comparison works. [Detailed solution logic](https://rarethief.com/how-to-solve-sudds-lying-map-quest-during-the-veil-of-the-ancients-voyage-in-sea-of-thieves/)

The player needs reason to believe that exactly one deliberate discrepancy exists. If the art team changed a roofline, moved a jetty or let a tree obscure a visible mark, a second unintended discrepancy can destroy the puzzle. Version the clue with the local scenery and include it in art review. An inconsistency puzzle is a promise about the fidelity of every apparently irrelevant detail.

## A Helm Lab clue review

The actual first hunt uses four named landmarks. It accumulates marks, constructs two sight lines and places the find at their intersection. The letter can be recovered by more than one route. The ship then has to anchor and recover a physical prize before either port can receive it. [Voyage code](../../src/sim/voyage.ts) · [Playable sequence](../../VOYAGES.md)

| Test                                     | Pass condition                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| Remove labels                            | The intended features remain distinct by shape or relation                                  |
| Begin from either harbor                 | The clue is still available and the apparent order of the islands has a fair explanation    |
| Switch camera during comparison          | The active instruction and already drawn lines survive                                      |
| Hide the closest feature behind cloth    | Another useful camera, chart or stable route to the evidence exists                         |
| Move one island in a development fixture | The sight-line solution and chart agree, or authoring validation reports the error          |
| Change the sky                           | Recognition survives plausible rain or darkness, or the player has a meaningful way to wait |
| Revisit after solving                    | The final mark and reason for it remain understandable                                      |

The smallest new variation worth testing is a cropped coastal sketch with two candidate places. Let a player select a likely match in the chart and sail to verify it by looking for the offshore feature. A wrong candidate can teach something useful about that shore. Grant a chart annotation immediately. Offer a second trip home with the valuable find. This reuses the known loop while testing a new skill.

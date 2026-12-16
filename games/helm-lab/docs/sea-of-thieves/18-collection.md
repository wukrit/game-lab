# 18 · First collection specification

[Research atlas](README.md) · [← A solo voyage plan](17-design.md) · [Field notebook →](19-tests.md)

A small collection should give a player a reason to choose. The first gift establishes that a look can be earned. A second pennant makes preference visible. A chart print gives an observer something to see while the mast is out of frame. A final hem rewards range. The proposed collection has **four objects, three deeds, three places to wear things, no currency and no deadline**.

The current [Two Shores gift](../../src/keepsake.ts) exists. The other names, art, transitions and costs in this chapter are a design exercise. A [stand-alone model](tools/collection.ts) uses no game code, account, clock, network or local storage. Changes in the interactive reader vanish when the page is reloaded.

## The first tray

| Piece       | Source of entitlement                                 | Surface and visual idea                             | What to check                                                                                                                        |
| ----------- | ----------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Two Shores  | Existing silver handoff at either pier                | The existing gold masthead cloth                    | Its meaning survives replay and a change of hull.                                                                                    |
| Twin Lights | One successful Lantern Run handoff                    | A dark pennant interrupted by two wide light panels | It competes for the same place as Two Shores. Selecting it never destroys the gold one.                                              |
| Coast Print | One verified sketch from the proposed observation     | An embossed strip alongside the chart legend        | Safe outside the playable chart, with a large recognisable shape. It never supplies an answer to the puzzle.                         |
| Homeward    | Both the delivery and the observation in either order | A stepped seam at the foot of the existing sail     | Use an ordinary fabric treatment within the current outline. The effect must survive realistic zoom without hiding sailing feedback. |

The fourth piece requires two independent activities. It can be earned before the silver hunt. There is no chain of prerequisites forcing a quiet observer into a contest. In a larger collection, keep one complete, desirable goal available within each style of sailing. Mixed achievements are useful invitations once the underlying activities are already worthwhile.

### How many actual looks

With every item earned the pennant has three choices, including ordinary cloth. The chart and hem each have two. That makes **12 equipped combinations**, including all ordinary surfaces. Three hulls yield 36 hull-and-look pairings to inspect before changes of light, movement or viewpoint. Four gifts are already enough to expose compatibility issues. The two pennants are alternatives. Advertising sixteen independent combinations would overpromise.

A possible production sequence is to add just the collection view for the existing gift, then a competing cloth, then the chart strip, then the hem. Each step tests a new constraint. If space on the chart is exhausted, put the print inside the collection sheet instead. If the hem alters the apparent sail area, move the motif to a static display and re-evaluate the promise to players.

## Try the record

Start from a player who previously lowered the gold flag. Repeat the delivery of silver. Earn a new pennant, select it and replay both sources. The selected pennant should stay put. Now clear it. Both choices should remain available. Finish the observation. Each of the chart and hem can now be enabled independently.

| Recorded facts    | Which pieces are owned             | Possible selections |
| ----------------- | ---------------------------------- | ------------------: |
| None              | None                               |                   1 |
| Silver            | Two Shores                         |                   2 |
| Oil               | Twin Lights                        |                   2 |
| Survey            | Coast Print                        |                   2 |
| Silver and oil    | Both pennants                      |                   3 |
| Silver and survey | Two Shores, Coast Print            |                   4 |
| Oil and survey    | Twin Lights, Coast Print, Homeward |                   8 |
| All three         | All four pieces                    |                  12 |

A person who turns everything off still owns everything. A person with an empty collection can also have everything off. The boat can appear identical in both cases. The chart must be able to distinguish them.

### The award decision

1. Observe the successful change in voyage state. For a delivery, use the first transition from carrying the correct load to the intended accepted outcome. Opening a receipt, closing it and reopening it are views of the same fact.
2. Add the qualifying deed once. Determine the newly earned set by comparing eligibility before and after. A single survey may add both Coast Print and Homeward.
3. Preserve the current selection. For compatibility, the **first** silver gift flies automatically if the player has never owned another pennant. An owner of Twin Lights can prefer ordinary cloth. A later silver delivery must respect that preference as well.
4. Show the primary outcome and make all new items inspectable together. If the player already owns the item, acknowledge the current outcome and leave the collection count alone.
5. Offer a preview with apply and cancel. A temporary preview must not become the saved choice by switching hull, dismissing the sheet, losing focus or changing orientation. The small interactive model represents committed choices only.

### What does each slot promise

The ordinary pennant still indicates wind. A different appearance keeps that motion. A decorative light panel on a flag should read as dyed cloth. It must never be mistaken for a navigation light or cast light on a clue. The chart print can sit outside the coast, route line, visit marks and cursor. Reducing its contrast is preferable to reducing a bearing’s legibility. Keep the hem inside the original silhouette and leave the current displayed sail position trustworthy.

## Art direction from production accounts

Rare’s [lantern case study](https://www.seaofthieves.com/news/fctc-fog-piercing-frog-lantern) describes how a prop that looks straightforward must still fit an established hand position and show the functional color of its flame. The team describes using shared materials and color to hold a set together without stamping the same symbol on every object. Another [account of a costume and ship set](https://www.seaofthieves.com/news/fctc-ravenwood-set) shows a theme moving across scales and growing through several appearances. The [snow globe example](https://www.seaofthieves.com/news/fctc-snowbound-ship-lantern) attributes much of its character to layered moving imagery inside an otherwise familiar object. None of these effects come free on a small device.

An original visual family for the Twelve Isles can use a worn ochre thread, restrained blue-black ink and an occasional blunt stitch. Give each item a different large shape. Try two wide interruptions in cloth, a single long relief on paper and a stepped line on a sail. Make the connection through material. A recognizable outline should survive a reduced color palette. Inspect the first pass in actual gameplay before commissioning fine detail.

Use a consistent inspection pose for comparisons and a second view that matches the player’s ordinary camera. A close-up can communicate care, seams and history. An actual passage answers whether the piece is seen. Preserve the player’s choice of camera after leaving the inspection. Never force a ceremonial pan during an approach.

## Persistence without surprises

The live key is `helm-lab:two-shores`. Absence means unearned. The recognized values are `flying` and `stowed`. The current class handles storage exceptions in memory. It grants the first gift in the flying state, then respects a later decision to put it away. The hunt itself can restart. The current item is shared by the three hulls on the same browser origin. [Actual storage logic](../../src/keepsake.ts) · [Current reward card](../../src/arrival.ts)

For a prototype, store a small versioned record under a new key. Example after returning silver, electing to use ordinary cloth and completing a survey. The player has equipped the print.

```json
{
  "version": 1,
  "done": ["silver", "survey"],
  "worn": { "pennant": null, "chart": "coast", "hem": null }
}
```

| Situation                                                    | Proposed policy                                                                                                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New record absent, no old value                              | Begin with ordinary surfaces and no deeds.                                                                                                                                                                   |
| New record absent, valid old flag                            | Import silver. Respect flying or lowered. Keep the old key intact.                                                                                                                                           |
| Valid new record, old flag disagrees                         | Use the new record. Do not resurrect a retired selection at every launch.                                                                                                                                    |
| Unsupported version, unknown item, wrong slot or broken data | Preserve the raw value. Explain that saved choices could not be loaded. Offer a temporary session and an explicit recovery path.                                                                             |
| Storage read denied                                          | Avoid interpreting denial as a fresh account. Keep the session useful without overwriting a possibly existing record.                                                                                        |
| Write fails                                                  | Keep the new selection in memory. Explain that the device could not save it and offer retry. Never announce that it will be here tomorrow.                                                                   |
| Two tabs earn different items                                | Before a write, reconcile completed deeds and handle conflicting choices explicitly. A plain read followed by a write is susceptible to races. Verify a real coordination strategy before promising support. |
| The catalogue changes                                        | Retain earned pieces. If eligibility rules will change, migrate to explicit protected grants before the change or pin those rules to an older version.                                                       |

A record of facts is enough for this frozen exercise. It is **unsafe to recompute old ownership from arbitrary future conditions**. If a later design requires three surveys, the one-survey owner should keep the print. Preserve that entitlement before raising the threshold. A future save also needs a policy for removed artwork. An unavailable piece should still have its name and origin in the record.

Storage is local to the origin. An HTTPS phone address and a development address can expose different collections. Clearing site data removes local records. A signed-in cloud collection, synchronization across devices and paid ownership would be separate commitments.

## A check small enough to exhaust

The [checker](tools/check-collection.ts) starts with no deeds and explores every reachable record. It tries three earn actions, four wear actions and three clear actions in every state. It observes **34 different records and 340 transitions**. The sum of the last column in the table is an independent count of reachable records. It also checks legacy conversions and rejects ten malformed or incompatible records plus one unrecognized legacy value.

```sh
bun games/helm-lab/docs/sea-of-thieves/tools/check-collection.ts
```

The assertions cover exact ownership, repeated actions, locked choices, isolation between slots, selection after replay, preservation of the prior object and a JSON round trip in the presence of stale legacy data. The model deliberately omits storage I/O, interrupted writes, simultaneous tabs, real voyage validation and preview gestures. Those require [separate integration tests](19-tests.md). Passing this experiment establishes that a small set of rules is internally consistent. Whether anyone wants a second pennant remains a question for a player.

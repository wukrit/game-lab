# 19 · Field notebook

[Research atlas](README.md) · [← First collection specification](18-collection.md) · [Evidence guide →](20-sources.md)

A question worth carrying into a playtest is one whose answer could change the design. Start with the weakest part of the case for a feature. A collector may enjoy acquiring things but never look at their ship. A sailor may enjoy meeting strangers but have little interest in a scripted rival. A short game may feel too long because of a confused handoff.

## Before treating an old rule as current

These are proposed observations in a legitimate client. None was performed for this book. Record build number, platform, language, profile, active mode, crew size, ship ownership, event and time zone. For a transaction, record **before and after** balances and notices independently. Avoid paid purchases or irreversible character changes for a test. Where the comparison needs different ownership, use volunteer observations from people who already have it.

| Claim at risk                             | Existing evidence                                                                                                                                  | What would resolve it                                                                                                                                                             |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All-owned choice rewards                  | [Two June support posts and later patch notes](05-economy.md#the-new-seasonal-cadence) differ                                                      | Separate an active claim from unclaimed rollover. Record ownership of all three, the receipt and the actual balance change.                                                       |
| Cross-profile sharing                     | [Profiles and purchased levels](02-style.md#a-pirate-has-several-identities) have distinct scopes                                                  | On an account already using two pirates, compare a pass level, a free claim and a prior store entitlement. Inspect the relevant chest on each.                                    |
| A capped wallet                           | [A 4,000 ceiling](05-economy.md#the-april-2026-reset) and [an incompatible trailer display](15-film.md#02--a-collectors-choice-shown-in-a-trailer) | If naturally near the limit, note whether an award partly fits, waits, is converted or is lost. A trailer balance cannot settle this.                                             |
| Private career access                     | [Launch FAQ and the 2024 rebalance](01-session.md#two-seemingly-contradictory-guides)                                                              | Compare an eligible activity below 25, at 25 and after returning from above it. Is the job available? Is money paid? Is promotion available?                                      |
| A collection sale through an intermediary | [Barnacled chest case](04-reputation.md#the-twentieth-chest-and-the-right-buyer)                                                                   | Identify the exact variant and beneficiary. Record counter changes on direct and routed sales, including the crewmate who did not hand it over.                                   |
| Ledger settlement                         | [Relative standings and support delays](07-loot.md#monthly-competition-and-delayed-rewards)                                                        | Capture the period, tier, item sequence, final cutoff and actual receipt time. Keep placement separate from distribution.                                                         |
| Ship ownership after a departure          | [Captaincy and Guild exceptions](03-captaincy.md#the-owner-and-the-guest)                                                                          | Compare a regular ship with a pledged one. Record the owner, remaining players, access to displays and the sale service after the owner leaves.                                   |
| Streaks, awards and the match type        | [Rivalry history](12-rivalry.md)                                                                                                                   | Record the advertised side, contest format, participation, outcome, counters and whether a named opposing side was required. Keep a normal defeat distinct from a voluntary exit. |
| A server experiment survives              | [December interventions](10-world.md) and [Faction Battle window](12-rivalry.md#a-mode-can-cost-the-rest-of-the-sea)                               | Find the next explicit developer decision. A series of ordinary voyages with no observed event cannot prove removal.                                                              |
| Resuming a long expedition                | [Checkpoints and inventories](13-expeditions.md)                                                                                                   | At a natural break, record the owner of the checkpoint, available restart, returned objectives, inventory and the first clue that reorients a returning player.                   |

## Three tests worth running first

### Can a captain find an earned look

Prepare a save at the last safe approach with the silver aboard. Let the player finish at either pier with the phone held in their preferred hand. Avoid saying the word “pennant”. Ask them to describe what happened and to show anything worth taking on another trip. Give them a chance to put it away. On an unrelated return visit, change hulls. Ask them to recover their favorite look without directions.

Record whether the player recognizes the changed world, the durable gift and the difference between owning and displaying it. Record an action as prompted if the interviewer names the required menu. A person who dislikes the color but knows how to change it has succeeded at the task.

Compare the plain arrival, the arrival plus a chart sample and the chart sample plus a close-up. Keep the gift itself fixed. The first comparison tests findability. The second tests whether a view of the real surface adds value. Include people who normally use the helm and broadside cameras. The [paired canvas data](16-visibility.md) says why this matters.

### Will a sailor turn for an optional stop

Offer a destination and a plausible distraction on a familiar route. Observe when the player first notices it and when they understand that they can decline. Give another group the same invitation with no valuable cargo aboard. Reverse the trial order between players if each tries both. Use comparable wind, hull and direction of departure. A person who has already learned the best line is no longer a first-time navigator.

Ask at the pier which part felt risky, what would have happened on a missed stop and whether the original delivery still felt complete. Do not celebrate acceptance in the briefing. A player who intentionally declines and gets exactly the result expected has made a successful decision. A player who makes the stop because they think delivery is impossible without it has exposed a problem.

### Can the player get back to sailing

Introduce a reversible optional encounter. Give one version a quiet recovery interval and another a follow-up invitation immediately on completion. Test cancellation, finishing, leaving and a controlled setback separately. Note what was on screen when the player tried to steer again. Ask them to identify their earlier destination, the next action and which result survived.

Test both HUD placements, portrait and landscape, left and right encounter views, sound off, loss of focus mid-gesture and a return after a phone interruption. Watch for the player’s thumb obscuring the evidence the question depends on. If an accidental release changes the stakes, fix the input path before balancing the encounter.

## A field sheet

One line per opportunity. Use temporary participant codes and capture only what is needed. Avoid screen recordings containing identifiers. Keep any optional timings local and separate from interview notes.

| Record            | Definition                                                                     | Common source of error                                   |
| ----------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Opportunity       | Invitation was actually visible during active play                             | Including a suppressed prompt in a denominator           |
| Notice            | First spontaneous mention, intentional inspection or relevant change of course | Assuming a glance means understanding                    |
| Decision          | Accepted, knowingly declined, missed, confused or interrupted                  | Lumping all non-acceptance together                      |
| First consequence | First event the player attributes to the decision                              | Treating a background balance animation as noticed       |
| Return to control | First intentional sailing action after the encounter                           | Counting a carried-over pointer release                  |
| Recovery          | Correctly identifies next destination and resumes the intended route           | Treating speed alone as proof of orientation             |
| Recall            | Player can name an earned item and explain its origin on return                | Giving away the answer through the interviewer’s prompt  |
| Cost              | Active time, elapsed time, unwanted replays and requests for help              | Including time in the paused chart as sailing difficulty |

Report counts with denominators and describe failures. In a hypothetical six invitations, four deliberate acceptances, one deliberate refusal and one unseen prompt imply five understood decisions. Reporting only four out of six hides the navigation problem and the successful refusal. In a small qualitative test, inspect each case before estimating any population preference.

## Integration checks for a later implementation

- **Deed and reward.** Verify both valid piers for silver. Dock without the cargo, redock after delivery, replay the hunt, change hulls, change cameras and open the chart at each hunt stage. An earned selection must remain reachable before the next clue. A voyage reset must clear voyage-only state.
- **Eligibility and conflict.** Complete oil before survey and survey before oil. Claim a different pennant first. Choose ordinary cloth intentionally. Repeat deliveries. Check every combination against the [executable example](18-collection.md#a-check-small-enough-to-exhaust).
- **Unavailable storage.** Try a denied read, denied write, quota limit, unsupported schema, bad JSON and a second tab. Confirm that an unverified load is never overwritten and that a temporary award is described honestly.
- **Visual fairness.** Compare paired camera captures while moving, on real devices, in both backends. Ask players to read a bearing, wind, sail position and close harbor cue. Check the chart at large text size. A pixel change alone cannot prove parity or legibility.
- **Interruption.** Lose focus while previewing and while holding an action. Reorient the phone, cancel, return, switch hull and reload. Inspect ownership, choice, current control, camera and paused state separately.
- **Production behavior.** Verify a standalone export without the development bridge. Check both cold and warm starts, repeated resets, offline reading of the local collection, memory counts and lost-context recovery.

## Stop rules

Reject a design that grants an unintended advantage, overwrites an old choice, makes a clue depend on a purchased appearance or cannot explain a lost reward. Revise any challenge that regularly leaves players unsure how to get back to their route. If players understand the choice and still prefer sailing without it, keep that route open. The project already has a good reason to exist in a quiet crossing.

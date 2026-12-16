# 15 · Conflicts, open questions and experiments

[← Passage study](14a-passage.md) · [Research atlas](README.md) · [Source register →](16-sources.md)

**Use these as a lab notebook for a future play session.** These are proposed tests of the reference game. The [Helm Lab passage study](14a-passage.md) was run separately. No original-game save was edited and none of the following experiments is presented as a result.

## Evidence rules

1. **Name the edition and state.** Record platform, build or patch if visible, language, mods, difficulty _now_ and _at voyage start_, date, era, captain age, skill, active items and specialists. Keep menus and the voyage HUD in the same recording.
2. **Start from a shared checkpoint.** Preserve an unmodified pre-decision save if the game permits it. Try the two branches in both orders. A reload can re-roll an offer or actor. Test that assumption before treating a reload as a matched trial.
3. **Measure the right clock.** Record calendar date, real elapsed time and where the player spent it. A month in a menu, a crossing and a restart are three different claims. Avoid interpreting a camera cut as elapsed world time.
4. **Record denominators.** Keep all of the attempts, including missed triggers, undesired rolls, cancellations and reloads. Ten frames in the same attempt are one observation.
5. **Prefer the smallest counterexample.** If a rule says “always,” one clear exception is useful. A report that something “usually” happens needs more than a single run. Separate a reproducible displayed value from the hidden calculation that might have produced it.
6. **Preserve provenance.** A newer guide correcting its earlier edition is one evolving account. A discussion quoting that guide is not an independent confirmation. A pre-release clip can demonstrate a design the retail game no longer has.

## Navigation and fleet

### N1 · What sets fleet speed?

Compare a fast ship alone, the same flagship plus a slower fully staffed follower, and that same two-ship fleet with the leader switched. Repeat with a second heading, first against similar weather and then under changed circumstances. Use a sufficiently long marked leg after acceleration. Log calendar time, observed speed, wind, spacing and time spent waiting for the follower. Match load, specialist, upgrades and condition. Test undermanning separately.

**Discriminator.** A change mostly after switching leader favors the flagship interpretation. Nearly identical two-ship times far below the solo case favor a bottleneck. Periodic slowdowns after the follower falls behind suggest a third model. [Navigation disagreement](02-navigation.md) · [Manual](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=12) · [Contrary player account](https://steamcommunity.com/sharedfiles/filedetails/?id=3566472510)

### N2 · How much wind variation belongs to difficulty?

Record direction and speed on repeated days in the same region at two difficulties. Repeat on a different save with the same captain skill. Separate local storm changes from the background. Compare time in each heading range across several crossings. A permanently fixed tutorial is a different design from a prevailing direction with occasional variance.

### F1 · Which minimum and which maximum?

For a clean, unmodified hull, record name, fleet roster, offered staffing and actual people reallocated. Compare with a second example of that variant showing damage, then the same vessel after repair. Record maximum after a berth refit and after selling a follower. Compare whether a canoelike contact can be retained, and the name shown at each step. One damaged 120-ton vessel in [the recording](07-encounters.md) already demonstrates the limits of using the family table alone.

### F2 · Is passive recovery proportional?

Record separate hull and sail readouts just before and after three calendar month boundaries. Compare with the relevant specialist missing, then with them present. Track each follower and the flagship. For 64 damage, 48 → 36 → 27 supports proportional recovery. 39 → 14 → 0 supports flat points. A third sequence could reveal rounding, a cap or an interval tied to elapsed days. [Specialists](06-fleet.md)

### F3 · What survives a setback or a division?

Make a checklist of named ship, assigned upgrades, other ships, ordinary people, specialists, both tiers seen in each item family, active maps, personal wealth, carried cash, title and mission flags. Compare pre-division, post-division and post-loss states by difficulty. Record gifts consumed voluntarily under a separate reason. [Manual on conditional loss](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=57) · [Older guide, personal items](https://www.cheatbook.de/wfiles/smpirates.htm)

## Ports, influence and independent traffic

### E1 · Is the limiting resource price, stock, space or cash?

Record both columns before and after selling one unit. Reverse it if possible. Reload and sell the same total as a batch. Check the quote after each unit, total money transferred, merchant cash, free capacity and whether reaching an exact balance disables or enables the next action. Leave and return without advancing a month, then cross a month with no visible arrival. Finally repeat around an arrival. This separates rounding, per-visit resets, restocking and traffic effects. [Observed arithmetic](03-ports.md)

### P1 · Are promotion and privilege the same check?

Record rank, bounty, port welcome, current pricing and recruitment separately. Compare two governors of the same nation after a delivery to only one city. Test the national-only first step, the combined later threshold, and whether excess credit survives promotion. Repeat at another difficulty. Compare an already held benefit before and after a pardon at the same port. Control for local prosperity, offered upgrade and the same hull condition. [Competing threshold model](https://www.speedrun.com/sid_meiers_pirates_2004/guides/i83yk) · [Community counterexamples](https://www.reddit.com/r/SidMeiersPirates/comments/dxgadf) · [Worked example](04-world.md)

### W1 · Does a missed arrival actively reduce prosperity?

Observe both ends of one named route. Compare three paths, a successful arrival, an interrupted voyage and an interval of equal length with no relevant vessel. Record stock, cash, population, local classification, services, flag, time and unrelated arrivals. A lower final value than the successful path can be explained by a **missing gain**. Only a decline against the no-event path supports an extra penalty. Watch for rounding of the public label. [Port economics discussion](https://www.reddit.com/r/SidMeiersPirates/comments/194oh5p) · [Consequences reported after attacks](https://www.reddit.com/r/SidMeiersPirates/comments/1b3dg7z)

### W2 · Which convoy clock is real?

Record first sighting, first rumor, every confirmed port call, departure and next appearance over at least two complete cycles in a specified build. Repeat with an interrupted convoy. A two-year recurrence, a particular year parity and a respawn delay counted from completion produce different observations. Do not combine an ordinary valuable ship with a tracked multi-stop event. [Convoy evidence](04-world.md) · [Respawn history](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

## Crew and aging

### C1 · Does the morale model predict a transition?

Use the [illustrated Adventurer case](05-crew.md). Hold food, instruments, other roles, voyage month and number of people fixed. Pick a treasury just above and just below a predicted band. Record whether a change occurs immediately, at sea, on a month boundary or on leaving port. Compare a small and a large crew, repeat with a cook, and record a case beyond the proposed cap. Measure the displayed band separately from a desertion. A high-balance example alone cannot establish the cap.

### C2 · Who affects hunger and who affects discontent?

Compare matched periods with neither specialist, a cook alone, a cooper alone, then both. Use tons before and after a fixed interval to avoid the rounding in displayed months. Keep count of people unchanged. In a second set, vary the quartermaster while keeping treasury and voyage length matched. Log the first warning, mood and actual losses separately. [Ration claim](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=14) · [Specialist descriptions](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=56) · [Alternative model](https://www.reddit.com/r/SidMeiersPirates/comments/d63a53)

### C3 · Does the forecast use whole or fractional stores?

At a merchant, compare 91 tons at 150, 151 and 152 crew without a cooper. The 20-person model predicts 12, 12 and 11 months. Rounding the monthly rate up to a tenth before dividing instead predicts 12, 11 and 11. Check the number of people **before** selling a ship. Repeat after sailing just long enough to consume part of a ton. For the specialist disagreement, start with six tons and 60 people. Record both the forecast and actual consumption across two complete months. [Recorded thresholds and alternatives](05-crew.md)

### A1 · Does age end play or prevent a restart?

Begin from a late-career checkpoint. Compare continued sailing, an ordinary port call, a division and an attempt to begin again. Record health label and time at each choice. Repeat with Medicine or the improved remedy acquired at different ages. Record whether the displayed health changes on acquisition or only at the next calendar boundary. [Age models](11-fame.md)

## People, maps and score

### S1 · What opens an invitation?

Test the same contact before and after promotion while holding era, country, social aptitude, headgear and previous dance result fixed. Repeat at equal rank with a different skill or hat. Test a previously refused invitation separately. After a town changes hands, check the identity of the contact as well as the visible menu. [A working speedrun route](https://www.speedrun.com/sid_meiers_pirates_2004/guides/r3kgs) · [Takeover behavior](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

### S2 · What counts as a flourish?

Match difficulty, scene, input device, audio delay and aids. For a short repeated phrase, record the cue, actual button time, beat, accepted direction, animation, heart and final reward. Repeat early, on the beat and late. Capture at normal and impaired frame pacing. A successful animation does not prove the touch was timely if assistance can substitute a move. [Dance evidence](09-society.md)

### Q1 · Does the world need a map to exist?

Once a site is located, compare the same area's earlier checkpoints before any clue, with one clue, with the full map and after recovery. Verify that the generated site has not moved on reload. Record whether an object exists, whether a marker appears, whether it can be claimed, the number of offers, visible quarters and credited points. Repeat per map family. Use two simultaneous maps that share a landmark where possible. [Reported acquisition counts](10-hunts.md)

### Q2 · Can moving leads go stale safely?

Check the same actor immediately after hearing a tip, on arrival and after missing a scheduled stop. Compare log text, physical whereabouts, fresh information and completed-quest removal. Then resolve another objective that normally grants a lead about that actor. Does the game repeat information, substitute a new reward or block the branch? [Social substitutions](09-society.md)

### R1 · What counts as personal wealth?

Compare a sale, a land grant and a division separately. Record current gold, recorded personal wealth, acres, category points and total. If possible, repeat two divisions with little new income to check whether carried principal is counted again. Test near both low and high thresholds. Record the change **before** speculating about an exchange rate.

### R2 · Are score, outcome and completion independent?

Check a retirement immediately either side of 79, 80, 92, 103 and 106, recording the exact final score after the last payout and the occupation. Compare a complete fourth map with an actual fourth visit. Record the category, full career panel, quest log and money. A win condition that only checks the aggregate score can miss a required visit. [Scoring evidence](11-fame.md) · [Community definition of a completed career](https://www.speedrun.com/sid_meiers_pirates_2004/news)

## A capture record worth keeping

| Field          | Enter at the time of observation                                                            |
| -------------- | ------------------------------------------------------------------------------------------- |
| Question       | Experiment ID, proposed rule and one result that would disprove it                          |
| Environment    | Edition, patch, mods, language, input device and recording rate                             |
| Situation      | Save identifier, era, calendar date, difficulty, health, skill, crew, items and active jobs |
| Branches       | Shared starting state, one changed variable and any random differences                      |
| Measurements   | Before, action, immediately after, after leaving the screen, after a calendar tick          |
| Artifacts      | Recording URL or file, precise time span and readable frame for disputed numbers            |
| Interpretation | Observed result, alternative explanation, uncertainty and next test                         |

[Next · Sources, page guide and limits of the evidence](16-sources.md)

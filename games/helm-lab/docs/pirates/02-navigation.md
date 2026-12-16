# 02 · Sailing, observation and the chart

[← Career loop](01-career-loop.md) · [Research atlas](README.md) · [Ports and trade →](03-ports.md)

**Navigation is how the player shops for decisions.** The next thing to do is frequently an object on the sea, a town in reach or a mismatch between an old report and what the player now sees.

## Two scales of attention

The PC view follows the flagship. An overhead perspective and zoom prioritize nearby traffic and the coast. A lower chase view makes the trip itself more legible. Steering and two sail states carry most of the movement burden. More canvas gives speed. Reducing it trades pace for control in confined water. An approach to a beach, city or another vessel opens a different branch. [PC manual, pp. 17–22](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=9) · [GameSpot, controls and movement](https://www.gamespot.com/reviews/sid-meiers-pirates-review/1900-6114066/) · [Pre-release PC footage, 0m02s–0m16s](https://archive.org/details/searchquerysidmeier27spirates_20230521?start=2)

| Layer                  | What can be learned                                                                                  | What can still go wrong                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Immediate sailing view | Relative movement, traffic, coast, wind, weather and nearby port identities                          | A destination looks close on screen but is costly under this wind          |
| Inspect a contact      | Nationality, type, sometimes its business or a message                                               | An apparently valuable target may be helping a town the player cares about |
| Chart                  | Position, routes implied by geography and details already learned about towns                        | A past report is a poor guarantee of conditions on arrival                 |
| Personal records       | Previous events, current opportunities, rival rankings, fleet condition and accumulated achievements | A player can have the information without a useful next action             |
| Treasure fragment      | A local relationship between coast, landmarks and an objective                                       | A partial drawing can match several coasts                                 |

These layers answer different questions. Discovery is valuable because information quality changes. The chart does not need to reveal the answer to a treasure puzzle to be worth opening every minute.

## Courses and time

The game expresses sailing performance through **point of sail**. Different hull families favor different relationships to the wind. A ship that wins a straight downwind time trial need not win the trip home. Staffing and condition matter as well. In the visual language of the PC game, light clouds promise a gust and dark storm cells add risk of damage. The manual places the danger season roughly between June and November. It presents weather instruments as mitigation. [PC manual, pp. 19–20](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=10) · [Hazards and weather, pp. 26–29](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=14) · [Ship comparison, pp. 106–107](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=54)

**Do not assume a universal prevailing wind rule.** A recent player guide describes a constant pattern. An older guide distinguishes Apprentice from higher difficulties. A useful experiment varies the difficulty and tracks direction over several headings and dates. [Steam guide, sailing and wind](https://steamcommunity.com/sharedfiles/filedetails/?id=3566472510) · [PC guide §4](https://www.cheatbook.de/wfiles/smpirates.htm)

**Worked route example, invented values.** A direct trip of 900 units at 3 units per second takes 300 seconds. Two favorable legs totaling 1,120 units at 5 per second take 224 seconds. If the turn and maneuvering cost 24 seconds the detour still wins by 52 seconds. Compare arrival times to decide which path to take. Add one time-sensitive contact to the long route and a formerly simple optimization becomes a reason to check the chart.

There is also a [measured version of this question in Helm Lab](14a-passage.md). The proposed 816 m line via the optional aid site beat the 685 m direct line without stopping, under both departure policies. The result depends on the existing sailing model and the particular route. It says nothing numerical about the PC game's wind model.

## The fleet-speed dispute matters

The PC manual gives the flagship a leading role and describes a penalty for insufficient staffing. Two player accounts attribute the result to the slowest member. Another possibility is apparent slowdown while a damaged follower catches up. No single formula is established here. [Fleet rules, p. 22](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=12) · [PC guide §8.3, sail improvements](https://www.cheatbook.de/wfiles/smpirates.htm) · [Steam account, fleet speed](https://steamcommunity.com/sharedfiles/filedetails/?id=3566472510)

| Experiment                                                         | Flagship model predicts | Slowest-ship model predicts                       |
| ------------------------------------------------------------------ | ----------------------- | ------------------------------------------------- |
| Fast ship alone, then add a slower one with sufficient spare hands | Little change           | Slower                                            |
| Keep both, switch which leads                                      | Meaningful change       | Little change on the same course                  |
| Repeat both trials with insufficient crew                          | Slower until staffed    | A staffing penalty might coexist with either rule |

Measure elapsed **game** time between two headings held constant over the same stretch of water. Match damage, cargo, upgrades, weather, difficulty, crew and starting acceleration. Record both displayed speed and displacement. A lone test with one recently acquired ship confounds hull, damage and staffing. [See experiment N1](15-verification.md).

**Another distinction worth preserving.** There is a limit of eight ships including the leader in the PC manual. Following vessels supply storage and future options. The fleet screen also allows renaming, selecting the flagship and giving up a hull. A full roster can therefore cost the player the opportunity to keep a better ship. [Fleet and log, pp. 22–23](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=12) · [PC recording, around 1h51m18s](https://archive.org/details/twitch-vod-v2275754168?start=6678)

## Contact is a small state machine

| State      | Evidence on screen                                   | Decision or transition                               |
| ---------- | ---------------------------------------------------- | ---------------------------------------------------- |
| Distant    | Silhouette, colors and heading                       | Continue, wait or investigate                        |
| Identified | Label and role, possibly a report                    | Reassess value and allegiance                        |
| Eligible   | Nearby contacts and the player's eligible ships      | Choose, change the lead ship or cancel               |
| Committed  | The encounter owns the camera and context            | Resolve a bounded activity                           |
| Settled    | Transfer, loss or release, then return to navigation | Recheck capacity, heading and political consequences |

The PC confirmation handles more than one nearby ship and can be canceled. Other ships can initiate interactions. Entering port can interrupt a pursuit without guaranteeing that the situation outside has cleared. A beach landing also asks for confirmation. These are important safeguards when one steering input can cross several boundaries. [Arrival and landing, p. 21](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=11) · [Contacts, pp. 28–31](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=15) · [PC traffic sample, around 1h11m09s](https://archive.org/details/twitch-vod-v2275754168?start=4269)

**A phone consequence.** Hover information should become a deliberate tap with a short label. A tap for information should be safe even when the ship is approaching fast. If two contacts overlap, freeze their identities while a chooser is open. Revalidate the chosen identity when the user confirms. Offer a visible way to return to sailing. That is more important than reproducing the reference's button positions.

## What the player can remember outside their head

| PC surface    | Job                                                       | Smallest useful equivalent for Helm Lab                 |
| ------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| Captain's log | Sequence of events, including political changes           | A dated reason for a changed route                      |
| Quest log     | Identity, grievance, current clue                         | Who is waiting, where, and what counts as success       |
| World map     | Geography and acquired port intelligence                  | A last-seen time beside a price or service              |
| Treasure maps | Several local puzzle records                              | A clue beside the player's own bearing lines            |
| Fleet status  | Condition, roles, capacity, specialists, change of leader | A compact manifest with the cost of keeping a new asset |
| Status        | Career progress across several pursuits                   | Recognition for distinct kinds of service               |
| Rival list    | A personal yardstick and named opportunities              | A few identifiable crews with remembered outcomes       |

The PC manual explicitly pauses time in menus, cities and information screens. Action and travel have their own pause control. **A paused view and a time-consuming choice are compatible.** A player can study an offer without penalty, then knowingly accept the calendar cost of an action. [Time and camera, p. 21](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=11) · [Information screens, pp. 23–25](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=12)

## Where Helm Lab already goes further

Helm Lab has continuous boat handling, a steering wheel, speed and wind instruments, a selectable sail setting, anchor and rowing, shallow-water interaction, wind shelter, a separate weather field and a hand-plotted chart. The player already makes detailed steering decisions. Adding a duplicate navigation minigame would compete with that strength. The inexpensive experiment is to give the passing ship an intelligible destination and a report that changes a decision at the next dock.

[Existing game](../../GAME.md) · [Route surveys](../../VOYAGES.md) · [Next · How a port changes](03-ports.md)

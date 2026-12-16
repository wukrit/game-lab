# Helm Lab · Voyages of the Twelve Isles

A short sail should produce a story. A player with three minutes can pick up a clue, find a new coast or bring a ship into port. A longer trip can connect those moments. Every voyage starts with free sailing. There is no mission gate, daily streak or waiting period. The existing sprint fatigue still applies to the oars.

## The first voyage

The first playable loop links a chart, a landmark puzzle and two ports. It can be played with one thumb. The sea waits while the chart is open. Reading a letter in bad weather should never run the ship aground.

1. **Look around.** The north-up chart shows the ship, wind, island coastlines, shoals, two anchor symbols and a bottle. A tap selects an island or a spot at sea. Set one course and steer using the arrow relative to the bow. The dashed line measures a bearing. The captain still chooses how to get around land and sail against the wind.
2. **Find the letter.** Sail through the bottle on the way to the red gates or dock at either pier. A gale tore the ferry sail. Both villages contributed silver for new canvas, including a bent coin that Kit earned selling her first catch. Captain Mara’s skiff capsized on the way to pay the sailmaker.
3. **Reconstruct the view.** Mara remembers the pillar hiding the palms and the fort framed by twin rocks. Choose **Read the clue**. Each pair of landmarks leaves an ink line on the chart. A red X marks the crossing. Ask for one hint at a time if needed.
4. **Recover the silver.** A fishing net caught the chest. Look for its red float, drop anchor and haul up the chest. Kit’s bent coin confirms you found the right one. Smugglers’ Key usually offers an easier return than the upwind trip to Turtle Isle.
5. **Come alongside.** Look for the lantern beside Turtle Fish Market or Lightkeeper’s Wharf. Either harbor master can pay the sailmaker. The forty coins buy a gold sail. Kit takes her fish to market on the first crossing.
6. **See what changed.** Fly the Two Shores pennant, cut from the same gold cloth. Choose **Sail the crossing** to plot the opposite port. Cast off and follow the ferry on the water or chart.

Ink marks accumulate for nearby islands. The letter, lines, visited coasts, chest and ferry belong to the current voyage. Restarting or reloading starts a fresh hunt. The gold pennant is shared by all three hulls and stays earned on this browser when local storage is available.

## Three linked stories

### Lantern Run · delivery concept

Take lamp oil from Turtle Isle’s east jetty at dusk to the lighthouse on Smugglers’ Key. Approach the lantern buoy slowly. The light comes back on and sweeps across the sails. Strips of sailcloth along the straight course could foreshadow Mara’s story. An optional detour to a stranded fisher south of Twin Stack offers a clue.

The direct passage is about 685 m at 103°, close to the usual 105° wind. The rescue via (118, −18) adds about 131 m. Turtle Isle shelters the departure. In [216 simulated passages](docs/pirates/14a-passage.md), passing the rescue site beat the direct course in all 72 matched groups. With an eight-second anchored stop, the detour still won 33 of 36 times when turning immediately and 7 of 36 when steering straight for the first eight seconds. Try the first delivery untimed and check both departures with human players before setting a bonus.

### The Sailmaker’s Silver · first treasure hunt

Mara’s account explains why the sight lines work. The red float appears once the player has solved the puzzle and comes aboard with the net. A flash on the water and a crew message make discovery readable with sound off. The ferry waits at the delivery pier, then shuttles between the villages after the player casts off.

<details>
<summary>Survey notes and puzzle solution</summary>

Coordinates are metres east and south of the origin. A line from Palm Cay (−270, −320) through Reef Pillar (−150, −140) meets a line from the ruined fort (325.05, −497.14) through Twin Stack (175, −80) at (75.12, 197.67). Use the fort building itself. The water is 24 m deep here. This is on the passage from the red and green channel markers (−318.73, 110) to the lantern at (350, 258.87).

</details>

### Ghost Race · time trial concept

Leave home at (0, 40), run through the speed gates and slalom, round Twin Stack and finish at the crossing. Race the keeper’s translucent ship, then a recording of your best run. Repeat the same winds on retry. The shorter inside line runs through shelter where the wind can drop to 28% of its open-water value. Staying wide costs 68 m and keeps the wind in the sails.

<details>
<summary>Candidate course for playtesting</summary>

Both routes use (0, −35), (0, −75), (−24, −125), (−24, −188), (5, −233) and (58, −246). The 913 m inside line continues via (130, −225), (178, −179), (210, −105), (211, −22) and (190, 65). The 981 m outside line uses (130, −244), (205, −190), (256, −105), (260, −22) and (190, 65). Both turn at (139, 141) for the crossing. The original survey sampled depth at one-metre intervals along each straight segment. The paths still need timed trials with turning room and changing weather.

</details>

## Ideas to build on

The [Sea of Thieves research](docs/sea-of-thieves/17-design.md) connects the two ports to a possible collection. First test whether a player can find and change the existing pennant on a later departure. Then try a second pennant for the Lantern Run and a chart print for matching a coastline. The [collection exercise](docs/sea-of-thieves/18-collection.md) preserves an owner's choice on replay. The [feature register](docs/sea-of-thieves/21-features.md) collects more ideas for exploration, combat, recovery and quieter activities.

Effort is relative to the existing sailing sandbox. Small features reuse a single activity, medium ones connect several systems and large ones introduce new actors or behaviors.

| Idea                 | A decision for the captain                                                                  | Effort |
| -------------------- | ------------------------------------------------------------------------------------------- | ------ |
| Treasure hunts       | Read illustrated bottle maps, match silhouettes and follow landmark riddles.                | Medium |
| Cargo runs           | Trade a quick crossing for a longer route to keep fragile cargo dry.                        | Medium |
| Salvage              | Anchor over a wreck and recover an artifact that points toward its last port.               | Medium |
| Rescues              | Detour to take a sailor aboard or tow a damaged skiff into shelter.                         | Medium |
| Fishing              | Choose a fishing ground using depth, time of day, location and weather.                     | Medium |
| Captain’s journal    | Frame photographs of wildlife, unusual skies and landmarks, with notes about each sighting. | Small  |
| Time trials          | Pick a line through the buoys and try to beat a personal ghost.                             | Small  |
| Storm chasing        | Follow a passing front to treasures washed ashore and rare encounters.                      | Medium |
| Smuggling            | Take an optional nighttime delivery through a fictional patrol course.                      | Large  |
| Island discoveries   | Ink coast names, secret coves and abandoned settlements onto the chart.                     | Medium |
| Legendary encounters | Follow underwater lights or watch for a giant whale or a ghost ship.                        | Medium |
| Ship customization   | Earn sail patterns, hull colors, flags, figureheads and lantern designs.                    | Medium |

**Let the sea tell players where to look.** Gulls circle loose cargo. A ship materializes in fog, a whale surfaces at sunset, and lightning reveals a distant wreck. A waterspout breaks the horizon. A wandering merchant offers a rare fitting. Jellyfish light a trail into a cove. A bottle carries coordinates left by an earlier captain. Make these optional encounters easy to leave and rare enough to talk about.

**Give each hull a reason to sail.** The Corsair Sloop could explore shallows and take shortcuts on treasure hunts. The Raider Brigantine could excel at express deliveries, racing and rescue. The Dread Galleon could carry bulk cargo and heavy salvage on longer expeditions. Keep the first hunt and both ports accessible to all three ships.

## Roadmap

| Phase             | Playable milestone                                  | Further work                                                                          |
| ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1 · Exploration   | Chart, island visits, docking and the letter bottle | Broader floating loot, coves and ruined settlements                                   |
| 2 · Adventure     | The Sailmaker’s Silver as a first linked quest      | Lantern Run, varied treasure maps, salvage, deliveries and rescues                    |
| 3 · Living world  | Fishing and wandering merchants                     | Rare wildlife, ghosts, weather encounters and optional night contracts                |
| 4 · Progression   | A locally saved Captain’s Log                       | Discovery maps, photos, artifacts, voyages, records, reputation, titles and cosmetics |
| 5 · Replayability | Ghost Race and a shared daily voyage seed           | Best-run ghosts, repeatable weather and procedural mysteries                          |

Only the first exploration loop and The Sailmaker’s Silver are part of this implementation. On a phone, check whether the first clue is easy to notice, wrong guesses are easy to recover from, the next action stays reachable with either hand, and each hull can dock during a shower. Use those results to tune the next routes.

## Design references

- [Sid Meier’s Pirates! research atlas](docs/pirates/README.md) covers the interplay between sailing, port decisions and persistent consequences, with [timestamped gameplay notes](docs/pirates/13-footage.md) and [experiments for Helm Lab](docs/pirates/14-helm-lab.md).
- [Sailwind](https://store.steampowered.com/app/1764530/Sailwind/) connects navigation to deliveries, fishing and exploration.
- [Sea of Thieves’ missing shipments](https://news.xbox.com/en-us/2021/01/28/sea-of-thieves-season-one-available-now/) suggest ways to tell a story through clues along a route.
- [Alba’s environment art](https://ustwogames.co.uk/news/the-environment-art-of-alba-a-wildlife-adventure/) inspired the idea of recording wildlife and rewarding careful observation on a phone.
- [Mini Metro](https://dinopoloclub.com/2015/11/07/welcome-to-mini-metro/) offers a model for comparing runs on a shared daily map.

## Visual directions for the helm

- **Captain’s chart.** The playable chart uses worn paper, crease shadows and inked coastlines. A red seal marks unread mail. A future HUD could echo the ship’s stained oak and reserve red ribbon for an active hunt.
- **Pilot’s table.** Try brass rims on the compass and speed gauge, with dark teal behind the readings. Use a thinner rim on secondary actions so the wheel stands out. Compare the readings against noon glare, storm clouds and dusk.
- **Two Shores post.** Give each port its own ticket stamp, a lighthouse or a turtle. Echo the village colors in stitched course flags. An arrival ticket could carry the date, port and pennant earned.

Keep the horizon open, retain mirrored controls and preserve the touch areas when changing their artwork. The HUD treatments are concepts for playtesting.

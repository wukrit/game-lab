# 14a · Does the detour actually cost time?

[← Helm Lab](14-helm-lab.md) · [Research atlas](README.md) · [Unresolved mechanics →](15-verification.md)

**The longer route was faster in all 72 paired comparisons without a stop.** Requiring an eight-second anchored stop made the outcome sensitive to how the player left Turtle Isle. This is a study of the existing **Helm Lab** simulation and the proposed Lantern Run route. The timings describe an automated controller in Helm Lab. Human completion times remain unmeasured.

## What was tested

The [voyage notes](../../VOYAGES.md) propose a direct run from Turtle Isle to Smugglers’ Key and an optional rescue at **118 m east, 18 m north**. The straight line between the two moorings is 685.1 m. Joining both legs at the aid site gives 816.3 m, an extra 131.2 m or about 19%. The direct course is close to the default direction of the wind. Turtle Isle shelters part of the departure.

Three variants use the same starting state.

- **Direct.** Steer toward the destination berth.
- **Pass.** Approach the aid site and turn for port within 26 m, without stopping.
- **Stop.** Approach within the same radius, anchor, slow to at most five knots and accumulate eight qualifying seconds before continuing. The waiting period is an experimental assumption. No rescue job was added to the game.

Each set uses three hulls, six seeds and two weather settings. Repeat all three variants with two departure instructions, **steer immediately** and **keep the wheel centered for eight seconds** before correcting. That gives 3 × 6 × 2 × 3 × 2 = **216** passages, or 72 matched groups of three. The first instruction can swing the stern toward a pier. The second checks how much the opening maneuver matters.

## Results

Median times in seconds from departure to a successful dock. For each departure instruction, each route has 36 observations. The last two columns count wins against the matching direct run, with the same hull, seed and weather.

| Departure            | Direct | Pass |  Stop | Pass faster | Stop faster |
| -------------------- | -----: | ---: | ----: | ----------: | ----------: |
| Steer immediately    |  115.4 | 91.7 | 106.1 |     36 / 36 |     33 / 36 |
| Center for 8 seconds |  106.2 | 96.1 | 111.1 |     36 / 36 |      7 / 36 |

**Paired differences.** With instant steering the median saving from passing the site is 20.2 seconds. Including the stop still saves 6.6 seconds. With the centered departure the passing advantage falls to 10.8 seconds and the typical stop **costs** 4.1 seconds. A median of matched differences need not equal the difference of the two group medians.

| Hull              | Immediate, stop beats direct | Centered, stop beats direct | What changes for this hull                                      |
| ----------------- | ---------------------------: | --------------------------: | --------------------------------------------------------------- |
| Corsair Sloop     |                     10 of 12 |                     2 of 12 | The same task can be a shortcut or a modest delay               |
| Raider Brigantine |                     12 of 12 |                     3 of 12 | Particularly sensitive to a change in the departure rule        |
| Dread Galleon     |                     11 of 12 |                     2 of 12 | Allow room for the stern and test the final approach separately |

**A single example makes the reversal concrete.** In clear weather with seed 1, the sloop takes 117.22 seconds direct and 105.88 with a stop under immediate steering. With the centered departure it takes 107.77 direct and 110.35 with the stop. Merely changing the opening helm instruction turns an 11.34-second advantage into a 2.58-second disadvantage.

## The extra distance is real

The boats actually travel farther on the longer route. Under immediate steering, median actual horizontal travel was about **670 m direct, 812 m passing and 825 m stopping**. Boats can dock short of the center point. Steering, drifting and turning also change distance.

One plausible contributor is shelter. In the [sailing model](../../src/sim/sails.ts), a factor below one means an island reduces the wind. Under immediate steering the direct run spent a median **49.9 seconds** below 0.9, compared with **16.6** passing. With the centered departure these fell or rose to **38.0** and **20.2** seconds respectively. Heading relative to the wind, the boat's speed, actual track and the weather at each instant also change. This comparison does not isolate the causal contribution of shelter.

**Contact check.** All 216 runs reached the berth within the six-minute cutoff and none flagged grounding. Contact events were recorded on the direct galleon runs, twelve near departure under immediate steering and five at arrival under the centered instruction. In a closer check of clear seed 1 the collider at each event matched the corresponding solid jetty. A single sustained contact can register across several simulation ticks. The sloop and brigantine registered no contacts and show the same reversal. Keep the pier approach in any human playtest. [Solid jetty layout](../../src/sim/scenarios.ts) · [Physics and docking](../../src/sim/world.ts)

## Reproduce it

Run from the repository root with the project dependencies installed. The published samples use baseline [242532f](https://github.com/wukrit/game-lab/commit/242532fd9e2b0c19d5b9f147d277cd6575fcd077), Bun 1.4.4 on Linux arm64 and the repository's Rapier build. The harness imports the real game simulation. Future tuning can change the results.

```sh
bun games/helm-lab/docs/pirates/tools/route-study.ts > turn.csv
bun games/helm-lab/docs/pirates/tools/route-study.ts --straight-start > straight.csv
```

[Reproduction script](tools/route-study.ts) · [Immediate-turn data](data/turn.csv) · [Centered-start data](data/straight.csv) · [Existing voyage tests](../../tests/voyage.test.ts)

- Start a fresh open-sea world for each combination. Use seeds 1, 17, 42, 73, 99 and 123, first with clear sky and then a shower. The weather override controls the sky regime. Seeded gusts and the rest of the physics continue.
- Moor at Turtle Isle, command full sails, use automatic trim and start with six seconds of ordinary rowing. Repeat that rowing assistance after the anchored stop. The stop variant therefore includes both the cost of restarting and a practical aid to getting going.
- Steer every 24 ticks at 60 Hz using the existing voyage test's heading error, yaw compensation and six-degree deadband. Change goal at the aid radius. Begin stopping three meters inside the normal docking radius and ask the existing docking logic whether arrival is valid.
- Count elapsed simulation ticks, distance moved, time below the chosen wind factor, actual service time, contact ticks, first contact time and any grounding. Pair rows by hull, weather and seed within a departure set. Round measurements as written in the CSV before aggregating.

## What to do with the finding

A straight bearing is useful information. Calling it the “fastest route” would be misleading. Give the player a chance to notice the island shelter through the water, sails or chart. Leave the first service trip untimed. Compare how people describe their reasoning after trying both lines with each hand. The study does not establish a balanced race, a difficulty curve, a reliable return route against the wind or the best path any human could sail. It does establish that the existing physics already rewards a route choice interesting enough to teach.

[Next · How to test the open questions in the reference game](15-verification.md)

# Sid Meier’s Pirates! · A research atlas for Helm Lab

**The strongest idea to borrow is that every return to port can change the next voyage.** A load of food becomes a faster-turning ship. A tip changes a course. A treasure changes a reputation. A successful voyage can put the captain in a position to end it. The game gives many small activities consequences in the same world.

This is a mechanics research bible for a mobile sailing game. It centers on Firaxis's **2004 Windows remake**, distinguishes other releases and leaves the story to the author. It documents published rules, selected gameplay footage, player investigations and the limits of each. The design chapters are proposals. The accompanying passage study uses the current Helm Lab simulation. No gameplay changes are part of the research.

## Start with three moments

- **A trade worth 88 gold.** A captain is 85 short of a refit. Selling eleven tons gets the money, but the new sale offer recovers little of the cost. Look at the warning about lost storage. [Follow the numbers](03-ports.md) · [Watch at 1h50m45s](https://archive.org/details/twitch-vod-v2275754168?start=6645)
- **A treasure worth remembering.** A chart, a recognizable place, a named chest, a group celebration and two visible balance changes complete the hunt. [Read the sequence](10-hunts.md) · [Watch at 2h47m00s](https://archive.org/details/twitch-vod-v2275754168?start=10020)
- **An ending the player can decline.** Before committing, a captain sees what the crew will receive, which ship stays and what the captain takes home. The next choices include continuing, changing difficulty and retiring. [See the decision](05-crew.md) · [Watch at 3h04m40s](https://archive.org/details/twitch-vod-v2275754168?start=11080)

## What I would try next

Use the two harbors and the existing [Lantern Run concept](../../VOYAGES.md). Give the captain a delivery and an optional stop. Make both outcomes visible on the next visit. Keep the chart available without running down a timer. [Prototype plan and scope](14-helm-lab.md)

**A result from 216 simulated crossings.** The longer line past the aid site beat the direct line in every matched group when the boat kept moving. When it had to anchor and help, the opening turn could reverse the result. That makes the detour an interesting choice even before adding an economy. [Measured routes, limitations and data](14a-passage.md)

## Find a system

**Planning a feature?** [Browse 101 mechanics and prototype questions](17-features.md). The offline HTML edition can filter them by the kind of prototype they need and export a selection to CSV.

| Chapter                                     | Question it answers                                                                                         |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [01 · Career loop](01-career-loop.md)       | How do setup, five eras, four allegiances, skills, difficulty, clocks and saves shape a career?             |
| [02 · Navigation](02-navigation.md)         | How do the wind, camera, chart, observed traffic and logs create decisions?                                 |
| [03 · Ports and trade](03-ports.md)         | How do eight kinds of city, smaller settlements, services, stock, cash and space interact?                  |
| [04 · A changing world](04-world.md)        | Who sails where, what changes on arrival, and how do favor, rank and ownership differ?                      |
| [05 · Crew and division](05-crew.md)        | How do hiring, provisions, morale, shares and time put pressure on a voyage?                                |
| [06 · Ships and equipment](06-fleet.md)     | What distinguishes 27 printed hulls, eight specialists, local refits and a captain's personal gear?         |
| [07 · Encounters](07-encounters.md)         | What passes between modes, how is a prize settled, and what survives a loss?                                |
| [08 · On shore](08-shore.md)                | What do walking, restricted access, turn-based scenes and an easy return contribute?                        |
| [09 · Social play](09-society.md)           | How do gestures, musical timing, trust gates and repeat visits unlock rewards?                              |
| [10 · Hunts and rivals](10-hunts.md)        | How do fragments, moving leads, escorts, rival careers and multiple quest lines intersect?                  |
| [11 · Fame and endings](11-fame.md)         | Where do 126 points come from, and why can a full score leave something unfinished?                         |
| [12 · Editions and patches](12-editions.md) | What changed across the original, Gold, PC remake, consoles, handhelds and touch ports?                     |
| [13 · Viewing notebook](13-footage.md)      | Which moments in five recordings show an interaction that prose misses?                                     |
| [13a · Feedback](13a-feedback.md)           | What do changes in music, gesture, controls and presentation tell the player?                               |
| [14 · Helm Lab](14-helm-lab.md)             | What exists here today, what should be tried first, and which features can wait?                            |
| [14a · Passage study](14a-passage.md)       | Does the proposed rescue actually cost time for each hull?                                                  |
| [15 · Verification](15-verification.md)     | Which claims conflict, and how could a future play session resolve them?                                    |
| [16 · Sources](16-sources.md)               | Where are the manuals, production accounts, recordings, patch notes, reviews and field reports?             |
| [17 · Feature index](17-features.md)        | Which ideas could we test today, in one voyage, in a changing world, across a career or in a separate mode? |

## How to read a claim

| Kind of evidence         | What it supports                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Documented**           | A rule printed for the specified release, or a change listed for a particular patch                                             |
| **Observed**             | A number, choice or transition visible in a specific recorded run. Conditions outside the frame remain unknown                  |
| **Reported**             | An account from players or reviewers, including proposed hidden calculations. A repeated claim can trace back to a single guide |
| **Derived**              | Arithmetic or a design inference from named inputs. Invented numbers are labeled                                                |
| **Measured in Helm Lab** | Reproducible fixed-step simulation results under stated controls, without a human player                                        |
| **Proposed**             | An original application or experiment for this project. Current game scope remains in [GAME.md](../../GAME.md)                  |

The quickest way to check a claim is its nearby link. Manual references use printed page numbers. Video captions give elapsed time in case a player ignores the seek parameter. [Limits and access notes](16-sources.md) describe which sources were available only in part.

## Reading copies

Run `bun games/helm-lab/docs/pirates/tools/build.ts` from the repository root with the project dependencies and Playwright Chromium installed. It builds a searchable HTML book, printable PDF and feature CSV in `exports/helm-lab-research/`. If Poppler's `pdfinfo` is available the printed contents also include page numbers. The HTML works offline, including two recorded trades, the tentative morale model and the simulated passages. Only external sources and links back to the project need a connection.

[Helm Lab brief](../../GAME.md) · [Current implementation](../../STATE.md) · [Voyage roadmap](../../VOYAGES.md) · [Begin with chapter 1](01-career-loop.md)

# Sea of Thieves · A research atlas for Helm Lab

**Give a souvenir a place in the next voyage.** When a captain brings the silver home today, two things can happen. A ferry sails again, and the captain gets a piece of the cloth. The ferry changes this trip. The cloth can tell the player about it tomorrow. That second promise is the starting point for cosmetic progression.

This companion to the [Sid Meier’s Pirates! atlas](../pirates/README.md) studies Rare’s multiplayer game through **16 December 2026 UTC, Season 22**. The central question is what still works for one person sailing with one hand. It separates published rules, recorded play, measured results in Helm Lab and original design proposals. No story or gameplay has been added.

**What I’d try first.** Put a sample of Two Shores in the chart with the story of how it was earned. Let a second crossing earn an alternative flag and keep all three hulls equally available. Give explorers credit the moment they verify a coastline. For combat, make the next contest voluntary, show exactly what is at risk and restore the player’s heading afterward. All three paths can leave something worth showing off without improving the boat’s performance.

## Four places to start

- **A collector’s first choice.** Give someone the current gold pennant. Let them put it away and earn an alternative. Can they switch back, and will a repeated hunt respect their choice? [Try the four-item collection](18-collection.md#try-the-record) · [Check the actual camera coverage](16-visibility.md)
- **A pier under pressure.** A crew is unloading and still trying to identify a buyer. Later, watch a different handoff finish in several places on the screen at once. [Uncertain buyer at 1h55m23s](15-film.md#a-pier-can-still-be-confusing) · [A reward at 1h21m41s](15-film.md#read-the-last-few-seconds-slowly)
- **A reason to change course.** The same shore can ask the player to match its shape, reconstruct the artist’s viewpoint or find the one thing the artist got wrong. [Compare the clues](08-clues.md) · [A crossing with one distraction](17-design.md#trial-three--one-load-and-one-distraction)
- **A fight the player can leave.** Follow a solo player’s shifts of attention, then separate permanent recognition from the stake in a single contest. [Solo recording](15-film.md#04--a-solo-view-keeps-changing-jobs) · [Recovery](11-encounters.md) · [Rivalry](12-rivalry.md)

## How to use this book

**Research.** The 130 source addresses include developer accounts, release notes, support instructions, community investigations and nine timecoded recordings. Nearby links let you check a claim. The [evidence guide](20-sources.md) links each source back to the chapters that use it. Changing rules are dated. A recording is evidence of what was visible at that moment. It cannot establish an internal formula or how often an event occurs.

**Planning.** Filter the [150 entries](21-features.md) by theme, the smallest useful test and text. Start with **Here** for work possible at an existing control or location. Choose **Career** to review ownership, recognition and persistence. The questions are invitations to test ideas. The [current game brief](../../GAME.md) and [voyage roadmap](../../VOYAGES.md) remain the scope of the game.

**Local evidence.** [The Two Shores study](16-visibility.md) measures the change produced by toggling a real reward across 360 matched views. [The four-item exercise](18-collection.md) checks 340 transitions in a possible future collection. These are different types of evidence. Neither establishes whether players will enjoy the proposed rewards.

## Reading guide

| Chapter                                                 | Question it answers                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [01 · The session and the sea](01-session.md)           | Which choices change the whole session, and which rules have aged out?         |
| [02 · The wardrobe](02-style.md)                        | How do you earn, find, combine, wear and replace a look?                       |
| [03 · A ship that remembers](03-captaincy.md)           | Who owns the ship, its history, its displays and its wear?                     |
| [04 · Paths to mastery](04-reputation.md)               | What do companies, commendations, distinctions and Legend status measure?      |
| [05 · Money and seasons](05-economy.md)                 | How do gold, Doubloons, Ancient Coins, reward choices and resets fit together? |
| [06 · Crews and guilds](06-crews.md)                    | Which social pressures still work for one person at the wheel?                 |
| [07 · Cargo at risk](07-loot.md)                        | When does a find become yours, and what can a flag multiply?                   |
| [08 · Clues and vaults](08-clues.md)                    | How does a player use the world to solve a map?                                |
| [09 · Work on the water](09-livelihoods.md)             | How do fishing, freight, smuggling and tracking change a familiar crossing?    |
| [10 · An interruptible world](10-world.md)              | Which opportunities draw a crew off course, and when can it leave?             |
| [11 · Reading an encounter](11-encounters.md)           | How do game cues, reversals and recovery give a solo player room to act?       |
| [12 · Stakes and rivalry](12-rivalry.md)                | How do opt-in battles, streaks, loss and prestige interact?                    |
| [13 · Long journeys](13-expeditions.md)                 | What keeps a multi-stage expedition coherent after a break?                    |
| [14 · Information and access](14-feedback.md)           | How do players notice, communicate and remember what matters?                  |
| [15 · Recorded play](15-film.md)                        | What happens between the prompt, the action and the payoff on screen?          |
| [16 · The Two Shores study](16-visibility.md)           | How often can the current pennant change the view on a phone-sized canvas?     |
| [17 · A solo voyage plan](17-design.md)                 | Which ideas belong in the Twelve Isles and in what order?                      |
| [18 · First collection specification](18-collection.md) | What could a small permanent collection cost, do and safely remember?          |
| [19 · Field notebook](19-tests.md)                      | Where does the evidence stop and what should we test next?                     |
| [20 · Evidence guide](20-sources.md)                    | Where can I check the research, including historical rules?                    |
| [21 · Feature register](21-features.md)                 | Which mechanics can I filter and take to a prototype review?                   |

## Reading copies

Run `bun games/helm-lab/docs/sea-of-thieves/tools/build.ts` from the repository root with dependencies and Playwright Chromium installed. The build checks the stored observations and collection exercise, validates chapter destinations and source coverage, then writes an offline HTML reader, a PDF, two CSV registers and a ZIP with the observation data in `exports/helm-lab-sea-of-thieves/`. With Poppler’s `pdfinfo` installed the printed guide also includes checked page numbers.

The HTML contains the entire book. Use **Search** or the slash key. Adjust the Milestone, catalogue, cargo, trade and camera comparisons. Try the collection without touching a save. Feature export follows the current filters. Print includes every row. Opening external evidence or navigating to other project files requires a connection. The PDF and Markdown retain the worked examples.

[Current implementation](../../STATE.md) · [What to try first](17-design.md) · [Begin with chapter 1](01-session.md)

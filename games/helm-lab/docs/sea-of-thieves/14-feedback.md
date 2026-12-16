# 14 · Information and access

[Research atlas](README.md) · [← Long journeys](13-expeditions.md) · [Recorded play →](15-film.md)

A direction, a price and an urgent warning all compete for the same few seconds of attention. The most useful accessibility work in this game gives people different ways to request information, control its duration and recover it after it disappears. The same work helps someone playing quietly on a crowded train with one hand free.

## Put information at the right distance

A cloud has to work across the sea. A map has to work at arm’s length. A trophy has to work for someone who stops to inspect it. A helm prompt has to work while the player is trying to keep the boat in a channel. Each calls for different detail, contrast and persistence.

| Distance from a decision | Reference behavior                                               | Candidate for Helm Lab                                                  |
| ------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Several minutes          | A destination visible from a distance or marked in a shared plan | One distinctive harbor silhouette, one chart mark and a reason to visit |
| Next maneuver            | Spoken or visible direction, changing world sound                | Short bearing relative to the bow and a stable horizon                  |
| Next touch               | An interaction prompt that can be fixed to the screen            | A single action with its effect in the label                            |
| After the event          | A notification, reputation record or physical display            | A quiet receipt, then a persistent record reachable through the chart   |
| Next visit               | Saved appearance and familiar space                              | A recognizable departure view and a named item in the collection        |

[World cues](https://www.seaofthieves.com/world-events) · [Accessibility settings](https://www.seaofthieves.com/accessibility) · [Compass narration](https://www.seaofthieves.com/release-notes/2.3.0) · [Banners and records](https://www.seaofthieves.com/release-notes/2.6.0)

## One stick is a different way to play

Rare’s single-stick option bundles automatic camera centering, stable interaction prompts and floating. The accessibility page also explains the capabilities sacrificed, including aspects of independent camera movement. That is good documentation. It lets a player predict whether an option will remove something they rely on. Automatic centering has timing and speed controls. [Input and visual options](https://www.seaofthieves.com/accessibility)

A person can find one gesture convenient and the next impossible. A hold is easy when pointing at a static target. It can become difficult if the same thumb must steer, change camera and keep a radial selection from drifting. The relevant unit is the sequence of inputs.

### Selection and confirmation

The reference supports alternatives for a circular menu. A held interaction can become a toggle, digital input can traverse choices and sticky selection can retain the last choice when the stick is released. A general interaction can also use a tap. Each alternative addresses a different difficulty. [Radial and interaction access](https://www.seaofthieves.com/accessibility) · [Earlier toggle support](https://www.seaofthieves.com/release-notes/2.0.8)

The current [Helm Lab controls](../../GAME.md) already offer an excellent local example. Sails can be held, selected and released, or opened with a tap followed by a selection. Returning to the control before release preserves the old setting. Combat can be folded away. An intentional cancellation area takes the place of a less relevant sailing control during an active drag. Mirroring changes placement while retaining movement direction.

A reward panel should respect those learned expectations. Tap a swatch to preview. Tap the clear confirmation once. Leaving preview restores the prior appearance. Opening the chart while a different gesture is still active must cancel or complete that gesture predictably. A release from the old screen must never count as a selection on the new one.

### Avoid a fixed target for a moving object

Rare can lock an interaction prompt to the screen. This decouples a legible, stable instruction from an object bobbing in the world. A helm game can preserve the meaningful part of the challenge by asking the player to get within a valid approach, then offering a stable interaction. Give it a short grace period for wave motion or explain why the action has become unavailable. Distinguish leaving the area from declining the prompt.

The same separation helps chart handling. Version 3.10.0 provides independent map panning and spyglass sensitivities. Precision in a paper interface is different from comfort when looking around a moving deck. A game that already has good steering should avoid coupling a chart adjustment to the wheel. [Independent sensitivities](https://www.seaofthieves.com/pl/release-notes/3.10.0)

## A direction should have a subject

Compass narration in 2.3.0 could be off, requested once, continuous or continuous while equipped. It distinguishes a pirate’s facing direction from the heading available at the wheel. That is a particularly valuable distinction in a third-person game where the camera may be looking across the ship. [Nautical Narration](https://www.seaofthieves.com/release-notes/2.3.0)

In Helm Lab, a wind direction, camera direction, heading, intended bearing and actual movement over the ground can all differ. Decide which of these the user is asking about. A compass rose can represent north while a short arrow tells the player where to steer. “Wind toward east” has a different meaning from “wind from east”. Pick one convention for speech, map and motion.

**A concrete review.** Put the destination ahead, turn the camera sideways and mirror the HUD. Check the relative course arrow, the wind cloth, compass and action label independently. Rotate the boat with the camera held stable. A tester should be able to explain which thing turned. A beautiful compass whose meaning depends on the last camera change is a poor navigation aid.

## Make a sound earn its place

A particularly instructive setting extends the audible prominence of sea rocks by reducing ordinary ship sound and bringing the relevant environment forward. The game also provides mono audio, adjustable mix categories, notification narration, spoken riddle text and control over voice playback. [Audio and communication](https://www.seaofthieves.com/accessibility)

A rich mix has an attention budget. A warning can become clearer when the score makes room for it. A second copy of the same sound at higher volume is liable to be merely louder. Test a harbor arrival with the phone speaker, headphones, music disabled and the entire game muted. The visual transition should still communicate the action and its result.

| Moment                              | Audio role                       | Silent equivalent                                          |
| ----------------------------------- | -------------------------------- | ---------------------------------------------------------- |
| A clue becomes legible              | Short recognition accent         | Ink resolves on the chart and remains                      |
| A parcel is accepted                | Distinct completion cue          | Recipient visibly takes it and a receipt names the outcome |
| An appearance enters the collection | A separate, quiet material sound | The piece appears with its name and place                  |
| A precarious state begins or ends   | A change in rhythm or texture    | Stable icon plus an explicit change in wording             |
| A control cannot do more            | A short limit cue                | Control visibly at its limit with a readable reason        |

These are proposals. The Season 21 notes about updated menu sounds and feedback when an attempted action cannot add anything are useful precedents. A repeated limit cue should be rate-limited or suppressed while the same touch remains down. [Feedback changes](https://www.seaofthieves.com/release-notes/3.9.0)

## Preserve the clue while improving access

Rare’s accessibility options include a higher-contrast alternative to a red treasure mark, text layout controls and reading the riddle aloud. A spoken clue can carry the same relationships as a written one. A high-contrast shape can retain the same uncertainty as a colored mark. The player still has to solve the puzzle. [Visual settings and narration](https://www.seaofthieves.com/accessibility)

For a cosmetic collection, label each motif in plain language. Pair the color with a pattern, an edge or a symbol. A tiny night preview should still distinguish owned, active, available and locked. Do not use an identical check mark for both “you have this” and “this is what you are wearing” unless the surrounding text clearly resolves it. [Recorded claim behavior](05-economy.md)

The lantern production account describes how an expressive shape still had to make the relevant light color readable. Our parallel constraints include the direction of the pennant, the distinction between shore and ship flags, the glint of an important find and the legibility of route ink beneath a decorative border. Plan the unchanged information first. [Design and visual effects](https://www.seaofthieves.com/news/fctc-fog-piercing-frog-lantern)

## A player can need a quieter sea

Contextual Pirate Chat gives a quick way to communicate without speaking. Voice translation, text-to-speech, speech-to-text and options for muting other crews address distinct communication needs. The support article distinguishes nearby crews from people who have joined your own. The newer streamer options address what is shown to an audience before a player even reaches the water. [Communication options](https://www.seaofthieves.com/accessibility) · [Muting scope](https://support.seaofthieves.com/articles/360035182774-In-Game-Safety-Options) · [Front-end privacy](https://www.seaofthieves.com/pl/release-notes/3.10.0)

The useful single-player counterpart is control over interruption. A player who chooses a quiet crossing should not have to dismiss a challenge after each turn. Honor a choice to hide combat. Let the player open the chart and read with the sea waiting. A notification can be brief when a durable record makes it recoverable. Rare’s configurable duration, text scale and menu behavior suggest why short-lived text alone is fragile.

## A one-handed review sequence

On a narrow portrait layout, choose the other hand, inspect the current reward, back out without changing it, reopen and apply it. Steer to a different heading. Open the chart while the boat is moving, read a clue, return and confirm the intended control state. Repeat with larger text, little color, no sound and a simulated interruption between choosing and applying. Then repeat in landscape.

Ask the tester to name the last item, where it came from, whether it is active, what lies ahead and how they would undo their last choice. The test passes when they can show you. A positive opinion about the artwork is useful and answers a different question.

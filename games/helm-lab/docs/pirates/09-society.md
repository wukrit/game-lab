# 09 · Social access, dancing and recurring relationships

[← Shore](08-shore.md) · [Research atlas](README.md) · [Hunts →](10-hunts.md)

**A good performance changes the map.** The dance gives a skilled player access to information, equipment or a new lead. That makes a social evening relevant to the next morning's sailing. It also creates a real accessibility cost when an unrelated navigation goal depends on a rhythm challenge.

## Invitations depend on place and history

A governor can introduce a family member. The captain's standing with **that nation** matters. A title earned elsewhere opens different doors. The game assigns three appearance-based tiers that affect access, rewards and the maximum score. The mechanic is worth understanding separately from that dated framing. For an original game, contacts could instead have different trust requirements and fields of expertise. [Introductions, pp. 47–48](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=24) · [Gifts, footwear and headgear](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=58)

**Reported thresholds.** The 2005 PC guide gives Captain, Colonel and Baron as the ordinary thresholds for the three tiers, with clothing modifying access. A speedrun route uses the social aptitude and reaches the highest-tier introduction at Colonel. The aptitude could explain the different threshold. Headgear, aptitude, age and a governor change are all variables worth logging. [Test S1](15-verification.md). [Butter, §7.7](https://www.cheatbook.de/wfiles/smpirates.htm) · [Yhabby's relationship route, setup and first invitation](https://www.speedrun.com/sid_meiers_pirates_2004/guides/r3kgs)

**Observed example.** Watch [the promotion to Major](https://archive.org/details/twitch-vod-v2275754168?start=7636) followed by [the meeting at 2h07m27s](https://archive.org/details/twitch-vod-v2275754168?start=7647). The contact appears in person, specifies Colonel and leaves the dance for later. Being shown a person, being eligible and actually completing an activity are three separate states. Even an unavailable activity can give a player a clear objective without a progress bar.

## The rhythm game, beat by beat

| Phase          | What the player perceives                                                  | What matters for the design                                                  |
| -------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Anticipation   | Partner gestures toward an upcoming move                                   | Let the cue precede the input. Facing and screen direction should be legible |
| Interpretation | Six possibilities, forward and back, two slides, two turns                 | The dance vocabulary fits three pairs of actions                             |
| Execution      | Music in three or four beats, a strong first beat                          | The correct choice and its timing are separable                              |
| Evaluation     | Ordinary success, a flourish, or a stumble                                 | Good timing makes progress faster and helps recover a poor opening           |
| Feedback       | Central heart grows or shrinks, smaller hearts track successive flourishes | An overall result and a short streak communicate different things            |
| Closure        | Partner reaction and a possible next interaction                           | The last exchange alone does not decide the result                           |

[Dance interface and meter, pp. 66–67](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=34) · [Missteps, timing and result, pp. 68–69](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=35) · [PSP review dance excerpt, 2m08s](https://archive.org/details/g4tv.com-video15505?start=128) · [A PC reviewer's experience by difficulty](https://worthplaying.com/article/2004/12/25/reviews/21427-pc-review-sid-meiers-pirates/)

The manual describes shoes that can forgive mistakes. The PC guide reports a similar benefit from Wit and Charm, reusable movement phrases, and a contextual input hint on easier settings. The notes for 1.01 mention both changing the timing of that hint and varying the grade by difficulty. Counting the number of correct-looking animations in a clip cannot establish an input window. Individual player timing, assistance, music tempo and patch all affect what is visible. [PC dancing observations, §6.4](https://www.cheatbook.de/wfiles/smpirates.htm) · [1.01 dance adjustments](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/) · [How the same premise can feel with another input device](https://www.gamespot.com/reviews/sid-meiers-pirates-review/1900-6281713/)

**What a test should distinguish.** Holding the same sequence of directions fixed, place some responses early, some on the strong beat and some late. Log the animation, streak, final reaction and reward independently. A missed input that was forgiven and a perfectly timed move can both look like successful steps while producing different information. [Test S2](15-verification.md).

## A relationship is a sequence of visits

The broad dependencies come from the PC manual. The detailed sequence is a synthesis of the 2005 guide and a separately documented speedrun. The latter is evidence for one successful route, with little information about less successful branches. [Relationship rewards](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=25) · [Relationship progression, §7.7](https://www.cheatbook.de/wfiles/smpirates.htm) · [Speedrun sequence](https://www.speedrun.com/sid_meiers_pirates_2004/guides/r3kgs)

| Milestone         | Dependency or choice                                           | Important persistence detail                                           |
| ----------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1 · First dance   | Obtain introduction and a passing result                       | A later visit needs to remember which person extended the invitation   |
| 2 · Gift          | Acquire and hand over qualifying jewelry                       | The gift leaves the collection. A better gift can change the reward    |
| 3 · Rival appears | Return after the gift                                          | Hearing of a challenge is a separate stage from resolving it           |
| 4 · Contest       | Resolve the challenge                                          | Failure handling should be checked before promising unlimited retries  |
| 5 · Second dance  | Visit again and pass another performance                       | Similar dialogue can make a valid second stage look like a reset       |
| 6 · Rescue        | Accept the request, locate the moving objective and resolve it | Progress changes at sea, away from the original port                   |
| 7 · Reunion       | Return to the original city                                    | Bringing someone back is a distinct act that the world can acknowledge |
| 8 · Commitment    | Choose whether to conclude the relationship                    | A career can have several developing contacts but one marriage         |

The older guide reports branches that can close after a failed dance, refused request or declined conclusion, and subsequent visits that can still produce rewards. The exact retry rules should be checked on the intended build. Their **design risk** is clear. A player can read a button as “later” when the game means “never.”

### A separate reward system

The player's report describes **two axes** for intermediate rewards. A more demanding introduction changes the pool of available rewards. A better performance within a meeting can move the player from a low-value lead toward an item, the location of a traveling figure or a fragment of a rare map. The item pool can run dry. A missing-person lead ceases to help after all rescues. A clue can be replaced if the corresponding objective is already resolved. This can leave the late game full of repeated wanted-person leads. [Reward substitution, §7.7](https://www.cheatbook.de/wfiles/smpirates.htm) · [Sources of information, pp. 74–75](https://cdn.akamai.steamstatic.com/steam/apps/3920/manuals/manual.pdf#page=38)

Career scoring uses the **best relationship**, according to the guide, separate from collecting those individual rewards. One reported calculation is the furthest milestone number above plus zero, one or two for its tier. A score of eight could therefore mean a completed first-tier relationship or reaching rescue in the third. It is unsafe to use the score alone to reconstruct relationship state. [Career score](11-fame.md).

### When the world changes underneath a relationship

Patch 1.02 describes both resetting a contact on an AI takeover and restricting what an AI can do once a rescue has progressed far enough. The same release protects named rivals from an AI outcome. These are explicit interactions between free-running traffic and character continuity. They are stronger evidence than a generic assertion that “everything is simulated.” [Takeover, rescue and rival fixes](https://worthplaying.com/article/2005/8/11/news/26491-sid-meiers-pirates-v102-update-patch-available-now/)

**Proposal for Helm Lab.** Offer a choice between a local festival rhythm game and a useful errand for the same contact. Both routes can unlock a harbor pilot's next clue. A skilled performance can add an optional shortcut or keepsake. Use a visual pulse and an input buffer that survives dropped frames. Accept muted play. Afterward, change the next visit, the person's local activity or the chart. Keep trust and expertise independent of appearance.

[Next · Information, moving objectives, maps and rival careers](10-hunts.md)

# 16 · The Two Shores study

[Research atlas](README.md) · [← Recorded play](15-film.md) · [A solo voyage plan →](17-design.md)

**Give the player a way to see an earned pennant without changing how they sail.** In 90 sampled helm views of Helm Lab, switching the Two Shores reward produced zero measured pixels of difference at the main threshold. In 90 chase views it changed between 469 and 4,950. An attractive gift can be entirely irrelevant to someone who spends the next crossing looking through the captain’s eyes.

This is a measurement of **Helm Lab**. It tests a design question raised by [the Sea of Thieves wardrobe](02-style.md). It cannot tell us whether a human recognizes a shape or enjoys collecting it. The unit is a pair of matched views. The boat, camera, position, sky and simulation tick are held fixed while the actual chart control changes the award state.

## What reached the canvas

For each camera there are three hulls, two times of day, three screen sizes and five starting situations. Every combination contributes once. The main reading requires a repeated channel difference of at least 24 on a 0–255 scale. Same-state variation above three is excluded. The calculation is specified below.

| Camera    | Pairs | Pairs with zero | Median changed pixels |     Range | Median share of canvas |
| --------- | ----: | --------------: | --------------------: | --------: | ---------------------: |
| Chase     |    90 |               0 |                 1,451 | 469–4,950 |                 0.503% |
| Helm      |    90 |              90 |                     0 |       0–0 |                     0% |
| Broadside |    90 |              86 |                     0 |       0–1 |                     0% |
| Overview  |    90 |               0 |                 539.5 |  78–2,095 |                 0.182% |

The four nonzero broadside readings were isolated single pixels at noon on the larger hulls. They vanish at a threshold of 48. Counting any nonzero result as a visible garment would be a mistake. Conversely, every overview sample retained a measurable change even at 48. Whether the smallest mark is recognizable needs a person with a real screen.

The percentages are medians of individual area fractions. The cameras have no assumed play-time weights. Half the sampled camera presets have effectively no sustained patch of change at these starts. That says **nothing** about what fraction of a player's evening is spent looking at the gift.

## When a bigger change means something different

| Group      | Pairs per camera | Median chase pixels | Median overview pixels |
| ---------- | ---------------: | ------------------: | ---------------------: |
| Sloop      |               30 |               653.5 |                    293 |
| Brigantine |               30 |             1,309.5 |                  568.5 |
| Galleon    |               30 |               1,951 |                    848 |
| 320 × 568  |               30 |             1,309.5 |                    375 |
| 390 × 844  |               30 |               2,802 |                    808 |
| 844 × 390  |               30 |               1,034 |                    351 |
| 12 h       |               45 |               1,457 |                    539 |
| 22 h       |               45 |               1,445 |                    540 |

Each block regroups the **same** observations by hull, viewport or light. The two 390-by-844 orientations have exactly the same area. The portrait median in chase is about 2.71 times the landscape one. That is a ratio of medians. Camera framing can change how many pixels are available without changing the resolution budget.

Counting across masts can also mislead. The median largest connected region in overview is 293 pixels on the sloop, 296.5 on the brigantine and 303 on the galleon. Totals rise sharply, while the area of the largest single patch barely changes. A graphic artist designing the inside of an emblem should examine a single piece of cloth at a time.

Another useful caution comes from the light settings. The similar noon and evening counts reflect the size of the changed area after thresholding. The numbers cannot say whether the result is beautiful against the sky, whether a color distinction survives glare, or whether another part of the picture distracts the eye.

## What changed on the ship

The [existing view](../../src/view.ts) shares a material among the pennants. Activating the gift changes the color, emission and scale. The local scale in two dimensions goes to 1.85 and 1.35. The ordinary pennant is still present while the gift is stowed. It participates in apparent-wind feedback. The [shader](../../src/shaders/pennant.ts) and [camera rig](../../src/camera.ts) matter as much as the award flag.

Consequently the study compares the **whole shipped change**. It does not isolate hue, measure the exact pennant surface, or establish that a much subtler replacement would be equally legible. A changed pixel can belong to a newly revealed background or an indirect effect. The largest region is a useful description of the difference image. It cannot identify the mesh responsible.

## A repeatable comparison

The gameplay baseline is revision `242532f`, unchanged at the start of this study on `fd2a679`. The [capture script](tools/pennant-study.ts) uses the same headless Chromium WebGL2 fallback as the repository smoke tests. The stored sample used Chromium 159.0.8154.6, software rendering, mobile viewport emulation, touch enabled, a device pixel ratio of one and render scale one. The [matrix definitions](tools/study-data.ts) fix the dimensions.

1. Open a fresh page per hull and hour. Choose seed 42, fixed clear weather, noon or 22 h, a paused world and an earned but lowered gift. This is a controlled local save in a disposable browser context.
2. Test each viewport at 390 × 844, 320 × 568 and 844 × 390. Reset in each of [five scenarios](../../src/sim/scenarios.ts) and advance one simulation tick. Open sea and sandbar start with the sails down. Upwind tack, squall waves and cove lee have different starting motion and hoist. The name of the waves scenario does not imply an uncontrolled weather event.
3. For each of the four cameras use the [development bridge](../../src/main.ts) to snap the view and draw immediately. Capture stowed, flying, flying, stowed. Change the state with the real chart buttons and close the chart before reading back. Reject the wrong tick, hull, camera, scenario or gift state, a still-open chart, blank frame or wrong dimensions. The game stays paused. No HUD overlay enters the measurement.
4. Call the four raw channel samples A, B, C and D in time order. Ignore alpha. If **any** RGB channel changes by more than three codes within A versus D or B versus C, exclude the pixel as unstable. For each remaining channel, take the smaller of |A − B| and |D − C|. Take the largest of those three values. Count pixels at or above 8, 24 and 48 separately.
5. At 24, join horizontal, vertical and diagonal neighbors. Record the area and bounding width and height of the largest region. A bounding box includes holes. The pixel count measures the changed part. The report also records how many pixels were discarded for instability.

The maximum over channels catches a change in one color even if brightness is similar. The repeated minimum reduces the effect of one unusual draw. The three cutoffs are sensitivity checks chosen for this experiment. They are not human visual thresholds. The median discarded pixel count was 18. The largest excluded fraction was about 0.207% of a view.

## One boat in four views

These are matched examples from a separate run with the sloop in open water at noon, 390 × 844. The small red cloth turns into a larger gold one. Look at how much of the masthead the last two cameras can see. The WebP illustrations are compressed for reading. The measurements use raw canvas samples before any compression.

<div class="camera-pairs">
<figure data-view="chase">
<figcaption>Chase · Ordinary cloth on the left, Two Shores on the right</figcaption>
<img width="160" src="data/views/chase-stowed.webp" alt="Stowed, the red flag is visible at the masthead">
<img width="160" src="data/views/chase-flying.webp" alt="Flying, a larger gold flag is visible against the sky">
</figure>
<figure data-view="overview">
<figcaption>Overview · Ordinary cloth on the left, Two Shores on the right</figcaption>
<img width="160" src="data/views/overview-stowed.webp" alt="Stowed, the red flag is visible against the sea">
<img width="160" src="data/views/overview-flying.webp" alt="Flying, the gold flag is visible against the sea">
</figure>
<figure data-view="helm">
<figcaption>Helm · Ordinary cloth on the left, Two Shores on the right</figcaption>
<img width="160" src="data/views/helm-stowed.webp" alt="Stowed, the forward view ends below the flag">
<img width="160" src="data/views/helm-flying.webp" alt="Flying, the forward view still ends below the flag">
</figure>
<figure data-view="broadside">
<figcaption>Broadside · Ordinary cloth on the left, Two Shores on the right</figcaption>
<img width="160" src="data/views/broadside-stowed.webp" alt="Stowed, the view across the deck cuts off the masthead">
<img width="160" src="data/views/broadside-flying.webp" alt="Flying, the changed cloth is above the frame">
</figure>
</div>

## How stable was it

The [main file](data/pennants.csv) contains 360 distinct combinations, assembled from completed hull-and-hour pages. An [earlier partial pass](data/brigantine-repeat.csv) captured 116 of 120 brigantine combinations before it stopped. Those pairs were reserved for a separate comparison, with no missing values filled in. Matching on view settings, 107 of 116 had **exactly** the same count at 24. The maximum absolute change was two pixels. No reading crossed the zero versus nonzero boundary. These are repeated renders on one setup. They do not establish agreement across GPUs.

### What if the cloth never changes

The [negative control](data/stowed-control.csv) repeated the 60 noon brigantine views with ordinary cloth in all four frames. It still opened the chart, visited the hunt and returned. Each viewport started from a fresh page. Of those 60, 58 had zero changed pixels at 24. The other two had **one each**. Both were broadside, at 390 × 844 in open sea and 844 × 390 in cove lee. Those are exactly the two brigantine conditions with a one-pixel result in the real comparison. Every control was zero at 48.

This is a reason to treat isolated points as background variation. It does not identify the rendering operation behind them. The control covers a specific hull and hour. The two galleon points were not individually retested under a sham change. No control gave a connected area larger than one pixel at the main threshold.

## How to repeat it

Run the [report](tools/report.ts) locally with the stored CSVs. To capture again, use a running development server for the second command. Substitute the server’s actual origin. A quick run covers the four open-sea sloop views at noon.

```sh
bun games/helm-lab/docs/sea-of-thieves/tools/report.ts
bun games/helm-lab/docs/sea-of-thieves/tools/pennant-study.ts http://localhost:5173 --quick
```

Omit `--quick` for the full matrix. To keep jobs short, pass a hull and hour such as `brigantine --hour=12`. Add `--width=390` for one viewport. Write standard output to a new CSV, keep a single header when combining portions and check the browser version on standard error. Use `--control` for the comparison that leaves the award lowered. The optional pair `--quick --plates` replaces the illustrated WebP captures. Save measurements separately from reading images.

The [parser](tools/study-data.ts) rejects incomplete matrices, duplicate combinations, nonintegral observations, inconsistent dimensions and impossible threshold orderings. A different renderer may produce a different distribution even with the same seed. Keep its run separate with a description of the backend, device, render scale and display.

## What to change first

Keep the pennant as a link between the ferry and the captain. Add a view of the earned cloth to the chart or harbor record and make its current selection visible there. Try that **before** enlarging the masthead again. Bigger cloth above the frame cannot solve the problem that brought us here.

Next, ask a helm-view player to explain what they earned, wear it, change hulls and recover it tomorrow. Compare an ordinary arrival with the same arrival plus an optional inspection. Include the actual touch HUD, glare, varying pixel density, weather, sail positions, approach motion, free orbit and the temporary aiming views. Those conditions are outside this sample. A direct comparison on physical phones, especially with one hand obscuring the lower screen, is the next kind of evidence needed. [Player study](19-tests.md)

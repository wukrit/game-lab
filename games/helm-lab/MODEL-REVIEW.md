# Helm Lab model review

Use this checklist when changing a model, an island, a berth or a collider. Review the assembled scene in the game. The town, jetty, terrain and physics each come from a different source, so an isolated model can look correct while the landing is blocked.

## What went wrong

These pairs show the Baku integration before and after the repairs. Each row uses the same camera and lighting.

| Location                             | Before                                                                                                     | After                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Smugglers’ Key, facing the door      | ![The bank covers the stairs and a rock protrudes through the planks](docs/model-review/steps-before.webp) | ![The entire stairway is visible above clear boards](docs/model-review/steps-after.webp)              |
| Smugglers’ Key, along the deck       | ![The lower jetty runs under the wharf and cargo blocks the join](docs/model-review/key-before.webp)       | ![The decks meet at one height with a clear path between the posts](docs/model-review/key-after.webp) |
| Turtle Isle, market landing          | ![Barrels crowd the step between the jetty and market](docs/model-review/turtle-before.webp)               | ![The new level landing has a clear approach](docs/model-review/turtle-after.webp)                    |
| Fort Rock, looking up from the cliff | ![Daylight shows beneath the outside of the round tower](docs/model-review/fort-before.webp)               | ![The stone footing extends down into the cliff](docs/model-review/fort-after.webp)                   |

## Review in the game

Run `bun run dev` from the repo root. Open `/games/helm-lab/?seed=42&weather=clear&hour=14` and use the chart to approach both ports. Keep the seed, camera, viewport and light fixed when comparing revisions. Repeat at `hour=22` for windows, the lighthouse and the hanging lanterns.

- [ ] **Approach from the sea.** Watch the port as it switches between distant and close detail. The shore, trees and buildings should stay in place. Move across the transition in both directions. The current threshold is the island radius plus 155 m from its center.
- [ ] **Look straight down, then along the boards.** At each port, trace the narrow jetty to the wide quay. Check for a step, a gap, a second deck underneath or flickering planks. Follow the route past barrels and posts. Check that ropes end on supports and that the ladder and lamp clear the hull.
- [ ] **Face the lighthouse.** Follow the steps from the first tread to the doorway. Check the edges of the handrails and the strip beside each house for rock, grass or hillside breaking through. At Turtle Isle check the nets, awnings, flag lines and cargo from both sides.
- [ ] **Look up from below foundations.** Circle Fort Rock at water level and inspect the seaward side of the round tower. Check the back of the lighthouse too. On Gull Cay, the wreck should be partly buried, with the ribs, fractured mast and torn sail readable from the water.
- [ ] **Moor and cast off.** Try the sloop, brigantine and galleon at both ports. Inspect from above for hull clearance and from the side for protruding spars. Check the docking camera on a narrow phone layout. Row out in rain and watch for unexpected contact or grounding.
- [ ] **Check the moving parts.** Switch between chase and helm, raise and lower sails, deploy the oars and turn the wheel. Look for detached fittings, lines cutting through the deck, or moving cloth intersecting nearby geometry.

### Matching the reference views

For a scripted capture, use a 1100 × 680 viewport. Add each XYZ offset in metres to the **rendered landmark root position**, including its terrain height. Use world axes, +Y up, with no landmark rotation applied to the offsets. Clear any docking view offset before setting the camera. These values describe the review cameras, not player controls.

| View           | Landmark       | Camera offset | Look-at offset | Vertical field of view |
| -------------- | -------------- | ------------- | -------------- | ---------------------- |
| Steps          | `key-jetty`    | (10, 6, 0)    | (22, 2, 0)     | 38°                    |
| Key landing    | `key-jetty`    | (−2, 5, −8)   | (12, 2, 0)     | 34°                    |
| Market landing | `turtle-jetty` | (−5, 5, 9)    | (−17, 2.5, −1) | 38°                    |
| Tower footing  | `rock-fort`    | (−23, −3, 11) | (−5, −1, 11)   | 34°                    |

## Where to fix a failure

- **Pier length or height.** [Harbor layout](src/sim/harbor.ts) defines the shared deck height of 1.62 m and the quay footprint. The surveyed landmark extends inland beneath the town. Scale the visible jetty to the exposed length in [the view](src/view.ts). Keep its seaward tip fixed. [Physics](src/sim/world.ts) uses separate boxes for the pier and quay. Moving a berth to hide a seam also changes the route in [the voyage survey](src/sim/voyage.ts).
- **Ground through decking.** Level the lighthouse pad first. In [the island builder](src/world/island-builder.ts), reserve the quay before baking, grade the high ground and keep the footprint in the mesh cache key. Check the separate passes for beach stones, shore slabs and scattered plants. Preserve the coastline in XZ.
- **Floating or buried details.** Change the affected footing, step, line or cargo placement in the source model. Extending the tower footing into the cliff preserved the fort’s location. Follow [Editing the models](GAME.md#editing-the-models) to repack the GLB and refresh its manifest.

## Regression checks

Run from the repo root.

```sh
bun test games/helm-lab/tests/art.test.ts games/helm-lab/tests/voyage.test.ts
bun run verify
bun run smoke helm-lab
bun run smoke helm-lab --mobile
```

[The waterfront test](tests/art.test.ts) reads the painted deck edge, checks the layout at both ends of the pier and intersects whole island triangles with the space above each quay. One face can cross a deck even when all three corners lie outside it. The shared position buffer includes both detail levels.

[The departure tests](tests/voyage.test.ts) check all six ship and port combinations in a shower. Each ship must move over 3 m in 360 ticks without contacts or grounding. Inspect the six smoke captures in `.smoke/helm-lab/` and the resource counts across three resets. The smoke cameras start at sea. The manual views above still catch floating foundations, misplaced cargo and lines passing through props.

When a new fault appears, record the location, view, ship, seed and light, then save a matched pair showing the repair. Add a geometry or simulation test when the failure has a measurable boundary.

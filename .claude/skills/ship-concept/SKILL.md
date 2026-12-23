---
name: ship-concept
description: The process for taking a ship for 4xmmo from an idea to an approved concept - finding a real ship in a period picture, measuring it, drawing it in 2D, then building it as a 3D demo page seen through the game's camera, with its guns, deck, planks and textures. Use whenever Zach wants a new ship, a faction's ship, ship concept art, a silhouette, a ship demo page, textures or wood on a ship, or a redesign of how a ship looks, even if they only name a faction or paste a picture of a ship. Not for the rules of how a ship sails, and not for putting her in the game itself.
---

# Ship concept

From an idea to a 3D demo of a ship Zach has approved: a drawing first (1 to 5), then a model (6 to 8). First used for the Iron Reavers' galleass, 2026-12-22.

Work in `docs/research/ship-art/` for the drawing and `demo/` for the model. Nothing here touches `src/`. **Stop** means report and wait for an answer. Zach picks at each stop, because a wrong turn found there costs minutes and one found after drawing costs the drawing.

## 1. Say what she is for

Read the faction in `docs/backstory.md`, the ships in `src/sim/kinds/ships.ts`, and what is already on the review page. In a few lines each, offer up to three **real kinds of ship** that suit the faction. For each say her job, the one feature that sets her apart, and which existing ship she is most likely to be confused with.

Offer real ships and not inventions. The fortress ships made up for the Reavers were found very unattractive; the real galleass was loved at sight.

**Stop.**

## 2. Find pictures, and show them

Find three to six period pictures. Let Zach choose by looking at them: the galleass was chosen from a picture gathered for another purpose.

- `scripts/commons.sh search "words"` and `scripts/commons.sh fetch "File:Name.jpg" out.jpg`. Fetch into a new folder in the scratchpad.
- Try the ship's name in other languages, and look for other plates by the same author. A series often has a cutaway or a plan that the one picture lacks.
- Open every picture before relying on it, and say what it shows. Say which facts are from memory.
- Copy the ones worth keeping to `docs/research/ship-art/<faction or ship>/`, with a `SOURCES.md`: title, maker, date, address, licence, what it shows, and what could not be found. Public domain or CC0 only.

**Stop**, naming the picture you would follow and why.

## 3. Measure her

- Enlarge the chosen picture in parts, and read off positions in pixels: the ends of the hull, the waterline, each mast, both ends of each yard, the corners of the sails, the decks. Count the oars and the guns.
- Find her real length, beam and number of guns from a source.
- Choose her length in the game and turn pixels into metres with one scale for everything. That is what makes the likeness; drawing by eye loses it.
- If Zach's numbers are not the real ones, say so, then draw what was asked for and record both in `SOURCES.md`. The real galleass had 30 to 50 guns in all; ours has 40 a side because that is what the game wanted.

## 4. Draw her

In `test-page.html`, as a section of the default view. Use the galleass (`GAL`, `galleassSide`, `galleass`, `galleassSheet`) as the pattern, and the shared kit of parts for guns, hatches, planks and yards.

- **From the side, under sail.** This matters most: the game's camera starts about 29 degrees above level, so a ship is mostly seen from her side.
- **From above**, furled and under sail. If no plan was found this view is worked out from the side, so say that it is an invention.
- **Both at the zoom a player starts with** (7 pixels to the metre; `zoom` in `defaults`, `src/state.ts`), where small details vanish. `docs/ships-plan.md` says 2.6, which is out of date.
- **Beside the ships in the game**, all at one scale. `shipInGame` and `DESTROYER` give their outlines.
- Keep the numbers used by both views, such as where the guns and masts stand, in one place.

## 5. Look at her

- `scripts/shot.sh page.html out.png HEIGHT TOP` pictures one band of the page. Open it and look.
- Compare her with the source, part by part. Fix what is plainly wrong before showing her.
- Ask: from the side at the starting zoom, could she be taken for any other ship? If yes, say which.
- Picture the rest of the page before and after with `shot.sh` and compare with `cmp`, to show nothing else changed. A section that has moved up or down the page can differ by rounding.
- Save the picture as the next number in `docs/research/ship-art/`.

Report what follows the source, what was changed for the game, what was invented, and what was not checked. **Stop.** Repeat 4 and 5 until Zach is happy, and then leave her alone: do not go on to offer recolours of a ship that has been approved.

## 6. Build her in 3D

A page of her own, `demo/<ship>.html` and `.ts`, opened under `npm run dev`. Copy the galleass's page (`demo/galleass.ts`): it has the game's sea, sky, light and camera, and controls to turn and zoom. Use the measurements of the drawing.

- **Leave out what the game does not use.** The rowers and oars were true to history and were taken off. Ask of each detail whether any other ship has its like.
- **Close the hull at both ends**, and look from straight behind: the first one had a hole in her stern.
- **Guns are mounts and slots**, as in `src/sim/kinds/guns.ts`. More than about 10 a side is too many for the refit screen, so group them in batteries: one slot and several barrels, drawn as gunports below deck. Have a tickbox that frames each slot.
- **Give the deck something to look at**: a paler walk down the middle, gratings, a boat, a capstan, stairs, a few barrels. Large and plain, with open deck between. No people.
- **Have a tickbox for each thing being decided**, so Zach can compare by clicking.

**Stop.** Expect a few rounds.

## 7. Choose what she is made of

Zach has not chosen between the two styles, so make both, moored end to end with a menu to look at either:

- **Low-poly**, which the game uses now: flat faces and plain colours, with planks drawn in code and laid over them (`plankPictures` in `demo/galleass.ts`). They follow the line of her rail.
- **Realistic**: photographed textures. The game can draw every ship this way too, with `?ships=realistic` (a feature flag, in `src/flags.ts`). `src/render3d/shipMaterial.ts` has one master material and a row for each surface made from it; a new surface is a new row. `src/render3d/dress.ts` takes a ship as built and works out what each piece is made of. It works for another ship if her planks are marked with `planked`, her sails and flags with `cloth`, and metal with `userData.metal`. It knows paint, steel and metal by their colours, so add the new ship's to the lists in `dress.ts`; any other colour is taken for bare wood.

For the realistic one:

- `scripts/polyhaven.sh` finds CC0 textures. Look at a sheet of them before choosing. Reuse what is in `src/render3d/textures/` first; each new texture is about 2 MB. Add a line to its `SOURCES.md`.
- **Keep her well kept.** The first was too weathered and dirty. Start with whole paint, even wood, clean sails and a thin wet waterline.
- **Bumps, shine and metal** (normal, roughness and metallic maps) mostly pay off close up. Paint is shinier than bare wood; guns, bands and nails are metal. If the difference cannot be seen, the maps are too weak.
- **Bumps are lit by where the sun is in the world**, not by how each piece was made. `directions` in `dress.ts` does this. To check, look very close from port and from starboard: the top of each plank and nail is bright on both.
- Fade seams and nails out before they are finer than a pixel, or they shimmer.

**Stop**, and expect to adjust the colours two or three times.

## 8. Look at her in 3D

- `scripts/shot3d.sh <page> outdir name '?query' ...` takes the pictures. Look at the starting view, bow, stern, deck, one very close, and beside the ships in the game.
- Read the errors it prints. A broken shader passes typecheck and simply leaves parts of her out.
- Run `npm run typecheck`.
- Say what was not checked: only stills were seen, so dragging, tickboxes, shimmering and speed are for Zach to try.
- Say what gets worse for the rest of the game if she goes in as she is.

## 9. Finish

- Take rejected drawings off the page, but keep their numbered picture as a record.
- Commit when asked, and only this ship. Offer a checkpoint before a new experiment. The review page may hold other uncommitted drawings: stage a copy made of the last commit and her section, and check that copy renders.
- Ask what to change in this file, and add a line below.

## What we have learned

Newest last. When a lesson changes a step, change the step as well.

- 2026-12-22, galleass: invented shapes built from an idea ("ships like forts") were rejected; a real ship from a period engraving was approved on the first drawing.
- 2026-12-22, galleass: draw in 2D before any 3D model.
- 2026-12-22, galleass: solid black outlines are good for comparing ships and poor for judging whether one is handsome. Show a new ship in colour.
- 2026-12-22, galleass: true to history is the start and not the aim. Oars, rowers and single guns were all taken off for the sake of the game.
- 2026-12-22, galleass: 45 guns on deck looked like a fence and could not be fitted to the refit screen; the same number in batteries below deck looked much better.
- 2026-12-22, galleass: a bare deck looks barren and crowded benches look fussy. A few large fittings is the middle.
- 2026-12-22, galleass: wood on the hull was the biggest gain for the least work.
- 2026-12-22, galleass: the first realistic version was too dirty. Clean first, wear only if asked.

- 2026-12-22, galleass: to go in the game a ship needs a row in `src/sim/kinds/ships.ts`, a hull of small panels with a dark inside so that it can be holed, each mast in one group so that it can fall, and circles that follow her sides if she is long. `src/render3d/galleass.ts` has all of these, and her demo page draws the same model.

## Not tried yet

- A quiz of unlabelled outlines, to test whether ships can be told apart by someone who did not draw them.
- A second ship: her page would copy much of `demo/galleass.ts`. If it does, talk with Zach about sharing the page's set-up before a third.
- Measuring how much a ship costs to draw, and merging her pieces.
- Putting a concept in the game: her balance.

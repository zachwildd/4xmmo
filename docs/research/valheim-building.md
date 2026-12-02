# Valheim's building system: research report

Researched 2026-12-02. Valheim left early access as version 1.0 on 2026-09-09 [S-1.0]. Many guides online date from 2021 and are out of date in places. Where that matters, this report says so.

## How to read this report

- Every concrete claim carries a source tag such as [W-Workbench]. Tags resolve in the Sources list at the end.
- "Wiki" means the Valheim Fandom wiki. It is community-written. Some pages are derived from decompiled game code and say so. Some pages are flagged by their own editors as not yet updated for 1.0.
- "Official" means Iron Gate's own patch notes and dev blogs, read from the Steam announcement feed.
- Section 10 lists what could not be verified.
- Section 9 ("What transfers to our game") is opinion. The rest is reporting.

## 1. The build flow

### Steps

1. Craft a Hammer. It costs 3 wood and 2 stone. It needs no crafting station and is known from the start [W-Hammer].
2. Place a Workbench (10 wood). Building is only possible inside a workbench's working area [W-Building] [W-Workbench].
3. Equip the hammer. Right-click opens the build menu. Q/E switch category. Left-click picks a piece and then places it [W-Building].
4. A ghost of the piece follows the crosshair. The mouse wheel rotates it [W-Building].
5. Left-click places the piece at once. There is no construction time and no blueprint stage [W-Building].
6. Middle-click removes a piece [W-Building].

The right-click build menu dates from the 2020 beta. Iron Gate redesigned the hammer then because selecting pieces by mouse was "much more intuitive" [S-Beta2020]. Version 1.0 overhauled the hammer menu again [S-1.0]. I did not find a primary source that lists the current category tabs. Wiki infoboxes use the piece types Misc, Crafting and Furniture, plus the building sets [W-Chest] [W-Workbench] [W-Cart].

### Snapping and precision

| Feature | Detail | Source |
|---|---|---|
| Auto snap | Most pieces snap to each other's snap points. | [W-Building] |
| Disable snap | Hold Shift (LT+LB on controller). | [W-Building] |
| Manual snap point | Q and E cycle the snap point. Added August 2023. | [S-0.217.14] |
| Copy piece | Shift + middle-click selects the piece you look at. Added August 2023. | [W-Building] [S-0.217.14] |
| Remove on release | Removal fires on button release, so you can hover away to cancel. | [S-0.217.14] |
| Use delay | A slight use delay on hammer, hoe and cultivator was added in March 2021, then shortened a week later. | [S-0.148.6] [S-0.148.7] |

Iron Gate kept tuning snap points for years. Patches in 2023, 2025 and November 2026 all list snap point fixes [S-0.217.22] [S-0.220.3] [S-1.0.30]. Snap points are hand-authored data, and they need upkeep.

### Placement validity

- The piece needs the right station in range (see section 2) [W-Building].
- The piece needs enough structural support, or it breaks and drops its materials (see section 3) [W-Building].
- Some pieces have their own surface rules. The stone portal could at first only be built on Grausten floor, later on all stone floors [W-PortalStone].
- A ward blocks building by players who are not on its list [W-Ward].
- In 1.0, snow must be cleared before you can build in the Deep North [S-1.0].

### Cost, repair, dismantling

- Cost is paid from the player's own inventory. Vanilla Valheim never pulls materials from chests. This is the gap that the most popular mods fill (section 8).
- Repair with the hammer is free. It costs stamina only. You must be in range of the station that matches the piece (workbench for wood, stonecutter for stone) [W-Building].
- Dismantling returns materials. Community reports say the refund is full, with exceptions: fuel in fires is lost, and spike barricades do not refund fully [C-Dismantle]. The wiki implies the refund when it notes that carts and boats are the exception and "cannot be deconstructed for their resources via the hammer" [W-Cart] [W-Karve].
- Conflict: a February 2021 guide says only the builder gets materials back, and that the piece must be fully repaired first [C-GosuNoob]. I found no official or wiki confirmation of either claim. A PC Gamer piece (via search summary only, page not readable) says you get all resources back from destroyed workshops and buildings. Treat "full refund, to whoever dismantles" as the common understanding, not as verified.
- There is a "No Build Cost" world modifier and a "Hammer mode" preset for free building [W-WorldMod].

## 2. Crafting stations

### Workbench

| Property | Value | Source |
|---|---|---|
| Cost | 10 wood | [W-Workbench] |
| Durability | 200 | [W-Workbench] |
| Base build radius | 20 m | [W-Workbench] |
| Crafting and repairing items | Needs a roof and 70% cover | [W-Workbench] [W-Cover] |
| Building in its radius | Needs no roof or cover | [W-Workbench] |
| Spawn suppression | No creatures spawn in its radius; dropped items do not despawn there | [W-PlayerBase] |

### The radius conflict, resolved

You found conflicting claims on whether the build radius grows with workbench level. Both are right for their time.

- Before August 2023 the radius was a fixed 20 m. Guides from 2021 and 2022 say this and were correct then.
- Patch 0.217.14 (Hildir's Request, 2023-08-22) states: "Workbench and Forge now get slightly increased build range when upgraded." The same patch made the range cylindrical instead of spherical, and made enemy spawn blocking and item despawn match the build radius [S-0.217.14].
- Patch 0.217.22 (2023-10-05) fixed "off-by-one error that caused build range to be +4m larger than intended and made the build range preview inaccurate" [S-0.217.22]. So for about six weeks the range was one step too large.
- The wiki gives the numbers. Workbench: +4 m per upgrade, up to 36 m at level 5. Forge: +3 m per level, up to 38 m at level 7 [W-Workbench] [W-Forge]. Iron Gate only says "slightly". The exact metres are wiki-only.
- The wiki's own Workbench page is inconsistent. Its first line still says "within 20 meters". Its Upgrades section gives the growth [W-Workbench]. The Player base page adds that the range of forge, workbench and artisan table "is briefly reduced to 20 meters when a zone is reloaded" [W-PlayerBase].

Answer: yes, since August 2023 the radius grows with level for the workbench and forge. Base is 20 m.

### Station upgrades

- A station is upgraded by building extension pieces near it. The workbench has four: Chopping Block, Tanning Rack, Adze, Tool Shelf. They take it to level 5 [W-Workbench].
- Extensions must be within two metres (wiki figure). Each needs its own non-overlapping connection path to the station. The build menu shows the path as a dotted line of light. Extensions can sit on the other side of a wall or floor [W-Workbench].
- Duplicates do not stack. One extension can serve more than one workbench [W-Workbench].
- A higher level unlocks more recipes and more item upgrade tiers [W-Workbench].
- Extensions are how progression is gated. The Adze needs bronze. The Tool Shelf needs iron and obsidian [W-Workbench].

### Roof and shelter

- Workbench, forge, stonecutter and artisan table need a roof and 70% cover for crafting and repairing [W-Cover].
- Cover is measured with 17 rays from the station. The roof check looks for a non-leaky piece directly above [W-Cover].
- The wiki lists quirks: the same building can pass or fail depending on its rotation, and very large rooms can fail [W-Cover].
- A bed needs a roof and 80% cover [W-Cover].
- A reviewer credits these rules with turning a base into a home: the system "tricks you into slowly building not just a base, but a home" [R-Shack].

### Other stations and what they unlock

| Station | Cost | Unlocks | Source |
|---|---|---|---|
| Forge | 4 stone, 4 coal, 10 wood, 6 copper | Metal items; most building parts that contain metal | [W-Forge] [W-Building] |
| Stonecutter | 10 wood, 2 iron, 4 stone | Stone, black marble and Grausten pieces; needed to repair them | [W-Stonecutter] |
| Artisan table | 2 dragon tear, 10 wood | Blast furnace, spinning wheel, windmill, stone oven, within 40 m | [W-Artisan] |
| Black forge | 10 black marble, 10 Yggdrasil wood, 5 black core | Mistlands and Ashlands gear | [W-BlackForge] |
| Galdr table | 10 black metal, 20 Yggdrasil wood, 5 black core, 5 refined eitr | Magic gear | [W-Galdr] |

Each station needs a material from the previous tier. Copper gates the forge. Iron gates the stonecutter. A boss drop gates the artisan table [W-Building] [W-Artisan]. Bog Witch (October 2024) added the Food Preparation Table and Mead Ketill as stations [S-BogWitch].

### Recipe discovery

- Recipes unlock when the player first picks up the ingredients. There is no tech tree screen.
- The portal recipe "is unlocked by collecting one each of Finewood, Surtling core, and Greydwarf eye for the first time" [W-Portal].
- The cart recipe "is unlocked upon discovery of Bronze nails" [W-Cart].
- Discovery still applies when build cost is switched off: "You still need to discover recipes as per usual" [W-WorldMod].
- Discovery is per character. Guides agree that one unit of each ingredient is enough (search summaries of Game8 and others; pages not read in full).

## 3. Structural integrity, materials, weather, comfort

### The stability model

- Each piece has a "support" number. Ground contact gives the material's maximum. Support drops with distance from grounded pieces. At or below the material's minimum, the piece breaks [W-Stability].
- The hammer shows support by colour. Blue is grounded. Green fades to red as support falls. A piece placed on a fully red piece breaks and drops its materials [W-Building]. Some guides list yellow and orange as steps between green and red.
- The wiki is blunt that this is not physics. It resembles "how pressure propagates in a plumbing system". A single beam can support any number of pieces [W-Stability].
- Trees and boulders count as ground [W-Building].
- Support is recalculated every 0.5 s, at most 50 pieces per tick, so collapse spreads with a delay [W-Stability].
- Large bases were costly to simulate. A November 2023 patch "massively" cut the CPU time [S-0.217.28]. An August 2024 patch fixed network object corruption that made bases "more prone to structural stability issues over time" [S-0.218.21].

### Material values (wiki, from decompiled code)

| Material | Max support | Min support | Vertical loss | Horizontal loss | Max pole height |
|---|---|---|---|---|---|
| Wood (also thatch, shingle, darkwood, ashwood) | 100 | 10 | 1/8 | 1/5 | 16 m |
| Core wood (log pieces) | 140 | 10 | 1/10 | 1/6 | 24 m |
| Stone | 1000 | 100 | 1/8 | 1/1 | 16 m |
| Iron (wood iron, cage, Dvergr metal, flametal) | 1500 | 20 | 1/13 | 1/13 | 50 m |
| Black marble | 1500 | 100 | 1/8 | 1/2 | not given |
| Grausten | 2000 | 100 | 1/10 | 1/3 | not given |

Sources: [W-Stability] for the values, [W-Building] for the heights.

Stone loses all support horizontally from a single parent, so stone cannot overhang without help [W-Stability]. Stone is tougher but gives no more height than wood [W-Building]. Wood pieces have 400 durability and are weak to chop damage [W-WoodStruct].

### Weather

- Pieces exposed to rain or still water lose 1/20 of their health per minute, but never fall below half health from weather [W-Environment].
- Stone, black marble and crystal do not decay when wet [W-Building].
- A roof within 100 m directly above protects a piece [W-Environment].
- Chests take no rain damage [W-Chest].
- In the Ashlands, cinder rain sets structures on fire [W-Environment]. A world modifier lets fire spread everywhere [W-WorldMod].
- The Shield Generator (5 iron, 5 copper, 1 shield core) makes a 30 m dome that stops rain, cinders and projectiles. It burns bones as fuel [W-Shield].

Rain damage is cosmetic pressure, not real attrition. It never destroys a piece on its own. It asks for a free repair pass or a roof.

### Comfort

- Furniture near the player raises a comfort level. Only the best item in each category counts [W-Comfort].
- Rested lasts 7 minutes plus 1 minute per comfort level [W-Rested].
- Rested gives +50% health regen, +100% stamina regen and +50% skill XP [W-Rested].
- Normal maximum comfort is 22. The wiki flags its Comfort page as not fully updated for 1.0 [W-Comfort].
- Comfort was added in 2020 as a way to reward "building cozy homes" [S-Beta2020].

## 4. Storage

### Containers

| Container | Slots | Cost | Durability | Notes | Source |
|---|---|---|---|---|---|
| Chest | 10 (5x2) | 10 wood | 100 | First container. | [W-Chest] |
| Barrel | 12 (6x2) | 10 wood, 1 barrel hoops | 200 | Hoops are bought from the trader. Added October 2024. | [W-Barrel] [S-BogWitch] |
| Reinforced chest | 24 (6x4) | 10 finewood, 2 iron | 1,000 | Was smaller before March 2021. | [W-Reinforced] [S-0.148.6] |
| Black metal chest | 32 (8x4) | 10 wood, 2 tar, 6 black metal | 1,000 | Largest listed. | [W-BlackMetal] |
| Personal chest | 6 (3x2) | 10 finewood, 8 iron | 10,000 | Only the owner can open or dismantle it. | [W-Personal] |
| Grausten chest | not verified | not verified | not verified | Added in 1.0. No wiki page yet. | [S-1.0] [S-1.0.30] |
| Cart | 18 (6x3) | 20 wood, 10 bronze nails | 500 | Mobile. Pulled by a player. | [W-Cart] |
| Raft | 0 | 20 wood, 6 leather scraps, 6 resin | 300 | No hold. | [W-Raft] |
| Karve | 4 (2x2) | 30 finewood, 10 deer hide, 20 resin, 80 bronze nails | 500 | | [W-Karve] |
| Longship | 18 (6x3) | 100 iron nails, 10 deer hide, 40 finewood, 40 ancient bark | 1,000 | | [W-Longship] |
| Drakkar | 32 (8x4) | 100 iron nails, 30 ceramic plate, 50 finewood, 25 Yggdrasil wood | 3,000 | Ashlands ship. | [W-Drakkar] |

All chests are placed with the hammer and need a workbench in range [W-Chest]. Small decorative containers (1 to 3 slots) and item stands also exist [W-Storage].

For scale, the player carries 32 slots (8x4) and 300 weight [W-Inventory]. Version 1.0 added two bought upgrades, each adding one row of slots: Wider Pockets (1,000 coins, after the fourth boss) and Deeper Pockets (2,000 coins, after the sixth) [W-Haldor] [S-1.0].

Two limits apply at once: slots and weight. Containers have slots only. The wiki notes carts have no weight limit, but a heavy cart cannot be pulled [W-Cart]. It also notes cargo weight does not seem to affect ship handling [W-Karve] [W-Longship].

Decorative "stacks" (wood stack, iron stack and so on) store bulk materials as a build piece. Dismantling a log pile returns 50 items [W-WorldMod]. Version 1.0 added metal stacks [S-1.0].

### Transfer UI

| Action | Input | Source |
|---|---|---|
| Move item or full stack between inventory and open chest | Ctrl + left-click | [W-Inventory] |
| Split a stack | Shift + left-click | [W-Inventory] |
| Drag an item | Left-click, then click a slot. Clicking outside the grid throws it. | [W-Inventory] |
| Take All | Button on the container panel | [S-0.207.20] |
| Quick stack ("place stacks") | Button on the container panel. Moves every item type the container already holds. Also triggered by holding the use key on the container. | [S-0.217.14] |

Quick stack arrived in August 2023, two and a half years after launch. Iron Gate previewed it in March 2023 as a way "to move items to and from chests in stacks" [S-Blog2023-03]. There is no sort button in vanilla. The top inventory mod adds store, sort, trash and restock (section 8).

The 2021 multiplayer patches show containers are a networking hot spot. One fixed having "to click a container multiple times to open it in multiplayer" [S-0.155.7]. One fixed ship containers that did not close properly [S-0.154.1]. One fixed items that auto-stacked and vanished in multiplayer [S-0.205.5]. A top-30 mod, MultiUserChest, exists to let several players use one chest at once [M-Lowms].

### When a container is destroyed

- Chest: player reports say contents drop on the ground where the chest stood. One 2021 report says contents vanished, which other players called a bug [C-ChestDrop]. No official or wiki statement found.
- Cart: contents "pop out into crate entities" that the player can open. The crates have 50 durability [W-Cart].
- Ship: it leaves "a floating crate" with the stored cargo. The ship's own materials drop too, and the heavy ones sink in deep water [W-Boats] [W-Karve].
- Player: death leaves a tombstone with all items. It is "accessible by anyone who finds it" and never expires [W-Death].

### The no-teleport rule

- Portals are cheap (20 finewood, 10 greydwarf eyes, 2 surtling cores) and link in pairs by a text tag [W-Portal].
- A player carrying any ore or metal bar cannot use a portal. The list is all ores, scrap and smelted metals, plus a few special items such as dragon eggs [W-Portal].
- Items made from metal can be teleported. Only the raw and smelted forms are blocked [W-Portal].
- The result, in the wiki's words: ores often require "Longships or hauling the ore over long distances across the land" [W-Portal].
- Everything else teleports. The wiki notes that portals work while encumbered, "largely rendering the cart obsolete" for wood, stone and crops [W-Portal].
- Players respond by building forward bases near the ore. A speedrun winner told Iron Gate: "I figured out I could set up temporary bases in the current biome, so as to save time from massive ore transfer" [S-Tyr].
- Early players found a bypass by putting ore in a chest. Patch 0.143.5 lists "Teleport ore chest hack fix" and "Carts detach when teleporting" [S-0.143.5].
- The rule is contested. In March 2021 Iron Gate's Richard Svensson said there were "no plans" to allow ore in portals, and that the rule had "changed many times during development" [N-Gamewatcher]. I found no stated design rationale from Iron Gate.
- Iron Gate later softened it twice. August 2023 added a "Portal items" world modifier that lets everything through [S-0.217.14] [W-WorldMod]. May 2024 added the Stone Portal, a late-game portal that carries metals. The wiki concludes that "sailing out of Ashlands is never necessary" [W-PortalStone] [S-Ashlands].

### How it shapes logistics

- The ship hold is tiny next to the need. A longship holds 18 stacks [W-Longship]. Players also load their own 32 slots.
- The cart is the land leg. It has 18 slots and no weight cap, but weight and slope make it hard to pull. Enemies attack it [W-Cart].
- A cart cannot be built on a ship, but one dropped onto a deck adds storage to the ship [W-Cart].
- Carts and ships cannot be dismantled with the hammer. They can only be destroyed [W-Cart] [W-Karve].

## 5. Protection and multiplayer

### Network model

The wiki's dedicated server page says the server "does not simulate any of the game logic—it is not server-side authoritative. The authority role is claimed by the clients" for the areas they are in [W-Dedicated]. Protection rules therefore run on the clients. This is a co-op design. It is the root of most limits below.

### Wards

| Property | Value | Source |
|---|---|---|
| Cost | 5 finewood, 5 greydwarf eye, 1 surtling core | [W-Ward] |
| Radius | 32 m | [W-Ward] |
| Durability | 1,000 | [W-Ward] |
| Blocks for unlisted players | Building, opening doors, opening chests | [W-Ward] |
| Permission flow | While the ward is off, another player interacts with it to add themselves. The owner turns it back on. | [W-Ward] |
| Overlap | A player cannot place a ward that overlaps a ward they are not on. Added March 2021. | [W-Ward] [S-0.148.6] |
| Alarm | The dome pulses blue when a creature hits the owner's buildings. | [W-Ward] |

What wards do not do:

- They do not stop damage. "Buildings and chests can still be broken. Wards just prevent opening the chests" [W-Ward].
- The ward itself can be destroyed by other players [W-Ward].
- They do not lock carts in their radius [W-Ward]. A 2021 guide adds that ship storage and item stands are not protected either [N-ScreenRant].
- So a locked chest can be smashed and its contents picked up off the ground (see section 4).
- Whether an unlisted player can hammer-dismantle pieces inside a ward: not verified. Mods such as Protective Wards advertise blocking it (search summary only).
- Conflict: the 2021 ScreenRant guide says wards reduce creature damage to structures [N-ScreenRant]. The wiki does not say this [W-Ward]. I would not rely on it.

The personal chest is the other protection. Only the owner can open or dismantle it. It has 10,000 durability, so breaking one takes "several minutes" even with a good weapon [W-Personal]. It holds only 6 slots.

PvP is a per-player toggle in the inventory screen [W-Inventory].

### Griefing in practice

- A March 2021 Steam thread from a streamer whose open server was wrecked shows the community view. "The ward still don't protect your buildings against damage." "The game is meant for high-trust groups." "The only way to really stop griefers is to not let them in." The streamer ended by restoring a backup and banning the group [C-WardThread].
- One poster made the counterpoint: if wards blocked all damage, a ward would be "the ultimate trolling device" [C-WardThread]. An invulnerable claim can itself be used to grief.
- The practical tools are outside the build system: server password, permitted list, ban list [W-Dedicated], and world backups [C-WardThread].
- Ballistas show the same co-op assumption. By default they shoot players and tamed animals as well as enemies [W-Ballista].

### Raids and monster damage

- Every 46 minutes there is a 20% chance of an event. It needs a player within 40 m of at least three base structures. So raids hit bases, not wanderers [W-Events].
- Which raids can occur depends on bosses killed in that world. A world modifier makes it per-player instead, for groups with mixed progress [W-Events] [W-WorldMod].
- The timer pauses if no player is in the event area [W-Events]. An empty base is not raided.
- Workbenches, fires and similar "player base" pieces stop spawns within 20 m. Raid creatures therefore spawn outside and walk in [W-PlayerBase].
- Hostile creatures attack most base pieces on sight, and are drawn to crafting stations and light sources [W-PlayerBase] [W-Building].
- Creatures cannot dig. Raised earth walls and trenches are "effectively impenetrable" [W-Building]. This is the dominant defence.
- A Steam thread titled "troll spawn inside my base and totaly destroy 13 hours of my hard work" shows the pain when the system surprises a player [C-ChestDrop].

## 6. Terrain tools

| Tool | Cost | Made at | What it does | Source |
|---|---|---|---|---|
| Hoe | 5 wood, 2 stone | Workbench | Levels ground to the player's standing height (Shift: to the pointed height). Raises ground for 2 stone per use, with a workbench in range. Lays paths and paved road. | [W-Hoe] |
| Pickaxe (antler first) | not listed here | Workbench | Its attack destroys ground. Used to dig down and to mine. | [W-Pickaxe] |
| Cultivator | 5 core wood, 5 bronze | Forge | Tills soil for crops, plants trees, regrows grass. | [W-Cultivator] |

- Raising and lowering is capped. The wiki gives "around 15-20 units" from the original height [W-Hoe].
- Raised earth counts as ground for stability. Players raise earth pillars inside tall stone builds to reset support to blue [W-Hoe].
- Terrain edits cost performance. The wiki warns they can cause stutter, and flattening back does not remove the cost [W-Building].
- Patch 1.0.14 fixed a multiplayer bug where terrain edits caused performance and portal issues [S-1.0.14]. Version 1.0 added two placeable boulders to the hoe [S-1.0].

## 7. Timeline of official changes

| Date | Version | Change | Source |
|---|---|---|---|
| 2020-08 | Beta | Hammer menu redesigned to right-click; comfort added | [S-Beta2020] |
| 2021-02-10 | 0.143.5 | Ore-in-chest teleport hack fixed | [S-0.143.5] |
| 2021-03-23 | 0.148.6 | Reinforced chest raised to 6x4; ward overlap rule; hammer use delay | [S-0.148.6] |
| 2022-03-01 | 0.207.20 | Signs need no workbench; Take All fix | [S-0.207.20] |
| 2023-08-22 | 0.217.14 | Quick stack; manual snap points; copy piece; world modifiers; build range grows with station level | [S-0.217.14] |
| 2023-10-05 | 0.217.22 | Build range off-by-one (+4 m) fixed | [S-0.217.22] |
| 2023-11-07 | 0.217.28 | Structural integrity calculation optimised | [S-0.217.28] |
| 2024-05-14 | 0.218.15 | Ashlands: stone portal (carries metal), Drakkar, shield generator | [S-Ashlands] |
| 2024-10-29 | 0.219.13 | Barrel; new stations | [S-BogWitch] |
| 2026-09-09 | 1.0 | Hammer menu overhaul; 80+ new pieces; drawbridges; Grausten chest; bought inventory rows | [S-1.0] |

## 8. What players praise and complain about

### Praise

- The Shacknews 1.0 review (9/10, September 2026) says the crafting and building design "tricks you into slowly building not just a base, but a home". It praises that decoration has a payoff through comfort, and that travel "feel[s] rewarding" [R-Shack].
- Snapping and the small piece set are praised as quick to learn. One review says it took "all of 15 minutes to get used to" (MMOGames, via search summary; page not read).
- Iron Gate features a community build in most dev blogs, for example a portal hub and a bridge portal [S-Blog2025-02] [S-Blog2026-01]. Building is the game's long tail.
- Free repair and refunding dismantle make rework cheap. Players move whole stations by dismantling and rebuilding [C-Dismantle].

### Complaints

| Complaint | Evidence | What Iron Gate did |
|---|---|---|
| Inventory is too small; worn armour takes slots | Kotaku, February 2021: "Modders fix Valheim's terrible inventory" [N-Kotaku]. Steam threads repeat it (search summaries). | Bought extra rows in 1.0, five years on [S-1.0] [W-Haldor]. |
| No building or crafting from chests | AzuCraftyBoxes, which lets players "use resources from nearby containers when crafting and building", shows 1.6M downloads on Thunderstore. It ranks second of all Valheim mods in a September 2026 list [M-Azu] [M-Lowms]. | Nothing in vanilla as of 1.0.32, as far as the patch notes show. |
| Sorting loot into chests is tedious | "Quick Stack Store Sort Trash Restock" ranks eighth [M-Lowms]. | Quick stack in August 2023 [S-0.217.14]. No sort. |
| Cannot delete items | Kotaku cites a discard mod [N-Kotaku]. | The Obliterator structure turns items into coal [W-Obliterator]. |
| Ore cannot be teleported | Long-running argument [N-Gamewatcher]. | World modifier in 2023; stone portal in 2024 [S-0.217.14] [S-Ashlands]. |
| Wards do not stop griefing | Steam thread, 2021 [C-WardThread]. | Overlap rule only [S-0.148.6]. |
| Cannot move a placed piece | PC Gamer notes this; mods add an edit mode (search summary only). | Copy-piece shortcut in 2023 [S-0.217.14]. |
| Stability is "pretty intuitive, but not that intuitive" | PC Gamer on a 140-hour build (search summary only). | Colour display existed from launch. |

### Popular mods (ranked by downloads, September 2026)

From a hosting company's top-30 table [M-Lowms]:

1. PlantEverything
2. AzuCraftyBoxes (craft and build from containers)
3. AzuExtendedPlayerInventory (more slots, equipment slots)
4. EquipmentAndQuickSlots (worn gear leaves the main grid)
8. Quick Stack Store Sort Trash Restock
9. ExtraSlots
14. MultiUserChest
19. PlanBuild (blueprints: plan a structure, then fill it in)

Five of the top ten are inventory or container fixes. That is the clearest signal in this research. The list is a third-party ranking without download numbers, and a search summary of the same article gave a different mod as the top one with a 1.0 build. Treat the order as approximate.

Iron Gate has no official mod support but welcomes mods, and asks that they be free [S-Mods].

## 9. What transfers to our game

This section is opinion. It applies the findings to a top-down 2D naval MMO with volume-based items, a 10-volume foot carry, ship holds in the thousands, mouse aim, strangers in one world, and later ship bombardment.

### The short version

Copy Valheim's feel: ghost, snap, instant placement, free repair, refunding dismantle. Do not copy its trust model, its pay-from-pockets rule, or its 3D stability system. Treat the ship as the workbench.

### A. Build flow: copy almost all of it

1. Ghost at the mouse cursor. Green when valid, red when not, with a one-line reason ("too far from your ship", "blocked", "not your claim"). Valheim shows validity but players still hit unexplained refusals. Always give the reason.
2. Instant placement. No construction timer for small pieces. Valheim's instant placement is a large part of why building feels good. A timer or a deliver-materials site can come later for large structures such as docks or forts, where it gives attackers a window.
3. Rotation on the mouse wheel or R. In top-down 2D use 90 degree steps first, 45 later if art allows.
4. Snap to a grid by default, with a hold-key for free placement. A 2D grid is far cheaper than Valheim's hand-authored snap points, which Iron Gate was still fixing in November 2026 [S-1.0.30].
5. Clamp the ghost to a reach distance from the player. Mouse aim makes this natural.
6. Use a build mode key, not a hammer item. The hammer costs a hotbar slot and adds nothing for us. Keep right-click for the piece menu if it is free.
7. Free repair. Refunding dismantle, owner only, and only when the container is empty. Cheap rework is what lets players experiment.
8. Add "pick piece under cursor" early. Valheim added it in 2023 and it is a cheap win [S-0.217.14].

### B. Cost: do not pay from the player's pockets

This is the main place to depart from Valheim.

- In Valheim the cost comes from a 32-slot, 300-weight inventory. In our game the player carries 10 volume and one crate of timber is 50. Pay-from-inventory cannot work.
- Valheim's most wanted missing feature is building from nearby containers (section 8). We need it on day one, not as a mod.
- Recommendation: a piece is paid from any inventory the player may access within a build radius. In step one that means the player's own moored ship. Later it includes containers and depots.
- This makes the ship the workbench. Valheim's rule "you can build within 20 m of a workbench" becomes "you can build within N metres of your ship or depot". It gives the same forward-base loop that players describe [S-Tyr], and it fits "materials reach land by ship".
- Show the build radius as a circle when in build mode, as Valheim does when placing a workbench [W-Workbench].
- Make the radius cylindrical in spirit: one clear distance on the 2D map. Valheim had to change from spherical and fix an off-by-one in the preview [S-0.217.14] [S-0.217.22]. Use one function for both the check and the preview.
- Place the piece directly from materials, as Valheim does. Do not craft a container item first. A crafted container would have volume and could not be carried ashore on foot.

### C. The first step: a storage container

Scope: one container type, placed from the ship's hold, with a transfer panel.

Rules to adopt:

- Capacity in volume, not slots. Valheim's slots-plus-weight double limit is a constant source of friction. We already have volume. Use only volume.
- One clear capacity number, shown as a bar on both sides of the panel.
- Owner-only by default. Valheim's chests are open to all unless a ward says otherwise [W-Ward]. With strangers, invert that. Start with owner-only and add an access list (owner, crew, public) later.
- Store the owner on the container from the first commit. Valheim's personal chest is the only owner-aware container, and it is tiny [W-Personal].
- All checks on the server. Valheim's server "does not simulate any of the game logic" [W-Dedicated]. In an MMO the server must validate range, ownership, capacity and cost on every place, open and transfer.
- Handle two players opening one container. Valheim shipped multiplayer container bugs for months [S-0.155.7] [S-0.205.5]. Decide now: either lock while open, or make every transfer an atomic server operation and push updates to all viewers. Prefer the second.

Transfer panel, minimum:

| Control | Why |
|---|---|
| Two panes: source and container, each with a volume bar | Volume is the limit, so show it. |
| Click moves a stack; modifier-click splits | Matches Valheim's Ctrl-click and Shift-click [W-Inventory]. |
| Take all | Present in Valheim from early on [S-0.207.20]. |
| Stack all (deposit everything the container already holds) | Valheim added it after 2.5 years; it should have been there at launch [S-0.217.14]. |
| Partial moves when the target is nearly full | With volume, "move what fits" must be the default. |

The key design choice: let the panel connect ship hold and container directly when both are in range. If every transfer must pass through a 10-volume player, moving one hold means hundreds of walks. Valheim has the same shape of problem at a smaller scale, and players mod it away. Make short hauls near the dock free. Make distance inland the real cost, with a cart-like carrier later. Valheim's cart is a good model: big capacity, slow, exposed, cannot be teleported [W-Cart].

Leave out of step one: container tiers, damage, decay, sorting, access lists. But keep fields for owner, hit points and capacity in the data model.

### D. Destruction and loot: decide the rule before bombardment exists

- Valheim spills chest contents on the ground, turns cart cargo into crates and ship cargo into a floating crate [C-ChestDrop] [W-Cart] [W-Boats].
- In Valheim this makes locks meaningless. A ward stops opening a chest but not smashing it [W-Ward].
- For us, destruction with loot is the point of bombardment. So make it a rule, not a loophole. A destroyed container should leave a wreck crate holding part of the contents. Destroy the rest. A fixed fraction keeps raids worth doing without making storage pointless.
- Then a lock and a wall mean the same thing: both are measured in hit points and time. Do not have a lock that says "safe" next to a wall that says "breakable".
- Give materials real defensive meaning. Valheim's tiers (wood 400 durability, reinforced chest 1,000, personal chest 10,000) show that durability alone can be the protection [W-WoodStruct] [W-Reinforced] [W-Personal].
- Raids in Valheim only start when a player is near the base, and pause when nobody is there [W-Events]. That is a deliberate "no offline losses" rule for PvE. With strangers we need our own answer: safe ports, vulnerability windows, or reinforcement timers. Pick one before structures can be damaged.

### E. Strangers: what Valheim teaches by failing

Valheim is a co-op game and its community says so: "meant for high-trust groups" [C-WardThread]. Its gaps are a checklist for us.

| Valheim gap | Our rule |
|---|---|
| Ward blocks opening but not breaking [W-Ward] | One protection model. Damage rules and access rules agree. |
| Ward does not cover carts or ship storage [W-Ward] [N-ScreenRant] | Every inventory has an owner and an access rule, including holds and carriers. |
| Ward itself can be destroyed by anyone [W-Ward] | A claim cannot be removed by a stranger outside the defined siege rules. |
| Self-service ward list while the ward is off [W-Ward] | Owner grants access by name or group. Never self-service. |
| An invulnerable ward would be a trolling device [C-WardThread] | Claims cost upkeep and cannot block docks, channels or other claims. |
| Wards cannot overlap an enemy ward [S-0.148.6] | Keep this. Claims never overlap. |
| Structures last forever | Unclaimed or unpaid structures decay. Valheim has no decay beyond rain; a shared world will fill with junk without it. |
| Client-side authority [W-Dedicated] | Server authority for everything in sections B to D. |
| Tombstone open to anyone, never expires [W-Death] | Decide loot rights on death explicitly. |

Also limit placement near shared things. A stranger must not be able to wall in a dock or another player's ship. Valheim has no such rule because it assumes friends.

### F. Keep the no-teleport idea, and keep it simple

- Valheim's restriction covers only metals. Everything else goes through portals, which the wiki says makes the cart "obsolete" for most goods [W-Portal]. The item list invited exploits and needed a hotfix [S-0.143.5]. Iron Gate then added two ways around its own rule [S-0.217.14] [S-Ashlands].
- Our version is cleaner. Goods have volume and nothing teleports. No item list, no exceptions. Do not add a late-game bypass. If hauling becomes a chore, improve hauling (bigger holds, carts, cranes), not teleporting.
- The good part of Valheim's rule is the behaviour it creates: forward bases, loaded voyages home, risk on the water [S-Tyr] [R-Shack]. That is already our core loop.
- Let cargo matter to the ship. In Valheim cargo weight does not affect handling [W-Longship]. For a naval game that is a missed chance.

### G. Stations and discovery: borrow lightly

- Radius-gated stations transfer well. Shipyard, sawmill and forge can each enable a piece set within a radius, as the stonecutter and forge do [W-Stonecutter] [W-Forge].
- Extensions-as-upgrades are a good pattern for visible progression: build a thing next to the station to raise its level [W-Workbench]. In 2D, "adjacent tile" is clearer than Valheim's two-metre path rule.
- Skip the roof and cover rule. It needs 3D ray checks and has known quirks [W-Cover]. If we want stations to need a building, test "inside a closed room" on the grid.
- Recipe discovery by pickup is elegant for a solo adventure. It needs no UI and paces itself [W-Portal]. In an MMO with trade it breaks down, because one traded unit unlocks everything. Use it only for the first tutorial tier, if at all. For step one, the container recipe is simply known.

### H. Things to leave behind

- Structural integrity. It is a 3D system about height and overhang. Top-down 2D has neither. It also cost Iron Gate years of performance and sync work [S-0.217.28] [S-0.218.21]. If we want "walls need support", use a simple adjacency rule.
- Rain decay. It only creates a repair chore [W-Environment].
- Comfort, for now. Its goal is right: make decoration pay [W-Comfort]. Revisit when there are interiors. A "well-supplied port" buff could play the same role.
- Slots and weight together.
- Worn equipment in the cargo grid [N-Kotaku].
- Ballista-style defences that shoot friends by default [W-Ballista].
- Free terrain editing. Valheim's digging and raising produce impenetrable walls [W-Building], performance cost [W-Building], and sync bugs [S-1.0.14]. In a shared world it is also a griefing tool. If we need terrain work, make it a placed piece (jetty, earthwork) with an owner and hit points.

### I. Suggested order after the container

1. Container: place from hold, owner-only, transfer panel with take all and stack all.
2. Dismantle with refund. Pick-piece shortcut.
3. Build radius from a second source: a depot that extends the ship's radius inland.
4. Access lists (crew, public).
5. Hit points, repair, wreck crates. Only then bombardment.
6. Claims with upkeep and decay.
7. A land carrier (cart) for inland hauling.

## 10. Not verified, and known conflicts

- Grausten chest: slots, cost and durability. Only its existence and a recipe tweak are in official notes [S-1.0] [S-1.0.30].
- Exact build radius growth (+4 m per workbench level to 36 m; +3 m per forge level to 38 m). Wiki only. Official notes say "slightly" [S-0.217.14].
- Dismantle refund rules. Community sources only, and they conflict on whether only the builder gets materials [C-Dismantle] [C-GosuNoob].
- Chest contents on destruction. Player reports from 2021 only [C-ChestDrop].
- Whether unlisted players can hammer-dismantle pieces inside a ward.
- Whether wards reduce creature damage. One 2021 guide says yes; the wiki does not [N-ScreenRant] [W-Ward].
- Current hammer menu tabs after the 1.0 overhaul.
- The hoe's "15-20 units" terrain limit. Wiki only, loosely worded [W-Hoe].
- Mod ranking order and download totals. Third-party table and one mod page [M-Lowms] [M-Azu]. AzuCraftyBoxes was marked deprecated on Thunderstore when read.
- Several pages could not be read directly: the Fandom wiki through the normal fetcher (read instead through its public API as wikitext), PC Gamer articles, GamesRadar, Dot Esports, Twinfinite, and the Valheim bug tracker's ward feedback page. Claims marked "search summary only" come from search result summaries of such pages.
- I found no developer interview or postmortem that explains the reasoning behind the stability system or the ore rule.
- The wiki states that some of its pages are not yet updated for 1.0. Numbers for comfort in particular may be stale [W-Comfort].

## Sources

Official Iron Gate posts (Steam announcements, read via the Steam news feed on 2026-12-02; the text was read from the feed, and the page URLs below were built from the post ids, with two spot-checked as loading):

- [S-1.0] Valheim 1.0 Has Arrived!, 2026-09-09. https://store.steampowered.com/news/app/892970/view/1843481262688942
- [S-1.0.14] Patch 1.0.14, 2026-09-17. https://store.steampowered.com/news/app/892970/view/1844115010491701
- [S-1.0.30] Patch 1.0.30, 2026-11-25. https://store.steampowered.com/news/app/892970/view/1850460852980500
- [S-Beta2020] Beta info and development news, 2020-08-04. https://store.steampowered.com/news/app/892970/view/3664193578977913083
- [S-0.143.5] Patch 0.143.5, 2021-02-10. https://store.steampowered.com/news/app/892970/view/4053772703628492981
- [S-0.148.6] Patch 0.148.6, 2021-03-23. https://store.steampowered.com/news/app/892970/view/4048146376727713593
- [S-0.148.7] Patch 0.148.7, 2021-03-29. https://store.steampowered.com/news/app/892970/view/4026754911359379850
- [S-0.154.1] Patch 0.154.1, 2021-06-09. https://store.steampowered.com/news/app/892970/view/4093189984233993883
- [S-0.155.7] Patch 0.155.7, 2021-06-23. https://store.steampowered.com/news/app/892970/view/4032392655060589058
- [S-0.205.5] Patch 0.205.5, 2021-11-25. https://store.steampowered.com/news/app/892970/view/4224935490635206891
- [S-0.207.20] Patch 0.207.20, 2022-03-01. https://store.steampowered.com/news/app/892970/view/4246335832525730188
- [S-Blog2023-03] Development Blog: Smoking Hot, 2023-03-22. https://store.steampowered.com/news/app/892970/view/5125698536875773039
- [S-Mods] Regarding Mods, 2023-05-29. https://store.steampowered.com/news/app/892970/view/5151600576602569572
- [S-0.217.14] Patch 0.217.14 – Hildir's Request, 2023-08-22. https://store.steampowered.com/news/app/892970/view/5127964289190953602
- [S-0.217.22] Patch 0.217.22, 2023-10-05. https://store.steampowered.com/news/app/892970/view/5220292521179853275
- [S-Tyr] The Trial of Tyr – Announcing the Winners, 2023-10-10. https://store.steampowered.com/news/app/892970/view/5220292521198647538
- [S-0.217.28] Patch 0.217.28, 2023-11-07. https://store.steampowered.com/news/app/892970/view/5288974951224788663
- [S-Ashlands] Patch 0.218.15 – Ashlands, 2024-05-14. https://store.steampowered.com/news/app/892970/view/5768625435413505333
- [S-0.218.21] Patch 0.218.21, 2024-08-27. https://store.steampowered.com/news/app/892970/view/5875595438705394909
- [S-BogWitch] Patch 0.219.13 – The Bog Witch, 2024-10-29. https://store.steampowered.com/news/app/892970/view/6212245217911979862
- [S-0.220.3] Patch 0.220.3, 2025-03-04. https://store.steampowered.com/news/app/892970/view/1792751526166512
- [S-Blog2025-02] Development Blog: Wildlife Wonders, 2025-02-27. https://store.steampowered.com/news/app/892970/view/1792751526009706
- [S-Blog2026-01] Word From the Devs: It's Freezing!, 2026-01-28. https://store.steampowered.com/news/app/892970/view/1823191198599674

Valheim Fandom wiki (community; read as wikitext via the wiki API on 2026-12-02):

- [W-Building] https://valheim.fandom.com/wiki/Building
- [W-Stability] https://valheim.fandom.com/wiki/Building_stability
- [W-Hammer] https://valheim.fandom.com/wiki/Hammer
- [W-Workbench] https://valheim.fandom.com/wiki/Workbench
- [W-Forge] https://valheim.fandom.com/wiki/Forge
- [W-Stonecutter] https://valheim.fandom.com/wiki/Stonecutter
- [W-Artisan] https://valheim.fandom.com/wiki/Artisan_table
- [W-BlackForge] https://valheim.fandom.com/wiki/Black_forge
- [W-Galdr] https://valheim.fandom.com/wiki/Galdr_table
- [W-Cover] https://valheim.fandom.com/wiki/Cover
- [W-PlayerBase] https://valheim.fandom.com/wiki/Player_base
- [W-Environment] https://valheim.fandom.com/wiki/Environment
- [W-WoodStruct] https://valheim.fandom.com/wiki/Wood_structures
- [W-Comfort] https://valheim.fandom.com/wiki/Comfort
- [W-Rested] https://valheim.fandom.com/wiki/Rested
- [W-Storage] https://valheim.fandom.com/wiki/Storage
- [W-Chest] https://valheim.fandom.com/wiki/Chest
- [W-Barrel] https://valheim.fandom.com/wiki/Barrel
- [W-Reinforced] https://valheim.fandom.com/wiki/Reinforced_Chest
- [W-BlackMetal] https://valheim.fandom.com/wiki/Black_Metal_Chest
- [W-Personal] https://valheim.fandom.com/wiki/Personal_chest
- [W-Cart] https://valheim.fandom.com/wiki/Cart
- [W-Boats] https://valheim.fandom.com/wiki/Boats
- [W-Raft] https://valheim.fandom.com/wiki/Raft
- [W-Karve] https://valheim.fandom.com/wiki/Karve
- [W-Longship] https://valheim.fandom.com/wiki/Longship
- [W-Drakkar] https://valheim.fandom.com/wiki/Drakkar
- [W-Inventory] https://valheim.fandom.com/wiki/Inventory
- [W-Haldor] https://valheim.fandom.com/wiki/Haldor
- [W-Portal] https://valheim.fandom.com/wiki/Portal
- [W-PortalStone] https://valheim.fandom.com/wiki/Portal_stone
- [W-Ward] https://valheim.fandom.com/wiki/Ward
- [W-Events] https://valheim.fandom.com/wiki/Events
- [W-Death] https://valheim.fandom.com/wiki/Death
- [W-WorldMod] https://valheim.fandom.com/wiki/World_Modifiers
- [W-Dedicated] https://valheim.fandom.com/wiki/Dedicated_servers
- [W-Shield] https://valheim.fandom.com/wiki/Shield_generator
- [W-Ballista] https://valheim.fandom.com/wiki/Ballista
- [W-Obliterator] https://valheim.fandom.com/wiki/Obliterator
- [W-Hoe] https://valheim.fandom.com/wiki/Hoe
- [W-Pickaxe] https://valheim.fandom.com/wiki/Antler_pickaxe
- [W-Cultivator] https://valheim.fandom.com/wiki/Cultivator

Press, reviews and guides:

- [R-Shack] Shacknews, "Valheim review: Worth the wait", 2026-09-29, 9/10. https://www.shacknews.com/article/150866/valheim-10-review-worth-the-wait
- [N-Kotaku] Kotaku, "Modders fix Valheim's terrible inventory", 2021-02-24. https://kotaku.com/modders-fix-valheims-terrible-inventory-odin-be-praise-1846347989
- [N-Gamewatcher] GameWatcher, on Iron Gate's "no plans" for ore teleportation, 2021-03-15. https://www.gamewatcher.com/valheim-developer-no-plans-ore-teleportation
- [N-ScreenRant] ScreenRant, wards guide, 2021-03-16. https://screenrant.com/valheim-wards-guide-craft-uses/
- [C-GosuNoob] GosuNoob, "How to Destroy Buildings & Items", 2021-02-19. https://www.gosunoob.com/valheim/destroy-buildings-items/

Community threads:

- [C-WardThread] Steam discussion on griefing and wards, 2021-03-15 to 18 (page 2 read). https://steamcommunity.com/app/892970/discussions/0/4627984302707862544/?ctp=2
- [C-ChestDrop] Steam discussion, "troll spawn inside my base...", 2021-03-08 (page 3 read). https://steamcommunity.com/app/892970/discussions/0/3102389184732345399/?ctp=3
- [C-Dismantle] Steam discussion, "Dismantle base?", 2022-04-05. https://steamcommunity.com/app/892970/discussions/0/3272436223667464231

Mods:

- [M-Azu] AzuCraftyBoxes on Thunderstore (1.6M downloads; marked deprecated when read). https://thunderstore.io/c/valheim/p/Azumatt/AzuCraftyBoxes/
- [M-Lowms] low.ms, "Valheim 1.0 mods which work now", top-30 table, 2026-09-13. https://low.ms/blog/valheim-1-0-mods-which-work-now

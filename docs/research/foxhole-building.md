# Foxhole: building mechanics and resource chains

Research date: 2026-12-02. Most wiki pages cited were marked accurate for Foxhole Update 1.67.

## How to read this report

- Every concrete claim has a source tag like `[W-Construction]`. The tags resolve in the Sources list at the end.
- "Wiki" means foxhole.wiki.gg, a community wiki. It is the most detailed source, but it is not official.
- "Derived" marks a figure I calculated from sourced numbers. "Not verified" marks a claim I could not confirm on a page I read.
- Section 9 lists conflicts between sources and things I could not verify.
- Section 10 is opinion: what I think transfers to our game.

## 1. Summary

- Foxhole building is a three-step loop: place a blueprint, bring materials in your inventory, hold the tool on the build site until it completes. [W-Construction]
- Cost and labour are linked. A 100-material item takes 100 hammer hits at 1.1 s per swing, about 1:50 solo. [W-Hammer] [W-Hauler] [W-Container]
- Player structures decay unless a nearby base or Maintenance Tunnel holds Maintenance Supplies. Each structure costs 1 supply per hour. [W-Decay]
- Almost all bulk goods move as crates. Crates cannot be opened in the field. They must be submitted to a stockpile. [W-Crate]
- The main storage hubs (Storage Depot, Seaport, Refinery, Factory) are fixed world structures. Players cannot build them. [W-Depot] [W-Seaport] [W-Refinery] [W-Factory]
- Private storage is a "Reserve Stockpile" inside a depot or seaport. It has a random access code and expires after 50 hours without activity. [W-Reserve]
- The loudest complaints are about upkeep chores, click-and-wait transfers, and solo players being locked out of the facility layer. [Kotaku-Strike] [Steam-Facilities] [Steam-Logi]

## 2. Building

### 2.1 Blueprint placement

- The player picks a structure from the build menu, rotates it with right-click, and places it with left-click while holding a building tool. [W-Construction]
- The blueprint turns red when the position is invalid. [W-Construction]
- Some blueprints snap to matching nearby structures. Holding Shift disables snapping. [W-Construction]
- Variable-length structures (trenches, walls, pipes) take a start point and an end point. [W-Construction]
- Placing a blueprint has a 3 second cooldown "to avoid spam". [W-Construction] The Update 52 notes say the cooldown dropped "from 10 to 5". [Dev-U52] The sources differ. The wiki figure is newer.
- An untouched build site disappears after 10 seconds. Once the first material is submitted, it stays until finished or destroyed. [W-Construction]
- Build sites are easy to destroy, and the materials invested are lost. [W-Construction]

### 2.2 Tools

| Tool | Used for | Source |
|---|---|---|
| Hammer | Default construction tool. The only repair tool. Every soldier spawns with one. | [W-Construction] [W-Hammer] |
| Shovel | Digging trenches, Tier 1 bunkers, foxholes. Also fill-ins. | [W-Construction] |
| Construction Vehicle (CV) | Facilities, base upgrades, rebuilding world structures. | [W-Construction] [W-CV] |
| Advanced Construction Vehicle | Made from 1 CV + 10 Processed Construction Materials at a Small Assembly Station. Can build what a CV builds, plus some hammer-built structures. | [W-Construction] [W-CV] |
| Construction Equipment | Automatically builds friendly build sites within 5 m. Fuelled with Gravel. | [W-Construction] [Dev-U61] |
| Crane | Lifts packaged "shippable" structures and containers on and off vehicles. | [W-Container] [W-CYard] |

### 2.3 How materials are consumed

- Materials must be in the builder's inventory, or in the CV's inventory. [W-Construction]
- The hammer swings once every 1.1 seconds. [W-Hammer]
- The wiki lists costs as paired figures: 100 Basic Materials and 100 hammer hits, 1:50 solo. [W-Hauler] [W-Container] So one hit consumes one material. This is derived. The Hammer page does not state it directly.
- Some expensive materials use fewer hits. One vehicle costs 600 Relic Materials over 150 hits, 4 per hit. [W-Garage]
- A CV consumes 1 material every 0.68 seconds, faster than a hammer. [W-CV]
- Up to 3 players can hammer one build site. Dug sites have no limit. Several CVs can work one site. [W-Construction] [W-CV]
- Large materials (concrete, metal beams) are submitted one at a time by hand. [W-Construction]
- A Tier 1 trench costs no materials, only shovel labour. [Dev-76] A Tier 1 bunker shows "Shovel 75" in the infobox. [W-Bunker]

### 2.4 Tiers, upgrades and concrete

| Bunker tier | Health | How it is made | Decay starts / lasts |
|---|---|---|---|
| T1 | 750 | Dug with a shovel | 29.29 h / 31 h |
| T2 | 2000 | Hammer + 75 Basic Materials | 29.29 h / 31 h |
| T3 | 3750 | Hammer + 15 Concrete Materials | 75 h / 45 h |

Source: [W-Bunker]

- Upgrades are done in "Upgrade Mode". Choosing an upgrade spawns a new build site on the existing structure. [W-Construction]
- Small modifications (doorway, firing port, stairs) build instantly. Removing one costs about half its build cost. [W-Construction] [W-Bunker]
- Attached bunkers form a network that shares health. "If one of the parts gets destroyed, they all get destroyed." [W-Bunker] Update 61 changed this so individual sections can be breached. See section 6.
- Concrete must dry for 18 hours. Storms can double that. [W-Concrete] [W-Bunker]
- Wet concrete takes about 10x damage when fresh, 3x at 33% dry, and 2x at 50% dry. [W-Concrete]
- Update 1.64 cut drying from 24 to 18 hours for most structures. Some large structures still take 24 or 48 hours. [W-Concrete]
- A structure upgrade (AI garrison, storage room) needs the bunker at full health and dry. Only one fits per bunker, and it cannot be removed. [W-Bunker]

### 2.5 Repair

- Repair always uses a hammer and Basic Materials. Any number of players can repair one structure. [W-Construction]
- A burning structure cannot be repaired. [W-Construction]
- Full repair cost is close to build cost. A Storage Box costs 25 to build and 25 to repair. [W-StorageBox] A truck takes 100 hits and 100 materials for a full repair. [W-Hauler]
- Structures whose decay is prevented also self-repair 1% health per hour. [W-Decay]

### 2.6 Dismantling and refunds

- The original builder can instantly demolish their own facilities, bunkers, trenches and unfinished build sites. [W-Construction]
- Conditions: no enemy within 60 m, the structure was not rebuilt from a husk, and it was built recently. [W-Construction]
- "Recently" varies. It is 3 hours for build sites and Maintenance Tunnels, and 28 days for bunkers and facilities. [W-Construction] [W-Tunnel] [W-Bunker] [W-Facilities]
- Demolition refunds construction and upgrade materials. They drop at the player's feet. [W-Construction]
- Squad members can demolish structures reserved for their squad. [W-Construction]
- Mines, barbed wire and tank traps are dismantled with a wrench in a 10 second animation. [W-Construction]
- Other players cannot dismantle your structure. Their options are to let it decay or to flag it. Enough flags for "Disruptive Structure Placement" (usually 5) remove its friendly-fire immunity. [W-Construction]

### 2.7 Placement rules

- No building within 60 m of a region border, unless near a friendly Border Base. [W-Construction]
- No building within 25 m of an enemy World Base. [W-Construction]
- No placement while a moving enemy aircraft is nearby. [W-Construction]
- Tier 1 bunkers cannot go on beaches, paved areas, ice, roads, or steep slopes. [W-Bunker]
- Most production facilities must sit on player-built Foundations. [W-Facilities]
- Resource extractors must be adjacent to a resource field. Each field takes up to three Stationary Harvesters. [W-Facilities] [W-Field]
- A Bunker Base needs a network of at least 6 bunker pieces. [W-BunkerBase]

### 2.8 Husks

- A husk is the destroyed form of a structure. Husks are neutral and can be rebuilt. [W-Husk]
- All world structures leave husks. Among player structures, facilities, trenches, bunkers and encampments do. [W-Husk]
- Rebuilding uses the tool and materials of the current tier. [W-Bunker]
- World husks cannot be destroyed and do not decay. [W-Husk]
- Player husks decay and cannot be protected, except Bunker Base husks. [W-Husk] [W-Decay]
- Husk health can be far higher than the live structure. A T3 Bunker Base has 3500 health and its husk has 40000. [W-BunkerBase] This makes clearing an enemy base expensive.
- Rebuilding a friendly husk restores its stockpile in full. Rebuilding an enemy husk restores 25%, and no Soldier or Maintenance Supplies. [W-Husk] [W-Construction]

## 3. Persistence

### 3.1 Decay

- Each player structure has a grace period, then a decay duration. Decay damages it steadily until it is destroyed. [W-Decay]
- Upgrading resets the grace period. Repairing resets it in proportion to health restored. [W-Decay]
- Build sites decay and this cannot be prevented. [W-Decay]
- World structures do not decay. Vehicles do not decay, but most despawn after 3 days of inactivity. [W-Decay]

| Structure | Grace | Decay duration |
|---|---|---|
| Foxhole | 8 h | 3 h |
| Shipping Container | 12 h | 24 h |
| Material Pallet | 24 h | 12 h |
| Storage Box | 33.3 h | 19 h |
| Typical facility | 36 h | 24 h |
| Bunker T3 | 75 h | 45 h |
| Bunker Base T3 | 116.7 h | 69 h |

Sources: [W-Decay] [W-Pallet] [W-StorageBox] [W-BunkerBase]

### 3.2 Maintenance supplies

- A base prevents decay within its range by consuming Maintenance Supplies from its stockpile. [W-Decay]
- Range is 80 m for a Bunker Base and 150 m for a Town Base. [W-BunkerBase] [W-TownBase]
- A Maintenance Tunnel does the same job. It costs 50 Basic Materials, has an adjustable range of 0 to 100 m, and has nine category filters. [W-Tunnel]
- Cost is 1 Maintenance Supply per decaying structure per hour. Foundations cost x2 and underground pipelines x4. [W-Decay]
- Supplies are made at a Factory (250 Basic Materials per crate of 100) or a Materials Factory (150 Salvage for 20). [W-Factory] [W-MatFactory]
- Hammer Upgrade Mode shows whether a structure is covered, with the direction and distance to its supplier. [W-Decay]
- Before Update 52 (March 2023) these were "Garrison Supplies". Update 52 added a per-area cost modifier tied to server performance. [Dev-U52] The wiki says Update 1.56 removed that modifier. [W-Decay]

### 3.3 AI defence

- AI defences only work when "garrisoned" by a base. [W-AI]
- A base gives garrison after its Small Garrison upgrade. Before that, it needs 10 or more players with their spawn set there. [W-AI] [W-BunkerBase]
- The Small Garrison upgrade takes about 14.5 hours in friendly territory and up to 44 hours elsewhere. [W-BunkerBase]
- If every garrison provider in range is destroyed, defences stay active for ten minutes. [W-AI]
- Firing ranges are short: 23 to 31.5 m for rifle and machine gun positions, and 40 m for town buildings. [W-AI] [W-TownBase]
- When shot, defences retaliate out to 41 to 58 m. [W-AI]
- AI sight shrinks at night, from 35 m at dusk to 15 m at midnight. [W-AI]
- Howitzer garrisons only fire back when hit by high explosive. Tier 3 reaches 600 m. [W-AI]
- Coastal Guns fire to 150 to 200 m. They answer 120 mm and 150 mm fire from Large Ships with a three-shot salvo. [W-AI]

### 3.4 Tech gating

- Tech is researched at Engineering Centers. Progress "isn't automatic but player driven". [W-Tech]
- Players submit alloys refined from Iron, Copper and Aluminum. [W-Tech] [W-Resources]
- "Tier 2 Facilities" tech unlocks pipelines, the Metalworks Factory, railway tracks and large cranes. "Tier 3 Facilities" unlocks steel-level upgrades. [W-Tech]
- Base tiers are gated by time-based base upgrades, not by materials alone. [W-BunkerBase]
- Since Update 61 (June 2025), concrete bunkers need no base upgrade. [Dev-U61]

### 3.5 What stops map clutter

Foxhole stacks several controls.

- Decay with no upkeep removes abandoned structures. [W-Decay]
- Rapid decay applies within 150 m of region borders. Timers there are 10 times shorter and cannot be prevented. [W-Decay]
- Free structures decay fastest. The developers gave Tier 1 trenches "faster decay to mitigate spam and server performance degradation". [Dev-76] That post is from 2019, and Update 62 later lengthened Tier 1 timers. [Search-Dev]
- Untouched blueprints vanish in 10 seconds, and placement has a cooldown. [W-Construction]
- Players can vote to strip friendly-fire immunity from a badly placed structure. [W-Construction]
- Standalone mines last 48 hours and signposts 50 hours. [W-Decay]
- Dropped large items despawn after 5 minutes. [W-LargeItem]
- The whole world resets when a war ends. One player called the effort "EVE levels of stupid" given that resets wipe progress. [Steam-Logi]

## 4. Storage and logistics

### 4.1 Stockpile types

| Type | Where | Holds | Access |
|---|---|---|---|
| Base stockpile | All bases | All items, up to 32,000 of each | Faction |
| Storage (public) | Storage Depot, Seaport, Storage Ship | Crates (1000 per type), vehicles, shippables | Faction |
| Reserve Stockpile | Inside a Depot or Seaport | 100 crates per item type, 300 for common materials, 10 per vehicle type | Access code |
| Large Items | Material Pallet, Material Transfer Station | One large-item type, 120 by default | Pallet is neutral |
| Item Crates | Shipping Container | 60 crates | Neutral |
| Raw resources | Resource Container | 5000 raw resources | Neutral |
| Storage Box | Player-built, 25 Basic Materials | 15 inventory slots | Neutral |

Sources: [W-Stockpile] [W-Depot] [W-Reserve] [W-Pallet] [W-Container] [W-ResContainer] [W-StorageBox]

### 4.2 Public and reserve stockpiles

- Depot and seaport storage is public by default. Any faction member can withdraw. [W-Depot]
- A player creates a Reserve Stockpile with a button. A random access code is generated. Anyone who enters the code keeps access permanently. [W-Reserve]
- The creator can reset the code, which revokes everyone else. [W-Reserve]
- Each player can create 3 and access 5 per depot or seaport. [W-Reserve]
- A reserve expires after 50 hours of inactivity. Its contents are dumped into the public stockpile. [W-Reserve]
- Submitting a crate or pressing "refresh" resets the timer. The creator gets an alert 15 minutes before expiry. [W-Reserve]
- Reserve retrieval is "much faster" than public retrieval. [W-Reserve]
- Only "reservable" crates can enter a reserve. A crate that has been in a public stockpile is no longer reservable. [W-Crate]
- Stockpiles keep an action log of the last 50 item transactions. [W-Stockpile]

### 4.3 Depots and seaports

- Both are world structures found in towns. Players cannot build them. [W-Depot] [W-Seaport]
- A depot has one Stationary Crane. A seaport has two, and with good placement four ships can be served. [W-Depot] [W-Seaport]
- Stored vehicles must have an empty inventory. A retrieved vehicle spawns on the loading area with 5% fuel. [W-Depot]
- An enemy depot cannot be used. It must be destroyed and rebuilt. [W-Depot]
- On capture, reserve contents move to public, then each item type is divided by four. Soldier and Maintenance Supplies are deleted. [W-Depot] [W-Seaport]
- If your own depot is destroyed and rebuilt, the contents are kept. [W-Depot]

### 4.4 Crates and packaging

- A crate holds a fixed bulk amount of one item type. Example: 100 Basic Materials, or 20 Refined Materials. [W-Crate]
- Crates do not stack. One crate takes one inventory slot. [W-Crate]
- Crates cannot be opened. They must be submitted to a stockpile, which destroys the crate and adds its contents. [W-Crate]
- Loose materials can be packed into crates at a depot, seaport or shipping container. [W-Crate]
- Mass Production Factory vehicles come as crates of 3. They must be unpacked at a depot or seaport. [W-MPF]

### 4.5 Carrying by hand, truck, ship and train

| Carrier | Capacity | Notes | Source |
|---|---|---|---|
| Soldier | 150 weight free, overencumbered above 550 | A crate weighs 365. Two crates exceed the limit (derived). | [W-Encumbrance] [W-Crate] |
| Soldier, large item | One at a time | No weapons while carrying. Dropped on entering a vehicle. | [W-LargeItem] |
| Truck | 15 slots | 15 crates (derived). Costs 100 Basic Materials. 17.3 m/s on road, 3.5 m/s off-road. | [W-Hauler] |
| Shipping Container | 60 crates | Needs a crane at both ends. Cannot be accessed while on a vehicle. | [W-Container] |
| Flatbed truck | One shippable | Listed as a shipping vehicle. Capacity of one is from memory, not verified. | [W-Container] |
| Freighter (Ironship) | 5 shippables + 10 slots | 300 crates in containers (derived). Hold cannot open while moving. | [W-Ironship] |
| Storage Ship (Bluefin) | A mobile depot | Retrieval 3x faster than a depot. Built at a Dry Dock in 8 hours. | [W-Bluefin] |
| Train | Flatbed cars | A Small Flatbed Car holds 100 Concrete Materials. | [W-Concrete] |

- Withdrawing from a stockpile takes an "assembly time" per item. On foot is slowest. From a truck or crane it takes half the time. [W-Stockpile]
- From a vehicle, Shift-click pulls 3 at a time. Some structures allow up to 30. [W-Stockpile]
- A soldier with a large item can press V near a pallet or vehicle to submit it without opening a menu. [W-LargeItem] [W-Pallet]
- If a freighter is destroyed, the shippables aboard are deleted. [W-Ironship]

### 4.6 Who can access what

| Thing | Who |
|---|---|
| Public stockpile, base stockpile | Whole faction [W-Depot] |
| Reserve Stockpile | Anyone with the code [W-Reserve] |
| Factory order | Personal, squad or public, chosen by the orderer [W-Factory] |
| Refinery output | Personal or squad slots, public after 50 h idle [W-Refinery] |
| Facility | Squad reservation for 52 h, refreshable. If it lapses it can never be reserved again. [W-Bunker] [W-Tunnel] |
| Storage Box, pallet, containers | Both factions. They cannot be locked. [W-StorageBox] [W-Pallet] [W-Container] |
| Storage Ship stockpile | All friendly players, even when squad-reserved [W-Bluefin] |

## 5. Resource chains

### 5.1 Raw resources

- The wiki lists 12 raw materials: Aluminum, Coal, Components, Copper, Damaged Components, Iron, Oil, Rare Metal, Salvage, Sulfur, Water, Wreckage. [W-Resources]
- They come from Resource Fields, Resource Mines, or loose nodes. [W-Resources]
- The hammer gathers Salvage and Coal. It cannot mine Components or Sulfur. The Sledge Hammer and Harvester are more efficient. [W-Hammer]
- Fields hold a finite node count, then go on a respawn timer. A Component Field has 167 nodes and respawns in 2.5 to 5 hours. [W-Field]
- Respawn timers shorten as global population rises. [W-Field]
- Oil fields are unlimited. [W-Field]
- Players can build up to three Stationary Harvesters per field. They harvest automatically when fuelled. [W-Field]

### 5.2 Refinery (world structure)

| Input | Output | Time |
|---|---|---|
| 2 Salvage | 1 Basic Materials | 0.48 s |
| 20 Components | 1 Refined Materials | 40 s |
| 5 Salvage | 1 Explosive Powder | 9.4 s |
| 5 Sulfur | 1 Heavy Explosive Powder | 15 s |
| 10 Salvage | 100 L Diesel | 12 s |
| 6 Salvage or 5 Coal | 1 Gravel | 1.2 s |
| 1 Iron, Copper or Aluminum | 1 matching alloy (tech only) | 0.24 s |

Source: [W-Refinery]

- All players' orders process at the same time. [W-Refinery]
- Output goes to public stock, a personal slot, or a squad slot. Personal output becomes public after 50 hours with no new submission. [W-Refinery]
- A crane can set a Resource Container on the refinery's loading area to unload it. [W-ResContainer]

### 5.3 Factory and Mass Production Factory (world structures)

- The Factory turns materials into crates of items. Example: 120 Basic Materials + 10 Heavy Explosive Powder gives a crate of five 120 mm shells in 55 s. [W-Factory]
- An order holds up to 4 crates. Each of 7 categories runs one order at a time and queues up to 6. [W-Factory]
- The MPF makes item crates, vehicle crates and shippable structure crates. [W-MPF]
- MPF orders are 3 to 9 crates, with rising discounts. A 9-crate order is 38.8% off. [W-MPF]
- The MPF is slow when idle and fast when busy. Speed scales as (N+1)/2 with N queued orders. [W-MPF]

### 5.4 Garage, Shipyard, Construction Yard (world structures)

- The player picks an item in the menu. A blueprint spawns on the pad. Players hammer it with materials. [W-Garage] [W-CYard]
- A truck costs 100 Basic Materials. A freighter costs 500 at a Shipyard. [W-Hauler] [W-Ironship]
- The Construction Yard makes shippable structures. A Shipping Container is 100 Basic Materials, a Resource Container 50, a Material Pallet 25, and a 150 mm gun 175 Refined Materials. [W-CYard]
- A crane then lifts the packaged item onto a flatbed or freighter. [W-CYard]

### 5.5 Facilities (player-built industrial layer)

- Facilities are "player-built logistics structures designed to produce specific materials, structures, and vehicles". Some items can only be made there. [W-Facilities]
- They need Foundations, power, and often pipes. Power networks cap at 30 MW. [W-Facilities]
- Facility orders repeat until an input runs out. Up to 5 orders run at once. [W-MatFactory] [W-Facilities]
- The developers said automation is deliberately limited, and progression is slower than in factory games because groups are expected to build together. [Dev-Inferno]

| Facility | Build cost | Key recipes |
|---|---|---|
| Materials Factory | 200 Basic Materials | 10 Salvage → 1 Construction Materials. 150 Salvage → 20 Maintenance Supplies. Upgrades add sandbags, barbed wire, metal beams. |
| Metalworks Factory | 125 Construction Materials | 3 Construction Materials + 20 Components → 1 Processed Construction Materials. Upgrades reach Steel Construction Materials. |
| Coal Refinery | 50 Construction Materials | 200 Coal → 180 Coke. With liquefier: 300 Coal + 50 L Water → 1 Concrete Materials + 10 Sulfur + 50 L Oil. |
| Oil Refinery | 50 Construction Materials | 50 L Oil → 50 L Petrol. Upgrades make Heavy Oil and Enriched Oil. |
| Concrete Mixer | 75 Refined Materials at a Construction Yard | 20 Components → 1 Concrete Materials in 20 s. |
| Power | not captured | Diesel Power Plant: 25 L Diesel → 5 MW. Power Station: 30 Coal + 1 L Water → 10 MW. |
| Small Assembly Station | not captured | Vehicles, pallets, ship parts, Advanced CV. |
| Dry Dock | not captured | Large Ships from Hull Segments and Shell Plating. |

Sources: [W-MatFactory] [W-Metalworks] [W-CoalRef] [W-OilRef] [W-Concrete] [W-CYard] [W-Facilities] [W-CV] [W-LargeShip]

Scale check: one Storage Ship costs 90,750 Salvage, 10,834 Coal and 57,500 Components in raw terms. [W-Bluefin]

### 5.6 Chain diagram

```
BASIC CHAIN (world structures only)

Salvage field --hammer/harvester--> Salvage --Refinery 2:1--> Basic Materials (bmats)
                                                |
     +-------------------+---------------------+--------------------+
     |                   |                     |                    |
 Hammer build         Factory               Garage / Shipyard    Construction Yard
 T2 bunker 75         crates of rifles,     truck 100            shipping container 100
 storage box 25       bandages, ammo,       freighter 500        material pallet 25
 repairs              maintenance supplies

Components --Refinery 20:1--> Refined Materials (rmats) --> better guns, tanks, 150mm gun, concrete mixer
Sulfur     --Refinery 5:1---> Heavy Explosive Powder --+
Salvage    --Refinery 5:1---> Explosive Powder --------+--> Factory (+ bmats) --> grenades, shells
Salvage    --Refinery 10:100L--> Diesel --> vehicle fuel, power

FACILITY CHAIN (player-built)

Salvage --Materials Factory 10:1--> Construction Materials (cmats)
cmats + Components --Metalworks--> Processed Construction Materials (pcmats)
pcmats + Coke + Sulfur + Heavy Oil --Metalworks (T3 tech)--> Steel Construction Materials
Coal --Coal Refinery--> Coke        Oil --Oil Refinery--> Petrol / Heavy Oil
Components --Concrete Mixer 20:1--> Concrete Materials --> T3 bunkers (18 h cure)
pcmats / steel / assembly materials --Assembly Stations--> tanks, trains, ship parts --Dry Dock--> Large Ships

DELIVERY CHAIN

Factory crate --> truck (15) --> Depot/Seaport stockpile --> shipping container (60)
   --> crane --> flatbed or freighter (5 containers) --> crane --> front depot
   --> truck --> base stockpile (crates open here) --> soldier's backpack
```

Sources for the diagram: [W-Refinery] [W-Factory] [W-CYard] [W-MatFactory] [W-Metalworks] [W-CoalRef] [W-OilRef] [W-Concrete] [W-LargeShip] [W-Container] [W-Ironship] [W-Crate]

## 6. Destruction

- Small arms do nothing to structures. Light kinetic, shrapnel and anti-tank damage do not affect them. [W-StructHealth]
- Structure tier sets resistance. High explosive does 75% to Tier 1, 65% to Tier 2 and 25% to Tier 3. Demolition does 100% to all. [W-DamageTypes] The wiki's table was hard to parse, so treat these as approximate.
- Fire damages Tier 1 and 2 well and Tier 3 poorly. Burning structures cannot be repaired. [W-DamageTypes] [W-Construction]
- Since Update 61, single bunker sections can be breached so players can enter. Large structures die if any piece is breached. [Dev-U61]
- Friendly fire on structures leads to a 20 minute weapon restriction. [W-Construction]
- Storage Boxes are neutral. Anyone can destroy one, and a tank destroys it by driving over it. [W-StorageBox]

What happens to contents:

| Case | Result | Source |
|---|---|---|
| Base or depot destroyed, rebuilt by owner | Full stockpile kept | [W-Husk] [W-Depot] |
| Base or depot rebuilt by enemy | 25% kept, supplies deleted, upgrades lost | [W-BunkerBase] [W-Depot] |
| Freighter sunk | Shippables deleted | [W-Ironship] |
| Build site destroyed | Invested materials lost | [W-Construction] |
| Storage Box or container destroyed | Not stated on the wiki pages I read | [W-StorageBox] [W-Container] |

## 7. What players praise

- Everything is player-made, so supply work matters. Kotaku: "Without them, there are no supplies, and with no supplies, there's no war." [Kotaku-Strike]
- A Metacritic-quoted review called logistics sometimes tedious but "fulfilling and even an interesting little puzzle". I saw this only in a search summary. Not verified at the source. [Search-Praise]
- Players in the complaint threads still describe facilities as "both more productive and time consuming". [Steam-Logi]
- The intended appeal of facilities is cooperative factory building, and they double as "valuable player driven strategic targets". [Dev-Inferno]

## 8. What players complain about

The 2022 logistics strike:

- About 1,800 players in a group called L.O.G.I. sent Siege Camp a letter in December 2021. They struck when no reply came by 10 January 2022. [Kotaku-Strike]
- The letter listed 11 issues. Those relevant to us: [Kotaku-Strike]
  - Pull times from public stockpiles and refineries are too long.
  - Hold time for factory orders is too short.
  - Production buildings need a regiment queue.
  - Containers do not allow closed-loop logistics.
  - Uncrating is tedious because stacks do not merge.
  - A full freighter of salvage cannot be processed in one go.
  - Reserve stockpile crate limits are too low.
- The letter said: "Our frustration has begun to eclipse our patience." [Kotaku-Strike]
- Search summaries of NME reporting say the strike ended on 1 March 2022 after changes that addressed several points. The NME pages returned errors, so this is not verified. [Search-Strike]

Upkeep chores:

- "Every time I log in I have to spend an hour repairing decaying structures." (Steam, Nov 2023) [Steam-Facilities]
- "Requiring 8k/day maintenance supplies to keep my base going. That takes HOURS." (Steam, Nov 2023) [Steam-Facilities]
- Forgetting a fuel run can cost "4 hours or a entire facility". (Steam, Nov 2022) [Steam-Logi]
- Rail lines have to be rushed "before it starts to decay". (Steam, Nov 2023) [Steam-Trains]
- A Reddit comment from November 2024 blamed a lost war on backline bases decaying because nobody wanted to keep supplying them. I saw this only in a search snippet. Not verified. [Search-Burnout]

Click-and-wait:

- Moving petrol between transfer stations took 15 minutes of "click-wait". [Steam-Logi]
- One player spent over an hour packing five shipping containers, moving one or three items at a time. [Steam-Logi]
- "Still a grind and feels like a second job." [Steam-Logi]

Solo players, theft and locks:

- "Facilities are not meant with solo players in mind." [Steam-Facilities]
- One solo builder lost "several days of work" to theft from a public facility. [Steam-Facilities]
- Trains and vehicles were stolen while the owner was offline. [Steam-Trains]
- Squad locks fail if someone misses the refresh button. [Steam-Trains]
- Other players complain of "a lot of greed and personal ownership" and hoarding. [Steam-Trains]

Building balance:

- The FERM builder coalition said the Update 61 concrete nerfs were "overdone". I saw this only in a search snippet. Not verified. [Search-Dev]

These threads are from 2022 to 2024. Several issues were patched later. For example, Update 1.64 raised vehicle pull size from 15 to 30. [W-Stockpile]

## 9. Conflicts and gaps

| Topic | Issue |
|---|---|
| Materials per hammer hit | Derived from cost and hit tables. The Hammer page does not state it. |
| Blueprint cooldown | Wiki says 3 s. Update 52 notes say reduced "from 10 to 5". |
| Bunker Base T3 drying | Its page says 24 h. The Concrete page says 18 h for most structures since 1.64. |
| Maintenance Tunnel cost | Text says 50 Basic Materials. The infobox also shows 100, unlabelled. |
| Factory order privacy | Factory page: public after 60 minutes. MPF page: "over two days" in help text, but also says personal orders never become public. |
| Freighter crew | The page says both 7 and 6 passengers. |
| Storage Box and container contents on destruction | Not stated. |
| Storage Box health | Blank on the wiki. Only "resistance 400" is listed. |
| Flatbed capacity | Not on the pages I read. |
| Ship guns against land | The Large Ship page does not describe it. The Coastal Gun retaliation rule implies it happens. |
| Reserve retrieval speed | "Much faster", no number. |
| Structure resistance table | Extracted from a flattened wiki table. Approximate. |
| Strike resolution, review praise, Reddit quotes | Search summaries only. PC Gamer, GamesRadar and NME pages did not return article text. |
| Old sources | Devblog 76 is from 2019. Strike coverage is from January 2022. |
| Recipe-to-upgrade mapping | For Materials Factory, Metalworks and Coal Refinery, recipes were matched to upgrades by page order. |

## 10. What transfers to our game

This section is opinion.

### 10.1 The core difference

Foxhole's soldier can carry a crate of 100 materials and hammer it into a build site. Ours cannot. A player holds 10 volume and a timber crate is 50. So the Foxhole loop "fill backpack, walk, hammer" does not transfer. The parts of Foxhole that do transfer are the ones built for things too big to carry: large items, the Construction Vehicle, shippables and cranes.

### 10.2 Recommendations for the first step: a storage container

1. **Make the container a shippable, not a field build.** Foxhole builds its Shipping Container at a yard for 100 materials, packages it, and moves it by crane. [W-CYard] [W-Container] For us: craft the container in port, carry it in the hold as a packaged item with volume, and deploy it on land. This needs no build-site system yet. It also exercises crafting, hold volume and placement in one feature.
2. **Deploy from the ship.** Let a ship beached or anchored within a set range place the container with the same ghost-and-rotate UI Foxhole uses. [W-Construction] Red ghost for invalid ground. Add a short placement cooldown from day one.
3. **Give it an owner and a lock.** Foxhole's Storage Box is neutral and unlockable. Players cannot protect anything in it, and the wiki advises against building many. [W-StorageBox] Theft and lock failures are a top complaint. [Steam-Trains] [Steam-Facilities] Use owner, group and public access modes, like Foxhole's factory orders. [W-Factory]
4. **Use an access list, not a passcode.** Foxhole's reserve codes leak and must be reset for everyone. [W-Reserve] A named access list is simpler and auditable.
5. **Keep an action log.** Foxhole logs the last 50 stockpile actions. [W-Stockpile] It is cheap and settles disputes.
6. **Let it be repackaged while holding contents.** A Foxhole container can be packaged with a full stockpile. [W-Container] That makes the container the unit of bulk transport later.
7. **Decide contents-on-destruction now.** Foxhole deletes cargo on a sunk freighter and keeps 25% on a captured depot. [W-Ironship] [W-Depot] For an EVE-like game I would drop a partial share as lootable wreckage and delete the rest. Deleting everything removes the reason to raid. Dropping everything makes storage pointless.
8. **Give it a grace period and decay.** Foxhole containers start decaying after 12 hours on the ground. [W-Container] That is too short for a storage product. I would use days, and reset the timer whenever the owner opens it. Do not require a consumable to keep one box alive.

### 10.3 Recommendations for moving materials from ship to build site

1. **Treat the ship as the Construction Vehicle.** A Foxhole CV builds from its own inventory at 1 material per 0.68 s when near the site. [W-CV] For us: a ship within range of a build site feeds it directly from the hold. The player's job is to bring the ship close and stay there.
2. **Use the deployed container as the inland CV.** For sites beyond ship range, the build site should pull from a storage container within a short radius. Then the logistics problem becomes "move containers inland", which is the storage feature you are already building.
3. **Add a hand-carry verb for one crate.** Foxhole's large-item rule works well: carry one oversized item in your hands, outside the inventory, with no weapons, and submit it with one key near a valid target. [W-LargeItem] This gives a slow fallback and nice moments for groups. It should not be the main path.
4. **Keep "cost equals labour", but make the labour short.** One material per hit ties time to cost and makes helpers useful. [W-Hauler] Foxhole caps a site at 3 builders. [W-Construction] Keep the cap. Use a faster tick than 1.1 s, or build automatically while a supplier is in range.
5. **Blueprints should be free to place and cheap to lose.** Copy the 10 second expiry for untouched sites and the persistence after the first deposit. [W-Construction] Copy the builder-only demolish with full refund inside a time window. [W-Construction]
6. **Make transfers one action.** The strike list is mostly about pull times, per-item clicks and stacks that will not merge. [Kotaku-Strike] One player spent an hour loading five containers. [Steam-Logi] A "move all" and a quantity slider should exist before any transfer timer does. If you want transfer time for balance, make it one progress bar for the whole batch.

### 10.4 Recommendations for later systems

- **Decay.** Keep it. It is Foxhole's main anti-clutter tool. [W-Decay] But avoid the per-structure hourly supply. It turned into a daily chore that players cite when they quit. [Steam-Facilities] Prefer one upkeep stock per settlement, a long buffer, and visible "days remaining". Foxhole's overlay that shows what supplies a structure is a good idea to copy. [W-Decay]
- **Free things decay fast.** Foxhole applies this to no-cost trenches. [Dev-76] Apply it to anything players can place without materials.
- **Tiers and curing.** The concrete cure window is a strong idea: the best tier is weak for 18 hours after you build it. [W-Concrete] It creates attack windows without making structures weak forever. It suits ship bombardment well.
- **Tiered resistance for bombardment.** Foxhole makes small arms useless against structures and reserves real damage for explosives. [W-StructHealth] [W-DamageTypes] For us: boarding weapons do nothing, light guns hurt wooden tiers, and heavy guns are needed for stone.
- **Retaliation.** Foxhole's coastal guns and howitzers answer bombardment at long range. [W-AI] Without something like this, ships with range will delete shore bases for free.
- **Husks.** Destroyed structures that stay as rebuildable ruins keep the map readable and give the loser a cheaper path back. [W-Husk] The 25% stockpile rule on capture is a good loot rule. [W-BunkerBase]
- **AI needs a living base.** Foxhole defences switch off without a garrisoned base nearby. [W-AI] This stops lone turrets being scattered across the map.
- **Fixed hubs, player outposts.** Foxhole keeps depots and seaports as world structures and lets players build only the industrial and defensive layer. [W-Depot] [W-Facilities] This guarantees every player a place to store goods. It maps well to NPC ports plus player-built shore sites.

### 10.5 Things to avoid

- **Timers that punish being offline.** The 50 hour reserve refresh and 52 hour squad lock exist to free abandoned stock. [W-Reserve] [W-Tunnel] In practice they generate refresh chores and theft when someone misses a click. [Steam-Trains] Use long timers based on any owner login, not a button at each site.
- **Irreversible lock states.** A Foxhole reservation that lapses can never be reserved again. [W-Tunnel] There is no need for that.
- **Crates that can only be opened at special buildings.** It is a clean rule in Foxhole because bases are everywhere. [W-Crate] In our game it would block the first container from being useful. Let a container accept and unpack crates.
- **A crane at both ends as a hard requirement.** It is a frequent friction point in Foxhole and one strike item was about container loops. [Kotaku-Strike] [W-Container] Give ships a built-in derrick, or make deployment an action from the ship.
- **A second industrial layer too early.** Foundations, power, pipes and five material tiers are where solo players drop out. [Steam-Facilities] [Steam-Logi] Start with one refine step and one craft step, like the Refinery and Factory. [W-Refinery] [W-Factory]
- **Neutral storage.** See 10.2 item 3.
- **Deleting all cargo on loss.** See 10.2 item 7.

## Sources

Foxhole wiki (community-maintained, most pages marked current for 1.67):

- [W-Construction] https://foxhole.wiki.gg/wiki/Construction
- [W-Bunker] https://foxhole.wiki.gg/wiki/Bunker
- [W-BunkerBase] https://foxhole.wiki.gg/wiki/Bunker_Base
- [W-TownBase] https://foxhole.wiki.gg/wiki/Town_Base
- [W-Decay] https://foxhole.wiki.gg/wiki/Decay
- [W-Tunnel] https://foxhole.wiki.gg/wiki/Maintenance_Tunnel
- [W-Husk] https://foxhole.wiki.gg/wiki/Husk
- [W-AI] https://foxhole.wiki.gg/wiki/AI (serves the Garrison article)
- [W-Tech] https://foxhole.wiki.gg/wiki/Technology
- [W-Hammer] https://foxhole.wiki.gg/wiki/Hammer
- [W-CV] https://foxhole.wiki.gg/wiki/Construction_Vehicle
- [W-Concrete] https://foxhole.wiki.gg/wiki/Concrete_Materials
- [W-Stockpile] https://foxhole.wiki.gg/wiki/Stockpile
- [W-Reserve] https://foxhole.wiki.gg/wiki/Reserve_Stockpile
- [W-Depot] https://foxhole.wiki.gg/wiki/Storage_Depot
- [W-Seaport] https://foxhole.wiki.gg/wiki/Seaport
- [W-Crate] https://foxhole.wiki.gg/wiki/Crate
- [W-Container] https://foxhole.wiki.gg/wiki/Shipping_Container
- [W-ResContainer] https://foxhole.wiki.gg/wiki/Resource_Container
- [W-Pallet] https://foxhole.wiki.gg/wiki/Material_Pallet
- [W-StorageBox] https://foxhole.wiki.gg/wiki/Storage_Box
- [W-LargeItem] https://foxhole.wiki.gg/wiki/Large_Item
- [W-Encumbrance] https://foxhole.wiki.gg/wiki/Encumbrance
- [W-Hauler] https://foxhole.wiki.gg/wiki/R-1_Hauler
- [W-Ironship] https://foxhole.wiki.gg/wiki/BMS_-_Ironship
- [W-Bluefin] https://foxhole.wiki.gg/wiki/BMS_-_Bluefin
- [W-LargeShip] https://foxhole.wiki.gg/wiki/Large_Ship
- [W-Resources] https://foxhole.wiki.gg/wiki/Resources
- [W-Field] https://foxhole.wiki.gg/wiki/Resource_Field
- [W-Refinery] https://foxhole.wiki.gg/wiki/Refinery
- [W-Factory] https://foxhole.wiki.gg/wiki/Factory
- [W-MPF] https://foxhole.wiki.gg/wiki/Mass_Production_Factory
- [W-Garage] https://foxhole.wiki.gg/wiki/Garage
- [W-CYard] https://foxhole.wiki.gg/wiki/Construction_Yard
- [W-Facilities] https://foxhole.wiki.gg/wiki/Facilities
- [W-MatFactory] https://foxhole.wiki.gg/wiki/Materials_Factory
- [W-Metalworks] https://foxhole.wiki.gg/wiki/Metalworks_Factory
- [W-CoalRef] https://foxhole.wiki.gg/wiki/Coal_Refinery
- [W-OilRef] https://foxhole.wiki.gg/wiki/Oil_Refinery
- [W-StructHealth] https://foxhole.wiki.gg/wiki/Structure_Health (marked last updated for 1.65)
- [W-DamageTypes] https://foxhole.wiki.gg/wiki/Damage_Types

Official Siege Camp posts:

- [Dev-76] Devblog 76, 26 Nov 2019: https://www.foxholegame.com/post/devblog-76
- [Dev-Inferno] Devblog: Inferno, 12 Sep 2022: https://www.foxholegame.com/post/devblog-foxhole-inferno
- [Dev-U52] Update 52 release notes, 16 Mar 2023: https://www.foxholegame.com/post/update-52-release-notes
- [Dev-U61] Update 61 release notes, 18 Jun 2025: https://www.foxholegame.com/post/update-61-release-notes

Press and community:

- [Kotaku-Strike] Kotaku, 16 Jan 2022: https://kotaku.com/foxhole-players-are-striking-over-increased-stress-and-1848370043
- [Steam-Facilities] "My frustration with Facilities", Nov 2023: https://steamcommunity.com/app/505460/discussions/0/3940146862831262922/
- [Steam-Logi] "Is logistics still bad?", Nov 2022: https://steamcommunity.com/app/505460/discussions/0/3591086730687775997
- [Steam-Trains] "Thieving makes this game's trains unplayable", Nov 2023: https://steamcommunity.com/app/505460/discussions/0/6450905019299967072/

Seen only as search-result summaries (page text not read, treat as unverified):

- [Search-Strike] NME on the strike ending: https://www.nme.com/news/foxhole-logistics-union-ends-49-day-strike-after-demands-met-3173270 . Also PC Gamer: https://www.pcgamer.com/logistics-players-in-mmo-wargame-foxhole-go-on-strike
- [Search-Praise] Metacritic review excerpts: https://www.metacritic.com/game/foxhole/
- [Search-Burnout] r/foxholegame comment, Nov 2024 (mirror link): https://axebps-redlib.hf.space/r/foxholegame/comments/1gptmzt/devman_is_good_3_from_builders/lwtjgre/?context=3
- [Search-Dev] Update 62 dev branch notes: https://www.foxholegame.com/post/update-62-dev-branch-released . FERM feedback on Update 61 (mirror link): https://redlib.ssps.io/r/foxholegame/comments/1l3hk5f/devbranch_feedback_update_61_ferm_unified_feedback

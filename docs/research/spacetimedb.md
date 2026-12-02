# SpacetimeDB: could it be our game server?

Research date: 2026-12-02. Latest SpacetimeDB release on that date: v2.16.3 (24 Nov). [GH-Releases]

## How to read this report

- Every concrete claim has a source tag like `[D-Views]`. The tags resolve in the Sources list at the end.
- "D-" tags are official SpacetimeDB documentation. "GH-" tags are the official GitHub repo. "B-" tags are official blog posts. These are what I call "verified".
- "Community" marks forum posts, third-party listings and comment threads. Treat them as reports, not facts.
- "Inference" marks my own reasoning. "Derived" marks a figure I calculated from sourced numbers. "Not verified" marks something I looked for and could not confirm.
- Section 10 lists everything I could not confirm.
- The code in section 8 is a sketch. It follows the API shapes shown in the docs. It has not been compiled or run.

## 1. Summary

Recommendation: **(b) keep the Node server for now, borrow SpacetimeDB's ideas, and run a three-day spike before building further.** The spike can flip the answer to (a). I do not recommend the hybrid (c).

The facts that drive this:

- **The server side fits better than I expected.** TypeScript modules left beta with 2.0 and run on V8. [Mirror-2.0.1] [D-Lang] Our `src/sim` step functions are pure functions over plain objects, so they could run inside a module with a thin load-row, step, write-row wrapper. There is an official in-process unit-test harness for TypeScript modules. [D-UnitTest]
- **The client side is the problem.** The official Godot SDK is C# only. [D-Godot1] [GH-v2.3.0] Godot 4 cannot export C# projects to the web. [Godot-Web] We are browser-only. That leaves a small community GDScript SDK, or bridging to the TypeScript SDK through JavaScript. Neither is proven for us. Unity WebGL is officially supported but broke at least twice in 2026. [GH-4959] [GH-WebGL]
- **It does not solve client prediction.** The feature request has been open since March 2025. [FR-17] BitCraft sidesteps the problem by letting the client drive movement and having the server validate it. [BC-Move] That model does not suit ship physics with momentum and cannon fire.
- **Our tick rate is three times the documented one.** Every official example ticks at 20 Hz. [D-Tick] [D-Godot4] Nothing in the docs gives a minimum interval or a precision guarantee. [D-Schedule] Late ticks are skipped, not replayed. [D-Schedule]
- **It would solve persistence, identity, delta sync and schema migration outright**, and give a workable interest-management pattern. Those are four of our eight open problems. See section 6.

What would change the recommendation is in section 9.1. The spike is in section 9.2.

## 2. What SpacetimeDB is today

### 2.1 Architecture

- A **host** runs many **databases**. A database is a running copy of a **module**. A module defines the schema and all server logic. [D-Arch]
- **Tables** are relational tables declared in the module's language. A table is private unless marked `public`. Clients can only subscribe to public tables and views. [D-Arch] [D-Perf]
- **Reducers** are functions clients call, like RPCs. Each one runs in its own transaction. If it throws, all its changes roll back. Reducers are the only way to change tables. [D-Reducers] [D-Arch]
- Reducers cannot do network or file I/O. [D-Reducers]
- **Procedures** are like reducers but may make HTTP requests. They open transactions by hand. They are still marked unstable in Rust, C# and C++. The page carries no label for TypeScript. [D-Proc]
- **Views** are read-only functions over tables. Clients subscribe to them like tables. A view can depend on the caller (`ctx.sender`). [D-Views]
- **Subscriptions**: a client registers SQL queries. The server sends the matching rows, then sends inserts and deletes as transactions commit. Each transaction produces at most one update message per client. [D-SubSem]
- **Schedule tables**: inserting a row with a `scheduleAt` column makes the host call a bound reducer at that time, or on an interval. This is how game ticks work. [D-Schedule]
- **Event tables**: rows live for one transaction. Subscribers get an insert callback and the row is gone. Meant for hits, impacts and sound triggers. [D-Event]
- **Identity**: every client has an `Identity` derived from an OpenID Connect token. A client with no token is given a new identity and a token to keep. [D-Auth]
- Data is held in memory and written to a commit log. On restart the log is replayed. [D-FAQ]
- Each database is a single-threaded actor. This is deliberate. The authors say it beat their earlier parallel MVCC engine. [B-Scale]

### 2.2 Version and maturity

- 1.0 was announced in early 2025. [HN-2025] 2.0.0 is tagged 20 Feb. [GH-v2.0.0] The page does not show the year. A release mirror read on 2026-12-02 dates 2.0.1 as "9 months ago", so 2026. [Mirror-2.0.1]
- The release pace is fast: 2.13.0 on 21 Oct, 2.14.0 on 30 Oct, 2.15.0 on 10 Nov, 2.16.1 on 20 Nov, 2.16.3 on 24 Nov. [GH-Releases]
- Minor releases carry breaking changes. 2.14 changed what `is_internal()` means. 2.15 changed C# build defaults. 2.16.1 changed TypeScript SDK error handling. [GH-Releases]
- The release notes already warn of a default change "in v3.0". [GH-Releases]
- The 1.0 to 2.0 upgrade was a real migration: global reducer callbacks removed, table naming rules changed, `update` restricted to primary keys. [D-Upgrade]
- The GitHub repo has 25.6k stars and 785 open issues. [GH-Repo]

### 2.3 Licence

- Business Source License 1.1. Licensor: Clockwork Laboratories, Inc. [GH-Licence]
- The Additional Use Grant allows production use provided the application "uses the Licensed Work with no more than one SpacetimeDB instance in production" and is not offered as a "Database Service". A Database Service is a commercial offering where third parties create tables with schemas they control. [GH-Licence]
- Change Date: 2031-11-25. Change licence: AGPL v3.0 with a linking exception. [GH-Licence] The licence file names version 2.17.0, so each release appears to get a rolling date about five years out. That last point is inference.
- The FAQ says the linking exception means our own module code would not have to be open-sourced. [D-FAQ]
- What this restricts for us: self-hosting on more than one instance in production needs a commercial licence. The licence text does not define "instance". I read it as one running host process, which can hold many databases. This is inference. Ask Clockwork Labs before relying on it.
- A game is not a Database Service. Players do not define schemas.

### 2.4 Hosted pricing (Maincloud)

| Tier | Price | Monthly credit | Rough equivalents quoted |
|---|---|---|---|
| Free | $0 | 2,500 TeV | ~3M function calls, ~12.5 GB egress, ~1 GB storage |
| Pro | $25 | 100,000 TeV | ~120M function calls, ~500 GB egress, ~40 GB storage |
| Team | $250 | 250,000 TeV | ~300M function calls, ~1,250 GB egress, ~100 GB storage |
| Enterprise | Custom | Custom | Custom |

Source: [Pricing]

- Overage on Pro and Team is 2,592 TeV per dollar. [Pricing]
- Energy is charged for CPU instructions, index seeks, bytes scanned, bytes written, egress and storage. [Pricing]
- Free-tier databases pause after a week of inactivity. [Pricing]
- A 60 Hz tick is 155.5 million reducer calls a month. A 20 Hz tick is 51.8 million. Derived. Pro's credit is quoted as about 120 million calls. So a 60 Hz tick running all month would by itself exceed the Pro credit, before any player traffic. The "function call" equivalence is rough and a tick is heavier than an average call. Treat this as an order-of-magnitude warning.
- Community: one developer running a 600 ms tick found the tick alone used more than the free tier. [C-Berigame]
- Community: a well-known netcode developer called the 2025 egress price "pretty brutal" for games. [HN-2025] Prices have been restructured since. [Pricing]
- Maincloud runs a replicated cluster. That code is closed source. [B-Bench] [B-Scale]
- Not verified: which regions Maincloud runs in. The deploy page does not say. [D-Maincloud] A community comment claims US-only hosting. [HN-Review]

### 2.5 Self-hosting

- The open-source build is "SpacetimeDB Standalone". It is single-node. [B-Scale] [B-Bench]
- The docs give a full recipe: Ubuntu 24.04, a systemd unit running `spacetime start`, Nginx in front, Let's Encrypt for TLS. [D-SelfHost]
- Replication is a Cloud feature, not a Standalone one. [B-Scale] The self-hosting page says nothing about backups. [D-SelfHost] We would own that.
- Standalone on one machine is within the licence grant. [GH-Licence]

## 3. Module languages and reusing `src/sim`

### 3.1 Language support

- Server modules can be written in Rust, C#, TypeScript and C++. Rust, C# and C++ compile to WebAssembly. TypeScript runs on V8. [D-Lang]
- The language page carries no maturity labels. [D-Lang]
- TypeScript module support went into beta in October (2025, inferred) and left beta with 2.0. The 2.0.1 release notes say: "with the release of 2.0 TypeScript support is leaving beta!" I read this on a release mirror, not on GitHub itself. [Mirror-2.0.1]
- TypeScript is now getting features first or alongside Rust. Async inter-database communication shipped for Rust and TypeScript, with C# and C++ "planned". Reusable TypeScript submodules for scheduling and rate limiting shipped in 2.13. [GH-Releases]
- Signs it is younger than Rust: 2.16.1 fixed a "module RNG seeding collision" and V8 heap exhaustion at startup crashing the instance. [GH-Releases]
- Performance: the company's revised benchmark (May 2026) reports 303,920 transactions per second for a TypeScript module against 265,541 for Rust, on a small bank-transfer workload. [B-Bench] The same post apologises because earlier published numbers were "misleading". [B-Bench] The workload is two lookups and two updates. It says little about a tick that touches hundreds of rows. Inference.

### 3.2 Constraints that matter to us

- **No global state.** The docs call relying on global or static variables "undefined behavior". The host may run each reducer in a fresh JS instance. Memory is not kept across restarts. [D-Reducers] Everything that must survive between ticks lives in tables.
- **No I/O in reducers.** No network, no file system. [D-Reducers]
- **Determinism.** Use `ctx.random` and `ctx.timestamp`. External random sources are warned against. [D-Ctx] Reducers may be re-executed with the same arguments. [D-Reducers] The tiered-storage design relies on this: on a cache miss the transaction aborts and re-runs. [B-Scale]
- **Serial execution.** A reducer sees a consistent snapshot and its changes become visible only when it completes. [D-Tx] Because the database is single-threaded, a long tick blocks every other reducer. [B-Scale] [D-Tick]
- **Limits.** Module memory is 8 GB. Maincloud resident memory is 24 GiB per database by default. [Limits] [D-Maincloud] Reducers that exceed a CPU budget are aborted. [GH-Releases] Not verified: the size of that budget. No page I read states it.

### 3.3 Could `src/sim` run inside a module as is?

This is my assessment from reading the code. It is inference.

What carries over cleanly:

- `stepShip(s, input, dt)` and `collideShip(s, dt)` are pure functions that mutate a plain object. The Node spike already calls them unchanged. A module can do the same: read a row, step it, write it back.
- The sim never calls `Math.random`. It uses its own seeded generator in `math.ts`. No file in `src/sim` reads the clock.
- Islands come from a hash of the cell coordinates (`islandInCell`). That needs no stored state.
- `scripts/sim-check.ts` tests those functions directly. It would keep working untouched, because the module would import the same files.

What does not carry over:

- `Game` in `game.ts` is one in-memory object for one player, holding ships, balls, drops, monsters, structures and a `Map` of AI state. It must be broken into tables. The Node server needs the same split, so this cost is not unique to SpacetimeDB.
- `Ship` nests a `ShipClass`, two `Battery` objects, a `Storage` and a `Mooring`. Rows are flat. Each needs a mapping to and from columns or child tables.
- `world.ts` keeps module-level state: a `Map` cache of islands and a mutable list set by `setBuiltHarbors`. The cache is harmless if lost, since it memoises a pure function. The harbour list is real state held in a global. Under the "no global state" rule it would have to be read from a table.
- The seeded generator's state would have to live in a row, or be replaced by `ctx.random`.
- Table columns should be `f64`, not the `f32` used in the docs' examples, so stored state matches what the JavaScript sim computes.

Verdict: the rules transfer. The state container does not. The size of the wrapper is the thing to measure in the spike.

## 4. Client SDKs and the browser

### 4.1 Official SDKs

- Rust, C#, TypeScript, and Unreal (C++ and Blueprint). [D-Lang]
- The TypeScript SDK is the `spacetimedb` npm package. It works in browsers and Node. [D-TS]
- Unity uses the C# SDK. Minimum Unity 2022.3.32f1. [D-Unity1]
- Godot: first-party since v2.3.0 (27 May). "SpacetimeDB now officially supports Godot with a complete C# SDK integration." [GH-v2.3.0] It is the NuGet package `SpacetimeDB.ClientSDK.Godot`, needs Godot 4.6.2 or later, and needs the .NET edition. GDScript is not mentioned. [D-Godot1]

### 4.2 Godot in a browser

- Godot's own documentation, for 4.7: "Projects written in C# using Godot 4 currently cannot be exported to the web." [Godot-Web]
- So the official Godot SDK cannot be used in our client. This follows directly from the two verified facts above. The SpacetimeDB Godot tutorial does not mention web export at all. [D-Godot1] [D-Godot4]
- Community option 1: a pure GDScript SDK by "plaught-armor", MIT licence, on the Godot Asset Store. Version 3.0.0, updated 30 Nov 2026, which the publisher marks unstable. It needs Godot 4.6+ and SpacetimeDB 2.10.2+. The listing says it can "export to web via the Compatibility renderer". [C-GDStore]
- Its repo has 10 stars and 995 commits. It is a hard fork of `flametime/Godot-SpacetimeDB-SDK`. The README does not mention web export. It parses messages on a background thread by default. It lists reducer features it lacks, such as caller identity. The listing says it was built with AI assistance. [C-GDRepo] [C-GDStore]
- Not verified: that this SDK actually works in a Godot web export. One store listing claims it. I found no independent report. Godot web builds are often exported without threads, so the background-thread parser is a specific thing to test. Inference.
- Community option 2 (my proposal, inference): load the official TypeScript SDK in the page and call it from Godot through `JavaScriptBridge`. Godot's web docs point to a page on JavaScript interop. [Godot-Web] This keeps us on the best-maintained SDK. The cost is marshalling every row update across the JS boundary. I found nobody who has published this approach.
- The second option has a side benefit. If JavaScript is already in the page, the same bridge could run our `src/sim` code for client prediction. That holds with or without SpacetimeDB.

### 4.3 Unity WebGL

- A maintainer stated in May 2025 that "a Unity WebGL build is supported on the client side". [GH-2699]
- The C# reference gives WebGL-specific token advice, which confirms it is a considered target. [D-CSharp]
- v2.3.0 notes say C# modules and clients work with Unity 6's WebGL runtime. [GH-v2.3.0]
- It has broken more than once. Unity 6 web builds failed on connect (`dynCall` not defined), reported 6 May 2026, closed 14 July 2026. [GH-4959] A WebGL player build failure (CS0305) was closed 25 Aug 2026. [GH-WebGL] There are about ten "CI flake: Unity WebGL build" issues from Oct and Nov 2026. [GH-WebGL]
- Read: Unity WebGL works and is tested in CI, but it is a second-class path. Budget for breakage on SDK upgrades. Inference.

### 4.4 Answer to "would a browser client need to bridge through the TypeScript SDK?"

- Unity: no. The C# SDK has its own WebSocket shim for WebGL. [GH-4959]
- Godot: either trust the community GDScript SDK, or bridge to the TypeScript SDK. There is no official path. [D-Godot1] [Godot-Web]

## 5. Real-time simulation fit

### 5.1 How a fixed tick is done

- The official guide: one schedule-table row on a 50 ms interval calls a `tick` reducer. The reducer measures time since the last tick and moves each entity by velocity times elapsed time. [D-Tick]
- The Blackholio tutorial does the same at 50 ms. Its `move_all_players` reducer loops over every circle and updates its entity row. Collision is checked all-against-all, and the tutorial itself suggests a spatial hash for larger games. [D-Godot4]
- Interval schedules are anchored to intended times and do not drift. [D-Schedule]
- If the database is too busy to run a tick, the missed ticks are skipped. The next future tick is scheduled instead. [D-Schedule]
- The guide warns that a tick running past its interval "delays other database work". It says to spread expensive work such as pathfinding across ticks. [D-Tick]
- Scheduled reducers are private. Clients cannot call them. [D-Tick] [D-Upgrade]
- `init` runs once per database, not on each publish. Inserting a second timer row doubles the tick rate. [D-Tick]
- Publishing a new module may briefly interrupt scheduled reducers. [D-Migrate]

### 5.2 What tick rate is realistic

- Verified: 20 Hz is the documented rate. [D-Tick] [D-Godot4]
- Not verified: any minimum interval or timing precision. The schedule page states neither. [D-Schedule]
- Community: a third-party Rust physics crate for SpacetimeDB defaults to 60 Hz. I found no benchmarks for it. [C-Physics]
- Inference: 60 calls a second is far below the engine's transaction throughput. [B-Bench] The risk is not the call rate. It is tick jitter, the per-tick cost of reading and writing every row through the JS binding, and Maincloud cost.
- Inference: because late ticks are skipped, a fixed-step sim must not assume one call equals one step. Run an accumulator inside the reducer: measure elapsed time, run as many 1/60 s steps as are owed, write once. That also lets us schedule at 20 or 30 Hz and still step physics at 60 Hz.

### 5.3 The cost of writing every moving row each tick

- Every update to a public table is sent to its subscribers. The guide says to skip entities that did not change. [D-Tick]
- Each transaction produces at most one update message per client, bundling all changed rows. [D-SubSem] So a tick is one message per client, like our snapshot.
- Updates carry whole rows. Subscription queries cannot project columns. [D-SQL] So the advice is to split tables by how often fields change: position in one table, cargo in another. [D-Perf]
- Not verified: any built-in way to send updates less often than they are written. I found none. The workaround is to write public rows only every third tick, or to tick at 20 Hz with 60 Hz substeps as in 5.2. Inference.
- Not verified: per-row update cost in a TypeScript module. The official benchmark does not measure it. This is the first thing the spike should measure.

### 5.4 How BitCraft does movement

- BitCraft's server code is public under Apache 2.0. It is a SpacetimeDB module in Rust. [BC-Repo]
- Its `player_move` reducer takes an origin, destination, timestamp and duration from the client. The server checks that the distance fits the elapsed time at the player's speed, checks terrain, and records a strike on failure. A fuller validation call is commented out with "TODO: enable this at some point". Nothing in that file advances positions on a tick. [BC-Move]
- So BitCraft movement is client-driven with server-side plausibility checks. Clients animate between reported points.
- The founder said in 2025 that BitCraft does client-side prediction "outside SpacetimeDB". [HN-2025]
- This works for a slow crafting MMO on a hex grid. It is a weaker fit for us. Ship motion has momentum, collisions between ships matter, and cannon hits depend on exact positions. Server-run physics is the right model for our combat. Inference.

### 5.5 Latency

- Transport is WebSocket, so TCP. Our Node spike is the same. No change.
- "Confirmed reads" are on by default since 2.0. The server sends results only once they are durable. The upgrade guide says this "can add slight latency". Clients can opt out with `withConfirmedReads(false)`. [D-Upgrade] [D-TS]
- The company's benchmark reports p50 7.4 ms and p99 11.7 ms end to end on Standalone with durability on. The post says disk fsync sets the floor. [B-Bench]
- Inference: for position updates we would turn confirmed reads off. Losing the last few milliseconds of ship positions in a crash does not matter.
- An input is a reducer call. It is applied at the next tick, as in the Node spike.

## 6. Problem-by-problem fit

| Our problem | Fit | What it gives | What is left to us | Sources |
|---|---|---|---|---|
| Persistence | Solved | All table state is logged and replayed on restart. No save code. | Backups when self-hosting. Deciding what should *not* persist. | [D-FAQ] [D-SelfHost] |
| Accounts and identity | Solved | Stable `Identity` per player. Anonymous tokens out of the box. OIDC for real logins. SpacetimeAuth as a managed provider. | Choosing a provider. The module must check `iss` and `aud` itself. | [D-Auth] |
| Delta sync | Solved | Clients get row inserts, updates and deletes per transaction, in a binary format, into a local cache with callbacks. | Whole-row granularity. Split hot and cold columns into separate tables. | [D-SubSem] [D-SQL] [D-TS] [D-Perf] |
| Interest management | Partial | Documented pattern: a `chunk` column with an index, and the client subscribes to its 3x3 chunks and re-subscribes on crossing. The server only re-checks subscriptions for the old and new chunk. | No spatial index or radius query. Subscription SQL has no arithmetic. The tick must recompute chunks. Big ships seen from far away need a second, coarser grid. | [D-Nearby] [D-SQL] |
| Hiding state (fog, enemy cargo) | Partial | Private tables plus per-caller views. | Chunk subscriptions are "not a security measure": a modified client can subscribe to any chunk of a public table. Per-caller views are computed once per subscriber, and the docs advise against "entities near me" views. Row-level security is "experimental, unstable". | [D-Nearby] [D-Hide] [D-Views] [D-RLS] |
| Client prediction and reconciliation | Not solved | Nothing built in. The client cache holds server state only. | All of it. Requested since March 2025, "on our radar", no tracked roadmap. | [FR-17] [HN-2025] |
| Ownership and permissions | Partial | `ctx.sender` is a verified identity in every reducer. All mutation goes through reducers, so each rule has one place to live. | Writing every check. There is no declarative permission system. | [D-Ctx] [D-Hide] |
| Scaling beyond one process | Partial | One database is one thread by design. Scale-out is many databases: a root plus regions, as BitCraft does. Async messaging between databases shipped in 2.14 for Rust and TypeScript. | Region handoff, cross-region visibility and cross-region transactions are ours. Atomic cross-database transactions are "planned". Self-hosting past one instance needs a commercial licence. | [B-Scale] [GH-Releases] [GH-Licence] |
| Large world storage | Partial | Tiered storage (2.16.1) lets tables page to disk, so a database is not limited to RAM. | New in November 2026. Untested by us. | [GH-Releases] [D-FAQ] |
| Schema migration | Partial | Adding tables, indexes and reducers is automatic. Adding a column at the end with a default is allowed. Clients stay connected through a publish. | Changing or removing a column is forbidden. The fix is a second table and lazy copying in every reducer that touches it. | [D-Migrate] [D-IncMigrate] |
| Extensibility (new entity kinds and systems) | Partial | A new kind is a new table. A new system is a new reducer or a new step in the tick. Client bindings are generated from the schema, so the wire protocol never needs hand editing. | Everything is rows. Rich nested state (a ship with batteries and a hold) is spread over tables and reassembled each tick. Our registry design in `server/world.ts` already gives the "add a kind, add a system" property. | [D-Arch] [D-Perf] |

## 7. Risks

### 7.1 Lock-in

- Adopting it means shaping the game server around tables and reducers. A senior netcode developer called this a serious concern for studios. Community. [HN-2025]
- Our exposure is lower than most, as long as the rules stay in `src/sim` as plain functions. The module would be a wrapper. The Node server is a wrapper too. Inference.
- The client side locks in harder. Generated bindings and the client cache become the client's data layer.

### 7.2 Licence

- One production instance when self-hosting. See 2.3. [GH-Licence]
- The clustered, replicated server is closed source. [B-Scale] If we outgrow one machine, the paths are Maincloud, a commercial licence, or leaving.

### 7.3 Maturity and churn

- Several releases a month, with breaking changes in minor versions. [GH-Releases]
- Community: a commenter who evaluated and rejected it cited feature churn, no long-term-support line and weak migration tooling. [HN-Review]
- The company retracted its own benchmark numbers in May 2026. [B-Bench]
- The client-side prediction request shows how roadmap items can sit. An employee wrote that there is "no public place" to track roadmap progress. [FR-17]

### 7.4 Debugging and testing

- Good news. Since 2.12.0 there is an official unit-test harness for TypeScript and Rust modules. It runs reducers in-process against a real in-memory datastore, under Vitest, with no server. A fresh database takes about a millisecond. [D-UnitTest]
- The harness does not fire scheduled reducers, deliver subscriptions, or run lifecycle reducers. Tests call the tick directly. [D-UnitTest] That is how we would want to test a tick anyway.
- The page lists known issues, including one with index range scans. [D-UnitTest]
- `scripts/sim-check.ts` tests `src/sim` functions and never touches the server. It keeps working whatever we choose. Inference from reading it.
- `scripts/server-check.ts` would be replaced by harness tests plus a few integration tests against a local `spacetime start`.
- Logs come from `spacetime logs`. [D-Databases] Not verified: whether a debugger can attach to a TypeScript module. I found no mention of it.
- Community: an MMO developer argued that logic inside the database makes for poor test and iteration loops. [HN-Review] That comment may predate the test harness.

### 7.5 Reports from people who shipped

- I found no independent post-mortem from a shipped game. The only detailed production account is BitCraft's own. Not verified beyond that.
- BitCraft's team described launch-day performance problems, including a cascading failure from logging while holding a lock. This is from a search-result summary of a podcast. I did not hear the episode. [Search-Podcast]
- Community, 2025: "it works, it's nice", from someone who ran a small MMO with several players. [HN-2025]
- Community: criticism that it ignores the hard parts of game servers (physics, collision, rollback). [HN-2025] [HN-Review]
- Community: asked directly for production reports, the only substantive reply in a 2026 thread came from someone who chose not to use it. [HN-Review]

## 8. What our game would look like on it

A sketch, not tested code. Table and reducer shapes follow [D-Tick], [D-Nearby] and [D-Schedule]. The lifecycle hook names (`clientConnected`) are assumed from the docs' prose and need checking.

### 8.1 Tables

```ts
import { schema, table, t } from 'spacetimedb/server';
import { ScheduleAt } from 'spacetimedb';

// Hot state: written by the tick, sent to nearby clients.
const ship = table({ name: 'ship', public: true }, {
  id: t.u64().primaryKey().autoInc(),
  owner: t.identity().unique(),
  cls: t.u8(),
  x: t.f64(), y: t.f64(), vx: t.f64(), vy: t.f64(),
  heading: t.f64(), angVel: t.f64(),
  rudder: t.f64(), sail: t.f64(), sailNotch: t.u8(),
  aground: t.bool(),
  chunk: t.u32().index('btree'),   // for interest management
  ackSeq: t.u32(),                 // last input applied, for client reconciliation
});

// Cold state: changes on hits and docking only, so it is not resent every tick.
const shipStatus = table({ name: 'ship_status', public: true }, {
  shipId: t.u64().primaryKey(),
  hp: t.u16(), maxHp: t.u16(), sinking: t.f32(),
  mooredHarbor: t.u32(), mooredBerth: t.u8(),
});

// Private: the latest controls from each player. Never sent to clients.
const helm = table({ name: 'helm' }, {
  owner: t.identity().primaryKey(),
  seq: t.u32(), turn: t.f32(), sailNotch: t.u8(),
});

const tickTimer = table({ name: 'tick_timer' }, {
  scheduledId: t.u64().primaryKey().autoInc(),
  scheduledAt: t.scheduleAt(),
});
const tickState = table({ name: 'tick_state' }, {
  id: t.u8().primaryKey(),
  lastTick: t.timestamp(),
  owed: t.f64(),                   // accumulator carried between calls
  tick: t.u64(),
});

// Transient: clients play the splash or the hit, nothing is stored.
const cannonHit = table({ name: 'cannon_hit', public: true, event: true }, {
  x: t.f64(), y: t.f64(), targetShip: t.u64(), damage: t.u16(),
});
```

Later tables follow the same split: `cannonball` (hot, short-lived), `monster` (hot, chunked), `structure` (cold), `storage_stack` keyed by owner entity (cold), `character` (hot, chunked).

### 8.2 Sailing input

```ts
export const setHelm = spacetimedb.reducer(
  { seq: t.u32(), turn: t.f32(), sailNotch: t.u8() },
  (ctx, { seq, turn, sailNotch }) => {
    const h = ctx.db.helm.owner.find(ctx.sender);
    if (!h || seq <= h.seq) return;                       // only ever newer input
    ctx.db.helm.owner.update({
      ...h, seq,
      turn: clamp(turn, -1, 1),
      sailNotch: clamp(Math.round(sailNotch), 0, SAIL_NOTCHES),
    });
  });
```

This is the same rule as the `input` branch in `server/main.ts`. The sender is a verified identity, so there is no socket-to-player map.

### 8.3 The physics tick

```ts
const DT = 1 / 60;

export const tick = spacetimedb.reducer(
  { onSchedule: tickTimer }, { arg: tickTimer.rowType }, (ctx) => {
    const st = ctx.db.tickState.id.find(0)!;
    const elapsed = Number(ctx.timestamp.since(st.lastTick).micros) / 1e6;
    let owed = Math.min(st.owed + elapsed, 0.25);         // same clamp as main.ts
    const steps = Math.floor(owed / DT);
    owed -= steps * DT;

    for (const row of ctx.db.ship.iter()) {
      const h = ctx.db.helm.owner.find(row.owner);
      const s = shipFromRow(row);                         // row -> src/sim Ship
      s.sailNotch = h ? h.sailNotch : 0;
      for (let i = 0; i < steps; i++) {
        stepShip(s, { turn: h ? h.turn : 0 }, DT);        // unchanged src/sim code
        collideShip(s, DT);
      }
      const next = rowFromShip(row, s, h?.seq ?? row.ackSeq);
      if (changed(row, next)) ctx.db.ship.id.update(next); // moored ships cost nothing
    }
    ctx.db.tickState.id.update({ ...st, lastTick: ctx.timestamp, owed, tick: st.tick + BigInt(steps) });
  });
```

- Schedule the timer at 50 ms. Each call then runs three 1/60 s steps and writes each moving ship once. That is 60 Hz physics with 20 Hz updates, the same as the Node spike's snapshot rate.
- If a call is late or skipped, the accumulator catches up. Physics stays on a fixed step.
- Cannonballs, monsters and characters become further loops in the same reducer, in a fixed order. This mirrors the `registerSystem` order in `server/world.ts`.
- Client: subscribe to own ship row, then to `ship` rows `where chunk = c` for the nine surrounding chunks, and re-subscribe on crossing. [D-Nearby] Chunk width must be at least the view distance.
- Prediction: the client steps its own ship with the same `stepShip`, keeps inputs newer than `ackSeq`, and on each server update resets to the server row and replays them. SpacetimeDB supplies `ackSeq` delivery and nothing else.

## 9. Recommendation

### 9.1 The choice

**(b) Keep the Node server and borrow ideas, pending a spike.**

Why not (a) now:

- There is no official client path for a Godot web export. [D-Godot1] [Godot-Web] Betting phase 2 on a 10-star community SDK without testing it is not sound.
- The two things I expect to be hardest in phase 2 are client prediction and the engine client. SpacetimeDB helps with neither. [FR-17]
- 60 Hz physics is outside what the docs demonstrate. [D-Tick]

Why not (c):

- Our fast and slow state are tangled. A cannon hit sinks a ship and spills its hold. A ghost structure draws from a moving ship's cargo. Splitting them across two servers puts a network boundary through the middle of single rules. Inference.
- Two connections, two identity systems and two deploys for a 20-player milestone is more machinery than either pure option.
- A milder variant is worth remembering. The TypeScript SDK runs in Node. [D-TS] The Node server could later use a SpacetimeDB database purely as its persistence and account store. That is an option for the persistence problem, not a reason to adopt it now.

Why (a) stays live:

- It would remove four open problems at once: persistence, identity, delta sync and migration.
- The module would reuse `src/sim`, which was the main thing I expected to rule it out.
- If the client were a plain TypeScript web client instead of an engine, I would recommend (a) outright. The official TypeScript SDK in a browser is the best-supported client there is. [D-TS]

Ideas to borrow whichever way it goes:

- Split entity state into hot and cold parts, and send each on its own schedule. [D-Perf]
- Send row-level changes, not full snapshots. Skip rows that did not change. [D-Tick]
- Chunk-grid interest management: subscribe to 3x3 chunks, overlap old and new sets on crossing. [D-Nearby]
- Transient event messages for hits and effects, separate from state. [D-Event]
- Generate the client's protocol code from one schema, so adding an entity kind never means hand-editing a protocol in two languages. [D-Arch]
- Make every mutation a named, validated command with a verified sender. [D-Reducers]
- An append-only command log plus periodic snapshot is a simple route to persistence for a deterministic sim. [D-FAQ]

Evidence that would move me to (a):

- A Godot web export connects, subscribes and receives 20 Hz updates through either the GDScript SDK or a `JavaScriptBridge` bridge, in Chrome, Firefox and Safari.
- A TypeScript module steps 20 player ships plus about 200 other entities at 60 Hz physics, with tick time comfortably under 5 ms and no skipped ticks over ten minutes.
- Input-to-visible-update latency on a local Standalone is no worse than the Node spike.
- The row-mapping wrapper for ships comes out small, and the shape clearly extends to characters and monsters.
- Or: the engine decision changes to Unity, or to a TypeScript client.

Evidence that would close the question in favour of (b):

- Neither Godot web path works without patching the SDK.
- Tick time or jitter is poor at 60 Hz, or per-row overhead dominates.
- Clockwork Labs confirms the licence reading in 2.3 is stricter than I assumed.

### 9.2 The spike: three days, hard stop

Day 1, server. No engine involved.

- `spacetime start` locally. Write the module in section 8: `ship`, `helm`, `tickTimer`, `tickState`, the `setHelm` reducer and the tick. Import `stepShip` and `collideShip` from `src/sim` unchanged.
- Write two harness tests with Vitest: a ship under full sail reaches top speed, and stale input is ignored. [D-UnitTest]
- Record: lines of wrapper code, and anything in `src/sim` that had to change.

Day 2, load and feel.

- A Node script using the TypeScript SDK connects 20 bot clients that steer at random. Add 200 dummy drifting entities to stand in for monsters and cannonballs.
- Measure for ten minutes: tick duration, ticks skipped, updates per second received per client, bytes per second per client, input-to-update latency with confirmed reads off.
- Hook the existing Vite browser prototype to the TypeScript SDK and sail one ship with prediction using the shared `stepShip`. Judge how it feels with 100 ms of artificial latency.
- Add chunk subscriptions and sail across a boundary. Check for pop-in or dropped ships.

Day 3, the Godot web client.

- Godot 4 project, web export, one ship sprite. Try the community GDScript SDK first: connect, subscribe, call `setHelm`, draw ships. Test with threads disabled in the export.
- If that fails by midday, try the bridge: load the TypeScript SDK in the page and pass row updates into Godot through `JavaScriptBridge`.
- Test Chrome, Firefox and Safari.

Decide on the evidence listed in 9.1. If day 3 fails on both paths, stop. The answer is (b) and the day 1 and 2 numbers stay on file for when the client story improves.

## 10. Conflicts and gaps

Things I could not confirm:

- **The TypeScript module reference page.** `/docs/modules/typescript` returned empty when I fetched it. So I have no documented list of which JavaScript globals (timers, `Date.now`, `Math.random`) exist inside a module, or how npm dependencies are bundled. The "left beta with 2.0" statement comes from a mirror of the release notes. [Mirror-2.0.1]
- **Whether the community GDScript SDK works in a web export.** One store listing claims it. The repo README is silent. [C-GDStore] [C-GDRepo]
- **Whether anyone has bridged Godot web to the TypeScript SDK.** I found no example. It is my proposal.
- **Scheduled reducer precision and minimum interval.** Not documented. [D-Schedule]
- **The reducer CPU budget.** Release notes confirm reducers are aborted for exceeding one. [GH-Releases] No page states the figure.
- **Throttling update send rate separately from write rate.** I found no such feature. Absence is not proof.
- **Per-row update cost in a TypeScript module.** Not benchmarked anywhere I found.
- **Whether tiered storage and async inter-database communication work on self-hosted Standalone.** Both appear in the open repo's release notes. [GH-Releases] The scaling post does not say which edition gets them. [B-Scale] Object-storage tables are described for Maincloud. [D-FAQ]
- **Maincloud regions.** Not stated. [D-Maincloud]
- **BitCraft's region layout and tick rates.** The scaling post confirms a root database plus region databases. [B-Scale] It gives no player counts. I read only one source file of the BitCraft repo. [BC-Move]
- **The licence meaning of "instance".** Not defined in the text I read. [GH-Licence]
- **Debugger support for TypeScript modules.** Not mentioned in any page I read.
- **Independent production post-mortems.** None found.

Conflicts between sources:

- The reducers page says multiple reducers "may run concurrently in separate environments". [D-Reducers] The scaling post says each database is single-threaded by design. [B-Scale] I read the first as a warning about instance reuse and the second as the actual execution model.
- The language-support page lists four client SDKs and omits Godot. [D-Lang] The tutorials and the v2.3.0 notes call Godot officially supported. [D-Godot1] [GH-v2.3.0] The Godot SDK is a packaging of the C# SDK, which explains it.
- TypeScript versus Rust speed flipped between the original and revised benchmarks. [B-Bench] Do not plan around either number.
- Community comments about a global lock and a 50 ms durability window come from a critical article that the founder disputes. [HN-Review] I did not read the article itself and have not used those claims.

## Sources

Official documentation (spacetimedb.com/docs), read 2026-12-02:

- [D-Lang] Language Support: https://spacetimedb.com/docs/intro/language-support
- [D-Arch] Key Architecture: https://spacetimedb.com/docs/intro/key-architecture
- [D-FAQ] FAQ: https://spacetimedb.com/docs/intro/faq
- [D-Upgrade] Upgrade 1.0 to 2.0: https://spacetimedb.com/docs/upgrade
- [D-Databases] The Database Module: https://spacetimedb.com/docs/databases
- [D-Reducers] Reducers: https://spacetimedb.com/docs/functions/reducers
- [D-Ctx] Reducer Context: https://spacetimedb.com/docs/functions/reducers/reducer-context
- [D-Proc] Procedures: https://spacetimedb.com/docs/functions/procedures
- [D-Views] Views: https://spacetimedb.com/docs/functions/views
- [D-Tx] Transactions and Atomicity: https://spacetimedb.com/docs/databases/transactions-atomicity
- [D-Migrate] Automatic Migrations: https://spacetimedb.com/docs/databases/automatic-migrations
- [D-IncMigrate] Incremental Migrations: https://spacetimedb.com/docs/databases/incremental-migrations
- [D-Schedule] Schedule Tables: https://spacetimedb.com/docs/tables/schedule-tables
- [D-Event] Event Tables: https://spacetimedb.com/docs/tables/event-tables
- [D-Perf] Performance Best Practices: https://spacetimedb.com/docs/tables/performance
- [D-SubSem] Subscription Semantics: https://spacetimedb.com/docs/clients/subscriptions/semantics
- [D-SQL] SQL Reference: https://spacetimedb.com/docs/reference/sql
- [D-RLS] Row Level Security: https://spacetimedb.com/docs/how-to/rls
- [D-Auth] Authentication: https://spacetimedb.com/docs/core-concepts/authentication
- [D-TS] TypeScript client reference: https://spacetimedb.com/docs/clients/typescript
- [D-CSharp] C# client reference: https://spacetimedb.com/docs/clients/c-sharp
- [D-Godot1] Godot tutorial part 1: https://spacetimedb.com/docs/tutorials/godot/part-1
- [D-Godot4] Godot tutorial part 4 (Blackholio movement): https://spacetimedb.com/docs/tutorials/godot/part-4
- [D-Unity1] Unity tutorial part 1: https://spacetimedb.com/docs/tutorials/unity/part-1
- [D-Tick] Run a fixed-rate game tick: https://spacetimedb.com/docs/how-to/games/fixed-rate-game-tick
- [D-Nearby] Only sync what's near the player: https://spacetimedb.com/docs/how-to/games/sync-nearby-entities
- [D-Hide] Hide information from players: https://spacetimedb.com/docs/how-to/games/hide-information
- [D-UnitTest] Unit Test Modules: https://spacetimedb.com/docs/how-to/unit-testing
- [D-SelfHost] Self-hosting: https://spacetimedb.com/docs/how-to/deploy/self-hosting
- [D-Maincloud] Maincloud: https://spacetimedb.com/docs/how-to/deploy/maincloud
- Docs index used to find pages: https://spacetimedb.com/llms.txt

Other official SpacetimeDB pages:

- [Pricing] https://spacetimedb.com/pricing
- [Limits] https://spacetimedb.com/limits
- [B-Bench] "Let's talk about benchmarks", 14 May 2026: https://spacetimedb.com/blog/benchmarking
- [B-Scale] "Ok, but does it scale?", 3 Sep 2026: https://spacetimedb.com/blog/how-does-spacetime-scale
- [FR-17] Feature request "Client-side prediction": https://spacetimedb.com/features/requests/17

Official GitHub:

- [GH-Repo] https://github.com/clockworklabs/SpacetimeDB
- [GH-Releases] https://github.com/clockworklabs/SpacetimeDB/releases
- [GH-v2.0.0] https://github.com/clockworklabs/SpacetimeDB/releases/tag/v2.0.0
- [GH-v2.3.0] https://github.com/clockworklabs/SpacetimeDB/releases/tag/v2.3.0
- [GH-Licence] https://raw.githubusercontent.com/clockworklabs/SpacetimeDB/master/LICENSE.txt
- [GH-WebGL] Issue search for "WebGL" (titles and states only): https://github.com/clockworklabs/SpacetimeDB/issues?q=is%3Aissue+WebGL
- [GH-4959] C# SDK error in Unity 6 web builds: https://github.com/clockworklabs/SpacetimeDB/issues/4959
- [GH-2699] "Spacetimedb in browser": https://github.com/clockworklabs/SpacetimeDB/issues/2699
- [Mirror-2.0.1] v2.0.1 release notes as mirrored by newreleases.io: https://newreleases.io/project/github/clockworklabs/SpacetimeDB/release/v2.0.1
- [BC-Repo] BitCraft server source: https://github.com/clockworklabs/BitCraftPublic
- [BC-Move] BitCraft `player_move` reducer: https://raw.githubusercontent.com/clockworklabs/BitCraftPublic/master/BitCraftServer/packages/game/src/game/handlers/player/player_move.rs

Godot:

- [Godot-Web] Exporting for the Web, Godot 4.7 docs: https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html

Community:

- [C-GDStore] Community GDScript SDK, Godot Asset Store listing: https://store.godotengine.org/asset/plaught-armor/spacetimedb-sdk/
- [C-GDRepo] Its repository: https://github.com/plaught-armor/Godot-SpacetimeDB-SDK
- [HN-2025] Hacker News thread, April 2025: https://news.ycombinator.com/item?id=43631822
- [HN-Review] Hacker News thread on "SpacetimeDB: a short technical review", about Aug-Sep 2026: https://news.ycombinator.com/item?id=49378933

Seen only as search-result summaries (page text not read, treat as unverified):

- [Search-Podcast] Developer Voices, "Building the SpacetimeDB Database, Game-First (with Tyler Cloutier)": https://zencastr.com/z/TEsVoQVS
- [C-Berigame] A 600 ms tick loop and its free-tier cost: https://github.com/aj47/berigame/pull/90
- [C-Physics] Third-party `spacetime_physics` crate, 60 Hz default: https://lib.rs/crates/spacetime_physics

# Barangay FireSim — Godot 4 (Forward+) Starter Project

Ready-to-open single-player vertical slice with a **multiplayer-ready (`InputCommand → WorldSim`)** architecture.

## Quickstart
1. Open **Godot 4.3+** (standard GDScript build, no .NET SDK required).
2. Click **Import** and select `godot/project.godot`.
3. Wait a few seconds for `sky_2k.hdr` and `soldier.glb` to import, then press **F5** to play!

## Controls
- **Click** — Lock mouse camera (`Esc` to release)
- **WASD** — Move · **Shift** — Sprint · **C** — Crouch · **Space** — Jump
- **LMB** — Melee punch (in Melee mode) / Rifle shot (in Deathmatch mode)
- **RMB** — Aim stance
- **E** — Open / close nearby house door
- **M** — Toggle **Melee Brawl** / **Deathmatch**

## Architecture & Migration Map (from Three.js `engine/`)
| Three.js Repo File | Godot 4 Equivalent |
| --- | --- |
| `public/assets/hdri/sky_2k.hdr` | `godot/assets/hdri/sky_2k.hdr` (wired into `WorldEnvironment` + SDFGI) |
| `public/assets/models/soldier.glb` | `godot/assets/models/soldier.glb` (18 clips driven in `fighter_controller.gd`) |
| `deathmatch.js` (state & wall rules) | `godot/scripts/sim/world_sim.gd` (Autoload authority, ready for `ENetMultiplayerPeer`) |
| `deathmatch.js` (AI pathing) | `godot/scripts/fighter/fighter_ai.gd` (native `NavigationAgent3D` through doorways!) |
| `engine/destruction.js` | `godot/scripts/world/destructible_wall.gd` (triggers NavMesh rebake on breach) |
| `building.js` (hinged doors) | `godot/scripts/world/house_door.gd` |

## Turning on Multiplayer Later
Because `FighterController` only consumes `InputCommand` and `WorldSim.is_authority()` guards all damage/kills/destruction:
1. Create an `ENetMultiplayerPeer` (Host / Join) in a lobby script.
2. Send `InputCommand.to_dict()` via `@rpc("any_peer", "unreliable_ordered")` from clients to the host.
3. Attach `MultiplayerSynchronizer` to `FighterController` (syncing `global_position`, `rotation`, `hp`, `_current_anim`) and `MultiplayerSpawner` for fighters/projectiles.

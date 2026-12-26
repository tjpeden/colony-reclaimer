# Colony Reclaimer

**Play Now:** [https://colony-reclaimer.vercel.app](https://colony-reclaimer.vercel.app)

A 3D first-person sci-fi incremental building game built with **Three.js**, **TypeScript**, **Vite**, and procedurally generated **Blender** `.glb` assets.

Clear collapsed ruins with your Disassembly Beam, refine raw salvage into structural blocks, manage your outpost's lunar power grid, automate extractors, mass launchers, and helper drones, and rebuild all **18 structures (980 blocks)** to launch the **Sector 04 Starship** into orbit.

## Highlights
- **Ruin-to-Blueprint Loop:** Wreckage physically sits atop holographic building pads—disassemble ruins to clear foundations and gather raw salvage.
- **4-Tier Refining Pipeline:** Raw Scrap → Hull Plates, Silica Shards → Glass Panels, Copper Coils → Copper Conduits, Reactor Cores → Gold Trim.
- **Living Power Grid:** Emergency RTG, 240 MWh Battery Bank surge buffer, Solar Array (+180 MW), Solar Floodlight Pylons, and Fusion Reactor (+380 MW) with drain, proportional throttling, and surplus overclock.
- **Visible Physical Automation:** 4 Deep-Core Ore Extractors, 4 Low-G Mass Launchers + 10 Catch Pads (with mid-air catch!), and autonomous Salvage & Builder Drones.
- **Mag-Glove & Orbital Carry Cloud:** 5 upgrade tracks (Split Beam, Auto-Magnet Cloud, Stream/Burst Placement, Low-G Thrusters, Automation), Mag-Filter, and procedural Web Audio synth.
- **100% Endgame Finale:** Complete all 18 structures and interact with the Orbital Drydock Starship to trigger the 3D liftoff cinematic, shareable run stats card, Sandbox mode, and timed replay runs.

## Controls
| Key | Action |
| --- | --- |
| `W A S D` | Move |
| `Space` | Low-G Jump / Suit Thrusters (Lv 3+) |
| `LMB` | Disassembly Beam / Feed Hopper / Place Blocks |
| `RMB` | Mag-Vacuum into Orbital Cloud |
| `F` / `Scroll` / `0`–`8` | Mag-Filter (All / Raw / Blocks / Specific Material) |
| `Q` / `Shift+Q` | Drop 1 / Drop Matching Stack |
| `X` | Purge Non-Filter Items |
| `E` | Interact (Terminal / Hopper / Launcher Route / Starship Launch) |
| `Tab` | Open Suit Upgrade Terminal (once Battery Bank is online) |
| `L` | Replay Starship Launch (in 100% Sandbox) |

## Run Locally
```bash
npm install
npm run dev
```

Build for production:
```bash
npm run build
```

## 3D Assets
All 13 `.glb` models in `src/assets/models/` are generated headlessly via Blender from [`scripts/generate_assets.py`](scripts/generate_assets.py). See [`ASSETS.md`](ASSETS.md) for regeneration instructions.

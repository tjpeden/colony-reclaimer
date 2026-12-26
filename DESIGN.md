# Colony Reclaimer — Design Document

A 3D first-person sci-fi incremental building game in Three.js + TypeScript.

## Core Pillars
1. **Functional Architecture:** Every structure you reconstruct brick-by-brick comes online and expands your outpost's power, refining capabilities, or automation.
2. **Ruin-to-Blueprint Loop:** Collapsed wreckage physically sits on top of holographic building pads. Disassembling the ruin clears the foundation and supplies the raw salvage to rebuild it.
3. **Visible Physical Logistics:** Scrap chunks, printed blocks, Orbital Carry Cloud halos, and autonomous drones physically move every piece in 3D space.
4. **Qualitative Mag-Glove Progression:** Upgrades shift *how* you play (Split Disassembly Beam, Auto-Magnet Orbital Halo, Hold-to-Stream & Multi-Nozzle Placement, Low-G Jump Thrusters).

## Milestone 1 (Current Playable Prototype)
- Low-gravity lunar crater with sculpted terrain, starfield, Earthrise, and central landing hub.
- **Disassembly Beam** that fractures physical hull wreckage and silica crystal outcrops into bouncy low-G chunks.
- **Orbital Carry Cloud** that pulls raw salvage and printed bricks into spinning rings around the player.
- **Material Pipeline:** Raw Scrap → Matter Reclaimer → Hull Plates; Silica Shards → Silica Press → Glass Panels.
- **Functional Outpost Structures (Non-Linear):**
  - **Battery Bank** (Hull) → Powers the Suit Upgrade Terminal + hub lighting.
  - **Silica Press** (Hull) → Activates Glass Panel refining.
  - **Solar Array** (Hull + Glass) → 2x Reclaimer/Press overclock + major power.
  - **Drone Hangar** (Hull + Glass) → Launches autonomous Salvage & Builder Drones.
  - **2x Floodlight Pylons** (Hull + Glass) → Crater spotlights + processing speed bonuses.

## Planned Milestone 2
- **Conduit Mill** & **Tier 2B Copper Conduits** + **Tier 3 Gold/Core Trim**.
- **Mass Launchers & Catch Pads** firing glowing brick arcs across the crater in low-G.
- **Bio-Dome** (sealing atmosphere & blooming lush flora inside the crater).
- **Orbital Comm Spire** (towering sector centerpiece + orbital drop pods).

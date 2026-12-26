# Blender → Three.js Asset Guide (`ASSETS.md`)

**Colony Reclaimer** automatically discovers any `.glb` file dropped into [`src/assets/models/`](src/assets/models/). If a model isn't present, the game seamlessly falls back to its built-in procedural mesh—so you can replace assets one by one at your own pace and immediately see changes in `npm run dev`.

---

## Blender Export Settings (glTF 2.0)

In Blender: **File → Export → glTF 2.0 (.glb/.gltf)**
1. **Format:** `glTF Binary (.glb)`
2. **Transform:** Check **+Y Up** (default in Blender's glTF exporter).
3. **Include:** Check **Selected Objects** (if your `.blend` file has lights/cameras/other props).
4. **Data → Mesh:** Check **Apply Modifiers** and **Normals**.
5. **Material:** Use **Principled BSDF** (`Base Color`, `Metallic`, `Roughness`, `Emission`). Emissive values > `0.8` will automatically pick up the game's selective Bloom glow!
6. **Apply Scale before exporting:** In Blender Object Mode, press `Ctrl+A` → **All Transforms** so scale is `(1, 1, 1)`.

---

## Supported Filenames & Exact Dimensions (in Blender Meters)

### 1. Modular Building Bricks *(Highest visual impact — replaces hundreds of bricks at once!)*
Keep brick meshes **centered at `(0, 0, 0)`**, low-poly (~50–400 tris), and sized to **`0.68m (X) × 0.44m (Y) × 0.68m (Z)`** *(in Blender's Z-up viewport before export: `X=0.68m`, `Y=0.68m`, `Z=0.44m`)*.

| Filename | Replaces | Tips |
|---|---|---|
| `hull_brick.glb` | All Hull Plate slots | Beveled armor block, recessed panel seams, corner rivets |
| `glass_brick.glb` | All Glass Panel slots | Framed geodesic/viewport pane; engine applies translucent glass PBR |
| `conduit_brick.glb` | All Copper Conduit slots | Ribbed copper busbar / glowing coil housing |
| `gold_brick.glb` | All Gold Trim slots | Chamfered gilded architectural trim / crown block |

*(Note: Brick `.glb` files contribute their **geometry** to the game's `InstancedMesh` pipeline so 1,000+ bricks stay at 60 FPS with full bloom & shadows.)*

---

### 2. First-Person Viewmodel
| Filename | Target Size | Pivot / Orientation |
|---|---|---|
| `mag_glove.glb` | ~`0.16m × 0.14m × 0.42m` | Pivot at wrist/center; emitter nozzle pointing along **`-Z`** in glTF (`+Y` in Blender) |

---

### 3. Hero Machines & Drones
| Filename | Target Size | Pivot / Orientation |
|---|---|---|
| `drone.glb` | ~`1.0m` diameter × `0.55m` tall | Centered at `(0, 0, 0)`; front sensor facing **`+Z`** |
| `launcher.glb` | ~`1.6m` base × `1.8m` tall | Origin at ground `(0, 0, 0)` |
| `reclaimer.glb` | ~`2.4m × 1.8m × 1.8m` | Origin at ground `(0, 0, 0)` |

---

### 4. Wreckage & Ore Nodes
Keep origin centered at `(0, 0, 0)`, roughly **`1.2m – 1.6m`** across:
- `hull_wreck.glb` — Twisted hull girder / broken bulkhead panel
- `silica_cluster.glb` — Faceted cyan lunar crystal cluster
- `copper_coil.glb` — Tangled copper conduit spool / radiator wreckage
- `reactor_pod.glb` — Cracked golden hexagonal reactor core

---

## Quick Verification Workflow
1. Run `npm run dev` in `/Users/tjp/code/projects/colony-reclaimer`.
2. Export e.g. `hull_brick.glb` directly into `src/assets/models/hull_brick.glb`.
3. Refresh the browser tab (check DevTools console for `[AssetLoader] Loaded custom Blender models: hull_brick`).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LoadedAssets } from '../assets/assetLoader';
import { BlockMaterial, BrickSlot, BuildingDefinition, BuildingId } from '../game/types';
import { createBrickTextureSet, createHologramMaterial } from '../render/visuals';
import { getTerrainHeight } from './crater';
import { BUILDING_SITES } from './layout';
import { WreckageManager } from './wreckage';

const BRICK_W = 0.68;
const BRICK_H = 0.44;
const BRICK_D = 0.68;

interface SlotHitResult {
  slot: BrickSlot;
  building: BuildingDefinition;
  distance: number;
}

export class BlueprintManager {
  public readonly buildings: BuildingDefinition[] = [];
  public readonly allSlots: BrickSlot[] = [];
  private readonly scene: THREE.Scene;

  private readonly solidMeshes: Record<BlockMaterial, THREE.InstancedMesh>;
  private readonly ghostMeshes: Record<BlockMaterial, THREE.InstancedMesh>;
  private readonly ghostBlockedMesh: THREE.InstancedMesh;
  private readonly hologramMaterials: THREE.ShaderMaterial[] = [];
  private readonly highlightMesh: THREE.Mesh;

  private readonly dummy = new THREE.Object3D();
  private readonly guideBeacons = new Map<BuildingId, THREE.Mesh>();
  private readonly placedCountByBuilding = new Map<BuildingId, number>();
  private readonly animatingSlotIds = new Set<number>();
  private readonly tmpSphere = new THREE.Sphere();
  private readonly tmpToSlot = new THREE.Vector3();
  private readonly tmpClosest = new THREE.Vector3();
  public readonly batteryCells: THREE.Mesh[] = [];
  public batteryLight: THREE.PointLight | null = null;
  public fusionTokamak: THREE.Object3D | null = null;
  public readonly starshipOrigin = new THREE.Vector3();
  public readonly starshipConsolePos = new THREE.Vector3();
  public starshipEngineLight: THREE.PointLight | null = null;
  private starshipConsoleScreenMat: THREE.MeshStandardMaterial | null = null;
  private starshipFxPivot: THREE.Group | null = null;
  private readonly starshipPlumes: { mesh: THREE.Mesh; baseZ: number }[] = [];
  private readonly starshipNozzleLocalOffsets: THREE.Vector3[] = [];
  private readonly starshipLaunchOffset = new THREE.Vector3();
  private starshipPitchX = 0;
  private starshipLaunched = false;
  private starshipVisible = true;
  private readonly tmpRel = new THREE.Vector3();
  private readonly xAxis = new THREE.Vector3(1, 0, 0);
  private nextSlotId = 1;
  private hoveredSlotId = -1;
  private obstructedSet = new Set<number>();
  private lastObstructionCheck = 0;
  private lastRefreshTime = -1;
  private instancesDirty = true;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.createBuildings();

    const total = this.allSlots.length;
    const brickGeo = new RoundedBoxGeometry(BRICK_W, BRICK_H, BRICK_D, 2, 0.045);

    const hullMaps = createBrickTextureSet('hull');
    const glassMaps = createBrickTextureSet('glass');
    const conduitMaps = createBrickTextureSet('conduit');
    const goldMaps = createBrickTextureSet('gold');

    // Solid PBR instanced meshes with beveled geometry + procedural sci-fi panel maps
    this.solidMeshes = {
      hull: new THREE.InstancedMesh(
        brickGeo,
        new THREE.MeshStandardMaterial({
          map: hullMaps.map,
          bumpMap: hullMaps.bumpMap,
          bumpScale: 0.03,
          roughnessMap: hullMaps.roughnessMap,
          roughness: 0.52,
          metalness: 0.72,
          envMapIntensity: 1.15,
        }),
        total
      ),
      glass: new THREE.InstancedMesh(
        brickGeo,
        new THREE.MeshStandardMaterial({
          map: glassMaps.map,
          bumpMap: glassMaps.bumpMap,
          bumpScale: 0.02,
          roughnessMap: glassMaps.roughnessMap,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.92,
          roughness: 0.14,
          metalness: 0.35,
          envMapIntensity: 1.5,
          transparent: true,
          opacity: 0.84,
        }),
        total
      ),
      conduit: new THREE.InstancedMesh(
        brickGeo,
        new THREE.MeshStandardMaterial({
          map: conduitMaps.map,
          bumpMap: conduitMaps.bumpMap,
          bumpScale: 0.04,
          roughnessMap: conduitMaps.roughnessMap,
          emissive: 0xea580c,
          emissiveIntensity: 1.15,
          roughness: 0.32,
          metalness: 0.84,
          envMapIntensity: 1.3,
        }),
        total
      ),
      gold: new THREE.InstancedMesh(
        brickGeo,
        new THREE.MeshStandardMaterial({
          map: goldMaps.map,
          bumpMap: goldMaps.bumpMap,
          bumpScale: 0.03,
          roughnessMap: goldMaps.roughnessMap,
          emissive: 0xd97706,
          emissiveIntensity: 1.05,
          roughness: 0.22,
          metalness: 0.95,
          envMapIntensity: 1.6,
        }),
        total
      ),
    };

    for (const key of ['hull', 'glass', 'conduit', 'gold'] as BlockMaterial[]) {
      this.solidMeshes[key].castShadow = true;
      this.solidMeshes[key].receiveShadow = true;
    }

    // Animated hard-light scanline hologram ghost meshes
    const ghostHullMat = createHologramMaterial(0x60a5fa, 0.24);
    const ghostGlassMat = createHologramMaterial(0x22d3ee, 0.28);
    const ghostConduitMat = createHologramMaterial(0xfb923c, 0.28);
    const ghostGoldMat = createHologramMaterial(0xfde047, 0.3);
    const ghostBlockedMat = createHologramMaterial(0xf87171, 0.34);
    this.hologramMaterials.push(
      ghostHullMat,
      ghostGlassMat,
      ghostConduitMat,
      ghostGoldMat,
      ghostBlockedMat
    );

    this.ghostMeshes = {
      hull: new THREE.InstancedMesh(brickGeo, ghostHullMat, total),
      glass: new THREE.InstancedMesh(brickGeo, ghostGlassMat, total),
      conduit: new THREE.InstancedMesh(brickGeo, ghostConduitMat, total),
      gold: new THREE.InstancedMesh(brickGeo, ghostGoldMat, total),
    };

    this.ghostBlockedMesh = new THREE.InstancedMesh(brickGeo, ghostBlockedMat, total);

    this.highlightMesh = new THREE.Mesh(
      new THREE.BoxGeometry(BRICK_W * 1.07, BRICK_H * 1.07, BRICK_D * 1.07),
      new THREE.MeshBasicMaterial({
        color: 0x5eead4,
        wireframe: true,
        transparent: true,
        opacity: 0.95,
      })
    );
    this.highlightMesh.visible = false;

    for (const key of ['hull', 'glass', 'conduit', 'gold'] as BlockMaterial[]) {
      this.solidMeshes[key].frustumCulled = false;
      this.ghostMeshes[key].frustumCulled = false;
      this.scene.add(this.solidMeshes[key]);
      this.scene.add(this.ghostMeshes[key]);
    }
    this.ghostBlockedMesh.frustumCulled = false;
    this.scene.add(this.ghostBlockedMesh);
    this.scene.add(this.highlightMesh);

    this.refreshInstances(0);
  }

  private addSlot(
    building: BuildingDefinition,
    localX: number,
    localY: number,
    localZ: number,
    material: BlockMaterial,
    layer: number,
    rotY = 0,
    scale = new THREE.Vector3(1, 1, 1)
  ): void {
    const pos = new THREE.Vector3(
      building.center.x + localX,
      building.center.y + localY + BRICK_H * 0.5,
      building.center.z + localZ
    );
    const key = `${Math.round(localX * 100)},${Math.round(localY * 100)},${Math.round(localZ * 100)}:${material}`;
    const slot: BrickSlot = {
      id: this.nextSlotId++,
      key,
      buildingId: building.id,
      position: pos,
      scale,
      rotationY: rotY,
      material,
      placed: false,
      reservedByDrone: false,
      placedAt: -10,
      layer,
    };
    building.slots.push(slot);
    this.allSlots.push(slot);
  }

  /** Places a brick in machine-local coordinates rotated cleanly around the building's center. */
  private addRotatedSlot(
    building: BuildingDefinition,
    localX: number,
    localY: number,
    localZ: number,
    rotY: number,
    material: BlockMaterial,
    layer: number
  ): void {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const rx = localX * cos + localZ * sin;
    const rz = -localX * sin + localZ * cos;
    this.addSlot(building, rx, localY, rz, material, layer, rotY);
  }

  /**
   * Builds a clean open-ended industrial gantry bay aligned with an internal processor machine:
   * - Side pillars at gz = ±2.5 (±1.80m) leave generous clearance around the ±0.98m chassis
   * - Open -X (Hopper) and +X (Output Tray) ends ensure zero clipping
   * - Roof arch at layer 6 (2.82m underside) cleanly clears the 2.45m spinning top core
   */
  private buildProcessorGantry(
    b: BuildingDefinition,
    rotY: number,
    sx: number,
    sy: number,
    sz: number,
    style: 'hull_only' | 'hull_glass' | 'hull_conduit_glass'
  ): void {
    const gzSides = [-2.5, 2.5];
    const gzRoof = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];

    // 4 corner gantry columns (layers 0..5)
    for (const gx of [-2, 2]) {
      for (const gz of gzSides) {
        for (let layer = 0; layer <= 5; layer++) {
          const mat: BlockMaterial =
            style === 'hull_conduit_glass' && (layer === 3 || layer === 4) ? 'conduit' : 'hull';
          this.addRotatedSlot(b, gx * sx, layer * sy, gz * sz, rotY, mat, layer);
        }
      }
    }

    // Low side curb walls + central viewing pillar (layers 0..1)
    for (const gz of gzSides) {
      for (const gx of [-1, 0, 1]) {
        this.addRotatedSlot(b, gx * sx, 0, gz * sz, rotY, 'hull', 0);
        if (gx === 0) {
          const midMat: BlockMaterial = style === 'hull_only' ? 'hull' : 'glass';
          this.addRotatedSlot(b, gx * sx, 1 * sy, gz * sz, rotY, midMat, 1);
        }
      }
    }

    // Twin elevated transverse roof arch beams (layer 6, spanning full width at gx = -2 and +2)
    for (const gx of [-2, 2]) {
      for (const gz of gzRoof) {
        const isCenterSpan = Math.abs(gz) < 1;
        const mat: BlockMaterial =
          style === 'hull_conduit_glass' && Math.abs(gz) === 1.5
            ? 'conduit'
            : style !== 'hull_only' && isCenterSpan
              ? 'glass'
              : 'hull';
        this.addRotatedSlot(b, gx * sx, 6 * sy, gz * sz, rotY, mat, 6);
      }
    }

    // Top skylight spine linking the front and rear gantry arches (layer 6)
    for (const gx of [-1, 0, 1]) {
      for (const gz of [-0.5, 0.5]) {
        const mat: BlockMaterial = style === 'hull_only' ? 'hull' : 'glass';
        this.addRotatedSlot(b, gx * sx, 6 * sy, gz * sz, rotY, mat, 6);
      }
    }
  }

  private createPadBase(
    center: THREE.Vector3,
    radius: number,
    accentHex: number,
    buildingId?: BuildingId
  ): void {
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius + 0.35, 0.24, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, metalness: 0.35 })
    );
    pad.position.set(center.x, center.y - 0.1, center.z);
    pad.receiveShadow = true;
    this.scene.add(pad);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius - 0.15, 0.055, 6, 8),
      new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.55 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = Math.PI / 8;
    ring.position.set(center.x, center.y + 0.04, center.z);
    this.scene.add(ring);

    // Subtle vertical holographic guide beacon so unfinished landmarks read clearly across the grand crater
    if (buildingId) {
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.28, 18, 8, 1, true),
        new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beacon.position.set(center.x, center.y + 9.2, center.z);
      this.scene.add(beacon);
      this.guideBeacons.set(buildingId, beacon);
    }
  }

  private createBuildings(): void {
    const sx = BRICK_W + 0.04;
    const sy = BRICK_H + 0.03;
    const sz = BRICK_D + 0.04;

    // Register PointLights always-visible at intensity=0 to keep NUM_POINT_LIGHTS constant
    // (toggling PointLight.visible forces synchronous WebGL shader recompilation across the scene!)
    const registerCompletionLight = (
      b: BuildingDefinition,
      color: number,
      intensity: number,
      distance: number,
      x: number,
      y: number,
      z: number
    ): THREE.PointLight => {
      const light = new THREE.PointLight(color, 0, distance);
      light.position.set(x, y, z);
      this.scene.add(light);
      b.onCompleteLights.push({ light, intensity });
      return light;
    };

    // 1. BATTERY BANK (Tier 1 Hull — East of Hub)
    {
      const { x: cx, z: cz } = BUILDING_SITES.battery_bank;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'battery_bank',
        name: 'Battery Bank',
        subtitle: 'Powers Upgrade Terminal & Outpost Grid',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 3.4,
        rewardCredits: 90,
        rewardPower: 0,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 3.4, 0x34d399, b.id);

      for (let layer = 0; layer < 4; layer++) {
        for (let gx = -1; gx <= 2; gx++) {
          for (let gz = -1; gz <= 1; gz++) {
            const isEdge = gx === -1 || gx === 2 || gz === -1 || gz === 1;
            if (layer === 0 && isEdge) {
              this.addSlot(b, (gx - 0.5) * sx, layer * sy, gz * sz, 'hull', layer);
            } else if ((layer === 1 || layer === 2) && (gx === -1 || gx === 2 || gz === -1)) {
              this.addSlot(b, (gx - 0.5) * sx, layer * sy, gz * sz, 'hull', layer);
            } else if (layer === 3 && isEdge) {
              this.addSlot(b, (gx - 0.5) * sx, layer * sy, gz * sz, 'hull', layer);
            }
          }
        }
      }

      const coreGroup = new THREE.Group();
      for (let i = 0; i < 2; i++) {
        const cell = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 1.55, 10),
          new THREE.MeshStandardMaterial({
            color: 0x34d399,
            emissive: 0x10b981,
            emissiveIntensity: 2.2,
          })
        );
        cell.position.set(cx + (i === 0 ? -0.35 : 0.35), cy + 0.9, cz + 0.15);
        coreGroup.add(cell);
        this.batteryCells.push(cell);
      }
      this.batteryLight = registerCompletionLight(b, 0x34d399, 2.8, 16, cx, cy + 2.4, cz);
      coreGroup.visible = false;
      this.scene.add(coreGroup);
      b.onCompleteMeshes.push(coreGroup);
      this.buildings.push(b);
    }

    // 2. SILICA GLASS PRESS (Tier 1 Hull — West of Hub, aligned to rotationY = 0)
    {
      const { x: cx, z: cz } = BUILDING_SITES.silica_press;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'silica_press',
        name: 'Silica Glass Press',
        subtitle: 'Refines Silica Shards into Glass Panels',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 4.3,
        rewardCredits: 95,
        rewardPower: 25,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 4.3, 0x38bdf8, b.id);
      this.buildProcessorGantry(b, 0, sx, sy, sz, 'hull_only');
      this.buildings.push(b);
    }

    // 3. CONDUIT MILL (Hull + Glass — South-West, aligned to rotationY = PI * 0.25)
    {
      const { x: cx, z: cz } = BUILDING_SITES.conduit_mill;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'conduit_mill',
        name: 'Conduit Mill',
        subtitle: 'Refines Copper Coils into Copper Conduits',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 4.3,
        rewardCredits: 120,
        rewardPower: 35,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 4.3, 0xf97316, b.id);
      this.buildProcessorGantry(b, Math.PI * 0.25, sx, sy, sz, 'hull_glass');
      this.buildings.push(b);
    }

    // 4. SOLAR ARRAY (Hull + Glass — North Ridge, +180 MW Generation!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.solar_array;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'solar_array',
        name: 'Solar Array',
        subtitle: '+180 MW Grid Power — Powers Mid-Game Automation',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 5.2,
        rewardCredits: 185,
        rewardPower: 180,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 5.2, 0xfbbf24, b.id);

      for (let layer = 0; layer < 4; layer++) {
        for (const px of [-2, 0, 2]) {
          this.addSlot(b, px * sx, layer * sy, 0, 'hull', layer);
          if (layer === 0) {
            this.addSlot(b, px * sx, layer * sy, sz, 'hull', layer);
            this.addSlot(b, px * sx, layer * sy, -sz, 'hull', layer);
          }
        }
      }
      for (let gx = -4; gx <= 4; gx++) {
        // Columns at -2, 0, 2 already occupy layer 3 — skip them to avoid duplicate overlapping slots!
        if (gx === -2 || gx === 0 || gx === 2) continue;
        this.addSlot(b, gx * sx, 3 * sy, 0, 'hull', 3);
      }
      for (let gx = -4; gx <= 4; gx++) {
        if (gx === 0) continue;
        for (let row = 0; row < 3; row++) {
          const ly = (3.4 + row * 0.65) * sy;
          const lz = (1 - row) * sz * 0.95;
          this.addSlot(b, gx * sx, ly, lz, 'glass', 4 + row);
        }
      }

      registerCompletionLight(b, 0x38bdf8, 3.2, 26, cx, cy + 4.5, cz);
      this.buildings.push(b);
    }

    // 4B. FUSION REACTOR (Hull + Glass + Conduits + Gold — East-South Ridge, +380 MW Power!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.fusion_reactor;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'fusion_reactor',
        name: 'Fusion Reactor',
        subtitle: '+380 MW Tokamak Core — Drives Full Colony Overclock',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 5.6,
        rewardCredits: 340,
        rewardPower: 380,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 5.6, 0xc084fc, b.id);

      // Heavy 12-point circular tokamak containment base (layers 0..1)
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const r = 4.1;
        this.addSlot(b, Math.cos(ang) * r, 0, Math.sin(ang) * r, 'hull', 0, -ang);
        this.addSlot(
          b,
          Math.cos(ang) * r,
          1 * sy,
          Math.sin(ang) * r,
          i % 3 === 0 ? 'conduit' : 'hull',
          1,
          -ang
        );
      }
      // Mid observation chamber: 4 heavy magnetic Conduit buttresses + armored Glass viewing ring (layers 2..4)
      for (let layer = 2; layer <= 4; layer++) {
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          const r = 3.9 - (layer - 2) * 0.18;
          const isButtress = i % 3 === 0;
          if (!isButtress && layer === 4) continue;
          const mat: BlockMaterial = isButtress
            ? layer === 4
              ? 'gold'
              : 'conduit'
            : 'glass';
          this.addSlot(b, Math.cos(ang) * r, layer * sy, Math.sin(ang) * r, mat, layer, -ang);
        }
      }
      // Upper gilded plasma containment crown (layers 5..6)
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        this.addSlot(b, Math.cos(ang) * 2.5, 5 * sy, Math.sin(ang) * 2.5, i % 2 === 0 ? 'gold' : 'conduit', 5, -ang);
        if (i % 2 === 0) {
          this.addSlot(b, Math.cos(ang) * 1.45, 6 * sy, Math.sin(ang) * 1.45, 'gold', 6, -ang);
        }
      }

      // Blazing suspended Tokamak Plasma Torus + vertical magnetic core!
      const reactorFx = new THREE.Group();
      const tokamakPivot = new THREE.Group();
      tokamakPivot.position.set(cx, cy + 2.1, cz);

      const plasmaRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.75, 0.32, 12, 32),
        new THREE.MeshStandardMaterial({
          color: 0xe879f9,
          emissive: 0xa855f7,
          emissiveIntensity: 2.8,
          roughness: 0.1,
        })
      );
      plasmaRing.rotation.x = Math.PI / 2;
      tokamakPivot.add(plasmaRing);

      const innerCore = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.72, 1),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 3.2,
          roughness: 0.1,
        })
      );
      tokamakPivot.add(innerCore);

      const outerHalo = new THREE.Mesh(
        new THREE.TorusGeometry(2.25, 0.08, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
      );
      outerHalo.rotation.x = Math.PI * 0.35;
      tokamakPivot.add(outerHalo);

      reactorFx.add(tokamakPivot);
      this.fusionTokamak = tokamakPivot;

      registerCompletionLight(b, 0xc084fc, 5.5, 38, cx, cy + 3.2, cz);

      reactorFx.visible = false;
      this.scene.add(reactorFx);
      b.onCompleteMeshes.push(reactorFx);
      this.buildings.push(b);
    }

    // 5. DRONE HANGAR (Hull + Glass + Conduits — East Plateau)
    {
      const { x: cx, z: cz } = BUILDING_SITES.drone_hangar;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'drone_hangar',
        name: 'Drone Hangar',
        subtitle: 'Deploys Autonomous Salvage & Builder Drones',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 4.8,
        rewardCredits: 220,
        rewardPower: 60,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 4.8, 0xa78bfa, b.id);

      for (let layer = 0; layer < 5; layer++) {
        for (let gx = -2; gx <= 2; gx++) {
          for (let gz = -2; gz <= 2; gz++) {
            const isOuter = Math.abs(gx) === 2 || Math.abs(gz) === 2;
            const isFrontDoor = gx === -2 && Math.abs(gz) <= 1 && layer < 3;
            if (!isOuter && layer < 4) continue;
            if (isFrontDoor) continue;

            if (layer === 4) {
              const mat: BlockMaterial =
                Math.abs(gz) <= 1 && Math.abs(gx) <= 1
                  ? 'glass'
                  : Math.abs(gx) === 2 && Math.abs(gz) <= 1
                    ? 'conduit'
                    : 'hull';
              this.addSlot(b, gx * sx, layer * sy, gz * sz, mat, layer);
            } else if (layer === 2 && (Math.abs(gz) === 2 || gx === 2) && Math.abs(gx) <= 1) {
              this.addSlot(b, gx * sx, layer * sy, gz * sz, 'glass', layer);
            } else if (layer === 3 && (Math.abs(gx) === 2 && Math.abs(gz) === 2)) {
              this.addSlot(b, gx * sx, layer * sy, gz * sz, 'conduit', layer);
            } else if (layer === 1 && Math.abs(gz) === 2 && gx === 0) {
              this.addSlot(b, gx * sx, layer * sy, gz * sz, 'conduit', layer);
            } else {
              this.addSlot(b, gx * sx, layer * sy, gz * sz, 'hull', layer);
            }
          }
        }
      }

      const hangarFx = new THREE.Group();
      const padGlow = new THREE.Mesh(
        new THREE.TorusGeometry(1.4, 0.09, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xa78bfa })
      );
      padGlow.rotation.x = Math.PI / 2;
      padGlow.position.set(cx, cy + 0.14, cz);
      hangarFx.add(padGlow);
      registerCompletionLight(b, 0xa78bfa, 2.8, 20, cx, cy + 3.2, cz);
      hangarFx.visible = false;
      this.scene.add(hangarFx);
      b.onCompleteMeshes.push(hangarFx);
      this.buildings.push(b);
    }

    // 6. MASS RELAY STATION (Early Tier 1 Hull — Near Hub NW, unlocks Mass Launchers early!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.mass_relay;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'mass_relay',
        name: 'Mass Relay Station',
        subtitle: 'Activates Low-G Mass Launchers & Catch Pads',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 3.6,
        rewardCredits: 110,
        rewardPower: 65,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 3.6, 0xf97316, b.id);

      // Compact Tier 1 Hull-only electromagnetic rail gate (~38 bricks so launchers unlock early!)
      for (let gx = -2; gx <= 2; gx++) {
        for (let gz = -1; gz <= 1; gz++) {
          if (Math.abs(gx) === 2 || Math.abs(gz) === 1) {
            this.addSlot(b, gx * sx, 0, gz * sz, 'hull', 0);
          }
        }
      }
      // Twin accelerator pylons
      for (const px of [-2, 2]) {
        for (let layer = 1; layer <= 5; layer++) {
          this.addSlot(b, px * sx, layer * sy, 0, 'hull', layer);
        }
      }
      // Top accelerator bridge
      for (let gx = -1; gx <= 1; gx++) {
        this.addSlot(b, gx * sx, 4 * sy, 0, 'hull', 4);
        this.addSlot(b, gx * sx, 5 * sy, 0, 'hull', 5);
      }

      const relayFx = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.5, 0.11, 10, 28),
        new THREE.MeshStandardMaterial({
          color: 0xfb923c,
          emissive: 0xf97316,
          emissiveIntensity: 2.2,
        })
      );
      ring.position.set(cx, cy + 2.4, cz);
      relayFx.add(ring);
      registerCompletionLight(b, 0xf97316, 3.4, 24, cx, cy + 3.2, cz);
      relayFx.visible = false;
      this.scene.add(relayFx);
      b.onCompleteMeshes.push(relayFx);
      this.buildings.push(b);
    }

    // 7. CORE FABRICATOR (Hull + Conduits + Glass — South-East, aligned to rotationY = PI * 0.75)
    {
      const { x: cx, z: cz } = BUILDING_SITES.core_fab;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'core_fab',
        name: 'Core Fabricator',
        subtitle: 'Refines Reactor Cores into Gold Trim',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 4.3,
        rewardCredits: 210,
        rewardPower: 50,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 4.3, 0xfacc15, b.id);
      this.buildProcessorGantry(b, Math.PI * 0.75, sx, sy, sz, 'hull_conduit_glass');
      this.buildings.push(b);
    }

    // 8. BIO-DOME (Hull + Heavy Glass + Conduits — North-West Plateau, blooms lush greenery!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.bio_dome;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'bio_dome',
        name: 'Bio-Dome',
        subtitle: 'Restores Biosphere + 20% Suit Thruster Boost',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 5.5,
        rewardCredits: 320,
        rewardPower: 150,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 5.5, 0x4ade80, b.id);

      // Circular stepped geodesic dome made of Hull foundation, Conduit ribs, and gleaming Glass shell!
      const ringRadii = [
        { layer: 0, r: 4.0, count: 16, mat: 'hull' as BlockMaterial },
        { layer: 1, r: 4.0, count: 16, mat: 'glass' as BlockMaterial },
        { layer: 2, r: 3.7, count: 16, mat: 'glass' as BlockMaterial },
        { layer: 3, r: 3.25, count: 14, mat: 'glass' as BlockMaterial },
        { layer: 4, r: 2.6, count: 12, mat: 'glass' as BlockMaterial },
        { layer: 5, r: 1.75, count: 8, mat: 'glass' as BlockMaterial },
        { layer: 6, r: 0.75, count: 4, mat: 'conduit' as BlockMaterial },
      ];
      for (const ring of ringRadii) {
        for (let i = 0; i < ring.count; i++) {
          const angle = (i / ring.count) * Math.PI * 2;
          // Leave an arched front doorway facing south-east toward the hub on layers 0-2
          const doorDelta = Math.abs(Math.atan2(Math.sin(angle - 0.75), Math.cos(angle - 0.75)));
          if (ring.layer <= 2 && doorDelta < 0.35) continue;

          const lx = Math.cos(angle) * ring.r;
          const lz = Math.sin(angle) * ring.r;
          let mat = ring.mat;
          // Four glowing vertical Conduit structural ribs
          if (ring.layer >= 1 && ring.layer <= 5 && i % Math.max(2, Math.floor(ring.count / 4)) === 0) {
            mat = 'conduit';
          }
          this.addSlot(b, lx, ring.layer * sy * 1.05, lz, mat, ring.layer, -angle);
        }
      }

      // Lush biome flora that blooms inside when the Bio-Dome seals!
      const floraGroup = new THREE.Group();
      const grassDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(3.6, 3.6, 0.22, 20),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.85 })
      );
      grassDisc.position.set(cx, cy + 0.14, cz);
      floraGroup.add(grassDisc);

      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x4ade80,
        emissive: 0x15803d,
        emissiveIntensity: 0.45,
        flatShading: true,
      });
      const treeOffsets: [number, number, number][] = [
        [0, 0, 1.35],
        [-1.6, -1.1, 0.95],
        [1.5, -1.2, 1.05],
        [-1.2, 1.4, 0.85],
        [1.3, 1.2, 0.9],
      ];
      for (const [tx, tz, sc] of treeOffsets) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * sc, 0.2 * sc, 1.3 * sc, 6), trunkMat);
        trunk.position.set(cx + tx, cy + 0.2 + 0.65 * sc, cz + tz);
        floraGroup.add(trunk);
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85 * sc, 0), leafMat);
        canopy.position.set(cx + tx, cy + 0.2 + 1.45 * sc, cz + tz);
        floraGroup.add(canopy);
      }
      registerCompletionLight(b, 0x86efac, 4.2, 24, cx, cy + 2.8, cz);
      floraGroup.visible = false;
      this.scene.add(floraGroup);
      b.onCompleteMeshes.push(floraGroup);
      this.buildings.push(b);
    }

    // 9. ORBITAL COMM SPIRE (All 4 Tiers including Gold Trim — North-East Plateau!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.comm_spire;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'comm_spire',
        name: 'Orbital Comm Spire',
        subtitle: 'Sector Centerpiece — Establishes Orbital Uplink',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 4.8,
        rewardCredits: 480,
        rewardPower: 300,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 4.8, 0xfde047, b.id);

      // Heavy 5x5 Hull & Conduit base (layers 0-1)
      for (let layer = 0; layer < 2; layer++) {
        for (let gx = -2; gx <= 2; gx++) {
          for (let gz = -2; gz <= 2; gz++) {
            const isOuter = Math.abs(gx) === 2 || Math.abs(gz) === 2;
            if (!isOuter) continue;
            const mat: BlockMaterial =
              Math.abs(gx) === 2 && Math.abs(gz) === 2 ? 'conduit' : 'hull';
            this.addSlot(b, gx * sx, layer * sy, gz * sz, mat, layer);
          }
        }
      }
      // Mid-tower 3x3 Glass & Conduit core (layers 2-6)
      for (let layer = 2; layer <= 6; layer++) {
        for (let gx = -1; gx <= 1; gx++) {
          for (let gz = -1; gz <= 1; gz++) {
            if (gx === 0 && gz === 0) continue;
            const isCorner = Math.abs(gx) === 1 && Math.abs(gz) === 1;
            const mat: BlockMaterial = isCorner
              ? layer >= 5
                ? 'gold'
                : 'conduit'
              : 'glass';
            this.addSlot(b, gx * sx, layer * sy, gz * sz, mat, layer);
          }
        }
      }
      // Upper gilded crown & needle spire (layers 7-11 — heavy Gold Trim!)
      for (let layer = 7; layer <= 11; layer++) {
        if (layer <= 9) {
          for (const [gx, gz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            this.addSlot(b, gx * sx * 0.85, layer * sy, gz * sz * 0.85, layer === 8 ? 'glass' : 'gold', layer);
          }
        }
        this.addSlot(b, 0, layer * sy, 0, layer === 11 ? 'gold' : 'conduit', layer);
      }

      // Dramatic vertical sky-piercing orbital light beam + glowing rings!
      const spireFx = new THREE.Group();
      const skyBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.55, 110, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
        })
      );
      skyBeam.position.set(cx, cy + 59, cz);
      spireFx.add(skyBeam);

      const coreBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.16, 110, 10),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      coreBeam.position.set(cx, cy + 59, cz);
      spireFx.add(coreBeam);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(2.6, 0.12, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xfde047 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(cx, cy + 6.2, cz);
      spireFx.add(halo);

      registerCompletionLight(b, 0xfde047, 5.0, 42, cx, cy + 7.5, cz);
      spireFx.visible = false;
      this.scene.add(spireFx);
      b.onCompleteMeshes.push(spireFx);
      this.buildings.push(b);
    }

    // 10 & 11. TWO FLOODLIGHT PYLONS (Quick optional non-linear wins!)
    const pylonDefs: { id: BuildingId; name: string; x: number; z: number }[] = [
      { id: 'pylon_west', name: 'Floodlight Pylon W', ...BUILDING_SITES.pylon_west },
      { id: 'pylon_east', name: 'Floodlight Pylon E', ...BUILDING_SITES.pylon_east },
    ];
    for (const p of pylonDefs) {
      const cy = getTerrainHeight(p.x, p.z);
      const b: BuildingDefinition = {
        id: p.id,
        name: p.name,
        subtitle: '+15 MW Solar Cap & +12% Faster Refining',
        center: new THREE.Vector3(p.x, cy, p.z),
        radius: 2.2,
        rewardCredits: 60,
        rewardPower: 30,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 2.1, 0xfef08a, b.id);

      for (const ox of [-0.5, 0.5]) {
        for (const oz of [-0.5, 0.5]) {
          this.addSlot(b, ox * sx, 0, oz * sz, 'hull', 0);
        }
      }
      for (let layer = 1; layer <= 5; layer++) {
        this.addSlot(b, 0, layer * sy, 0, 'hull', layer);
      }
      for (const ox of [-0.5, 0.5]) {
        for (const oz of [-0.5, 0.5]) {
          this.addSlot(b, ox * sx, 6 * sy, oz * sz, 'glass', 6);
        }
      }

      const lampFx = new THREE.Group();
      registerCompletionLight(b, 0xfef9c3, 4.4, 38, p.x, cy + 4.4, p.z);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      bulb.position.set(p.x, cy + 3.4, p.z);
      lampFx.add(bulb);
      lampFx.visible = false;
      this.scene.add(lampFx);
      b.onCompleteMeshes.push(lampFx);
      this.buildings.push(b);
    }

    // 12–15. FOUR DEEP-CORE ORE EXTRACTORS (Hexagonal derrick frames around central drill rig!)
    const extractorDefs: {
      id: BuildingId;
      name: string;
      subtitle: string;
      x: number;
      z: number;
      accent: number;
      accentMat: BlockMaterial;
      credits: number;
    }[] = [
      {
        id: 'extractor_scrap',
        name: 'Scrap Quarry Extractor',
        subtitle: 'Auto-mines Raw Scrap & arcs it to Matter Reclaimer',
        ...BUILDING_SITES.extractor_scrap,
        accent: 0xf59e0b,
        accentMat: 'hull',
        credits: 110,
      },
      {
        id: 'extractor_silica',
        name: 'Silica Vein Extractor',
        subtitle: 'Auto-mines Silica & arcs it to Silica Press',
        ...BUILDING_SITES.extractor_silica,
        accent: 0x38bdf8,
        accentMat: 'glass',
        credits: 130,
      },
      {
        id: 'extractor_copper',
        name: 'Copper Seam Extractor',
        subtitle: 'Auto-mines Copper & arcs it to Conduit Mill',
        ...BUILDING_SITES.extractor_copper,
        accent: 0xf97316,
        accentMat: 'conduit',
        credits: 155,
      },
      {
        id: 'extractor_auric',
        name: 'Core Trench Extractor',
        subtitle: 'Auto-mines Reactor Cores & arcs it to Core Fab',
        ...BUILDING_SITES.extractor_auric,
        accent: 0xfacc15,
        accentMat: 'conduit',
        credits: 190,
      },
    ];
    for (const ex of extractorDefs) {
      const cy = getTerrainHeight(ex.x, ex.z);
      const b: BuildingDefinition = {
        id: ex.id,
        name: ex.name,
        subtitle: ex.subtitle,
        center: new THREE.Vector3(ex.x, cy, ex.z),
        radius: 3.5,
        rewardCredits: ex.credits,
        rewardPower: 35,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 3.5, ex.accent, b.id);

      // 6-sided perimeter collar + 3 tall derrick buttresses (open center for Quarry Launcher!)
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const r = 2.15;
        this.addSlot(b, Math.cos(ang) * r, 0, Math.sin(ang) * r, 'hull', 0, -ang);
        this.addSlot(b, Math.cos(ang) * r, 1 * sy, Math.sin(ang) * r, i % 2 === 0 ? 'hull' : ex.accentMat, 1, -ang);
        if (i % 2 === 0) {
          for (let layer = 2; layer <= 5; layer++) {
            const rad = r - (layer - 1) * 0.16;
            const mat: BlockMaterial = layer === 4 ? ex.accentMat : 'hull';
            this.addSlot(b, Math.cos(ang) * rad, layer * sy, Math.sin(ang) * rad, mat, layer, -ang);
          }
        }
      }
      // Upper stabilization ring (layers 5, 6 points around open launch chute)
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const r = 1.5;
        this.addSlot(b, Math.cos(ang) * r, 5 * sy, Math.sin(ang) * r, ex.accentMat, 5, -ang);
      }
      this.buildings.push(b);
    }

    // 16. HABITAT QUARTER & ILLUMINATED SKYWALK (South Plaza — turns crater into a lit lunar town!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.habitat_quarter;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'habitat_quarter',
        name: 'Habitat Quarter',
        subtitle: 'Illuminated Lunar Town + Passive Colony Credits',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 6.5,
        rewardCredits: 290,
        rewardPower: 140,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 6.5, 0xfbbf24, b.id);

      // Twin crew habitat wings at gx = -5..-2 and gx = +2..+5, linked by an elevated Skywalk!
      for (const side of [-1, 1]) {
        const xStart = side < 0 ? -5 : 2;
        const xEnd = side < 0 ? -2 : 5;
        for (let layer = 0; layer <= 4; layer++) {
          for (let gx = xStart; gx <= xEnd; gx++) {
            for (let gz = -2; gz <= 2; gz++) {
              const isOuter = gx === xStart || gx === xEnd || Math.abs(gz) === 2;
              const isDoor = gz === -2 && (gx === -3 || gx === -4 || gx === 3 || gx === 4) && layer <= 1;
              if (layer < 4 && (!isOuter || isDoor)) continue;
              if (layer === 4 && Math.abs(gz) <= 1 && gx > xStart && gx < xEnd) continue; // skylight

              let mat: BlockMaterial = 'hull';
              if (layer === 2 && (Math.abs(gz) === 2 || gx === xStart || gx === xEnd) && !(gx === xStart && Math.abs(gz) === 2) && !(gx === xEnd && Math.abs(gz) === 2)) {
                mat = 'glass';
              } else if (layer === 4 && (gx === xStart || gx === xEnd) && Math.abs(gz) === 2) {
                mat = 'gold';
              } else if (layer === 3 && (gx === xStart || gx === xEnd) && Math.abs(gz) === 2) {
                mat = 'conduit';
              }
              this.addSlot(b, gx * sx, layer * sy, gz * sz, mat, layer);
            }
          }
        }
      }

      // Elevated Glass Skywalk Bridge spanning gx = -1..+1 at layers 2..4
      for (let gx = -1; gx <= 1; gx++) {
        this.addSlot(b, gx * sx, 2 * sy, -sz, 'conduit', 2);
        this.addSlot(b, gx * sx, 2 * sy, 0, 'hull', 2);
        this.addSlot(b, gx * sx, 2 * sy, sz, 'conduit', 2);
        this.addSlot(b, gx * sx, 3 * sy, -sz, 'glass', 3);
        this.addSlot(b, gx * sx, 3 * sy, sz, 'glass', 3);
        this.addSlot(b, gx * sx, 4 * sy, 0, 'glass', 4);
      }

      for (const lx of [-2.6, 2.6]) {
        registerCompletionLight(b, 0xfde68a, 3.6, 22, cx + lx, cy + 2.4, cz);
      }
      registerCompletionLight(b, 0x38bdf8, 2.4, 16, cx, cy + 2.6, cz);
      this.buildings.push(b);
    }

    // 17. ORBITAL DRYDOCK & STARSHIP (East Rim Showpiece — ~175 bricks across all 4 tiers!)
    {
      const { x: cx, z: cz } = BUILDING_SITES.orbital_drydock;
      const cy = getTerrainHeight(cx, cz);
      const b: BuildingDefinition = {
        id: 'orbital_drydock',
        name: 'Orbital Drydock & Starship',
        subtitle: 'Colony Flagship — Ignites Thrusters on Completion',
        center: new THREE.Vector3(cx, cy, cz),
        radius: 7.4,
        rewardCredits: 520,
        rewardPower: 400,
        slots: [],
        completed: false,
        onCompleteMeshes: [],
        onCompleteLights: [],
      };
      this.createPadBase(b.center, 7.4, 0x38bdf8, b.id);

      // Launch Gantry Tower on the West side (gx = -5, layers 0..8)
      for (let layer = 0; layer <= 8; layer++) {
        this.addSlot(b, -5 * sx, layer * sy, -sz, layer % 3 === 0 ? 'conduit' : 'hull', layer);
        this.addSlot(b, -5 * sx, layer * sy, sz, layer % 3 === 0 ? 'conduit' : 'hull', layer);
        if (layer === 4 || layer === 8) {
          this.addSlot(b, -5 * sx, layer * sy, 0, 'gold', layer);
          this.addSlot(b, -4 * sx, layer * sy, 0, 'conduit', layer);
          this.addSlot(b, -3 * sx, layer * sy, 0, 'conduit', layer);
        }
      }

      // Landing Struts (layers 0..1)
      for (const [lx, lz] of [
        [-2, -2],
        [2, -2],
        [-2, 2],
        [2, 2],
        [0, -4],
      ]) {
        this.addSlot(b, lx * sx, 0, lz * sz, 'hull', 0);
        this.addSlot(b, lx * sx, 1 * sy, lz * sz, 'conduit', 1);
      }

      // Main Starship Fuselage (aligned along Z: Nose at -Z facing North, Thrusters at +Z!)
      // Mark all Starship hull/wing/engine/tail slots as launchable (leaving gantry tower & struts bolted to drydock)
      const starshipHullStart = b.slots.length;
      this.starshipOrigin.set(cx, cy + 3 * sy, cz);

      for (let gz = -4; gz <= 4; gz++) {
        const halfW = Math.abs(gz) <= 2 ? 1 : 0;
        for (let gx = -halfW; gx <= halfW; gx++) {
          // Belly hull (layer 2)
          this.addSlot(b, gx * sx, 2 * sy, gz * sz, Math.abs(gz) === 4 ? 'gold' : 'hull', 2);
          // Mid deck (layer 3)
          const isNoseCockpit = gz <= -2 && gx === 0;
          const isSideWindow = Math.abs(gx) === 1 && (gz === -1 || gz === 0 || gz === 1);
          const midMat: BlockMaterial = isNoseCockpit || isSideWindow ? 'glass' : gz === 4 ? 'conduit' : 'hull';
          this.addSlot(b, gx * sx, 3 * sy, gz * sz, midMat, 3);
        }
        // Upper dorsal spine (layer 4)
        if (gz >= -3 && gz <= 3) {
          const topMat: BlockMaterial = gz <= -2 ? 'glass' : gz === 3 ? 'gold' : 'hull';
          this.addSlot(b, 0, 4 * sy, gz * sz, topMat, 4);
        }
      }

      // Swept Delta Wings + Twin Copper Thruster Nacelles (layers 2..3)
      for (const side of [-1, 1]) {
        // Inner & outer wing spans
        for (const [wx, wz, mat] of [
          [2, 0, 'hull'],
          [2, 1, 'hull'],
          [2, 2, 'conduit'],
          [3, 1, 'hull'],
          [3, 2, 'gold'],
          [3, 3, 'conduit'],
          [4, 2, 'gold'],
          [4, 3, 'gold'],
        ] as [number, number, BlockMaterial][]) {
          this.addSlot(b, side * wx * sx, 2 * sy, wz * sz, mat, 2);
        }
        // Twin elevated Copper/Gold Engine Pods on wing roots
        for (let gz = 2; gz <= 4; gz++) {
          this.addSlot(b, side * 2 * sx, 3 * sy, gz * sz, gz === 4 ? 'conduit' : 'hull', 3);
        }
      }

      // Towering Gold & Conduit Dorsal Tail Fin (layers 5..7 at gz = 2..3)
      for (let layer = 5; layer <= 7; layer++) {
        this.addSlot(b, 0, layer * sy, 3 * sz, layer === 7 ? 'gold' : 'conduit', layer);
        if (layer <= 6) {
          this.addSlot(b, 0, layer * sy, 2 * sz, 'gold', layer);
        }
      }

      for (let i = starshipHullStart; i < b.slots.length; i++) {
        b.slots[i].isStarshipHull = true;
      }

      // Ignited Thruster Plumes & Drydock Floodlights on completion!
      // Mounted at starshipOrigin pivot so plumes lift & pitch in lockstep with the instanced Starship bricks!
      const shipFx = new THREE.Group();
      shipFx.position.copy(this.starshipOrigin);
      const plumeMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.72,
      });
      const plumeCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      for (const tx of [-2 * sx, 0, 2 * sx]) {
        const outerBaseZ = 4 * sz + 1.8;
        const outerPlume = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.8, 10), plumeMat);
        outerPlume.rotation.x = Math.PI / 2;
        outerPlume.position.set(tx, 0, outerBaseZ);
        shipFx.add(outerPlume);
        this.starshipPlumes.push({ mesh: outerPlume, baseZ: outerBaseZ });

        const innerBaseZ = 4 * sz + 1.2;
        const innerPlume = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.8, 8), plumeCoreMat);
        innerPlume.rotation.x = Math.PI / 2;
        innerPlume.position.set(tx, 0, innerBaseZ);
        shipFx.add(innerPlume);
        this.starshipPlumes.push({ mesh: innerPlume, baseZ: innerBaseZ });

        this.starshipNozzleLocalOffsets.push(new THREE.Vector3(tx, 0, 4 * sz + 0.85));
      }
      this.starshipFxPivot = shipFx;
      this.starshipEngineLight = registerCompletionLight(b, 0x38bdf8, 5.2, 34, cx, cy + 2.5, cz + 5.2);
      registerCompletionLight(b, 0xfde047, 3.8, 28, cx - 3.2, cy + 5.5, cz);

      // Accessible ground-level Starship Launch Console pedestal at the SW foot of the Drydock gantry
      const consoleGroup = new THREE.Group();
      const consoleX = cx - 5.6;
      const consoleZ = cz + 2.6;
      const consoleY = getTerrainHeight(consoleX, consoleZ);
      this.starshipConsolePos.set(consoleX, consoleY, consoleZ);
      consoleGroup.position.set(consoleX, consoleY, consoleZ);
      consoleGroup.rotation.y = Math.PI * 0.25;

      const consoleBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.15, 0.65),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 })
      );
      consoleBase.position.y = 0.58;
      consoleBase.castShadow = true;
      consoleGroup.add(consoleBase);

      const consoleScreenMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      this.starshipConsoleScreenMat = consoleScreenMat;
      const consoleScreen = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.42, 0.08),
        consoleScreenMat
      );
      consoleScreen.position.set(0, 1.26, 0.14);
      consoleScreen.rotation.x = -0.45;
      consoleGroup.add(consoleScreen);

      consoleGroup.visible = false;
      this.scene.add(consoleGroup);
      b.onCompleteMeshes.push(consoleGroup);

      shipFx.visible = false;
      this.scene.add(shipFx);
      b.onCompleteMeshes.push(shipFx);
      this.buildings.push(b);
    }
  }

  public isSlotObstructed(slot: BrickSlot): boolean {
    return this.obstructedSet.has(slot.id);
  }

  public updateObstructions(wreckage: WreckageManager, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastObstructionCheck < 250) return;
    this.lastObstructionCheck = now;

    const next = new Set<number>();
    for (const s of this.allSlots) {
      if (s.placed) continue;
      if (wreckage.isPositionObstructed(s.position)) {
        next.add(s.id);
      }
    }
    let changed = next.size !== this.obstructedSet.size;
    if (!changed) {
      for (const id of next) {
        if (!this.obstructedSet.has(id)) {
          changed = true;
          break;
        }
      }
    }
    if (changed) {
      this.obstructedSet = next;
      this.instancesDirty = true;
    }
  }

  public raycastUnplacedSlot(ray: THREE.Ray, maxDist = 12.5): SlotHitResult | null {
    let best: SlotHitResult | null = null;

    for (const b of this.buildings) {
      if (b.completed) continue;
      this.tmpSphere.center.set(b.center.x, b.center.y + 3.0, b.center.z);
      this.tmpSphere.radius = b.radius + 5.2;
      if (!ray.intersectsSphere(this.tmpSphere)) continue;

      for (const s of b.slots) {
        if (s.placed) continue;
        this.tmpToSlot.copy(s.position).sub(ray.origin);
        const proj = this.tmpToSlot.dot(ray.direction);
        if (proj < 0.8 || proj > maxDist) continue;

        this.tmpClosest.copy(ray.origin).addScaledVector(ray.direction, proj);
        const perpDist = this.tmpClosest.distanceTo(s.position);
        if (perpDist < 0.56) {
          if (!best || proj < best.distance) {
            best = { slot: s, building: b, distance: proj };
          }
        }
      }
    }
    return best;
  }

  public findAdjacentMatchingSlots(originSlot: BrickSlot, maxCount: number): BrickSlot[] {
    const b = this.buildings.find((x) => x.id === originSlot.buildingId);
    if (!b) return [];
    const list: { slot: BrickSlot; score: number }[] = [];
    for (const s of b.slots) {
      if (s.placed || s.id === originSlot.id) continue;
      if (s.material !== originSlot.material) continue;
      if (this.obstructedSet.has(s.id)) continue;
      const d = s.position.distanceTo(originSlot.position);
      if (d < 3.4) {
        list.push({ slot: s, score: d + Math.abs(s.layer - originSlot.layer) * 0.45 });
      }
    }
    list.sort((a, b2) => a.score - b2.score);
    return list.slice(0, maxCount).map((x) => x.slot);
  }

  public setHoveredSlot(slot: BrickSlot | null, blocked: boolean): void {
    const nextId = slot ? slot.id : -1;
    if (nextId !== this.hoveredSlotId) {
      this.hoveredSlotId = nextId;
      this.instancesDirty = true;
    }
    if (!slot) {
      this.highlightMesh.visible = false;
      return;
    }
    this.highlightMesh.visible = true;
    this.highlightMesh.position.copy(slot.position);
    this.highlightMesh.rotation.y = slot.rotationY;
    const mat = this.highlightMesh.material as THREE.MeshBasicMaterial;
    const colorMap: Record<BlockMaterial, number> = {
      hull: 0x5eead4,
      glass: 0x67e8f9,
      conduit: 0xfb923c,
      gold: 0xfde047,
    };
    mat.color.setHex(blocked ? 0xf87171 : colorMap[slot.material]);
  }

  public markSlotPlaced(slot: BrickSlot, nowSec: number): BuildingDefinition | null {
    if (slot.placed) return null;
    slot.placed = true;
    slot.reservedByDrone = false;
    slot.placedAt = nowSec;
    this.instancesDirty = true;
    if (nowSec >= 0) {
      this.animatingSlotIds.add(slot.id);
    }

    const prevCount = this.placedCountByBuilding.get(slot.buildingId) ?? 0;
    const nextCount = prevCount + 1;
    this.placedCountByBuilding.set(slot.buildingId, nextCount);

    const b = this.buildings.find((x) => x.id === slot.buildingId);
    if (b && !b.completed && nextCount >= b.slots.length) {
      b.completed = true;
      for (const obj of b.onCompleteMeshes) {
        obj.visible = true;
      }
      for (const entry of b.onCompleteLights) {
        entry.light.intensity = entry.intensity;
      }
      const beacon = this.guideBeacons.get(b.id);
      if (beacon) beacon.visible = false;
      return b;
    }
    return null;
  }

  public getBuildingProgress(b: BuildingDefinition): { placed: number; total: number } {
    return {
      placed: this.placedCountByBuilding.get(b.id) ?? 0,
      total: b.slots.length,
    };
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const mats: BlockMaterial[] = ['hull', 'glass', 'conduit', 'gold'];
    const initialGeo = this.ghostBlockedMesh.geometry;
    let firstGhostGeo: THREE.BufferGeometry | null = null;

    for (const m of mats) {
      const brick = assets.bricks[m];
      if (!brick) continue;
      if (!firstGhostGeo) firstGhostGeo = brick.ghostGeometry;

      const oldMat = this.solidMeshes[m].material;
      if (oldMat instanceof THREE.MeshStandardMaterial) {
        oldMat.map?.dispose();
        oldMat.bumpMap?.dispose();
        oldMat.roughnessMap?.dispose();
        oldMat.dispose();
      }

      this.solidMeshes[m].geometry = brick.geometry;
      this.solidMeshes[m].material = brick.materials;
      this.ghostMeshes[m].geometry = brick.ghostGeometry;
    }

    // Reassign ghostBlockedMesh too so it never points at a disposed procedural geometry
    if (assets.bricks.hull?.ghostGeometry ?? firstGhostGeo) {
      this.ghostBlockedMesh.geometry = assets.bricks.hull?.ghostGeometry ?? firstGhostGeo!;
    }

    // Only dispose the shared initial procedural geometry if zero InstancedMeshes still reference it
    const stillReferenced =
      this.ghostBlockedMesh.geometry === initialGeo ||
      mats.some(
        (m) => this.solidMeshes[m].geometry === initialGeo || this.ghostMeshes[m].geometry === initialGeo
      );
    if (!stillReferenced) {
      initialGeo.dispose();
    }

    this.instancesDirty = true;
  }

  public setStarshipLaunchBeacon(readyForFirstLaunch: boolean, outpostComplete: boolean): void {
    const beacon = this.guideBeacons.get('orbital_drydock');
    if (beacon) {
      beacon.visible = readyForFirstLaunch;
      const mat = beacon.material as THREE.MeshBasicMaterial;
      mat.color.setHex(readyForFirstLaunch ? 0xfacc15 : 0x38bdf8);
      mat.opacity = readyForFirstLaunch ? 0.3 : 0.16;
    }
    if (this.starshipConsoleScreenMat) {
      if (readyForFirstLaunch) {
        this.starshipConsoleScreenMat.color.setHex(0xfacc15);
        this.starshipConsoleScreenMat.emissive.setHex(0xf59e0b);
        this.starshipConsoleScreenMat.emissiveIntensity = 2.4;
      } else if (outpostComplete) {
        this.starshipConsoleScreenMat.color.setHex(0x34d399);
        this.starshipConsoleScreenMat.emissive.setHex(0x10b981);
        this.starshipConsoleScreenMat.emissiveIntensity = 1.9;
      } else {
        this.starshipConsoleScreenMat.color.setHex(0x38bdf8);
        this.starshipConsoleScreenMat.emissive.setHex(0x0ea5e9);
        this.starshipConsoleScreenMat.emissiveIntensity = 1.1;
      }
    }
  }

  public setStarshipLaunchTransform(
    offset: THREE.Vector3,
    pitchX: number,
    plumeScale: number,
    visible = true
  ): void {
    this.starshipLaunched = true;
    this.starshipVisible = visible;
    this.starshipLaunchOffset.copy(offset);
    this.starshipPitchX = pitchX;
    this.instancesDirty = true;

    if (this.starshipFxPivot) {
      this.starshipFxPivot.visible = visible;
      this.starshipFxPivot.position.copy(this.starshipOrigin).add(offset);
      this.starshipFxPivot.rotation.set(pitchX, 0, 0);
      for (const p of this.starshipPlumes) {
        p.mesh.scale.set(1 + (plumeScale - 1) * 0.35, plumeScale, 1 + (plumeScale - 1) * 0.35);
        p.mesh.position.z = p.baseZ + (plumeScale - 1) * 1.1;
      }
    }
    if (this.starshipEngineLight) {
      this.starshipEngineLight.position
        .set(0, -0.4, 4.8)
        .applyAxisAngle(this.xAxis, pitchX)
        .add(this.starshipOrigin)
        .add(offset);
      this.starshipEngineLight.intensity = visible ? 5.2 + (plumeScale - 1) * 4.0 : 0;
    }
  }

  public resetStarshipLaunch(): void {
    this.starshipLaunched = false;
    this.starshipVisible = true;
    this.starshipLaunchOffset.set(0, 0, 0);
    this.starshipPitchX = 0;
    this.instancesDirty = true;

    const drydock = this.buildings.find((b) => b.id === 'orbital_drydock');
    const online = !!drydock?.completed;
    if (this.starshipFxPivot) {
      this.starshipFxPivot.visible = online;
      this.starshipFxPivot.position.copy(this.starshipOrigin);
      this.starshipFxPivot.rotation.set(0, 0, 0);
      for (const p of this.starshipPlumes) {
        p.mesh.scale.set(1, 1, 1);
        p.mesh.position.z = p.baseZ;
      }
    }
    if (this.starshipEngineLight && drydock) {
      this.starshipEngineLight.position.set(
        drydock.center.x,
        drydock.center.y + 2.5,
        drydock.center.z + 5.2
      );
      this.starshipEngineLight.intensity = online ? 5.2 : 0;
    }
  }

  public getStarshipNozzleWorldPositions(): THREE.Vector3[] {
    return this.starshipNozzleLocalOffsets.map((local) =>
      local
        .clone()
        .applyAxisAngle(this.xAxis, this.starshipPitchX)
        .add(this.starshipOrigin)
        .add(this.starshipLaunchOffset)
    );
  }

  public refreshInstances(nowSec: number): void {
    for (const hMat of this.hologramMaterials) {
      hMat.uniforms.uTime.value = nowSec;
    }
    if (!this.instancesDirty && (this.animatingSlotIds.size === 0 || nowSec === this.lastRefreshTime)) {
      return;
    }
    this.instancesDirty = false;
    this.lastRefreshTime = nowSec;

    const mats: BlockMaterial[] = ['hull', 'glass', 'conduit', 'gold'];
    const solidCounts: Record<BlockMaterial, number> = { hull: 0, glass: 0, conduit: 0, gold: 0 };
    const ghostCounts: Record<BlockMaterial, number> = { hull: 0, glass: 0, conduit: 0, gold: 0 };
    let blockedCount = 0;

    for (let i = 0; i < this.allSlots.length; i++) {
      const s = this.allSlots[i];
      if (s.placed && nowSec >= s.placedAt) {
        if (s.isStarshipHull && this.starshipLaunched && !this.starshipVisible) {
          continue;
        }
        const age = Math.max(0, nowSec - s.placedAt);
        let pop = 1;
        if (age < 0.22) {
          pop = 1 + Math.sin((age / 0.22) * Math.PI) * 0.22;
        } else if (this.animatingSlotIds.has(s.id)) {
          this.animatingSlotIds.delete(s.id);
        }
        if (s.isStarshipHull && this.starshipLaunched) {
          this.tmpRel.copy(s.position).sub(this.starshipOrigin);
          this.tmpRel.applyAxisAngle(this.xAxis, this.starshipPitchX);
          this.dummy.position
            .copy(this.starshipOrigin)
            .add(this.tmpRel)
            .add(this.starshipLaunchOffset);
          this.dummy.rotation.set(this.starshipPitchX, s.rotationY, 0);
        } else {
          this.dummy.position.copy(s.position);
          this.dummy.rotation.set(0, s.rotationY, 0);
        }
        this.dummy.scale.set(s.scale.x * pop, s.scale.y * pop, s.scale.z * pop);
        this.dummy.updateMatrix();

        const idx = solidCounts[s.material]++;
        this.solidMeshes[s.material].setMatrixAt(idx, this.dummy.matrix);
      } else {
        const isHovered = s.id === this.hoveredSlotId;
        const pulse = isHovered ? 1.03 : 0.94;
        this.dummy.position.copy(s.position);
        this.dummy.rotation.set(0, s.rotationY, 0);
        this.dummy.scale.set(s.scale.x * pulse, s.scale.y * pulse, s.scale.z * pulse);
        this.dummy.updateMatrix();

        if (this.obstructedSet.has(s.id)) {
          this.ghostBlockedMesh.setMatrixAt(blockedCount++, this.dummy.matrix);
        } else {
          const idx = ghostCounts[s.material]++;
          this.ghostMeshes[s.material].setMatrixAt(idx, this.dummy.matrix);
        }
      }
    }

    for (const m of mats) {
      this.solidMeshes[m].count = solidCounts[m];
      this.solidMeshes[m].instanceMatrix.needsUpdate = true;
      this.ghostMeshes[m].count = ghostCounts[m];
      this.ghostMeshes[m].instanceMatrix.needsUpdate = true;
    }
    this.ghostBlockedMesh.count = blockedCount;
    this.ghostBlockedMesh.instanceMatrix.needsUpdate = true;
  }
}

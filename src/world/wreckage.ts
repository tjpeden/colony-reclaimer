import * as THREE from 'three';
import { CustomAssetKey, LoadedAssets } from '../assets/assetLoader';
import { BuildingDefinition, RawMaterial } from '../game/types';
import { getTerrainHeight } from './crater';
import { BUILDING_SITES, FREIGHTER_SITE } from './layout';
import { LooseItemManager } from './looseItems';

const ALL_SITE_COORDS = Object.values(BUILDING_SITES);

export interface WreckageNode {
  id: number;
  resource: RawMaterial;
  position: THREE.Vector3;
  basePosition: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  yieldCount: number;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  materials: THREE.MeshStandardMaterial[];
  heat: number;
  destroyed: boolean;
  /** True for initial crater wrecks tracked by save index; false for transient replenished nodes */
  isInitial: boolean;
  buildingId?: string;
}

export class WreckageManager {
  public readonly nodes: WreckageNode[] = [];
  private readonly scene: THREE.Scene;
  private nextId = 1;
  private initialPhase = true;
  private readonly hitMeshes: THREE.Mesh[] = [];

  private readonly hullGeos: THREE.BufferGeometry[];
  private readonly silicaGeos: THREE.BufferGeometry[];
  private readonly copperGeos: THREE.BufferGeometry[];
  private readonly auricGeos: THREE.BufferGeometry[];
  private customMerged: Partial<Record<RawMaterial, { geometry: THREE.BufferGeometry; materials: THREE.Material[] }>> = {};

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.hullGeos = [
      new THREE.BoxGeometry(1.4, 0.72, 1.15),
      new THREE.DodecahedronGeometry(0.82, 0),
      new THREE.CylinderGeometry(0.42, 0.56, 1.55, 6),
    ];
    this.silicaGeos = [
      new THREE.OctahedronGeometry(0.86, 0),
      new THREE.ConeGeometry(0.68, 1.65, 5),
    ];
    this.copperGeos = [
      new THREE.TorusKnotGeometry(0.55, 0.18, 28, 6),
      new THREE.CylinderGeometry(0.55, 0.55, 1.25, 8),
    ];
    this.auricGeos = [
      new THREE.IcosahedronGeometry(0.78, 0),
      new THREE.OctahedronGeometry(0.92, 0),
    ];
  }

  public get activeMeshes(): THREE.Mesh[] {
    return this.hitMeshes;
  }

  public populateForCrater(buildings: BuildingDefinition[]): void {
    // 1. Place collapsed wreckage right ON TOP of every building pad (ruin-to-blueprint!)
    for (const b of buildings) {
      const count = b.id.startsWith('pylon')
        ? 3
        : b.id === 'orbital_drydock' || b.id === 'habitat_quarter'
          ? 12
          : b.id === 'bio_dome' || b.id === 'comm_spire'
            ? 10
            : b.id.startsWith('extractor_')
              ? 6
              : 7;

      const isProcessor =
        b.id === 'silica_press' || b.id === 'conduit_mill' || b.id === 'core_fab';
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + b.center.x * 0.17;
        const dist = b.id.startsWith('pylon')
          ? 0.5 + (i % 2) * 0.65
          : isProcessor
            ? 2.85 + (i % 3) * (b.radius * 0.22)
            : 0.85 + (i % 3) * (b.radius * 0.34);
        const x = b.center.x + Math.cos(angle) * dist;
        const z = b.center.z + Math.sin(angle) * dist;

        let resource: RawMaterial = 'scrap';
        if (b.id === 'silica_press' && i >= count - 2) resource = 'silica';
        else if (b.id === 'conduit_mill' && i % 2 === 1) resource = 'copper';
        else if (b.id === 'solar_array' && i % 2 === 1) resource = 'silica';
        else if (b.id === 'fusion_reactor') resource = i % 3 === 0 ? 'auric' : i % 3 === 1 ? 'copper' : 'silica';
        else if (b.id === 'drone_hangar') resource = i % 3 === 1 ? 'copper' : i % 3 === 2 ? 'silica' : 'scrap';
        else if (b.id === 'mass_relay') resource = 'scrap';
        else if (b.id === 'core_fab') resource = i % 3 === 0 ? 'auric' : i % 3 === 1 ? 'copper' : 'scrap';
        else if (b.id === 'bio_dome') resource = i % 3 === 0 ? 'silica' : i % 3 === 1 ? 'copper' : 'scrap';
        else if (b.id === 'comm_spire') resource = i % 4 === 0 ? 'auric' : i % 4 === 1 ? 'copper' : i % 4 === 2 ? 'silica' : 'scrap';
        else if (b.id === 'extractor_scrap') resource = 'scrap';
        else if (b.id === 'extractor_silica') resource = i % 2 === 0 ? 'silica' : 'scrap';
        else if (b.id === 'extractor_copper') resource = i % 2 === 0 ? 'copper' : 'scrap';
        else if (b.id === 'extractor_auric') resource = i % 2 === 0 ? 'auric' : 'copper';
        else if (b.id === 'habitat_quarter') resource = i % 3 === 0 ? 'silica' : i % 3 === 1 ? 'copper' : 'scrap';
        else if (b.id === 'orbital_drydock') resource = i % 4 === 0 ? 'auric' : i % 4 === 1 ? 'copper' : i % 4 === 2 ? 'silica' : 'scrap';

        this.spawnNode(resource, x, z, b.id, 4);
      }
    }

    // 1B. DERELICT FREIGHTER HULK (Crashed capital ship skeleton on NW outer rim!)
    this.buildDerelictFreighter(FREIGHTER_SITE.x, FREIGHTER_SITE.z);

    // 2. Generous crater salvage fields spread naturally across the grand basin
    const scrapSpots: [number, number][] = [
      [-11, 14], [-15, 19], [-7, 22],
      [12, 16], [19, 19], [24, 15],
      [-32, 18], [-38, 11], [-36, -8],
      [28, 22], [42, 18], [-16, -32],
      [18, -32], [-52, -26], [48, -26],
      [2, 30], [-4, 34], [9, 32],
      [-48, 8], [52, 9], [0, -58],
      [34, 8], [-12, -26], [14, -14],
    ];
    for (const [x, z] of scrapSpots) this.spawnNode('scrap', x, z, undefined, 4);

    const silicaSpots: [number, number][] = [
      [-33, 2], [-37, 6], [-34, 10],
      [-22, -38], [-16, -42],
      [22, -38], [28, -36],
      [-52, -44], [-46, -58], [-26, -58],
      [-6, -24], [8, -25], [-56, -10],
    ];
    for (const [x, z] of silicaSpots) this.spawnNode('silica', x, z, undefined, 4);

    const copperSpots: [number, number][] = [
      [-34, 34], [-30, 40], [-18, 42],
      [-50, -14], [-54, -22],
      [52, -14], [56, -6],
      [14, 42], [22, 44],
      [-10, -54], [14, -54], [-38, 48],
    ];
    for (const [x, z] of copperSpots) this.spawnNode('copper', x, z, undefined, 4);

    const auricSpots: [number, number][] = [
      [38, 36], [44, 32], [34, 44],
      [50, -44], [46, -56], [26, -60],
      [-44, 46], [2, 58], [54, 24],
    ];
    for (const [x, z] of auricSpots) this.spawnNode('auric', x, z, undefined, 4);
    this.initialPhase = false;
  }

  private buildDerelictFreighter(cx: number, cz: number): void {
    const cy = getTerrainHeight(cx, cz);
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      roughness: 0.72,
      metalness: 0.62,
    });
    const rustMat = new THREE.MeshStandardMaterial({
      color: 0x6b3d24,
      roughness: 0.8,
      metalness: 0.5,
    });
    const freighter = new THREE.Group();
    freighter.position.set(cx, cy, cz);
    freighter.rotation.y = Math.PI * 0.22;

    // Broken spinal keel & 5 arched skeletal freighter ribs
    const keel = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.9, 2.2), hullMat);
    keel.position.set(0, 0.4, 0);
    keel.rotation.z = 0.08;
    keel.castShadow = true;
    keel.receiveShadow = true;
    freighter.add(keel);

    for (let i = -2; i <= 2; i++) {
      const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.6, 0.55), i % 2 === 0 ? hullMat : rustMat);
      ribL.position.set(i * 2.6, 2.2, -2.1);
      ribL.rotation.x = 0.35;
      ribL.castShadow = true;
      freighter.add(ribL);

      const ribR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.2, 0.55), i % 2 === 0 ? rustMat : hullMat);
      ribR.position.set(i * 2.6, 2.0, 2.1);
      ribR.rotation.x = -0.32;
      ribR.castShadow = true;
      freighter.add(ribR);
    }

    const amberBeacon = new THREE.PointLight(0xf97316, 2.6, 20);
    amberBeacon.position.set(0, 3.6, 0);
    freighter.add(amberBeacon);
    this.scene.add(freighter);

    // 14 dense high-yield wreckage nodes packed inside the freighter hull!
    const freighterLoot: { dx: number; dz: number; res: RawMaterial }[] = [
      { dx: -4.2, dz: -0.6, res: 'scrap' },
      { dx: -2.4, dz: 1.1, res: 'copper' },
      { dx: -0.6, dz: -1.0, res: 'auric' },
      { dx: 1.2, dz: 0.9, res: 'silica' },
      { dx: 3.1, dz: -0.8, res: 'scrap' },
      { dx: 4.8, dz: 0.7, res: 'copper' },
      { dx: -3.5, dz: 2.8, res: 'silica' },
      { dx: -1.2, dz: -2.9, res: 'scrap' },
      { dx: 1.4, dz: 2.9, res: 'auric' },
      { dx: 3.8, dz: -2.8, res: 'copper' },
      { dx: -5.5, dz: 1.4, res: 'scrap' },
      { dx: 5.8, dz: -1.2, res: 'auric' },
      { dx: 0.0, dz: 0.1, res: 'auric' },
      { dx: -1.8, dz: 0.2, res: 'copper' },
    ];
    const cos = Math.cos(Math.PI * 0.22);
    const sin = Math.sin(Math.PI * 0.22);
    for (const item of freighterLoot) {
      const wx = cx + item.dx * cos + item.dz * sin;
      const wz = cz - item.dx * sin + item.dz * cos;
      this.spawnNode(item.res, wx, wz, undefined, 6);
    }
  }

  private disposeNodeMaterials(node: WreckageNode): void {
    const mats = Array.isArray(node.mesh.material) ? node.mesh.material : [node.mesh.material];
    for (const m of mats) m.dispose();
  }

  public destroyNodeSilently(index: number): void {
    const node = this.nodes[index];
    if (!node || node.destroyed) return;
    node.destroyed = true;
    node.hp = 0;
    this.scene.remove(node.mesh);
    this.disposeNodeMaterials(node);
    const hIdx = this.hitMeshes.indexOf(node.mesh);
    if (hIdx !== -1) this.hitMeshes.splice(hIdx, 1);
  }

  public spawnNode(
    resource: RawMaterial,
    x: number,
    z: number,
    buildingId?: string,
    yieldCount = 4
  ): WreckageNode {
    const geos =
      resource === 'scrap'
        ? this.hullGeos
        : resource === 'silica'
          ? this.silicaGeos
          : resource === 'copper'
            ? this.copperGeos
            : this.auricGeos;
    const geo = geos[this.nextId % geos.length];

    const styleMap: Record<
      RawMaterial,
      { color: number; emissive: number; intensity: number; rough: number; metal: number; hp: number }
    > = {
      scrap: { color: 0x8c5638, emissive: 0x241005, intensity: 0.3, rough: 0.78, metal: 0.55, hp: 32 },
      silica: { color: 0x38bdf8, emissive: 0x0b4c6b, intensity: 0.75, rough: 0.22, metal: 0.15, hp: 38 },
      copper: { color: 0xea7a47, emissive: 0x5c1d0c, intensity: 0.65, rough: 0.38, metal: 0.82, hp: 46 },
      auric: { color: 0xfacc15, emissive: 0x713f12, intensity: 1.05, rough: 0.22, metal: 0.9, hp: 56 },
    };
    const st = styleMap[resource];

    const custom = this.customMerged[resource];
    let mesh: THREE.Mesh;
    let stdMats: THREE.MeshStandardMaterial[];
    if (custom) {
      const cloned = custom.materials.map((m) => m.clone());
      mesh = new THREE.Mesh(custom.geometry, cloned);
      stdMats = cloned.filter(
        (m) => m instanceof THREE.MeshStandardMaterial
      ) as THREE.MeshStandardMaterial[];
    } else {
      const fallbackMat = new THREE.MeshStandardMaterial({
        color: st.color,
        emissive: st.emissive,
        emissiveIntensity: st.intensity,
        roughness: st.rough,
        metalness: st.metal,
        flatShading: resource !== 'copper',
      });
      mesh = new THREE.Mesh(geo, fallbackMat);
      stdMats = [fallbackMat];
    }
    const y = getTerrainHeight(x, z) + 0.55;
    mesh.position.set(x, y, z);
    mesh.rotation.set(
      (Math.random() - 0.5) * 0.8,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.8
    );
    const scale = 0.88 + Math.random() * 0.34;
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const node: WreckageNode = {
      id: this.nextId++,
      resource,
      position: mesh.position,
      basePosition: mesh.position.clone(),
      radius: 1.25 * scale,
      hp: st.hp,
      maxHp: st.hp,
      yieldCount,
      mesh,
      material: stdMats[0],
      materials: stdMats,
      heat: 0,
      destroyed: false,
      isInitial: this.initialPhase,
      buildingId,
    };
    mesh.userData.wreckageNode = node;

    this.scene.add(mesh);
    this.nodes.push(node);
    this.hitMeshes.push(mesh);
    return node;
  }

  public damageNode(
    node: WreckageNode,
    damage: number,
    bonusDrops: number,
    looseItems: LooseItemManager
  ): boolean {
    if (node.destroyed) return false;
    node.hp -= damage;
    node.heat = Math.min(1, node.heat + 0.25);

    if (node.hp <= 0) {
      node.destroyed = true;
      this.scene.remove(node.mesh);
      this.disposeNodeMaterials(node);
      const hIdx = this.hitMeshes.indexOf(node.mesh);
      if (hIdx !== -1) this.hitMeshes.splice(hIdx, 1);
      // Prune destroyed transient replenishment nodes so `nodes` never grows unboundedly
      if (!node.isInitial) {
        const nIdx = this.nodes.indexOf(node);
        if (nIdx !== -1) this.nodes.splice(nIdx, 1);
      }

      const totalDrops = node.yieldCount + bonusDrops;
      for (let i = 0; i < totalDrops; i++) {
        const angle = (i / totalDrops) * Math.PI * 2 + Math.random() * 0.5;
        const speed = 1.6 + Math.random() * 2.1;
        const vel = new THREE.Vector3(
          Math.cos(angle) * speed,
          2.6 + Math.random() * 2.2,
          Math.sin(angle) * speed
        );
        const spawnPos = node.basePosition.clone().add(new THREE.Vector3(0, 0.35, 0));
        looseItems.spawnLoose(node.resource, spawnPos, vel, false);
      }

      const sparkHex =
        node.resource === 'scrap'
          ? 0xfb923c
          : node.resource === 'silica'
            ? 0x67e8f9
            : node.resource === 'copper'
              ? 0xfb7185
              : 0xfde047;
      looseItems.spawnSparks(node.basePosition, sparkHex, 14, 5.5);
      return true;
    }
    return false;
  }

  public isPositionObstructed(pos: THREE.Vector3): boolean {
    for (const n of this.nodes) {
      if (n.destroyed) continue;
      const dx = pos.x - n.basePosition.x;
      const dz = pos.z - n.basePosition.z;
      const dy = pos.y - n.basePosition.y;
      const distSq = dx * dx + dz * dz + dy * dy * 0.35;
      const r = n.radius + 0.85;
      if (distSq < r * r) return true;
    }
    return false;
  }

  public findNearbyActiveNodes(
    origin: THREE.Vector3,
    exclude: WreckageNode,
    maxDist: number,
    maxCount: number
  ): WreckageNode[] {
    const candidates: { node: WreckageNode; d: number }[] = [];
    for (const n of this.nodes) {
      if (n.destroyed || n === exclude) continue;
      const d = n.basePosition.distanceTo(origin);
      if (d <= maxDist) candidates.push({ node: n, d });
    }
    candidates.sort((a, b) => a.d - b.d);
    return candidates.slice(0, maxCount).map((c) => c.node);
  }

  public ensureReplenishment(looseItems: LooseItemManager): void {
    // Do not flood the crater if plenty of uncollected raw ore already lies on the ground
    const looseRaw: Record<RawMaterial, number> = { scrap: 0, silica: 0, copper: 0, auric: 0 };
    for (const it of looseItems.items) {
      if (!it.onTray && (it.type === 'scrap' || it.type === 'silica' || it.type === 'copper' || it.type === 'auric')) {
        looseRaw[it.type]++;
      }
    }
    const counts: Record<RawMaterial, number> = { scrap: 0, silica: 0, copper: 0, auric: 0 };
    for (const n of this.nodes) {
      if (!n.destroyed) counts[n.resource]++;
    }
    const mins: Record<RawMaterial, number> = { scrap: 7, silica: 5, copper: 5, auric: 4 };
    const sparks: Record<RawMaterial, number> = {
      scrap: 0xfb923c,
      silica: 0x67e8f9,
      copper: 0xfb7185,
      auric: 0xfde047,
    };

    const isClearOfBuildings = (x: number, z: number): boolean => {
      if (Math.hypot(x, z) < 13) return false;
      for (const s of ALL_SITE_COORDS) {
        const minClear = (s.plateauRadius ?? 5.5) + 4.5;
        if (Math.hypot(x - s.x, z - s.z) < minClear) return false;
      }
      return true;
    };

    for (const r of ['scrap', 'silica', 'copper', 'auric'] as RawMaterial[]) {
      if (counts[r] < mins[r] && looseRaw[r] < 16) {
        for (let attempt = 0; attempt < 16; attempt++) {
          const a = Math.random() * Math.PI * 2;
          const rad = 22 + Math.random() * 52;
          const rx = Math.cos(a) * rad;
          const rz = Math.sin(a) * rad;
          if (!isClearOfBuildings(rx, rz)) continue;
          const n = this.spawnNode(r, rx, rz, undefined, 5);
          looseItems.spawnSparks(n.basePosition, sparks[r], 12, 4.5);
          break;
        }
      }
    }
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const keyMap: Record<RawMaterial, CustomAssetKey> = {
      scrap: 'hull_wreck',
      silica: 'silica_cluster',
      copper: 'copper_coil',
      auric: 'reactor_pod',
    };
    for (const r of ['scrap', 'silica', 'copper', 'auric'] as RawMaterial[]) {
      const merged = assets.mergedProps[keyMap[r]];
      if (!merged) continue;
      this.customMerged[r] = { geometry: merged.geometry, materials: merged.materials };

      for (const n of this.nodes) {
        if (!n.destroyed && n.resource === r) {
          this.disposeNodeMaterials(n);
          const cloned = merged.materials.map((m) => m.clone());
          n.mesh.geometry = merged.geometry;
          n.mesh.material = cloned;
          const stds = cloned.filter(
            (m) => m instanceof THREE.MeshStandardMaterial
          ) as THREE.MeshStandardMaterial[];
          if (stds.length > 0) {
            n.material = stds[0];
            n.materials = stds;
          }
        }
      }
    }
  }

  public update(dt: number): void {
    for (const n of this.nodes) {
      if (n.destroyed) continue;
      const damageRatio = 1 - Math.max(0, n.hp / n.maxHp);
      n.heat = Math.max(0, n.heat - dt * 1.9);

      if (n.heat > 0.02) {
        const shake = 0.065 * n.heat;
        n.mesh.position.set(
          n.basePosition.x + (Math.random() - 0.5) * shake,
          n.basePosition.y + (Math.random() - 0.5) * shake,
          n.basePosition.z + (Math.random() - 0.5) * shake
        );
        const heatHex =
          n.resource === 'silica' ? 0x38bdf8 : n.resource === 'auric' ? 0xfde047 : 0xf97316;
        for (const m of n.materials) {
          m.emissive.setHex(heatHex);
          m.emissiveIntensity = 0.65 + n.heat * 2.1 + damageRatio * 0.9;
        }
      } else {
        n.mesh.position.copy(n.basePosition);
        const baseHex =
          n.resource === 'scrap'
            ? 0x241005
            : n.resource === 'silica'
              ? 0x0b4c6b
              : n.resource === 'copper'
                ? 0x5c1d0c
                : 0x713f12;
        const baseInt = n.resource === 'scrap' ? 0.28 : n.resource === 'auric' ? 1.05 : 0.65;
        for (const m of n.materials) {
          m.emissive.setHex(baseHex);
          m.emissiveIntensity = baseInt + damageRatio * 0.95;
        }
      }
    }
  }
}

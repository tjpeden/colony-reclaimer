import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LoadedAssets } from '../assets/assetLoader';
import { BlockMaterial, CloudFilter, ItemType, MATERIALS, matchesCloudFilter } from '../game/types';

interface OrbitItem {
  type: ItemType;
  mesh: THREE.Mesh;
  phase: number;
  ring: number;
  bobOffset: number;
}

export class OrbitalCloud {
  public readonly items: OrbitItem[] = [];
  private readonly group = new THREE.Group();
  private readonly smoothedAnchor = new THREE.Vector3();
  private readonly targetAnchor = new THREE.Vector3();
  private blockGeos: Record<BlockMaterial, THREE.BufferGeometry>;
  private blockMats: Record<BlockMaterial, THREE.Material | THREE.Material[]>;
  private readonly rawGeo = new THREE.DodecahedronGeometry(0.14, 0);
  private readonly coilGeo = new THREE.TorusGeometry(0.12, 0.045, 6, 10);
  private readonly coreGeo = new THREE.OctahedronGeometry(0.15, 0);
  private readonly mats: Record<ItemType, THREE.MeshStandardMaterial>;
  private time = 0;

  constructor(scene: THREE.Scene) {
    const rounded = new RoundedBoxGeometry(0.22, 0.16, 0.28, 2, 0.02);
    this.blockGeos = { hull: rounded, glass: rounded, conduit: rounded, gold: rounded };
    this.mats = {
      scrap: new THREE.MeshStandardMaterial({
        color: MATERIALS.scrap.color,
        emissive: MATERIALS.scrap.emissive,
        emissiveIntensity: 0.7,
        roughness: 0.6,
        metalness: 0.65,
        flatShading: true,
      }),
      silica: new THREE.MeshStandardMaterial({
        color: MATERIALS.silica.color,
        emissive: MATERIALS.silica.emissive,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.25,
        flatShading: true,
      }),
      copper: new THREE.MeshStandardMaterial({
        color: MATERIALS.copper.color,
        emissive: MATERIALS.copper.emissive,
        emissiveIntensity: 0.85,
        roughness: 0.35,
        metalness: 0.8,
      }),
      auric: new THREE.MeshStandardMaterial({
        color: MATERIALS.auric.color,
        emissive: MATERIALS.auric.emissive,
        emissiveIntensity: 1.25,
        roughness: 0.22,
        metalness: 0.85,
        flatShading: true,
      }),
      hull: new THREE.MeshStandardMaterial({
        color: MATERIALS.hull.color,
        emissive: MATERIALS.hull.emissive,
        emissiveIntensity: 0.5,
        roughness: 0.38,
        metalness: 0.72,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: MATERIALS.glass.color,
        emissive: MATERIALS.glass.emissive,
        emissiveIntensity: 0.95,
        roughness: 0.15,
        metalness: 0.2,
        transparent: true,
        opacity: 0.85,
      }),
      conduit: new THREE.MeshStandardMaterial({
        color: MATERIALS.conduit.color,
        emissive: MATERIALS.conduit.emissive,
        emissiveIntensity: 1.0,
        roughness: 0.32,
        metalness: 0.82,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: MATERIALS.gold.color,
        emissive: MATERIALS.gold.emissive,
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.92,
      }),
    };
    this.blockMats = {
      hull: this.mats.hull,
      glass: this.mats.glass,
      conduit: this.mats.conduit,
      gold: this.mats.gold,
    };
    scene.add(this.group);
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const blockTypes: BlockMaterial[] = ['hull', 'glass', 'conduit', 'gold'];
    const initialGeo = this.blockGeos.hull;

    for (const m of blockTypes) {
      const brick = assets.bricks[m];
      if (!brick) continue;
      const scaled = brick.geometry.clone();
      scaled.scale(0.36, 0.36, 0.36);
      this.blockGeos[m] = scaled;
      this.blockMats[m] = brick.materials;

      for (const it of this.items) {
        if (it.type === m) {
          it.mesh.geometry = scaled;
          it.mesh.material = brick.materials;
        }
      }
      this.mats[m].dispose();
    }

    if (blockTypes.every((m) => this.blockGeos[m] !== initialGeo)) {
      initialGeo.dispose();
    }
  }

  private getMat(type: ItemType): THREE.Material | THREE.Material[] {
    if (MATERIALS[type].isBlock) return this.blockMats[type as BlockMaterial];
    return this.mats[type];
  }

  private getGeo(type: ItemType): THREE.BufferGeometry {
    if (MATERIALS[type].isBlock) return this.blockGeos[type as BlockMaterial];
    if (type === 'copper') return this.coilGeo;
    if (type === 'auric') return this.coreGeo;
    return this.rawGeo;
  }

  public get count(): number {
    return this.items.length;
  }

  public countOf(type: ItemType): number {
    let n = 0;
    for (const it of this.items) {
      if (it.type === type) n++;
    }
    return n;
  }

  public getCounts(): Record<ItemType, number> {
    const c: Record<ItemType, number> = {
      scrap: 0,
      silica: 0,
      copper: 0,
      auric: 0,
      hull: 0,
      glass: 0,
      conduit: 0,
      gold: 0,
    };
    for (const it of this.items) c[it.type]++;
    return c;
  }

  public add(type: ItemType, capacity: number, spawnWorldPos?: THREE.Vector3): boolean {
    if (this.items.length >= capacity) return false;
    const mesh = new THREE.Mesh(this.getGeo(type), this.getMat(type));
    if (spawnWorldPos) {
      mesh.position.copy(spawnWorldPos);
    } else {
      mesh.position.copy(this.smoothedAnchor);
    }
    this.group.add(mesh);

    const ring = this.items.length % 2;
    this.items.push({
      type,
      mesh,
      phase: Math.random() * Math.PI * 2,
      ring,
      bobOffset: Math.random() * Math.PI * 2,
    });
    return true;
  }

  public take(type: ItemType): THREE.Vector3 | null {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].type === type) {
        const [removed] = this.items.splice(i, 1);
        const worldPos = removed.mesh.position.clone();
        this.group.remove(removed.mesh);
        return worldPos;
      }
    }
    return null;
  }

  /** Ejects up to `maxCount` items matching the current filter (for Q / Shift+Q drop). */
  public takeMatching(
    filter: CloudFilter,
    maxCount: number
  ): { type: ItemType; pos: THREE.Vector3 }[] {
    const out: { type: ItemType; pos: THREE.Vector3 }[] = [];
    for (let i = this.items.length - 1; i >= 0 && out.length < maxCount; i--) {
      if (matchesCloudFilter(this.items[i].type, filter)) {
        const [removed] = this.items.splice(i, 1);
        out.push({ type: removed.type, pos: removed.mesh.position.clone() });
        this.group.remove(removed.mesh);
      }
    }
    return out;
  }

  /** Ejects all items NOT matching the active filter (for X purge!). */
  public takeNonMatching(filter: CloudFilter): { type: ItemType; pos: THREE.Vector3 }[] {
    if (filter === 'all') return [];
    const out: { type: ItemType; pos: THREE.Vector3 }[] = [];
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (!matchesCloudFilter(this.items[i].type, filter)) {
        const [removed] = this.items.splice(i, 1);
        out.push({ type: removed.type, pos: removed.mesh.position.clone() });
        this.group.remove(removed.mesh);
      }
    }
    return out;
  }

  public update(dt: number, playerPos: THREE.Vector3, yaw: number): void {
    this.time += dt;

    this.targetAnchor.set(playerPos.x, playerPos.y - 0.62, playerPos.z);
    if (this.smoothedAnchor.lengthSq() === 0) {
      this.smoothedAnchor.copy(this.targetAnchor);
    } else {
      this.smoothedAnchor.lerp(this.targetAnchor, Math.min(1, dt * 10));
    }

    const n = this.items.length;
    if (n === 0) return;

    const ring0Count = Math.max(1, Math.ceil(n / 2));
    const ring1Count = Math.max(1, Math.floor(n / 2));
    let i0 = 0;
    let i1 = 0;

    for (let i = 0; i < n; i++) {
      const it = this.items[i];
      const isOuter = n > 14 && i % 2 === 1;
      const idx = isOuter ? i1++ : i0++;
      const total = n > 14 ? (isOuter ? ring1Count : ring0Count) : n;
      const speed = isOuter ? -0.95 : 1.35;
      const radius = isOuter ? 1.58 : 1.18;
      const angle = yaw + (idx / total) * Math.PI * 2 + this.time * speed;

      const tx = this.smoothedAnchor.x + Math.cos(angle) * radius;
      const tz = this.smoothedAnchor.z + Math.sin(angle) * radius;
      const ty =
        this.smoothedAnchor.y +
        (isOuter ? 0.16 : -0.05) +
        Math.sin(this.time * 2.8 + it.bobOffset) * 0.09;

      it.mesh.position.x = THREE.MathUtils.lerp(it.mesh.position.x, tx, Math.min(1, dt * 11));
      it.mesh.position.y = THREE.MathUtils.lerp(it.mesh.position.y, ty, Math.min(1, dt * 11));
      it.mesh.position.z = THREE.MathUtils.lerp(it.mesh.position.z, tz, Math.min(1, dt * 11));

      it.mesh.rotation.x += dt * 1.4;
      it.mesh.rotation.y += dt * 2.1;
    }
  }
}

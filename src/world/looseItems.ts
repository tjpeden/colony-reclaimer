import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LoadedAssets } from '../assets/assetLoader';
import {
  BlockMaterial,
  BuildingId,
  CloudFilter,
  ItemType,
  LooseItem,
  MATERIALS,
  matchesCloudFilter,
} from '../game/types';
import { createBrickTextureSet } from '../render/visuals';
import { getTerrainHeight } from './crater';

interface FlyingEffect {
  type: ItemType;
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  control: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  duration: number;
  catchable: boolean;
  trailTimer: number;
  /** If set, conserving this in-flight item on save deposits it cleanly at its destination */
  saveOnReload?: { onTray: boolean; catchPadId?: BuildingId };
  onArrive?: () => void;
  onCaught?: () => void;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class LooseItemManager {
  public readonly items: LooseItem[] = [];
  private readonly flying: FlyingEffect[] = [];
  private readonly sparks: SparkParticle[] = [];
  private readonly scene: THREE.Scene;
  private nextId = 1;

  private readonly rawGeo = new THREE.DodecahedronGeometry(0.2, 0);
  private readonly coilGeo = new THREE.TorusGeometry(0.18, 0.065, 6, 10);
  private readonly coreGeo = new THREE.OctahedronGeometry(0.22, 0);
  private readonly auraGeo = new THREE.SphereGeometry(0.38, 8, 8);
  private blockGeos: Record<BlockMaterial, THREE.BufferGeometry>;
  private blockMats: Record<BlockMaterial, THREE.Material | THREE.Material[]>;
  private readonly sparkGeo = new THREE.BoxGeometry(0.085, 0.085, 0.085);
  private readonly mats: Record<ItemType, THREE.MeshStandardMaterial>;
  private readonly auraMats: Record<ItemType, THREE.MeshBasicMaterial>;
  private readonly sparkMats: Record<string, THREE.MeshBasicMaterial> = {};
  private readonly tmpDir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const rounded = new RoundedBoxGeometry(0.46, 0.3, 0.46, 2, 0.035);
    this.blockGeos = { hull: rounded, glass: rounded, conduit: rounded, gold: rounded };

    const hullMaps = createBrickTextureSet('hull');
    const glassMaps = createBrickTextureSet('glass');
    const conduitMaps = createBrickTextureSet('conduit');
    const goldMaps = createBrickTextureSet('gold');

    this.mats = {
      scrap: new THREE.MeshStandardMaterial({
        color: MATERIALS.scrap.color,
        emissive: MATERIALS.scrap.emissive,
        emissiveIntensity: 0.75,
        roughness: 0.55,
        metalness: 0.65,
        flatShading: true,
      }),
      silica: new THREE.MeshStandardMaterial({
        color: MATERIALS.silica.color,
        emissive: MATERIALS.silica.emissive,
        emissiveIntensity: 1.2,
        roughness: 0.18,
        metalness: 0.2,
        flatShading: true,
      }),
      copper: new THREE.MeshStandardMaterial({
        color: MATERIALS.copper.color,
        emissive: MATERIALS.copper.emissive,
        emissiveIntensity: 1.0,
        roughness: 0.35,
        metalness: 0.82,
      }),
      auric: new THREE.MeshStandardMaterial({
        color: MATERIALS.auric.color,
        emissive: MATERIALS.auric.emissive,
        emissiveIntensity: 1.5,
        roughness: 0.2,
        metalness: 0.88,
        flatShading: true,
      }),
      hull: new THREE.MeshStandardMaterial({
        map: hullMaps.map,
        bumpMap: hullMaps.bumpMap,
        bumpScale: 0.025,
        roughnessMap: hullMaps.roughnessMap,
        roughness: 0.48,
        metalness: 0.72,
      }),
      glass: new THREE.MeshStandardMaterial({
        map: glassMaps.map,
        bumpMap: glassMaps.bumpMap,
        bumpScale: 0.02,
        roughnessMap: glassMaps.roughnessMap,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.15,
        roughness: 0.12,
        metalness: 0.3,
        transparent: true,
        opacity: 0.86,
      }),
      conduit: new THREE.MeshStandardMaterial({
        map: conduitMaps.map,
        bumpMap: conduitMaps.bumpMap,
        bumpScale: 0.03,
        roughnessMap: conduitMaps.roughnessMap,
        emissive: 0xea580c,
        emissiveIntensity: 1.35,
        roughness: 0.3,
        metalness: 0.85,
      }),
      gold: new THREE.MeshStandardMaterial({
        map: goldMaps.map,
        bumpMap: goldMaps.bumpMap,
        bumpScale: 0.025,
        roughnessMap: goldMaps.roughnessMap,
        emissive: 0xd97706,
        emissiveIntensity: 1.3,
        roughness: 0.18,
        metalness: 0.95,
      }),
    };
    this.blockMats = {
      hull: this.mats.hull,
      glass: this.mats.glass,
      conduit: this.mats.conduit,
      gold: this.mats.gold,
    };
    this.auraMats = {
      scrap: new THREE.MeshBasicMaterial({ color: MATERIALS.scrap.color, transparent: true, opacity: 0.38 }),
      silica: new THREE.MeshBasicMaterial({ color: MATERIALS.silica.color, transparent: true, opacity: 0.38 }),
      copper: new THREE.MeshBasicMaterial({ color: MATERIALS.copper.color, transparent: true, opacity: 0.38 }),
      auric: new THREE.MeshBasicMaterial({ color: MATERIALS.auric.color, transparent: true, opacity: 0.38 }),
      hull: new THREE.MeshBasicMaterial({ color: MATERIALS.hull.color, transparent: true, opacity: 0.38 }),
      glass: new THREE.MeshBasicMaterial({ color: MATERIALS.glass.color, transparent: true, opacity: 0.38 }),
      conduit: new THREE.MeshBasicMaterial({ color: MATERIALS.conduit.color, transparent: true, opacity: 0.38 }),
      gold: new THREE.MeshBasicMaterial({ color: MATERIALS.gold.color, transparent: true, opacity: 0.38 }),
    };
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const blockTypes: BlockMaterial[] = ['hull', 'glass', 'conduit', 'gold'];
    const initialGeo = this.blockGeos.hull;

    for (const m of blockTypes) {
      const brick = assets.bricks[m];
      if (!brick) continue;

      const scaled = brick.geometry.clone();
      scaled.scale(0.68, 0.68, 0.68);
      this.blockGeos[m] = scaled;
      this.blockMats[m] = brick.materials;

      // Upgrade any live loose or airborne meshes of this material BEFORE disposing old mats
      for (const it of this.items) {
        if (it.type === m) {
          it.mesh.geometry = scaled;
          it.mesh.material = brick.materials;
        }
      }
      for (const f of this.flying) {
        if (f.type === m) {
          f.mesh.geometry = scaled;
          f.mesh.material = brick.materials;
        }
      }

      const oldMat = this.mats[m];
      oldMat.map?.dispose();
      oldMat.bumpMap?.dispose();
      oldMat.roughnessMap?.dispose();
      oldMat.dispose();
    }

    // Only dispose the shared fallback rounded geometry if all 4 block types were replaced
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

  public spawnLoose(
    type: ItemType,
    pos: THREE.Vector3,
    vel?: THREE.Vector3,
    onTray = false,
    dropIgnoreTimer = 0,
    catchPadId?: BuildingId
  ): LooseItem {
    const mesh = new THREE.Mesh(this.getGeo(type), this.getMat(type));
    mesh.position.copy(pos);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    const item: LooseItem = {
      id: this.nextId++,
      type,
      position: mesh.position,
      velocity: vel ? vel.clone() : new THREE.Vector3(),
      rotation: mesh.rotation,
      spin: onTray
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(
            (Math.random() - 0.5) * 4,
            (Math.random() - 0.5) * 4,
            (Math.random() - 0.5) * 4
          ),
      mesh,
      onTray,
      pullingToPlayer: false,
      reservedByDrone: false,
      age: 0,
      settled: onTray,
      dropIgnoreTimer,
      catchPadId,
    };
    this.items.push(item);
    return item;
  }

  public removeItem(item: LooseItem): void {
    const idx = this.items.indexOf(item);
    if (idx !== -1) {
      this.items.splice(idx, 1);
      this.scene.remove(item.mesh);
    }
  }

  /** Launches a physical visual brick/chunk along a parabolic Bezier arc. */
  public spawnArc(
    type: ItemType,
    start: THREE.Vector3,
    end: THREE.Vector3,
    arcHeight = 1.4,
    duration = 0.22,
    onArrive?: () => void,
    catchable = false,
    onCaught?: () => void,
    saveOnReload?: { onTray: boolean; catchPadId?: BuildingId }
  ): void {
    const mesh = new THREE.Mesh(this.getGeo(type), this.getMat(type));
    mesh.position.copy(start);
    if (catchable) {
      mesh.scale.setScalar(1.26);
      // Shared aura geometry & cached per-material BasicMaterial — zero per-shot GPU leaks!
      const aura = new THREE.Mesh(this.auraGeo, this.auraMats[type]);
      mesh.add(aura);
    }
    this.scene.add(mesh);

    const control = start.clone().lerp(end, 0.5);
    control.y += arcHeight;

    this.flying.push({
      type,
      mesh,
      start: start.clone(),
      control,
      end: end.clone(),
      t: 0,
      duration,
      catchable,
      trailTimer: 0,
      saveOnReload,
      onArrive,
      onCaught,
    });
  }

  /** Returns all in-flight outgoing printed/launched items so saves never lose airborne stock. */
  public getSerializableInFlight(): {
    type: ItemType;
    pos: [number, number, number];
    onTray: boolean;
    catchPadId?: BuildingId;
  }[] {
    const out: {
      type: ItemType;
      pos: [number, number, number];
      onTray: boolean;
      catchPadId?: BuildingId;
    }[] = [];
    for (const f of this.flying) {
      if (!f.saveOnReload) continue;
      out.push({
        type: f.type,
        pos: [f.end.x, f.end.y, f.end.z],
        onTray: f.saveOnReload.onTray,
        catchPadId: f.saveOnReload.catchPadId,
      });
    }
    return out;
  }

  public spawnSparks(pos: THREE.Vector3, colorHex: number, count = 8, speed = 4.2): void {
    const key = String(colorHex);
    if (!this.sparkMats[key]) {
      this.sparkMats[key] = new THREE.MeshBasicMaterial({ color: colorHex });
    }
    const mat = this.sparkMats[key];

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      const velocity = new THREE.Vector3(
        (Math.random() - 0.5) * speed * 2,
        Math.random() * speed * 1.4 + 0.8,
        (Math.random() - 0.5) * speed * 2
      );
      this.sparks.push({
        mesh,
        velocity,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.26,
      });
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    vacuumActive: boolean,
    autoMagnetRadius: number,
    cloudFilter: CloudFilter,
    canMidAirCatch: boolean,
    availablePlayerSlots: number,
    onPlayerCollect: (type: ItemType, pos: THREE.Vector3) => void
  ): void {
    const vacuumRadius = vacuumActive ? Math.max(12.0, autoMagnetRadius + 4.5) : autoMagnetRadius;
    let remainingSlots = Math.max(0, availablePlayerSlots);

    // Count already-in-flight pulled loose items so mid-air catches never steal a slot
    // that an already-lifted item reserved on a prior frame.
    let activePullCount = 0;
    for (const it of this.items) {
      if (!it.pullingToPlayer || it.reservedByDrone) continue;
      if (!matchesCloudFilter(it.type, cloudFilter)) continue;
      const nextDropIgnore = Math.max(0, it.dropIgnoreTimer - dt);
      const allowedByDropCooldown =
        nextDropIgnore <= 0 || (vacuumActive && it.age + dt > 0.45);
      if (!allowedByDropCooldown) continue;
      if (it.position.distanceTo(playerPos) < vacuumRadius) {
        activePullCount++;
      }
    }
    let airborneCatchSlots = Math.max(0, remainingSlots - activePullCount);

    // Update flying Bezier bricks + Mass Launcher sky arcs FIRST so same-frame mid-air
    // catches deduct capacity before we select and lift staged tray/Catch Pad bricks.
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt / f.duration;
      if (f.t >= 1) {
        this.scene.remove(f.mesh);
        this.flying.splice(i, 1);
        f.onArrive?.();
        continue;
      }

      const u = 1 - f.t;
      const p = f.mesh.position;
      p.x = u * u * f.start.x + 2 * u * f.t * f.control.x + f.t * f.t * f.end.x;
      p.y = u * u * f.start.y + 2 * u * f.t * f.control.y + f.t * f.t * f.end.y;
      p.z = u * u * f.start.z + 2 * u * f.t * f.control.z + f.t * f.t * f.end.z;
      f.mesh.rotation.x += dt * (f.catchable ? 4.5 : 9);
      f.mesh.rotation.y += dt * (f.catchable ? 5.5 : 11);

      // Glowing tracer trail for Mass Launcher sky arcs!
      if (f.catchable) {
        f.trailTimer += dt;
        if (f.trailTimer > 0.045) {
          f.trailTimer = 0;
          this.spawnSparks(p, MATERIALS[f.type].color, 1, 0.75);
        }

        // Mid-Air Catch! Snatch arcing bricks right out of the sky into your Orbital Cloud
        const catchDist = vacuumActive ? 6.5 : canMidAirCatch ? 4.5 : 0;
        if (
          catchDist > 0 &&
          f.t > 0.12 &&
          f.t < 0.92 &&
          matchesCloudFilter(f.type, cloudFilter) &&
          airborneCatchSlots > 0 &&
          remainingSlots > 0 &&
          p.distanceTo(playerPos) < catchDist
        ) {
          airborneCatchSlots--;
          remainingSlots--;
          onPlayerCollect(f.type, p.clone());
          this.spawnSparks(p, 0xc084fc, 8, 3.2);
          this.scene.remove(f.mesh);
          this.flying.splice(i, 1);
          f.onCaught?.();
          continue;
        }
      }
    }

    // Reserve at most `remainingSlots` loose items for vacuum/auto-magnet pull so excess
    // processor-tray or Catch Pad stock is never lifted and scattered when the cloud fills.
    const pullSet = new Set<LooseItem>();
    if (remainingSlots > 0) {
      const candidates: Array<{ item: LooseItem; dist: number }> = [];
      for (const it of this.items) {
        if (it.reservedByDrone || it.age + dt <= 0.14) continue;
        if (!matchesCloudFilter(it.type, cloudFilter)) continue;
        const nextDropIgnore = Math.max(0, it.dropIgnoreTimer - dt);
        const allowedByDropCooldown =
          nextDropIgnore <= 0 || (vacuumActive && it.age + dt > 0.45);
        if (!allowedByDropCooldown) continue;
        const dist = it.position.distanceTo(playerPos);
        if (dist < vacuumRadius) {
          candidates.push({ item: it, dist });
        }
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          if (a.item.pullingToPlayer !== b.item.pullingToPlayer) {
            return a.item.pullingToPlayer ? -1 : 1;
          }
          return a.dist - b.dist;
        });
        const limit = Math.min(remainingSlots, candidates.length);
        for (let k = 0; k < limit; k++) {
          pullSet.add(candidates[k].item);
        }
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.dropIgnoreTimer > 0) {
        it.dropIgnoreTimer = Math.max(0, it.dropIgnoreTimer - dt);
      }

      if (pullSet.has(it) && remainingSlots > 0) {
        it.pullingToPlayer = true;
        it.onTray = false;
        it.catchPadId = undefined;
        it.settled = false;
        this.tmpDir.copy(playerPos).sub(it.position);
        this.tmpDir.y -= 0.45;
        const d = this.tmpDir.length();
        if (d < 1.35) {
          remainingSlots--;
          onPlayerCollect(it.type, it.position.clone());
          this.removeItem(it);
          continue;
        }
        this.tmpDir.normalize();
        const pullSpeed = vacuumActive ? 23 : 15;
        it.velocity.lerp(this.tmpDir.multiplyScalar(pullSpeed), Math.min(1, dt * 11));
        it.position.addScaledVector(it.velocity, dt);
        it.rotation.x += dt * 7;
        it.rotation.y += dt * 8;
        continue;
      } else if (it.pullingToPlayer) {
        // Pull cancelled mid-flight (filter change, out of range, or cloud filled):
        // drop gently instead of launching across the crater, and do not retain Catch Pad ownership.
        it.pullingToPlayer = false;
        it.catchPadId = undefined;
        it.velocity.multiplyScalar(0.12);
        it.velocity.y = Math.min(it.velocity.y, 1.0);
      }

      if (it.onTray) {
        it.rotation.y += dt * 0.5;
        continue;
      }

      // Skip terrain physics ONLY once explicitly grounded and motionless
      if (it.settled) {
        continue;
      }

      // Low-G bounce physics
      it.velocity.y -= 11.0 * dt;
      it.position.addScaledVector(it.velocity, dt);
      it.rotation.x += it.spin.x * dt;
      it.rotation.y += it.spin.y * dt;
      it.rotation.z += it.spin.z * dt;

      let groundY = getTerrainHeight(it.position.x, it.position.z);
      if (Math.hypot(it.position.x, it.position.z) < 8.8) {
        groundY = Math.max(groundY, 0.39);
      }
      const floor = groundY + 0.2;
      if (it.position.y <= floor) {
        it.position.y = floor;
        if (Math.abs(it.velocity.y) > 1.2) {
          it.velocity.y = -it.velocity.y * 0.38;
        } else {
          it.velocity.y = 0;
        }
        it.velocity.x *= Math.max(0, 1 - dt * 6);
        it.velocity.z *= Math.max(0, 1 - dt * 6);
        it.spin.multiplyScalar(Math.max(0, 1 - dt * 5));
        if (it.velocity.y === 0 && it.velocity.x * it.velocity.x + it.velocity.z * it.velocity.z < 0.0004) {
          it.velocity.set(0, 0, 0);
          it.settled = true;
        }
      }
    }

    this.updateSparks(dt);
  }

  public updateSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
      } else {
        s.velocity.y -= 8.5 * dt;
        s.mesh.position.addScaledVector(s.velocity, dt);
        const scale = 1 - s.life / s.maxLife;
        s.mesh.scale.setScalar(scale);
      }
    }
  }
}

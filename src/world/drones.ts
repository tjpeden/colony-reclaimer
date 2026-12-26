import * as THREE from 'three';
import { LoadedAssets } from '../assets/assetLoader';
import { BlockMaterial, BrickSlot, BuildingDefinition, ItemType, LooseItem, MATERIALS } from '../game/types';
import { BlueprintManager } from './blueprints';
import { LooseItemManager } from './looseItems';
import { MachineManager, ProcessorMachine } from './machines';
import { WreckageManager, WreckageNode } from './wreckage';

type DroneRole = 'salvage' | 'builder';

interface Drone {
  role: DroneRole;
  group: THREE.Group;
  bodyRoot: THREE.Group;
  carryMesh: THREE.Mesh;
  carrying: ItemType | null;
  targetItem: LooseItem | null;
  targetNode: WreckageNode | null;
  targetSlot: BrickSlot | null;
  targetMachine: ProcessorMachine | null;
  homePos: THREE.Vector3;
  hoverPhase: number;
  workTimer: number;
}

export class DroneManager {
  public readonly drones: Drone[] = [];
  private readonly scene: THREE.Scene;
  private readonly carryGeo = new THREE.BoxGeometry(0.32, 0.22, 0.32);
  private customDroneScene: THREE.Group | null = null;
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDest = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private buildDroneVisual(role: DroneRole, targetRoot: THREE.Group): void {
    // Dispose any detached procedural fallback resources before rebuilding
    targetRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && !obj.userData.sharedAsset) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
    targetRoot.clear();
    const accent = role === 'builder' ? 0x2dd4bf : 0xf59e0b;
    if (this.customDroneScene) {
      const clone = this.customDroneScene.clone(true);
      const accentMat = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 2.0,
        roughness: 0.2,
      });
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.sharedAsset = true;
          if (obj.name.includes('Accent')) {
            (obj as THREE.Mesh).material = accentMat;
          }
        }
      });
      targetRoot.add(clone);
    } else {
      const body = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 1),
        new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          metalness: 0.78,
          roughness: 0.25,
        })
      );
      body.scale.set(1.15, 0.62, 1.15);
      body.castShadow = true;
      targetRoot.add(body);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.05, 6, 16),
        new THREE.MeshStandardMaterial({
          color: accent,
          emissive: accent,
          emissiveIntensity: 1.9,
        })
      );
      ring.rotation.x = Math.PI / 2;
      targetRoot.add(ring);

      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({ color: accent })
      );
      eye.position.set(0, 0, 0.38);
      targetRoot.add(eye);
    }
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    if (!assets.scenes.drone) return;
    this.customDroneScene = assets.scenes.drone;
    // Upgrade any drones already spawned (e.g., during synchronous save restore!)
    for (const d of this.drones) {
      this.buildDroneVisual(d.role, d.bodyRoot);
    }
  }

  public spawnDrone(role: DroneRole, spawnPos: THREE.Vector3): void {
    const group = new THREE.Group();
    group.position.copy(spawnPos);

    const bodyRoot = new THREE.Group();
    this.buildDroneVisual(role, bodyRoot);
    group.add(bodyRoot);

    const carryMesh = new THREE.Mesh(
      this.carryGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.5 })
    );
    carryMesh.position.set(0, -0.42, 0);
    carryMesh.visible = false;
    group.add(carryMesh);

    this.scene.add(group);
    this.drones.push({
      role,
      group,
      bodyRoot,
      carryMesh,
      carrying: null,
      targetItem: null,
      targetNode: null,
      targetSlot: null,
      targetMachine: null,
      homePos: spawnPos.clone().add(new THREE.Vector3(0, 3.2, 0)),
      hoverPhase: Math.random() * Math.PI * 2,
      workTimer: 0,
    });
  }

  private setCarrying(d: Drone, type: ItemType | null): void {
    d.carrying = type;
    if (!type) {
      d.carryMesh.visible = false;
    } else {
      d.carryMesh.visible = true;
      const mat = d.carryMesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(MATERIALS[type].color);
      mat.emissive.setHex(MATERIALS[type].emissive);
    }
  }

  private flyToward(d: Drone, dest: THREE.Vector3, dt: number, speed = 16.5): boolean {
    const pos = d.group.position;
    this.tmpVec.copy(dest).sub(pos);
    const dist = this.tmpVec.length();
    if (dist < 0.35) return true;
    this.tmpVec.divideScalar(dist);
    pos.addScaledVector(this.tmpVec, Math.min(dist, speed * dt));
    d.group.lookAt(dest.x, pos.y, dest.z);
    return false;
  }

  public update(
    dt: number,
    nowSec: number,
    speedScale: number,
    wreckage: WreckageManager,
    looseItems: LooseItemManager,
    machines: MachineManager,
    blueprints: BlueprintManager,
    onDronePlaced: (slot: BrickSlot, completed: BuildingDefinition | null) => void,
    onDroneFed: (machine: ProcessorMachine) => void
  ): void {
    const scaledDt = dt * speedScale;
    for (const d of this.drones) {
      d.hoverPhase += dt * 3.2;

      if (d.role === 'salvage') {
        this.updateSalvageDrone(d, scaledDt, wreckage, looseItems, machines, onDroneFed);
      } else {
        this.updateBuilderDrone(d, scaledDt, nowSec, looseItems, blueprints, onDronePlaced);
      }
    }
  }

  private updateSalvageDrone(
    d: Drone,
    dt: number,
    wreckage: WreckageManager,
    looseItems: LooseItemManager,
    machines: MachineManager,
    onDroneFed: (machine: ProcessorMachine) => void
  ): void {
    // 1. If carrying raw material, deliver to matching online machine hopper (respecting 24-input backpressure!)
    if (d.carrying) {
      const m = machines.machines.find(
        (x) => x.online && x.inputType === d.carrying && x.queuedInput + x.inFlightInput < 24
      );
      if (!m) {
        // Hopper full or offline: idle near home until space opens
        this.tmpDest.set(
          d.homePos.x + Math.cos(d.hoverPhase * 0.4) * 2.5,
          d.homePos.y + Math.sin(d.hoverPhase) * 0.35,
          d.homePos.z + Math.sin(d.hoverPhase * 0.4) * 2.5
        );
        this.flyToward(d, this.tmpDest, dt, 6.0);
        return;
      }
      this.tmpDest.copy(m.hopperPos).add(new THREE.Vector3(0, 1.0, 0));
      if (this.flyToward(d, this.tmpDest, dt, 18.0)) {
        if (m.queuedInput + m.inFlightInput < 24) {
          machines.feed(m, 1);
          looseItems.spawnSparks(m.hopperPos, 0xf59e0b, 6, 3.0);
          this.setCarrying(d, null);
          onDroneFed(m);
        }
      }
      return;
    }

    // 2. Otherwise grab a loose raw chunk on the ground whose target processor has queue capacity
    if (d.targetItem && !looseItems.items.includes(d.targetItem)) {
      d.targetItem = null;
    }
    if (!d.targetItem) {
      let best: LooseItem | null = null;
      let bestDist = Infinity;
      for (const it of looseItems.items) {
        if (it.reservedByDrone || it.pullingToPlayer) continue;
        if (MATERIALS[it.type].isBlock) continue;
        const m = machines.machines.find(
          (x) => x.online && x.inputType === it.type && x.queuedInput + x.inFlightInput < 24
        );
        if (!m) continue;
        const dist = it.position.distanceTo(d.group.position);
        if (dist < bestDist) {
          bestDist = dist;
          best = it;
        }
      }
      if (best) {
        best.reservedByDrone = true;
        d.targetItem = best;
      }
    }

    if (d.targetItem) {
      this.tmpDest.copy(d.targetItem.position).add(new THREE.Vector3(0, 0.7, 0));
      if (this.flyToward(d, this.tmpDest, dt, 17.5)) {
        const type = d.targetItem.type;
        looseItems.removeItem(d.targetItem);
        d.targetItem = null;
        this.setCarrying(d, type);
      }
      return;
    }

    // 3. If no loose chunks exist, fly to a wreckage node whose processor has queue capacity!
    if (d.targetNode && d.targetNode.destroyed) {
      d.targetNode = null;
    }
    if (!d.targetNode) {
      const hungryInputs = new Set(
        machines.machines
          .filter((m) => m.online && m.queuedInput + m.inFlightInput < 24)
          .map((m) => m.inputType)
      );
      let best: WreckageNode | null = null;
      let bestDist = Infinity;
      for (const n of wreckage.nodes) {
        if (n.destroyed || !hungryInputs.has(n.resource)) continue;
        const dist = n.basePosition.distanceTo(d.group.position);
        if (dist < bestDist) {
          bestDist = dist;
          best = n;
        }
      }
      d.targetNode = best;
    }

    if (d.targetNode) {
      const dest = d.targetNode.basePosition.clone().add(new THREE.Vector3(0, 2.2, 0));
      if (this.flyToward(d, dest, dt, 16.0)) {
        const broke = wreckage.damageNode(d.targetNode, 24 * dt, 0, looseItems);
        if (broke) d.targetNode = null;
      }
      return;
    }

    // Idle patrol near home
    const idle = d.homePos.clone().add(
      new THREE.Vector3(Math.cos(d.hoverPhase * 0.4) * 2.5, Math.sin(d.hoverPhase) * 0.35, Math.sin(d.hoverPhase * 0.4) * 2.5)
    );
    this.flyToward(d, idle, dt, 5.0);
  }

  private findBestOpenSlot(
    material: BlockMaterial,
    origin: THREE.Vector3,
    blueprints: BlueprintManager
  ): BrickSlot | null {
    let best: BrickSlot | null = null;
    let bestScore = Infinity;
    for (const s of blueprints.allSlots) {
      if (s.placed || s.reservedByDrone || s.material !== material) continue;
      if (blueprints.isSlotObstructed(s)) continue;
      const score = s.layer * 6 + s.position.distanceTo(origin);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  private updateBuilderDrone(
    d: Drone,
    dt: number,
    nowSec: number,
    looseItems: LooseItemManager,
    blueprints: BlueprintManager,
    onDronePlaced: (slot: BrickSlot, completed: BuildingDefinition | null) => void
  ): void {
    // Release stale slot reservation if placed or obstructed
    if (d.targetSlot && (d.targetSlot.placed || blueprints.isSlotObstructed(d.targetSlot))) {
      d.targetSlot.reservedByDrone = false;
      d.targetSlot = null;
    }

    // 1. If carrying a printed brick, deliver it — or return/drop it cleanly if no slot needs it!
    if (d.carrying && MATERIALS[d.carrying].isBlock) {
      if (!d.targetSlot) {
        const slot = this.findBestOpenSlot(d.carrying as BlockMaterial, d.group.position, blueprints);
        if (slot) {
          slot.reservedByDrone = true;
          d.targetSlot = slot;
        }
      }

      if (d.targetSlot) {
        this.tmpDest.copy(d.targetSlot.position).add(new THREE.Vector3(0, 0.9, 0));
        if (this.flyToward(d, this.tmpDest, dt, 19.0)) {
          const slot = d.targetSlot;
          const completed = blueprints.markSlotPlaced(slot, nowSec);
          looseItems.spawnSparks(slot.position, MATERIALS[slot.material].color, 8, 3.2);
          d.targetSlot = null;
          this.setCarrying(d, null);
          onDronePlaced(slot, completed);
        }
        return;
      }

      // No valid unobstructed slot remains for this material -> return home & drop it so drone never deadlocks!
      if (this.flyToward(d, d.homePos, dt, 16.5)) {
        const dropPos = d.group.position.clone();
        dropPos.y -= 0.5;
        looseItems.spawnLoose(d.carrying, dropPos, new THREE.Vector3(0, -0.5, 0), false, 1.5);
        this.setCarrying(d, null);
      }
      return;
    }

    // 2. Reserve BOTH the destination slot AND the loose printed block up front so drones don't collide on 1 slot
    if (d.targetItem && !looseItems.items.includes(d.targetItem)) {
      d.targetItem = null;
      if (d.targetSlot) {
        d.targetSlot.reservedByDrone = false;
        d.targetSlot = null;
      }
    }
    if (!d.targetItem && !d.carrying) {
      // Precompute which block materials currently have at least 1 unobstructed unreserved slot
      const neededTypes = new Set<BlockMaterial>();
      for (const s of blueprints.allSlots) {
        if (!s.placed && !s.reservedByDrone && !blueprints.isSlotObstructed(s)) {
          neededTypes.add(s.material);
          if (neededTypes.size === 4) break;
        }
      }

      if (neededTypes.size > 0) {
        let best: LooseItem | null = null;
        let bestDist = Infinity;
        for (const it of looseItems.items) {
          if (it.reservedByDrone || it.pullingToPlayer) continue;
          if (!MATERIALS[it.type].isBlock) continue;
          if (!neededTypes.has(it.type as BlockMaterial)) continue;
          const dist = it.position.distanceTo(d.group.position);
          if (dist < bestDist) {
            bestDist = dist;
            best = it;
          }
        }
        if (best) {
          const reservedSlot = this.findBestOpenSlot(best.type as BlockMaterial, best.position, blueprints);
          if (reservedSlot) {
            best.reservedByDrone = true;
            reservedSlot.reservedByDrone = true;
            d.targetItem = best;
            d.targetSlot = reservedSlot;
          }
        }
      }
    }

    if (d.targetItem) {
      this.tmpDest.copy(d.targetItem.position).add(new THREE.Vector3(0, 0.75, 0));
      if (this.flyToward(d, this.tmpDest, dt, 18.0)) {
        const type = d.targetItem.type;
        looseItems.removeItem(d.targetItem);
        d.targetItem = null;
        this.setCarrying(d, type);
      }
      return;
    }

    // Idle orbit near hangar
    this.tmpDest.set(
      d.homePos.x + Math.cos(-d.hoverPhase * 0.45) * 3.0,
      d.homePos.y + Math.sin(d.hoverPhase) * 0.35 + 0.6,
      d.homePos.z + Math.sin(-d.hoverPhase * 0.45) * 3.0
    );
    this.flyToward(d, this.tmpDest, dt, 8.0);
  }
}

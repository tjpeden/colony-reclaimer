import * as THREE from 'three';
import { LoadedAssets } from '../assets/assetLoader';
import { BlockMaterial, BuildingId, MATERIALS } from '../game/types';
import { BlueprintManager } from './blueprints';
import { getTerrainHeight } from './crater';
import { LooseItemManager } from './looseItems';
import { MachineId, MachineManager, ProcessorMachine } from './machines';

export const CATCH_PAD_BUILDING_IDS: BuildingId[] = [
  'silica_press',
  'conduit_mill',
  'solar_array',
  'fusion_reactor',
  'drone_hangar',
  'core_fab',
  'bio_dome',
  'comm_spire',
  'habitat_quarter',
  'orbital_drydock',
];

export interface CatchPad {
  buildingId: BuildingId;
  label: string;
  position: THREE.Vector3;
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  slotIndex: number;
  inFlightByType: Record<BlockMaterial, number>;
  reservedCells: Set<number>;
}

export interface MassLauncher {
  machineId: MachineId;
  blockType: BlockMaterial;
  position: THREE.Vector3;
  group: THREE.Group;
  turretPivot: THREE.Group;
  barrelTip: THREE.Object3D;
  hitMesh: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
  /** 'auto' | 'paused' | BuildingId */
  routeMode: 'auto' | 'paused' | BuildingId;
  cooldown: number;
}

export class MassLauncherManager {
  public online = false;
  public readonly launchers: MassLauncher[] = [];
  public readonly catchPads: CatchPad[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene, machines: MachineManager, blueprints: BlueprintManager) {
    this.scene = scene;

    // Create Catch Pads next to outer & mid-ring build sites (kept well clear of processor output trays!)
    const padConfigs: { id: BuildingId; label: string; offsetX: number; offsetZ: number }[] = [
      { id: 'silica_press', label: 'Silica Press', offsetX: 0, offsetZ: 5.6 },
      { id: 'conduit_mill', label: 'Conduit Mill', offsetX: 5.4, offsetZ: -2.0 },
      { id: 'solar_array', label: 'Solar Array', offsetX: 0, offsetZ: 5.8 },
      { id: 'fusion_reactor', label: 'Fusion Reactor', offsetX: -6.4, offsetZ: -1.5 },
      { id: 'drone_hangar', label: 'Drone Hangar', offsetX: -5.8, offsetZ: 1.5 },
      { id: 'core_fab', label: 'Core Fab', offsetX: -5.4, offsetZ: -2.6 },
      { id: 'bio_dome', label: 'Bio-Dome', offsetX: 5.8, offsetZ: 3.5 },
      { id: 'comm_spire', label: 'Comm Spire', offsetX: -5.5, offsetZ: 3.8 },
      { id: 'habitat_quarter', label: 'Habitat Quarter', offsetX: 0, offsetZ: -6.8 },
      { id: 'orbital_drydock', label: 'Starship Drydock', offsetX: -7.5, offsetZ: 2.2 },
    ];

    for (const cfg of padConfigs) {
      const b = blueprints.buildings.find((x) => x.id === cfg.id);
      if (!b) continue;
      const px = b.center.x + cfg.offsetX;
      const pz = b.center.z + cfg.offsetZ;
      const py = getTerrainHeight(px, pz);
      this.catchPads.push(this.createCatchPad(cfg.id, cfg.label, new THREE.Vector3(px, py, pz)));
    }

    // Create a Mass Launcher beside each processor's output tray
    for (const m of machines.machines) {
      const offset = m.trayOrigin.clone().sub(m.position).normalize().multiplyScalar(2.4);
      const pos = m.trayOrigin.clone().add(offset);
      pos.y = getTerrainHeight(pos.x, pos.z);
      if (Math.hypot(pos.x, pos.z) < 8.8) pos.y = Math.max(pos.y, 0.39);
      this.launchers.push(this.createLauncher(m, pos));
    }
  }

  private createCatchPad(buildingId: BuildingId, label: string, pos: THREE.Vector3): CatchPad {
    const group = new THREE.Group();
    group.position.copy(pos);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.75, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.45 })
    );
    disc.position.y = 0.11;
    disc.receiveShadow = true;
    group.add(disc);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.08, 8, 20), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.24;
    group.add(ring);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 6, 16), ringMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.25;
    group.add(innerRing);

    group.visible = false;
    this.scene.add(group);

    return {
      buildingId,
      label,
      position: pos.clone().add(new THREE.Vector3(0, 0.36, 0)),
      group,
      ringMat,
      slotIndex: 0,
      inFlightByType: { hull: 0, glass: 0, conduit: 0, gold: 0 },
      reservedCells: new Set<number>(),
    };
  }

  private createLauncher(machine: ProcessorMachine, pos: THREE.Vector3): MassLauncher {
    const group = new THREE.Group();
    group.position.copy(pos);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 0.48, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38 })
    );
    base.position.y = 0.24;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const turretPivot = new THREE.Group();
    turretPivot.position.y = 0.52;
    group.add(turretPivot);

    const barrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.56, 1.95),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.3 })
    );
    barrel.position.set(0, 0.62, 0.45);
    barrel.rotation.x = -0.58;
    barrel.castShadow = true;
    turretPivot.add(barrel);

    const ringMat = new THREE.MeshStandardMaterial({
      color: MATERIALS[machine.outputType].color,
      emissive: MATERIALS[machine.outputType].color,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    for (const zOff of [0.15, 0.75, 1.25]) {
      const railRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 6, 12), ringMat);
      railRing.position.set(0, 0.35 + zOff * 0.64, zOff);
      railRing.rotation.x = -0.58;
      turretPivot.add(railRing);
    }

    const barrelTip = new THREE.Object3D();
    barrelTip.position.set(0, 1.25, 1.4);
    turretPivot.add(barrelTip);

    // Dedicated invisible bounding hitbox independent of procedural or Blender GLB sub-meshes
    const hitCollider = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 2.2, 2.3),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitCollider.position.set(0, 1.1, 0);
    group.add(hitCollider);

    group.visible = false;
    this.scene.add(group);

    const launcher: MassLauncher = {
      machineId: machine.id,
      blockType: machine.outputType,
      position: pos,
      group,
      turretPivot,
      barrelTip,
      hitMesh: hitCollider,
      ringMat,
      routeMode: 'auto',
      cooldown: 0.6,
    };
    hitCollider.userData.launcher = launcher;
    barrel.userData.launcher = launcher;
    base.userData.launcher = launcher;
    return launcher;
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const template = assets.scenes.launcher;
    if (!template) return;
    for (const l of this.launchers) {
      // Dispose detached procedural turret meshes while preserving shared l.ringMat
      l.turretPivot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (mat && mat !== l.ringMat) mat.dispose();
          }
        }
      });
      const clone = template.clone(true);
      l.turretPivot.clear();
      l.turretPivot.add(clone);
      l.turretPivot.add(l.barrelTip);
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.launcher = l;
          if (obj.name.includes('AccelRing')) {
            (obj as THREE.Mesh).material = l.ringMat;
          }
        }
      });
    }
  }

  public activate(): void {
    if (this.online) return;
    this.online = true;
    for (const p of this.catchPads) p.group.visible = true;
    for (const l of this.launchers) l.group.visible = true;
  }

  public getHitMeshes(): THREE.Mesh[] {
    if (!this.online) return [];
    return this.launchers.map((l) => l.hitMesh);
  }

  public cycleRoute(launcher: MassLauncher): string {
    const order: ('auto' | 'paused' | BuildingId)[] = [
      'auto',
      ...this.catchPads.map((p) => p.buildingId),
      'paused',
    ];
    const idx = order.indexOf(launcher.routeMode);
    launcher.routeMode = order[(idx + 1) % order.length];
    return this.getRouteLabel(launcher);
  }

  public getRouteLabel(launcher: MassLauncher): string {
    if (launcher.routeMode === 'auto') return 'AUTO-ROUTE';
    if (launcher.routeMode === 'paused') return 'PAUSED';
    const pad = this.catchPads.find((p) => p.buildingId === launcher.routeMode);
    return pad ? pad.label.toUpperCase() : 'AUTO-ROUTE';
  }

  private resolveTargetPad(
    launcher: MassLauncher,
    blueprints: BlueprintManager,
    looseItems: LooseItemManager
  ): CatchPad | null {
    if (launcher.routeMode === 'paused') return null;

    const countOnPad = (pad: CatchPad, filterType?: BlockMaterial): number => {
      let count = 0;
      for (const it of looseItems.items) {
        if (
          it.catchPadId === pad.buildingId &&
          (!filterType || it.type === filterType) &&
          it.position.distanceTo(pad.position) < 2.6
        ) {
          count++;
        }
      }
      return count;
    };

    const totalInFlight = (pad: CatchPad): number =>
      pad.inFlightByType.hull +
      pad.inFlightByType.glass +
      pad.inFlightByType.conduit +
      pad.inFlightByType.gold;

    const padHasRoom = (pad: CatchPad): boolean => {
      return countOnPad(pad) + totalInFlight(pad) < 24;
    };

    if (launcher.routeMode !== 'auto') {
      const explicit = this.catchPads.find((p) => p.buildingId === launcher.routeMode);
      return explicit && padHasRoom(explicit) ? explicit : null;
    }

    // Auto-Route: compare per-material staged + per-material in-flight against that material's demand
    for (const pad of this.catchPads) {
      const b = blueprints.buildings.find((x) => x.id === pad.buildingId);
      if (!b || b.completed) continue;
      let needed = 0;
      for (const s of b.slots) {
        if (!s.placed && s.material === launcher.blockType) needed++;
      }
      if (needed === 0) continue;
      const staged = countOnPad(pad, launcher.blockType) + pad.inFlightByType[launcher.blockType];
      if (staged < needed && padHasRoom(pad)) return pad;
    }
    return null;
  }

  public findFreeCatchPadCell(
    pad: CatchPad,
    looseItems: LooseItemManager
  ): { cell: number; pos: THREE.Vector3 } | null {
    const candidatePos = new THREE.Vector3();
    for (let attempt = 0; attempt < 32; attempt++) {
      const cell = (pad.slotIndex + attempt) % 32;
      if (pad.reservedCells.has(cell)) continue;
      const col = cell % 4;
      const row = Math.floor(cell / 4) % 4;
      const layer = Math.floor(cell / 16);
      candidatePos.set(
        pad.position.x + (col - 1.5) * 0.55,
        pad.position.y + 0.14 + layer * 0.34,
        pad.position.z + (row - 1.5) * 0.55
      );
      const occupied = looseItems.items.some(
        (it) => it.catchPadId === pad.buildingId && it.position.distanceTo(candidatePos) < 0.28
      );
      if (!occupied) {
        pad.slotIndex = (cell + 1) % 32;
        return { cell, pos: candidatePos.clone() };
      }
    }
    return null;
  }

  public getCatchPad(buildingId: BuildingId): CatchPad | undefined {
    return this.catchPads.find((p) => p.buildingId === buildingId);
  }

  public update(
    dt: number,
    speedMultiplier: number,
    machines: MachineManager,
    blueprints: BlueprintManager,
    looseItems: LooseItemManager,
    onLaunched: () => void
  ): void {
    if (!this.online) return;

    const pulse = 0.65 + Math.sin(performance.now() * 0.005) * 0.25;
    for (const p of this.catchPads) {
      p.ringMat.opacity = pulse;
    }

    for (const l of this.launchers) {
      const machine = machines.machines.find((m) => m.id === l.machineId);
      if (!machine || !machine.online) continue;

      l.cooldown = Math.max(0, l.cooldown - dt * speedMultiplier);

      const targetPad = this.resolveTargetPad(l, blueprints, looseItems);
      if (!targetPad) {
        l.ringMat.emissiveIntensity = l.routeMode === 'paused' ? 0.25 : 0.7;
        continue;
      }

      // Smoothly aim turret at target Catch Pad
      const dx = targetPad.position.x - l.position.x;
      const dz = targetPad.position.z - l.position.z;
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - l.turretPivot.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      l.turretPivot.rotation.y += diff * Math.min(1, dt * 6);
      l.ringMat.emissiveIntensity = 1.65;

      if (l.cooldown > 0) continue;

      // Scoop ONLY fresh processor-tray bricks (never Catch Pad stock with a catchPadId!)
      const brick = looseItems.items.find(
        (it) =>
          it.onTray &&
          !it.catchPadId &&
          !it.reservedByDrone &&
          !it.pullingToPlayer &&
          it.type === l.blockType &&
          it.position.distanceTo(machine.trayOrigin) < 2.5
      );
      if (!brick) continue;

      // Find an actual free cell among the 32 2-layer grid positions on the Catch Pad
      const freeCell = this.findFreeCatchPadCell(targetPad, looseItems);
      if (!freeCell) continue;
      const chosenCell = freeCell.cell;

      looseItems.removeItem(brick);
      l.cooldown = 1.05;

      const tipPos = l.barrelTip.getWorldPosition(new THREE.Vector3());
      const landPos = freeCell.pos;

      const horizDist = tipPos.distanceTo(landPos);
      const arcHeight = Math.max(13.5, Math.min(34.0, horizDist * 0.42));
      const duration = Math.max(1.3, Math.min(2.8, horizDist / 28));

      targetPad.inFlightByType[l.blockType]++;
      targetPad.reservedCells.add(chosenCell);
      looseItems.spawnSparks(tipPos, MATERIALS[l.blockType].color, 7, 4.0);
      looseItems.spawnArc(
        l.blockType,
        tipPos,
        landPos,
        arcHeight,
        duration,
        () => {
          targetPad.inFlightByType[l.blockType] = Math.max(0, targetPad.inFlightByType[l.blockType] - 1);
          targetPad.reservedCells.delete(chosenCell);
          looseItems.spawnLoose(l.blockType, landPos, undefined, true, 0, targetPad.buildingId);
          looseItems.spawnSparks(landPos, MATERIALS[l.blockType].color, 5, 2.2);
        },
        true, // Mid-air catchable!
        () => {
          targetPad.inFlightByType[l.blockType] = Math.max(0, targetPad.inFlightByType[l.blockType] - 1);
          targetPad.reservedCells.delete(chosenCell);
        },
        { onTray: true, catchPadId: targetPad.buildingId }
      );
      onLaunched();
    }
  }
}

import * as THREE from 'three';
import { LoadedAssets } from '../assets/assetLoader';
import { BlockMaterial, RawMaterial } from '../game/types';
import { getTerrainHeight } from './crater';
import { BUILDING_SITES } from './layout';
import { LooseItemManager } from './looseItems';

export type MachineId = 'reclaimer' | 'silica_press' | 'conduit_mill' | 'core_fab';

export interface ProcessorMachine {
  id: MachineId;
  name: string;
  unlockBuildingName: string;
  inputType: RawMaterial;
  outputType: BlockMaterial;
  outputPerInput: number;
  position: THREE.Vector3;
  hopperPos: THREE.Vector3;
  trayOrigin: THREE.Vector3;
  hopperMesh: THREE.Mesh;
  hitCollider: THREE.Mesh;
  coreMesh: THREE.Mesh;
  statusLight: THREE.PointLight;
  statusMat: THREE.MeshStandardMaterial;
  accentHex: number;
  online: boolean;
  queuedInput: number;
  inFlightInput: number;
  inFlightOutput: number;
  processProgress: number;
  baseProcessTime: number;
  traySlotIndex: number;
  reservedTrayCells: Set<number>;
}

export class MachineManager {
  public readonly machines: ProcessorMachine[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // 1. Starter Matter Reclaimer on Hub (always online)
    this.machines.push(
      this.createMachine({
        id: 'reclaimer',
        name: 'Matter Reclaimer',
        unlockBuildingName: 'Starter Hub',
        inputType: 'scrap',
        outputType: 'hull',
        outputPerInput: 2,
        position: new THREE.Vector3(-4.8, 0.39, -3.2),
        rotationY: Math.PI * 0.22,
        online: true,
        accentHex: 0xf59e0b,
      })
    );

    // 2. Silica Glass Press (West — Hopper faces West toward Silica field, Tray faces East toward Hub)
    this.machines.push(
      this.createMachine({
        id: 'silica_press',
        name: 'Silica Glass Press',
        unlockBuildingName: 'Silica Glass Press',
        inputType: 'silica',
        outputType: 'glass',
        outputPerInput: 2,
        position: new THREE.Vector3(
          BUILDING_SITES.silica_press.x,
          getTerrainHeight(BUILDING_SITES.silica_press.x, BUILDING_SITES.silica_press.z),
          BUILDING_SITES.silica_press.z
        ),
        rotationY: 0,
        online: false,
        accentHex: 0x38bdf8,
      })
    );

    // 3. Conduit Mill (South-West — Hopper faces SW toward Copper field, Tray faces NE toward Hub)
    this.machines.push(
      this.createMachine({
        id: 'conduit_mill',
        name: 'Conduit Mill',
        unlockBuildingName: 'Conduit Mill',
        inputType: 'copper',
        outputType: 'conduit',
        outputPerInput: 2,
        position: new THREE.Vector3(
          BUILDING_SITES.conduit_mill.x,
          getTerrainHeight(BUILDING_SITES.conduit_mill.x, BUILDING_SITES.conduit_mill.z),
          BUILDING_SITES.conduit_mill.z
        ),
        rotationY: Math.PI * 0.25,
        online: false,
        accentHex: 0xf97316,
      })
    );

    // 4. Core Fabricator (South-East — Hopper faces SE toward Reactor Cores, Tray faces NW toward Hub)
    this.machines.push(
      this.createMachine({
        id: 'core_fab',
        name: 'Core Fabricator',
        unlockBuildingName: 'Core Fabricator',
        inputType: 'auric',
        outputType: 'gold',
        outputPerInput: 2,
        position: new THREE.Vector3(
          BUILDING_SITES.core_fab.x,
          getTerrainHeight(BUILDING_SITES.core_fab.x, BUILDING_SITES.core_fab.z),
          BUILDING_SITES.core_fab.z
        ),
        rotationY: Math.PI * 0.75,
        online: false,
        accentHex: 0xfacc15,
      })
    );
  }

  private createMachine(cfg: {
    id: MachineId;
    name: string;
    unlockBuildingName: string;
    inputType: RawMaterial;
    outputType: BlockMaterial;
    outputPerInput: number;
    position: THREE.Vector3;
    rotationY: number;
    online: boolean;
    accentHex: number;
  }): ProcessorMachine {
    const group = new THREE.Group();
    group.position.copy(cfg.position);
    group.rotation.y = cfg.rotationY;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.65,
      roughness: 0.4,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.55,
      roughness: 0.55,
    });
    const statusMat = new THREE.MeshStandardMaterial({
      color: cfg.online ? cfg.accentHex : 0x475569,
      emissive: cfg.online ? cfg.accentHex : 0x1e293b,
      emissiveIntensity: cfg.online ? 1.4 : 0.2,
      roughness: 0.25,
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 1.8), bodyMat);
    chassis.position.set(0, 0.75, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);

    const hopperMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.48, 0.9, 6), darkMat);
    hopperMesh.position.set(-1.35, 1.15, 0);
    hopperMesh.castShadow = true;
    group.add(hopperMesh);

    const hopperRim = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.08, 8, 6), statusMat);
    hopperRim.rotation.x = Math.PI / 2;
    hopperRim.position.set(-1.35, 1.6, 0);
    group.add(hopperRim);

    const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), statusMat);
    coreMesh.position.set(0, 1.95, 0);
    group.add(coreMesh);

    const tray = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.24, 1.7), darkMat);
    tray.position.set(2.1, 0.14, 0);
    tray.receiveShadow = true;
    group.add(tray);

    const statusLight = new THREE.PointLight(cfg.accentHex, cfg.online ? 1.6 : 0.15, 11);
    statusLight.position.set(0, 2.5, 0);
    group.add(statusLight);

    // Dedicated bounding collider covering both intake hopper and main foundry chassis
    const hitCollider = new THREE.Mesh(
      new THREE.BoxGeometry(3.9, 2.1, 2.2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitCollider.position.set(-0.45, 1.05, 0);
    group.add(hitCollider);

    this.scene.add(group);
    group.updateMatrixWorld(true);

    const hopperPos = new THREE.Vector3(-1.35, 1.5, 0).applyMatrix4(group.matrixWorld);
    const trayOrigin = new THREE.Vector3(2.1, 0.42, 0).applyMatrix4(group.matrixWorld);

    const machine: ProcessorMachine = {
      id: cfg.id,
      name: cfg.name,
      unlockBuildingName: cfg.unlockBuildingName,
      inputType: cfg.inputType,
      outputType: cfg.outputType,
      outputPerInput: cfg.outputPerInput,
      position: cfg.position.clone(),
      hopperPos,
      trayOrigin,
      hopperMesh,
      hitCollider,
      coreMesh,
      statusLight,
      statusMat,
      accentHex: cfg.accentHex,
      online: cfg.online,
      queuedInput: 0,
      inFlightInput: 0,
      inFlightOutput: 0,
      processProgress: 0,
      baseProcessTime: 1.05,
      traySlotIndex: 0,
      reservedTrayCells: new Set<number>(),
    };
    hitCollider.userData.machine = machine;
    hopperMesh.userData.machine = machine;
    chassis.userData.machine = machine;
    return machine;
  }

  public setOnline(id: MachineId, online: boolean): void {
    const m = this.machines.find((x) => x.id === id);
    if (!m) return;
    m.online = online;
    m.statusMat.color.setHex(online ? m.accentHex : 0x475569);
    m.statusMat.emissive.setHex(online ? m.accentHex : 0x1e293b);
    m.statusMat.emissiveIntensity = online ? 1.6 : 0.2;
    m.statusLight.intensity = online ? 2.0 : 0.15;
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const customReclaimer = assets.scenes.reclaimer;
    if (!customReclaimer) return;
    for (const m of this.machines) {
      const parent = m.hopperMesh.parent;
      if (!parent) continue;
      // Hide procedural chassis while preserving core spin, hitCollider, and light
      for (const child of parent.children) {
        if (child !== m.coreMesh && child !== m.statusLight && child !== m.hitCollider) {
          child.visible = false;
        }
      }
      const clone = customReclaimer.clone(true);
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.machine = m;
          if (obj.name.includes('Accent')) {
            (obj as THREE.Mesh).material = m.statusMat;
          }
        }
      });
      parent.add(clone);
    }
  }

  public getHitMeshes(): THREE.Mesh[] {
    return this.machines.map((m) => m.hitCollider);
  }

  public feed(machine: ProcessorMachine, count = 1): void {
    if (!machine.online) return;
    machine.queuedInput += count;
  }

  public update(
    dt: number,
    speedMultiplier: number,
    looseItems: LooseItemManager,
    onBrickPrinted: (machine: ProcessorMachine) => void
  ): void {
    for (const m of this.machines) {
      if (!m.online) continue;

      const spinSpeed = m.queuedInput > 0 ? 5.2 * speedMultiplier : 0.8;
      m.coreMesh.rotation.y += dt * spinSpeed;
      m.coreMesh.rotation.x += dt * spinSpeed * 0.45;

      // Count ALL bricks occupying this tray regardless of type so we never overbook or overlap
      let onThisTray = 0;
      for (const it of looseItems.items) {
        if (it.onTray && !it.catchPadId && it.position.distanceTo(m.trayOrigin) < 2.4) {
          onThisTray++;
        }
      }

      if (m.queuedInput > 0 && onThisTray + m.inFlightOutput + m.outputPerInput <= 27) {
        m.processProgress += (dt * speedMultiplier) / m.baseProcessTime;
        m.statusMat.emissiveIntensity = 1.6 + Math.sin(performance.now() * 0.015) * 0.6;

        if (m.processProgress >= 1) {
          // Verify enough actual unoccupied cells exist before consuming input
          const candidate = new THREE.Vector3();
          const chosenCells: number[] = [];
          for (let k = 0; k < m.outputPerInput; k++) {
            let chosenCell = -1;
            for (let attempt = 0; attempt < 27; attempt++) {
              const cell = (m.traySlotIndex + attempt) % 27;
              if (m.reservedTrayCells.has(cell) || chosenCells.includes(cell)) continue;
              const col = cell % 3;
              const row = Math.floor(cell / 3) % 3;
              const layer = Math.floor(cell / 9);
              candidate.set(
                m.trayOrigin.x + (col - 1) * 0.54,
                m.trayOrigin.y + layer * 0.34,
                m.trayOrigin.z + (row - 1) * 0.54
              );
              const occupied = looseItems.items.some(
                (it) => it.onTray && !it.catchPadId && it.position.distanceTo(candidate) < 0.25
              );
              if (!occupied) {
                chosenCell = cell;
                break;
              }
            }
            if (chosenCell === -1) break;
            chosenCells.push(chosenCell);
          }

          if (chosenCells.length < m.outputPerInput) {
            m.processProgress = 1;
            continue;
          }

          m.processProgress -= 1;
          m.queuedInput--;

          for (const chosenCell of chosenCells) {
            m.traySlotIndex = (chosenCell + 1) % 27;
            const col = chosenCell % 3;
            const row = Math.floor(chosenCell / 3) % 3;
            const layer = Math.floor(chosenCell / 9);
            const target = m.trayOrigin.clone().add(
              new THREE.Vector3((col - 1) * 0.54, layer * 0.34, (row - 1) * 0.54)
            );
            const emitStart = m.coreMesh.getWorldPosition(new THREE.Vector3());
            m.inFlightOutput++;
            m.reservedTrayCells.add(chosenCell);
            looseItems.spawnArc(
              m.outputType,
              emitStart,
              target,
              0.9,
              0.24,
              () => {
                m.inFlightOutput = Math.max(0, m.inFlightOutput - 1);
                m.reservedTrayCells.delete(chosenCell);
                looseItems.spawnLoose(m.outputType, target, undefined, true);
                looseItems.spawnSparks(target, m.accentHex, 4, 2.0);
              },
              false,
              undefined,
              { onTray: true }
            );
          }
          onBrickPrinted(m);
        }
      } else {
        m.statusMat.emissiveIntensity = 1.1;
      }
    }
  }
}

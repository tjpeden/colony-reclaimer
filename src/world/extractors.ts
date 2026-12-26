import * as THREE from 'three';
import { LoadedAssets } from '../assets/assetLoader';
import { BuildingId, MATERIALS, RawMaterial } from '../game/types';
import { getTerrainHeight } from './crater';
import { BUILDING_SITES } from './layout';
import { LooseItemManager } from './looseItems';
import { MachineId, MachineManager } from './machines';

export interface OreExtractor {
  buildingId: BuildingId;
  name: string;
  resource: RawMaterial;
  targetMachineId: MachineId;
  position: THREE.Vector3;
  launchTip: THREE.Vector3;
  group: THREE.Group;
  drillMesh: THREE.Object3D;
  accentMat: THREE.MeshStandardMaterial;
  statusLight: THREE.PointLight;
  online: boolean;
  timer: number;
  baseInterval: number;
}

export class ExtractorManager {
  public readonly extractors: OreExtractor[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const defs: {
      buildingId: BuildingId;
      name: string;
      resource: RawMaterial;
      targetMachineId: MachineId;
      x: number;
      z: number;
      interval: number;
    }[] = [
      {
        buildingId: 'extractor_scrap',
        name: 'Scrap Quarry Extractor',
        resource: 'scrap',
        targetMachineId: 'reclaimer',
        ...BUILDING_SITES.extractor_scrap,
        interval: 4.2,
      },
      {
        buildingId: 'extractor_silica',
        name: 'Silica Vein Extractor',
        resource: 'silica',
        targetMachineId: 'silica_press',
        ...BUILDING_SITES.extractor_silica,
        interval: 4.5,
      },
      {
        buildingId: 'extractor_copper',
        name: 'Copper Seam Extractor',
        resource: 'copper',
        targetMachineId: 'conduit_mill',
        ...BUILDING_SITES.extractor_copper,
        interval: 4.8,
      },
      {
        buildingId: 'extractor_auric',
        name: 'Core Trench Extractor',
        resource: 'auric',
        targetMachineId: 'core_fab',
        ...BUILDING_SITES.extractor_auric,
        interval: 5.4,
      },
    ];

    for (const d of defs) {
      const y = getTerrainHeight(d.x, d.z);
      this.extractors.push(this.createExtractor(d, new THREE.Vector3(d.x, y, d.z)));
    }
  }

  private createExtractor(
    cfg: {
      buildingId: BuildingId;
      name: string;
      resource: RawMaterial;
      targetMachineId: MachineId;
      interval: number;
    },
    pos: THREE.Vector3
  ): OreExtractor {
    const group = new THREE.Group();
    group.position.copy(pos);

    const accentHex = MATERIALS[cfg.resource].color;
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x1e293b,
      emissiveIntensity: 0.2,
      roughness: 0.25,
    });

    // Procedural fallback rig (replaced seamlessly by Blender `extractor.glb`)
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.55, 2.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 })
    );
    tower.position.y = 1.2;
    tower.castShadow = true;
    group.add(tower);

    const drillMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 1.1, 6),
      accentMat
    );
    drillMesh.rotation.x = Math.PI;
    drillMesh.position.y = 0.65;
    group.add(drillMesh);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 16), accentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 2.45;
    group.add(ring);

    const statusLight = new THREE.PointLight(accentHex, 0.15, 14);
    statusLight.position.set(0, 3.0, 0);
    group.add(statusLight);

    this.scene.add(group);

    return {
      buildingId: cfg.buildingId,
      name: cfg.name,
      resource: cfg.resource,
      targetMachineId: cfg.targetMachineId,
      position: pos,
      launchTip: pos.clone().add(new THREE.Vector3(0, 2.85, 0)),
      group,
      drillMesh,
      accentMat,
      statusLight,
      online: false,
      timer: 1.5,
      baseInterval: cfg.interval,
    };
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const template = assets.scenes.extractor;
    if (!template) return;
    for (const ex of this.extractors) {
      // Remove and dispose procedural fallback meshes while keeping statusLight & shared accentMat
      for (let i = ex.group.children.length - 1; i >= 0; i--) {
        const child = ex.group.children[i];
        if (child !== ex.statusLight) {
          child.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.geometry?.dispose();
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              for (const mat of mats) {
                if (mat && mat !== ex.accentMat) mat.dispose();
              }
            }
          });
          ex.group.remove(child);
        }
      }
      const clone = template.clone(true);
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.name.includes('Accent')) {
          (obj as THREE.Mesh).material = ex.accentMat;
        }
        if (obj.name.includes('DrillAuger')) {
          ex.drillMesh = obj;
        }
      });
      ex.group.add(clone);
    }
  }

  public setOnline(buildingId: BuildingId, online: boolean): void {
    const ex = this.extractors.find((x) => x.buildingId === buildingId);
    if (!ex) return;
    ex.online = online;
    const hex = MATERIALS[ex.resource].color;
    ex.accentMat.color.setHex(online ? hex : 0x475569);
    ex.accentMat.emissive.setHex(online ? hex : 0x1e293b);
    ex.accentMat.emissiveIntensity = online ? 2.0 : 0.2;
    ex.statusLight.intensity = online ? 2.4 : 0.15;
  }

  public update(
    dt: number,
    automationSpeed: number,
    yieldPerPulse: number,
    machines: MachineManager,
    looseItems: LooseItemManager,
    onQuarryLaunched: () => void
  ): void {
    for (const ex of this.extractors) {
      if (!ex.online) continue;

      ex.drillMesh.rotation.y += dt * 4.5 * automationSpeed;
      ex.timer -= dt * automationSpeed;
      if (ex.timer > 0) continue;

      const targetMachine = machines.machines.find((m) => m.id === ex.targetMachineId);
      if (
        !targetMachine ||
        !targetMachine.online ||
        targetMachine.queuedInput + targetMachine.inFlightInput + yieldPerPulse > 24
      ) {
        ex.timer = 1.2;
        continue;
      }

      ex.timer = ex.baseInterval;
      const dist = ex.launchTip.distanceTo(targetMachine.hopperPos);
      const arcHeight = Math.max(15.0, Math.min(34.0, dist * 0.42));
      const duration = Math.max(1.4, Math.min(2.9, dist / 28));

      looseItems.spawnSparks(ex.launchTip, MATERIALS[ex.resource].color, 8, 4.2);

      for (let i = 0; i < yieldPerPulse; i++) {
        const start = ex.launchTip.clone().add(new THREE.Vector3(0, i * 0.35, 0));
        targetMachine.inFlightInput++;
        looseItems.spawnArc(
          ex.resource,
          start,
          targetMachine.hopperPos,
          arcHeight + i * 1.1,
          duration + i * 0.15,
          () => {
            targetMachine.inFlightInput = Math.max(0, targetMachine.inFlightInput - 1);
            machines.feed(targetMachine, 1);
            looseItems.spawnSparks(targetMachine.hopperPos, MATERIALS[ex.resource].color, 6, 3.0);
          },
          true, // Mid-air catchable too!
          () => {
            targetMachine.inFlightInput = Math.max(0, targetMachine.inFlightInput - 1);
          }
        );
      }
      onQuarryLaunched();
    }
  }
}

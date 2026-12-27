import * as THREE from 'three';
import { loadCustomAssets } from './assets/assetLoader';
import { SoundSynth } from './audio/synth';
import {
  clearColonySave,
  formatSaveVersion,
  generateColonyId,
  isSaveCoordinationAvailable,
  loadColonySaveState,
  SAVE_KEY,
  SavedColonyData,
  SavedLooseItem,
  SaveWriteGuard,
  withSaveLock,
  writeColonySave,
} from './game/save';
import {
  BuildingDefinition,
  BuildingId,
  calcRebuildPercent,
  CLOUD_FILTER_ORDER,
  CloudFilter,
  computeMissionRank,
  formatPlayTime,
  GameState,
  getFilterLabel,
  ItemType,
  MATERIALS,
  RawMaterial,
} from './game/types';
import {
  getAutomationSpeed,
  getAutoMagnetRadius,
  getBeamBonusDrop,
  getBeamDps,
  getBeamTargets,
  getCloudCapacity,
  getExtractorYield,
  getNextTier,
  getPlacementBurst,
  getPlacementInterval,
  UpgradeTrackId,
} from './game/upgrades';
import { PlayerController } from './player/controller';
import { OrbitalCloud } from './player/orbitalCloud';
import { createPostPipeline, createSpaceEnvironment } from './render/visuals';
import { HudManager } from './ui/hud';
import { DisassemblyBeamVisual } from './world/beamVisual';
import { BlueprintManager } from './world/blueprints';
import { buildCraterWorld, getTerrainHeight } from './world/crater';
import { DroneManager } from './world/drones';
import { ExtractorManager } from './world/extractors';
import { createFloatingLabel, FloatingLabel } from './world/labels';
import { FREIGHTER_SITE } from './world/layout';
import { MassLauncher, MassLauncherManager } from './world/launchers';
import { LooseItemManager } from './world/looseItems';
import { MachineId, MachineManager, ProcessorMachine } from './world/machines';
import { WreckageManager, WreckageNode } from './world/wreckage';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const playBtn = document.getElementById('play-btn') as HTMLButtonElement;
const closeUpgradesBtn = document.getElementById('close-upgrades-btn') as HTMLButtonElement;
const resetSaveBtn = document.getElementById('reset-save-btn') as HTMLButtonElement;
const saveStatusLabel = document.getElementById('save-status-label') as HTMLSpanElement;
const menuVictoryBtn = document.getElementById('menu-victory-btn') as HTMLButtonElement;
const skipLaunchBtn = document.getElementById('skip-launch-btn') as HTMLButtonElement;
const victorySandboxBtn = document.getElementById('victory-sandbox-btn') as HTMLButtonElement;
const victoryReplayBtn = document.getElementById('victory-replay-btn') as HTMLButtonElement;
const victoryCopyBtn = document.getElementById('victory-copy-btn') as HTMLButtonElement;
const victoryNewRunBtn = document.getElementById('victory-new-run-btn') as HTMLButtonElement;

// Renderer & Scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.environment = createSpaceEnvironment(renderer);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 560);
scene.add(camera);
const post = createPostPipeline(renderer, scene, camera);

// Systems
const audio = new SoundSynth();
const hud = new HudManager();
const world = buildCraterWorld(scene);
const player = new PlayerController(camera, canvas);
const cloud = new OrbitalCloud(scene);
const looseItems = new LooseItemManager(scene);
const blueprints = new BlueprintManager(scene);
const wreckage = new WreckageManager(scene);
const machines = new MachineManager(scene);
const extractors = new ExtractorManager(scene);
const launchers = new MassLauncherManager(scene, machines, blueprints);
const drones = new DroneManager(scene);
const beamVisual = new DisassemblyBeamVisual(scene);

wreckage.populateForCrater(blueprints.buildings);
const initialWreckageCount = wreckage.nodes.length;
blueprints.updateObstructions(wreckage, true);

// Pre-compile all hidden completion FX, launcher, and Catch Pad shaders once so placing
// the final block of a building never causes a synchronous WebGL shader-compilation hitch.
function warmUpSceneShaders(): void {
  const hiddenObjs: THREE.Object3D[] = [];
  for (const b of blueprints.buildings) {
    for (const obj of b.onCompleteMeshes) {
      if (!obj.visible) {
        obj.visible = true;
        hiddenObjs.push(obj);
      }
    }
  }
  for (const p of launchers.catchPads) {
    if (!p.group.visible) {
      p.group.visible = true;
      hiddenObjs.push(p.group);
    }
  }
  for (const l of launchers.launchers) {
    if (!l.group.visible) {
      l.group.visible = true;
      hiddenObjs.push(l.group);
    }
  }
  renderer.compile(scene, camera);
  for (const obj of hiddenObjs) {
    obj.visible = false;
  }
}

// Load any custom Blender `.glb` models dropped into `src/assets/models/`
loadCustomAssets().then((assets) => {
  if (assets.loadedKeys.length === 0) return;
  blueprints.applyCustomAssets(assets);
  looseItems.applyCustomAssets(assets);
  cloud.applyCustomAssets(assets);
  wreckage.applyCustomAssets(assets);
  launchers.applyCustomAssets(assets);
  machines.applyCustomAssets(assets);
  extractors.applyCustomAssets(assets);
  drones.applyCustomAssets(assets);
  player.applyCustomAssets(assets);
  warmUpSceneShaders();
  hud.showToast(`Loaded ${assets.loadedKeys.length} Blender models`);
});

// Diegetic 3D holographic signposts
const buildingLabels = new Map<string, FloatingLabel>();
for (const b of blueprints.buildings) {
  const height =
    b.id === 'comm_spire'
      ? 7.8
      : b.id === 'orbital_drydock'
        ? 6.8
        : b.id === 'fusion_reactor'
          ? 6.2
          : b.id === 'bio_dome' || b.id === 'solar_array' || b.id === 'habitat_quarter'
            ? 5.6
            : b.id === 'silica_press' || b.id === 'conduit_mill' || b.id === 'core_fab'
              ? 5.3
              : b.id.startsWith('pylon') || b.id.startsWith('extractor_')
                ? 4.9
                : 4.6;
  const label = createFloatingLabel(
    scene,
    b.center.clone().add(new THREE.Vector3(0, height, 0)),
    b.name,
    `0 / ${b.slots.length} BLOCKS`,
    '#38bdf8',
    b.id.startsWith('pylon')
      ? 3.2
      : b.id === 'orbital_drydock' ||
          b.id === 'comm_spire' ||
          b.id === 'bio_dome' ||
          b.id === 'habitat_quarter' ||
          b.id === 'fusion_reactor'
        ? 5.2
        : 4.2
  );
  buildingLabels.set(b.id, label);
}

createFloatingLabel(
  scene,
  new THREE.Vector3(
    FREIGHTER_SITE.x,
    getTerrainHeight(FREIGHTER_SITE.x, FREIGHTER_SITE.z) + 6.2,
    FREIGHTER_SITE.z
  ),
  'Derelict Freighter',
  'HIGH-YIELD SALVAGE FIELD',
  '#fb923c',
  5.2
);

const reclaimerLabel = createFloatingLabel(
  scene,
  machines.machines[0].position.clone().add(new THREE.Vector3(0, 3.3, 0)),
  'Matter Reclaimer',
  'SCRAP → 2x HULL',
  '#fbbf24',
  3.0
);

const terminalLabel = createFloatingLabel(
  scene,
  world.terminalPosition.clone().add(new THREE.Vector3(0, 2.65, 0)),
  'Upgrade Terminal',
  'OFFLINE — REBUILD BATTERY BANK',
  '#f87171',
  2.8
);

// Game State
const state: GameState = {
  credits: 0,
  powerGen: 30, // Starter Hub Emergency RTG
  powerLoad: 20, // Hub + Starter Matter Reclaimer
  batteryCharge: 0,
  batteryMax: 240,
  gridEfficiency: 1.0,
  gridStatus: 'nominal',
  upgrades: {
    beam: 1,
    cloud: 1,
    placement: 1,
    suit: 1,
    automation: 1,
  },
  cloudFilter: 'all',
  batteryOnline: false,
  silicaPressOnline: false,
  conduitMillOnline: false,
  solarOnline: false,
  fusionOnline: false,
  droneHangarOnline: false,
  massRelayOnline: false,
  coreFabOnline: false,
  bioDomeOnline: false,
  commSpireOnline: false,
  habitatOnline: false,
  drydockOnline: false,
  pylonsOnline: 0,
  extractorsOnline: 0,
  totalBricksPlaced: 0,
  totalBricksNeeded: blueprints.allSlots.length,
  playTimeSec: 0,
  completedAtTimeSec: null,
  totalCreditsEarned: 0,
  victoryAchieved: false,
};

function addCredits(amount: number): void {
  if (amount <= 0) return;
  state.credits += amount;
  state.totalCreditsEarned += amount;
}

let lastPowerAlertAt = -30;

function computePowerGen(): number {
  let gen = 30; // Hub Emergency RTG
  gen += state.pylonsOnline * 15; // Solar-topped Floodlight Pylons
  if (state.solarOnline) gen += 180;
  if (state.fusionOnline) gen += 380;
  return gen;
}

function computePowerLoad(): number {
  let load = 20; // Hub + Starter Matter Reclaimer
  if (state.silicaPressOnline) load += 20;
  if (state.massRelayOnline) load += 20;
  if (state.conduitMillOnline) load += 30;
  if (state.droneHangarOnline) {
    load += 35 + Math.max(0, drones.drones.length - 2) * 5;
  }
  if (state.coreFabOnline) load += 40;
  load += state.extractorsOnline * 25;
  if (state.bioDomeOnline) load += 35;
  if (state.habitatOnline) load += 35;
  if (state.commSpireOnline) load += 45;
  if (state.drydockOnline) load += 55;
  return load;
}

function updatePowerGrid(dt: number, nowSec: number): void {
  state.powerGen = computePowerGen();
  state.powerLoad = computePowerLoad();
  const net = state.powerGen - state.powerLoad;

  if (net >= 0) {
    if (state.batteryOnline && net > 0) {
      state.batteryCharge = Math.min(
        state.batteryMax,
        state.batteryCharge + net * 0.25 * dt
      );
    }
    if (state.batteryOnline && net > 0 && state.batteryCharge >= state.batteryMax * 0.92) {
      const surplusRatio = net / Math.max(20, state.powerLoad);
      state.gridEfficiency = Math.min(1.5, 1.0 + surplusRatio * 0.5);
      state.gridStatus = state.gridEfficiency > 1.03 ? 'overclock' : 'nominal';
    } else {
      state.gridEfficiency = 1.0;
      state.gridStatus = 'nominal';
    }
  } else {
    if (state.batteryOnline && state.batteryCharge > 0) {
      const drain = -net * 0.14 * dt;
      if (state.batteryCharge >= drain) {
        state.batteryCharge -= drain;
        state.gridEfficiency = 1.0;
        state.gridStatus = 'draining';
      } else {
        // Partial-frame depletion blends battery coverage and throttled output cleanly
        const coveredFrac = state.batteryCharge / Math.max(0.0001, drain);
        const throttledEff = Math.max(0.25, state.powerGen / Math.max(1, state.powerLoad));
        state.batteryCharge = 0;
        state.gridEfficiency = coveredFrac + (1 - coveredFrac) * throttledEff;
        state.gridStatus = 'throttled';
      }
      if (nowSec - lastPowerAlertAt > 28) {
        lastPowerAlertAt = nowSec;
        const nextGen = !state.solarOnline ? 'Solar Array (North)' : 'Fusion Reactor (SE)';
        hud.showToast(`POWER DEFICIT (${state.powerGen}/${state.powerLoad} MW) — Battery draining! Build ${nextGen}`);
      }
    } else {
      state.gridEfficiency = Math.max(0.25, state.powerGen / Math.max(1, state.powerLoad));
      state.gridStatus = 'throttled';
      if (nowSec - lastPowerAlertAt > 28) {
        lastPowerAlertAt = nowSec;
        const nextGen = !state.solarOnline ? 'Solar Array (North)' : 'Fusion Reactor (SE)';
        hud.showToast(
          `LOW POWER (${Math.round(state.gridEfficiency * 100)}% speed) — Build ${nextGen} to restore full output!`
        );
      }
    }
  }

  // Update 3D Battery Bank charge cylinder visuals!
  if (state.batteryOnline && blueprints.batteryCells.length > 0) {
    const pct = state.batteryCharge / Math.max(1, state.batteryMax);
    const cellHex = pct > 0.45 ? 0x34d399 : pct > 0.15 ? 0xfbbf24 : 0xef4444;
    for (const cell of blueprints.batteryCells) {
      cell.scale.y = 0.14 + 0.86 * pct;
      const mat = cell.material as THREE.MeshStandardMaterial;
      mat.color.setHex(cellHex);
      mat.emissive.setHex(cellHex);
      mat.emissiveIntensity = 0.9 + pct * 1.6;
    }
    if (blueprints.batteryLight) {
      blueprints.batteryLight.color.setHex(cellHex);
      blueprints.batteryLight.intensity = 1.0 + pct * 2.0;
    }
  }
}

function syncDroneFleet(): void {
  if (!state.droneHangarOnline) return;
  const hangar = blueprints.buildings.find((b) => b.id === 'drone_hangar');
  if (!hangar) return;

  let desiredSalvage = 1;
  let desiredBuilder = 1;
  if (state.upgrades.suit >= 4) {
    desiredSalvage += 1;
    desiredBuilder += 1;
  }
  if (state.upgrades.automation >= 2) desiredSalvage += 1;
  if (state.upgrades.automation >= 3) desiredBuilder += 1;
  if (state.upgrades.automation >= 4) {
    desiredSalvage += 1;
    desiredBuilder += 1;
  }

  let currentSalvage = drones.drones.filter((d) => d.role === 'salvage').length;
  let currentBuilder = drones.drones.filter((d) => d.role === 'builder').length;

  while (currentSalvage < desiredSalvage) {
    const off = currentSalvage * 1.1;
    drones.spawnDrone(
      'salvage',
      hangar.center.clone().add(new THREE.Vector3(-1 + off, 2.5 + (currentSalvage % 2) * 0.5, 0))
    );
    currentSalvage++;
  }
  while (currentBuilder < desiredBuilder) {
    const off = currentBuilder * 1.1;
    drones.spawnDrone(
      'builder',
      hangar.center.clone().add(new THREE.Vector3(1 - off, 2.8 + (currentBuilder % 2) * 0.5, 1))
    );
    currentBuilder++;
  }
}

let isResetting = false;
let warnedSaveFailure = false;
let sessionMutated = false;
let saveExpectExisting = false;
let saveExpectedRevision = 0;
let saveExpectedColonyId: string | undefined = undefined;
let saveColonyId = generateColonyId();
let saveLegacyRaw: string | undefined = undefined;
let saveAllowOverwriteMalformed = false;
let saveBlockedByUnsupported = false;
let saveCoordinationUnavailable = !isSaveCoordinationAvailable();
let saveConflictDetected = false;
let armedReset = false;
let armedResetTimer: number | null = null;

function getDefaultResetLabel(): string {
  if (saveCoordinationUnavailable) return 'SAVE UNAVAILABLE';
  if (saveConflictDetected) return 'RELOAD TO SYNC';
  if (saveBlockedByUnsupported) return 'REPLACE SAVE';
  if (saveAllowOverwriteMalformed) return 'CLEAR CORRUPT SAVE';
  return 'RESET COLONY';
}

function disarmReset(): void {
  if (armedResetTimer !== null) {
    window.clearTimeout(armedResetTimer);
    armedResetTimer = null;
  }
  armedReset = false;
  if (!isResetting) {
    resetSaveBtn.textContent = getDefaultResetLabel();
  }
}

function markSaveUnavailable(): void {
  saveCoordinationUnavailable = true;
  disarmReset();
  disarmVictoryNewRun();
  resetSaveBtn.disabled = true;
  resetSaveBtn.textContent = 'SAVE UNAVAILABLE';
  victoryNewRunBtn.disabled = true;
  saveStatusLabel.textContent =
    'Auto-save disabled (browser Web Locks unavailable — use HTTPS or localhost)';
  if (!warnedSaveFailure) {
    warnedSaveFailure = true;
    hud.showToast('Auto-save disabled: browser Web Locks API is unavailable');
  }
}

function markSaveConflict(): void {
  if (saveConflictDetected) return;
  saveConflictDetected = true;
  disarmReset();
  disarmVictoryNewRun();
  resetSaveBtn.disabled = true;
  resetSaveBtn.textContent = 'RELOAD TO SYNC';
  victoryNewRunBtn.disabled = true;
  saveStatusLabel.textContent = 'Save paused (colony updated or reset in another tab)';
  hud.showToast('Colony changed in another tab — reload to sync');
}

function buildColonySavePayload(nextRevision: number): SavedColonyData {
  const placedKeysByBuilding: Partial<Record<BuildingId, string[]>> = {};
  const placedByBuilding: Partial<Record<BuildingId, number[]>> = {};
  for (const b of blueprints.buildings) {
    const keys: string[] = [];
    const indices: number[] = [];
    for (let i = 0; i < b.slots.length; i++) {
      if (b.slots[i].placed) {
        keys.push(b.slots[i].key);
        indices.push(i);
      }
    }
    if (keys.length > 0) {
      placedKeysByBuilding[b.id] = keys;
      placedByBuilding[b.id] = indices;
    }
  }

  const destroyedWreckageIndices: number[] = [];
  for (let i = 0; i < initialWreckageCount; i++) {
    if (wreckage.nodes[i]?.destroyed) destroyedWreckageIndices.push(i);
  }

  // Conserve queued + in-flight hopper input across reloads
  const machineQueues: Partial<Record<MachineId, number>> = {};
  for (const m of machines.machines) {
    const totalQ = m.queuedInput + m.inFlightInput;
    if (totalQ > 0) machineQueues[m.id] = totalQ;
  }

  // Conserve ALL loose items + in-flight printed/launched stock + drone cargo
  const savedLoose: SavedLooseItem[] = [];
  for (const it of looseItems.items) {
    savedLoose.push({
      type: it.type,
      pos: [it.position.x, it.position.y, it.position.z],
      onTray: it.onTray,
      catchPadId: it.catchPadId,
      dropIgnoreTimer: it.dropIgnoreTimer > 0 ? it.dropIgnoreTimer : undefined,
    });
  }
  for (const inflight of looseItems.getSerializableInFlight()) {
    savedLoose.push(inflight);
  }
  for (const d of drones.drones) {
    if (d.carrying) {
      savedLoose.push({
        type: d.carrying,
        pos: [d.group.position.x, d.group.position.y, d.group.position.z],
        onTray: false,
      });
    }
  }

  const launcherRoutes: Partial<Record<MachineId, 'auto' | 'paused' | BuildingId>> = {};
  for (const l of launchers.launchers) {
    launcherRoutes[l.machineId] = l.routeMode;
  }

  return {
    version: 4,
    savedAt: Date.now(),
    revision: nextRevision,
    colonyId: saveColonyId,
    credits: Math.floor(state.credits),
    batteryCharge: Math.round(state.batteryCharge),
    upgrades: { ...state.upgrades },
    cloudFilter: state.cloudFilter,
    placedKeysByBuilding,
    placedByBuilding,
    destroyedWreckageIndices,
    cloudItems: cloud.items.map((it) => it.type),
    looseItems: savedLoose,
    machineQueues,
    launcherRoutes,
    playerPos: [player.position.x, player.position.y, player.position.z],
    playerYaw: player.yaw,
    playTimeSec: Math.floor(state.playTimeSec * 10) / 10,
    completedAtTimeSec:
      state.completedAtTimeSec !== null ? Math.floor(state.completedAtTimeSec * 10) / 10 : null,
    totalCreditsEarned: Math.floor(state.totalCreditsEarned),
    victoryAchieved: state.victoryAchieved,
  };
}

async function saveColony(): Promise<void> {
  if (isResetting || saveConflictDetected || saveBlockedByUnsupported || saveCoordinationUnavailable) {
    return;
  }
  const lockRes = await withSaveLock(() => {
    if (isResetting || saveConflictDetected || saveBlockedByUnsupported || saveCoordinationUnavailable) {
      return 'skipped' as const;
    }
    const nextRevision = saveExpectedRevision + 1;
    const payload = buildColonySavePayload(nextRevision);
    const writeResult = writeColonySave(payload, {
      expectedRevision: saveExpectedRevision,
      expectedColonyId: saveExpectedColonyId,
      expectExisting: saveExpectExisting,
      expectedLegacyRaw: saveLegacyRaw,
      allowOverwriteMalformed: saveAllowOverwriteMalformed,
    });
    if (writeResult === 'ok') {
      saveExpectExisting = true;
      saveExpectedRevision = nextRevision;
      saveExpectedColonyId = saveColonyId;
      saveLegacyRaw = undefined;
      saveAllowOverwriteMalformed = false;
      warnedSaveFailure = false;
      disarmReset();
      resetSaveBtn.disabled = false;
      resetSaveBtn.classList.remove('hidden');
      const pct = calcRebuildPercent(state.totalBricksPlaced, state.totalBricksNeeded);
      saveStatusLabel.textContent = `Colony auto-saved (${pct}% rebuilt)`;
    } else if (writeResult === 'conflict') {
      markSaveConflict();
    } else {
      saveStatusLabel.textContent = 'Auto-save failed (browser storage full or blocked)';
      if (!warnedSaveFailure) {
        warnedSaveFailure = true;
        hud.showToast('Warning: Browser storage write failed — latest progress was not saved');
      }
    }
    return writeResult;
  });

  if (lockRes.status === 'unavailable') {
    markSaveUnavailable();
  } else if (lockRes.status === 'error' && !saveConflictDetected && !saveCoordinationUnavailable) {
    saveStatusLabel.textContent = 'Auto-save failed (storage lock error)';
    if (!warnedSaveFailure) {
      warnedSaveFailure = true;
      hud.showToast('Warning: Storage lock failed — colony progress could not be saved');
    }
  }
}

function getMachineSpeedMultiplier(): number {
  let mult = state.gridEfficiency;
  if (state.upgrades.suit >= 2) mult *= 1.45;
  if (state.upgrades.suit >= 4) mult *= 1.4;
  mult *= 1 + state.pylonsOnline * 0.12;
  return mult;
}

function setCloudFilter(next: CloudFilter): void {
  if (state.cloudFilter === next) return;
  state.cloudFilter = next;
  sessionMutated = true;
  audio.playFilterClick();
}

function dropItemsToWorld(ejected: { type: ItemType; pos: THREE.Vector3 }[]): void {
  if (ejected.length === 0) return;
  sessionMutated = true;
  const look = player.getLookDirection(new THREE.Vector3());
  look.y = Math.max(-0.15, look.y);
  look.normalize();

  for (let i = 0; i < ejected.length; i++) {
    const it = ejected[i];
    const spreadX = (Math.random() - 0.5) * 1.4;
    const spreadZ = (Math.random() - 0.5) * 1.4;
    const spawnPos = player.position
      .clone()
      .addScaledVector(look, 1.35)
      .add(new THREE.Vector3(spreadX * 0.25, -0.35, spreadZ * 0.25));
    const vel = look
      .clone()
      .multiplyScalar(3.2 + Math.random() * 1.5)
      .add(new THREE.Vector3(spreadX, 1.4 + Math.random() * 0.9, spreadZ));
    looseItems.spawnLoose(it.type, spawnPos, vel, false, 2.8);
  }
  audio.playDropItem();
  player.triggerRecoil(0.03);
}

function handleBuildingCompleted(b: BuildingDefinition, silent = false): void {
  if (!silent) {
    audio.playBuildingComplete();
    addCredits(b.rewardCredits);
    looseItems.spawnSparks(b.center.clone().add(new THREE.Vector3(0, 2.6, 0)), 0x5eead4, 30, 7.2);
  }

  if (b.id === 'battery_bank') {
    state.batteryOnline = true;
    if (!silent) state.batteryCharge = state.batteryMax * 0.65;
    world.terminalScreenMat.color.setHex(0x2dd4bf);
    world.terminalScreenMat.emissive.setHex(0x0d9488);
    world.terminalScreenMat.emissiveIntensity = 1.6;
    world.terminalLight.color.setHex(0x2dd4bf);
    world.terminalLight.intensity = 2.0;
    world.hubTrimMat.color.setHex(0x38bdf8);
    world.hubTrimMat.emissive.setHex(0x0284c7);
    world.hubLight.color.setHex(0x7dd3fc);
    world.hubLight.intensity = 2.2;
    terminalLabel.updateText('Upgrade Terminal', 'ONLINE — PRESS E OR TAB', '#34d399');
    if (!silent) hud.showToast(`BATTERY BANK ONLINE! 240 MWh surge buffer + Upgrade Terminal [TAB] (+${b.rewardCredits} CR)`);
  } else if (b.id === 'silica_press') {
    state.silicaPressOnline = true;
    machines.setOnline('silica_press', true);
    if (!silent) hud.showToast(`SILICA PRESS ONLINE! (-20 MW load) Feed Silica → Glass Panels (+${b.rewardCredits} CR)`);
  } else if (b.id === 'conduit_mill') {
    state.conduitMillOnline = true;
    machines.setOnline('conduit_mill', true);
    if (!silent) hud.showToast(`CONDUIT MILL ONLINE! (-30 MW load) Feed Copper → Conduits (+${b.rewardCredits} CR)`);
  } else if (b.id === 'core_fab') {
    state.coreFabOnline = true;
    machines.setOnline('core_fab', true);
    if (!silent) hud.showToast(`CORE FABRICATOR ONLINE! (-40 MW load) Feed Cores → Gold Trim (+${b.rewardCredits} CR)`);
  } else if (b.id === 'solar_array') {
    state.solarOnline = true;
    if (!silent) hud.showToast(`SOLAR ARRAY ONLINE! +180 MW Grid Generation (+${b.rewardCredits} CR)`);
  } else if (b.id === 'fusion_reactor') {
    state.fusionOnline = true;
    if (!silent) hud.showToast(`FUSION REACTOR IGNITED! +380 MW Tokamak Output — Surplus Overclock Online! (+${b.rewardCredits} CR)`);
  } else if (b.id === 'drone_hangar') {
    state.droneHangarOnline = true;
    syncDroneFleet();
    if (!silent) hud.showToast(`DRONE HANGAR ONLINE! Autonomous Salvage & Builder Drones deployed (+${b.rewardCredits} CR)`);
  } else if (b.id === 'mass_relay') {
    state.massRelayOnline = true;
    launchers.activate();
    if (!silent) hud.showToast(`MASS RELAY ONLINE! Low-G Mass Launchers & Catch Pads activated (+${b.rewardCredits} CR)`);
  } else if (b.id === 'bio_dome') {
    state.bioDomeOnline = true;
    if (!silent) hud.showToast(`BIO-DOME SEALED! Biosphere restored + 20% Suit Thruster Boost (+${b.rewardCredits} CR)`);
  } else if (b.id === 'comm_spire') {
    state.commSpireOnline = true;
    if (!silent) hud.showToast(`ORBITAL COMM SPIRE ONLINE! Orbital Uplink established (+${b.rewardCredits} CR)`);
  } else if (b.id === 'habitat_quarter') {
    state.habitatOnline = true;
    if (!silent) hud.showToast(`HABITAT QUARTER ONLINE! Lunar town lit + Passive Colony Credits (+${b.rewardCredits} CR)`);
  } else if (b.id === 'orbital_drydock') {
    state.drydockOnline = true;
    if (!silent) hud.showToast(`ORBITAL STARSHIP COMPLETE! Main thrusters ignited (+${b.rewardCredits} CR)`);
  } else if (b.id.startsWith('extractor_')) {
    state.extractorsOnline++;
    extractors.setOnline(b.id, true);
    if (!silent) hud.showToast(`${b.name.toUpperCase()} ONLINE! (-25 MW) Auto-arcing ore to processor (+${b.rewardCredits} CR)`);
  } else if (b.id === 'pylon_west' || b.id === 'pylon_east') {
    state.pylonsOnline++;
    if (!silent) hud.showToast(`${b.name.toUpperCase()} LIT! +15 MW Solar Cap & +12% Refining (+${b.rewardCredits} CR)`);
  }

  state.powerGen = computePowerGen();
  state.powerLoad = computePowerLoad();
  if (!silent) {
    sessionMutated = true;
    saveColony();
  }
}

function handleBuyUpgrade(trackId: UpgradeTrackId): void {
  const currentLvl = state.upgrades[trackId];
  const next = getNextTier(trackId, currentLvl);
  if (!next || state.credits < next.cost) return;

  state.credits -= next.cost;
  state.upgrades[trackId] = next.level;
  sessionMutated = true;
  audio.playUpgrade();
  hud.showToast(`UPGRADED: ${next.name}`);

  if (state.droneHangarOnline && (trackId === 'suit' || trackId === 'automation')) {
    const before = drones.drones.length;
    syncDroneFleet();
    const added = drones.drones.length - before;
    if (added > 0) {
      hud.showToast(`BONUS: +${added} Helper Drone${added > 1 ? 's' : ''} Deployed!`);
    }
  }
  saveColony();
  hud.renderUpgrades(state, handleBuyUpgrade);
}

// Restore saved colony if one exists in localStorage
const saveLoadResult = loadColonySaveState();
const existingSave = saveLoadResult.status === 'ok' ? saveLoadResult.data : null;
if (existingSave) {
  saveExpectExisting = true;
  saveExpectedRevision = existingSave.revision ?? 0;
  saveExpectedColonyId = existingSave.colonyId;
  saveColonyId = existingSave.colonyId ?? generateColonyId();

  state.credits = existingSave.credits ?? 0;
  state.playTimeSec = existingSave.playTimeSec ?? 0;
  state.completedAtTimeSec = existingSave.completedAtTimeSec ?? null;
  state.totalCreditsEarned = existingSave.totalCreditsEarned ?? state.credits;
  state.victoryAchieved = existingSave.victoryAchieved === true;
  hud.setSandboxUnlocked(state.victoryAchieved);
  state.upgrades = {
    beam: existingSave.upgrades?.beam ?? 1,
    cloud: existingSave.upgrades?.cloud ?? 1,
    placement: existingSave.upgrades?.placement ?? 1,
    suit: existingSave.upgrades?.suit ?? 1,
    automation: existingSave.upgrades?.automation ?? 1,
  };
  state.cloudFilter = existingSave.cloudFilter ?? 'all';

  for (const idx of existingSave.destroyedWreckageIndices ?? []) {
    wreckage.destroyNodeSilently(idx);
  }
  blueprints.updateObstructions(wreckage, true);

  for (const b of blueprints.buildings) {
    const savedKeys = existingSave.placedKeysByBuilding?.[b.id];
    if (savedKeys && savedKeys.length > 0) {
      const keySet = new Set(savedKeys);
      for (const slot of b.slots) {
        if (!keySet.has(slot.key) || slot.placed) continue;
        const completed = blueprints.markSlotPlaced(slot, -1);
        state.totalBricksPlaced++;
        if (completed) handleBuildingCompleted(completed, true);
      }
      continue;
    }

    const indices = existingSave.placedByBuilding?.[b.id];
    if (!indices || indices.length === 0) continue;
    for (const i of indices) {
      const slot = b.slots[i];
      if (!slot || slot.placed) continue;
      const completed = blueprints.markSlotPlaced(slot, -1);
      state.totalBricksPlaced++;
      if (completed) handleBuildingCompleted(completed, true);
    }
  }

  const cap = getCloudCapacity(state.upgrades.cloud);
  for (const itemType of existingSave.cloudItems ?? []) {
    cloud.add(itemType, cap, player.position);
  }
  const deferredCatchPadRelocations: Array<{ li: SavedLooseItem; pad: NonNullable<ReturnType<typeof launchers.getCatchPad>> }> = [];
  for (const li of existingSave.looseItems ?? []) {
    const pos = new THREE.Vector3(li.pos[0], li.pos[1], li.pos[2]);
    // Defer genuinely staged legacy Catch Pad stock that needs relocation until after current-location stock is spawned
    if (li.catchPadId && li.onTray) {
      const pad = launchers.getCatchPad(li.catchPadId);
      if (pad && pos.distanceTo(pad.position) > 2.4) {
        deferredCatchPadRelocations.push({ li, pad });
        continue;
      }
    }
    looseItems.spawnLoose(
      li.type,
      pos,
      undefined,
      li.onTray,
      li.dropIgnoreTimer ?? 0,
      li.onTray ? li.catchPadId : undefined
    );
  }
  for (const { li, pad } of deferredCatchPadRelocations) {
    const free = launchers.findFreeCatchPadCell(pad, looseItems);
    const pos = free ? free.pos : pad.position.clone().add(new THREE.Vector3(0, 0.85, 0));
    looseItems.spawnLoose(
      li.type,
      pos,
      undefined,
      li.onTray,
      li.dropIgnoreTimer ?? 0,
      li.catchPadId
    );
  }
  for (const m of machines.machines) {
    const q = existingSave.machineQueues?.[m.id];
    if (q && m.online) m.queuedInput = q;
  }
  for (const l of launchers.launchers) {
    const route = existingSave.launcherRoutes?.[l.machineId];
    if (route) l.routeMode = route;
  }
  if (existingSave.playerPos) {
    const px = existingSave.playerPos[0];
    const pz = existingSave.playerPos[2];
    const safeY = Math.max(existingSave.playerPos[1], getTerrainHeight(px, pz) + 1.85);
    player.position.set(px, safeY, pz);
    player.yaw = existingSave.playerYaw ?? 0;
  }

  if (existingSave.batteryCharge !== undefined) {
    state.batteryCharge = Math.min(state.batteryMax, Math.max(0, existingSave.batteryCharge));
  } else if (state.batteryOnline) {
    state.batteryCharge = state.batteryMax;
  }

  const pct = calcRebuildPercent(state.totalBricksPlaced, state.totalBricksNeeded);
  const readyToLaunch =
    state.totalBricksNeeded > 0 &&
    state.totalBricksPlaced >= state.totalBricksNeeded &&
    !state.victoryAchieved;
  if (state.drydockOnline) {
    blueprints.setStarshipLaunchBeacon(
      readyToLaunch,
      state.totalBricksNeeded > 0 && state.totalBricksPlaced >= state.totalBricksNeeded
    );
  }
  playBtn.textContent = `CONTINUE COLONY (${pct}%)`;
  saveStatusLabel.textContent = readyToLaunch
    ? 'Outpost 100% rebuilt — visit Orbital Drydock & press [E] on the Starship to launch!'
    : `Saved colony restored (${pct}% rebuilt)`;
  resetSaveBtn.classList.remove('hidden');
} else {
  // Brand-new colony (or recovery from malformed/unsupported save): place 6 starter Hull Plates
  for (let i = 0; i < 6; i++) {
    const rec = machines.machines[0];
    const col = i % 3;
    const row = Math.floor(i / 3);
    const pos = rec.trayOrigin.clone().add(new THREE.Vector3((col - 1) * 0.54, 0, (row - 1) * 0.54));
    looseItems.spawnLoose('hull', pos, undefined, true);
  }

  if (saveLoadResult.status === 'malformed') {
    saveLegacyRaw = saveLoadResult.raw;
    saveAllowOverwriteMalformed = true;
    saveStatusLabel.textContent =
      'Corrupted save detected — new progress will replace it, or click CLEAR CORRUPT SAVE';
    resetSaveBtn.textContent = getDefaultResetLabel();
    resetSaveBtn.classList.remove('hidden');
  } else if (saveLoadResult.status === 'unsupported') {
    saveLegacyRaw = saveLoadResult.raw;
    saveBlockedByUnsupported = true;
    const verLabel = formatSaveVersion(saveLoadResult.version);
    saveStatusLabel.textContent = `Unsupported save version (${verLabel}) preserved — auto-save paused; click REPLACE SAVE to start fresh`;
    resetSaveBtn.textContent = getDefaultResetLabel();
    resetSaveBtn.classList.remove('hidden');
  } else if (saveLoadResult.status === 'error') {
    saveStatusLabel.textContent = 'Auto-save unavailable (browser storage blocked)';
  }
}

if (saveCoordinationUnavailable) {
  resetSaveBtn.disabled = true;
  resetSaveBtn.textContent = 'SAVE UNAVAILABLE';
  saveStatusLabel.textContent =
    'Auto-save disabled (browser Web Locks unavailable — use HTTPS or localhost)';
}

player.syncCamera();
warmUpSceneShaders();
const initialPlayerPos = player.position.clone();

// Safe double-click colony reset helper (shared by Pause Menu & Mission Complete modal)
function runGuardedColonyReset(onStatus?: (msg: string) => void): void {
  if (saveConflictDetected || saveCoordinationUnavailable || isResetting) return;
  disarmReset();
  isResetting = true;
  resetSaveBtn.disabled = true;
  victoryNewRunBtn.disabled = true;
  void (async () => {
    const lockRes = await withSaveLock(() => {
      if (saveConflictDetected) return 'conflict' as const;
      const guard: SaveWriteGuard = {
        expectedRevision: saveExpectedRevision,
        expectedColonyId: saveExpectedColonyId,
        expectExisting: saveExpectExisting,
        expectedLegacyRaw: saveLegacyRaw,
        allowOverwriteMalformed: saveAllowOverwriteMalformed,
        allowClearUnsupported: saveBlockedByUnsupported,
      };
      return clearColonySave(guard);
    });

    if (lockRes.status === 'unavailable') {
      isResetting = false;
      markSaveUnavailable();
      onStatus?.('Cannot start new run safely without browser Web Locks');
    } else if (saveConflictDetected) {
      isResetting = false;
      resetSaveBtn.disabled = true;
      resetSaveBtn.textContent = 'RELOAD TO SYNC';
      victoryNewRunBtn.disabled = true;
      onStatus?.('Colony changed in another tab — reload to sync');
    } else if (saveCoordinationUnavailable) {
      isResetting = false;
      markSaveUnavailable();
      onStatus?.('Cannot start new run safely without browser Web Locks');
    } else if (lockRes.status === 'error') {
      isResetting = false;
      resetSaveBtn.disabled = false;
      resetSaveBtn.textContent = getDefaultResetLabel();
      victoryNewRunBtn.disabled = false;
      victoryNewRunBtn.textContent = 'NEW TIMED RUN';
      saveStatusLabel.textContent = 'Reset failed (storage lock error — try again)';
      onStatus?.('Reset failed (storage lock error — try again)');
      hud.showToast('Unable to acquire storage lock — reset cancelled');
    } else if (lockRes.value === 'ok') {
      window.location.reload();
    } else if (lockRes.value === 'conflict') {
      isResetting = false;
      markSaveConflict();
      victoryNewRunBtn.disabled = true;
      onStatus?.('Colony changed in another tab — reload to sync');
    } else {
      isResetting = false;
      resetSaveBtn.disabled = false;
      resetSaveBtn.textContent = getDefaultResetLabel();
      victoryNewRunBtn.disabled = false;
      victoryNewRunBtn.textContent = 'NEW TIMED RUN';
      saveStatusLabel.textContent = 'Reset failed (browser storage blocked — try again)';
      onStatus?.('Reset failed (browser storage blocked — try again)');
      hud.showToast('Unable to clear browser storage');
    }
  })();
}

resetSaveBtn.addEventListener('click', () => {
  if (saveConflictDetected || saveCoordinationUnavailable || isResetting) return;
  if (!armedReset) {
    armedReset = true;
    resetSaveBtn.textContent = 'CONFIRM WIPE?';
    if (armedResetTimer !== null) window.clearTimeout(armedResetTimer);
    armedResetTimer = window.setTimeout(() => {
      armedResetTimer = null;
      disarmReset();
    }, 3500);
    return;
  }
  runGuardedColonyReset();
});

function flushSessionSave(): void {
  if (
    !isResetting &&
    sessionMutated &&
    !saveConflictDetected &&
    !saveBlockedByUnsupported &&
    !saveCoordinationUnavailable
  ) {
    void saveColony();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    flushSessionSave();
  }
});

window.addEventListener('pagehide', () => {
  flushSessionSave();
});

window.addEventListener('beforeunload', () => {
  flushSessionSave();
});

window.addEventListener('storage', (e) => {
  if (e.key === SAVE_KEY || e.key === null) {
    markSaveConflict();
  }
});

let suppressPauseOnUnlock = false;

function requestPointerLockSafe(): void {
  if (document.pointerLockElement === canvas) return;
  try {
    const maybePromise = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Browser may reject lock on Escape or during its ~1.25s post-exit cooldown.
        // Canvas click handler + HUD prompt let the player re-lock seamlessly.
      });
    }
  } catch {
    // Ignore synchronous security errors; canvas click will re-lock.
  }
}

function openUpgradeModal(): void {
  suppressPauseOnUnlock = true;
  hud.setMenuVisible(false);
  hud.setUpgradeModalOpen(true, state, handleBuyUpgrade);
  audio.setBeamActive(false);
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
}

// --- Endgame: Cinematic Starship Liftoff & Mission Complete Modal ---
const LAUNCH_CINEMATIC_DURATION = 8.4;
let launchCinematicActive = false;
let launchCinematicTime = 0;
let launchLastCountdownStep = -1;
let launchFlashTriggered = false;
let launchSparkTimer = 0;
let launchReadyAnnounced = false;
let armedVictoryNewRun = false;
let armedVictoryNewRunTimer: number | null = null;
const launchCamPos = new THREE.Vector3();
const launchLookTarget = new THREE.Vector3();
const launchShipOffset = new THREE.Vector3();

function getTotalUpgradeLevels(): number {
  return (
    state.upgrades.beam +
    state.upgrades.cloud +
    state.upgrades.placement +
    state.upgrades.suit +
    state.upgrades.automation
  );
}

function getMissionStats() {
  const completedSec = state.completedAtTimeSec ?? state.playTimeSec;
  const structuresOnline = blueprints.buildings.filter((b) => b.completed).length;
  return {
    completedSec,
    structuresOnline,
    structuresTotal: blueprints.buildings.length,
    blocksPlaced: state.totalBricksPlaced,
    powerGen: computePowerGen(),
    totalCreditsEarned: Math.max(state.totalCreditsEarned, state.credits),
    upgradeLevels: getTotalUpgradeLevels(),
    droneCount: drones.drones.length,
  };
}

function disarmVictoryNewRun(): void {
  if (armedVictoryNewRunTimer !== null) {
    window.clearTimeout(armedVictoryNewRunTimer);
    armedVictoryNewRunTimer = null;
  }
  armedVictoryNewRun = false;
  if (!isResetting) {
    victoryNewRunBtn.textContent = 'NEW TIMED RUN';
  }
}

function openVictoryModal(): void {
  disarmVictoryNewRun();
  suppressPauseOnUnlock = true;
  audio.setBeamActive(false);
  audio.stopStarshipLiftoff();
  victoryNewRunBtn.disabled = saveConflictDetected || saveCoordinationUnavailable;
  hud.setVictoryStatusHint(
    'Share your run stats with the team, keep exploring in Sandbox, or start a fresh timed run.'
  );
  hud.setVictoryModalOpen(true, getMissionStats());
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
}

function exitVictoryToSandbox(tryLock = true): void {
  disarmVictoryNewRun();
  hud.setVictoryModalOpen(false);
  blueprints.resetStarshipLaunch();
  player.gloveGroup.visible = true;
  player.syncCamera();
  enterGame(tryLock);
}

function startVictoryCinematic(isReplay = false): void {
  if (launchCinematicActive) return;
  audio.unlock();
  if (!isReplay && !state.victoryAchieved) {
    state.victoryAchieved = true;
    if (state.completedAtTimeSec === null) {
      state.completedAtTimeSec = state.playTimeSec;
    }
    blueprints.setStarshipLaunchBeacon(false, true);
    hud.setSandboxUnlocked(true);
    sessionMutated = true;
    void saveColony();
  }

  disarmVictoryNewRun();
  launchCinematicActive = true;
  launchCinematicTime = 0;
  launchLastCountdownStep = -1;
  launchFlashTriggered = false;
  launchSparkTimer = 0;
  launchShipOffset.set(0, 0, 0);

  audio.setBeamActive(false);
  player.gloveGroup.visible = false;
  suppressPauseOnUnlock = true;
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }

  blueprints.resetStarshipLaunch();
  hud.setLaunchCinematicVisible(true);
  hud.updateLaunchCinematicText(
    'T-3',
    'All 18 outpost structures online — pressurizing fusion thrusters...',
    'TELEMETRY LOCKED // SECTOR 04 AT 100%'
  );
}

function finishVictoryCinematic(skipped = false): void {
  if (!launchCinematicActive) return;
  launchCinematicActive = false;
  audio.stopStarshipLiftoff();
  if (skipped && !launchFlashTriggered) {
    audio.playVictoryFanfare();
  }
  hud.setLaunchCinematicVisible(false);
  openVictoryModal();
}

function updateLaunchCinematic(dt: number, nowSec: number): void {
  launchCinematicTime += dt;
  const t = launchCinematicTime;
  const origin = blueprints.starshipOrigin;

  // Countdown beeps & main engine roar
  if (t >= 0.0 && launchLastCountdownStep < 0) {
    launchLastCountdownStep = 0;
    audio.playCountdownBeep(false);
    hud.updateLaunchCinematicText(
      'T-3',
      'All 18 outpost structures online — pressurizing fusion thrusters...',
      'ORBITAL DRYDOCK // IGNITION SEQUENCE ARMED'
    );
  } else if (t >= 0.85 && launchLastCountdownStep < 1) {
    launchLastCountdownStep = 1;
    audio.playCountdownBeep(false);
    hud.updateLaunchCinematicText(
      'T-2',
      'Gantry clamps releasing — orbital uplink locked...',
      'ORBITAL COMM SPIRE // TRAJECTORY CLEAR'
    );
  } else if (t >= 1.7 && launchLastCountdownStep < 2) {
    launchLastCountdownStep = 2;
    audio.playCountdownBeep(false);
    hud.updateLaunchCinematicText(
      'T-1',
      'Fusion core at full overclock — standby for liftoff...',
      `GRID OUTPUT ${computePowerGen()} MW // NOMINAL`
    );
  } else if (t >= 2.5 && launchLastCountdownStep < 3) {
    launchLastCountdownStep = 3;
    audio.playCountdownBeep(true);
    audio.startStarshipLiftoff();
    hud.updateLaunchCinematicText(
      'MAIN ENGINE IGNITION',
      'Sector 04 Starship lifting off from Orbital Drydock!',
      'THRUST 100% // LIFTOFF CONFIRMED'
    );
  }

  let pitchX = 0;
  let plumeScale = 1.0;
  let shipVisible = true;

  if (t < 2.5) {
    const p = t / 2.5;
    const jitter = p * p * 0.075;
    launchShipOffset.set(
      (Math.random() - 0.5) * jitter,
      Math.max(0, (p - 0.7) * 0.4),
      (Math.random() - 0.5) * jitter
    );
    plumeScale = 1.0 + p * p * 1.9;
  } else if (t < 6.4) {
    const u = (t - 2.5) / 3.9;
    const liftY = Math.pow(u, 2.3) * 165;
    const pitchProgress = Math.max(0, (u - 0.12) / 0.88);
    pitchX = Math.min(0.95, Math.pow(pitchProgress, 1.35) * 0.95);
    const surgeZ = -Math.pow(Math.max(0, u - 0.12), 2.4) * 125;
    launchShipOffset.set(0, liftY, surgeZ);
    plumeScale = 2.9 + Math.sin(t * 36) * 0.35 + u * 1.15;

    if (t >= 3.4) {
      const altMeters = Math.round(liftY * 14);
      const velMs = Math.round(u * u * 1480);
      hud.updateLaunchCinematicText(
        'LIFTOFF — CLEARING CRATER',
        'Ascending into high lunar orbit...',
        `ALT ${altMeters.toLocaleString()} M // VEL ${velMs.toLocaleString()} M/S`
      );
    }
  } else {
    shipVisible = false;
    if (!launchFlashTriggered) {
      launchFlashTriggered = true;
      const flashPos = origin.clone().add(launchShipOffset);
      looseItems.spawnSparks(flashPos, 0x38bdf8, 42, 16.0);
      looseItems.spawnSparks(flashPos, 0xfacc15, 28, 12.5);
      audio.playVictoryFanfare();
      hud.updateLaunchCinematicText(
        'ORBITAL INSERTION CONFIRMED',
        'Sector 04 is fully restored — welcome to the stars.',
        'MISSION COMPLETE // ALL SYSTEMS GREEN'
      );
    }
  }

  blueprints.setStarshipLaunchTransform(launchShipOffset, pitchX, plumeScale, shipVisible);

  // Stream roaring exhaust sparks behind all 3 engines
  if (shipVisible) {
    launchSparkTimer += dt;
    const sparkInterval = t < 2.5 ? 0.055 : 0.022;
    if (launchSparkTimer >= sparkInterval) {
      launchSparkTimer = 0;
      const nozzles = blueprints.getStarshipNozzleWorldPositions();
      for (const np of nozzles) {
        looseItems.spawnSparks(np, t < 2.5 ? 0xfacc15 : 0x38bdf8, t < 2.5 ? 2 : 3, t < 2.5 ? 4.2 : 6.8);
      }
    }
  }

  // Sweeping cinematic camera overlooking the Orbital Drydock & tracking the Starship into orbit
  const orbitAngle = Math.min(1, t / LAUNCH_CINEMATIC_DURATION) * 0.42;
  const camRadius = 25.5;
  const baseAngle = Math.PI * 0.72 + orbitAngle;
  const shake = t >= 2.2 && t <= 4.3 ? Math.max(0, 1 - Math.abs(t - 3.0) / 1.3) * 0.28 : 0;
  launchCamPos.set(
    origin.x + Math.cos(baseAngle) * camRadius + (Math.random() - 0.5) * shake,
    origin.y + 7.2 + Math.min(1, t / 6.4) * 5.0 + (Math.random() - 0.5) * shake,
    origin.z + Math.sin(baseAngle) * camRadius + (Math.random() - 0.5) * shake
  );
  camera.position.copy(launchCamPos);

  const trackWeight = t < 6.4 ? 0.88 : 0.88;
  launchLookTarget.copy(origin).addScaledVector(launchShipOffset, trackWeight);
  launchLookTarget.y += 1.5;
  camera.lookAt(launchLookTarget);

  if (state.fusionOnline && blueprints.fusionTokamak) {
    blueprints.fusionTokamak.rotation.y += dt * 1.9;
    blueprints.fusionTokamak.rotation.z = Math.sin(nowSec * 1.6) * 0.14;
  }
  looseItems.updateSparks(dt);
  blueprints.refreshInstances(nowSec);

  if (t >= LAUNCH_CINEMATIC_DURATION) {
    finishVictoryCinematic(false);
  }
}

skipLaunchBtn.addEventListener('click', () => finishVictoryCinematic(true));
victorySandboxBtn.addEventListener('click', () => exitVictoryToSandbox(true));
victoryReplayBtn.addEventListener('click', () => {
  hud.setVictoryModalOpen(false);
  startVictoryCinematic(true);
});
menuVictoryBtn.addEventListener('click', () => {
  if (!state.victoryAchieved) return;
  openVictoryModal();
});
victoryCopyBtn.addEventListener('click', () => {
  const s = getMissionStats();
  const rank = computeMissionRank(s.completedSec, s.upgradeLevels);
  const summary = [
    `Colony Reclaimer — Sector 04 Reclaimed!`,
    `Rank: ${rank.grade} (${rank.title}) | Time: ${formatPlayTime(s.completedSec)}`,
    `Outpost: ${s.structuresOnline}/${s.structuresTotal} Structures (${s.blocksPlaced} Blocks) | Grid: ${s.powerGen} MW`,
    `Credits Earned: ${Math.floor(s.totalCreditsEarned).toLocaleString()} | Upgrades: ${s.upgradeLevels}/20 | Fleet: ${s.droneCount} Drones`,
  ].join('\n');

  const markCopied = () => {
    victoryCopyBtn.textContent = 'COPIED!';
    hud.setVictoryStatusHint('Run stats copied to clipboard — paste in Slack or chat to compare!');
    window.setTimeout(() => {
      victoryCopyBtn.textContent = 'COPY RUN STATS';
    }, 2200);
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard
      .writeText(summary)
      .then(markCopied)
      .catch(() => {
        hud.setVictoryStatusHint(summary.replace(/\n/g, ' • '));
      });
  } else {
    hud.setVictoryStatusHint(summary.replace(/\n/g, ' • '));
  }
});

victoryNewRunBtn.addEventListener('click', () => {
  if (saveConflictDetected || saveCoordinationUnavailable || isResetting) return;
  if (!armedVictoryNewRun) {
    armedVictoryNewRun = true;
    victoryNewRunBtn.textContent = 'CONFIRM NEW RUN?';
    if (armedVictoryNewRunTimer !== null) window.clearTimeout(armedVictoryNewRunTimer);
    armedVictoryNewRunTimer = window.setTimeout(() => {
      armedVictoryNewRunTimer = null;
      disarmVictoryNewRun();
    }, 3500);
    return;
  }
  disarmVictoryNewRun();
  runGuardedColonyReset((msg) => hud.setVictoryStatusHint(msg));
});

function enterGame(tryLock = true): void {
  audio.unlock();
  suppressPauseOnUnlock = false;
  hud.setUpgradeModalOpen(false, state, handleBuyUpgrade);
  hud.setVictoryModalOpen(false);
  hud.setMenuVisible(false);
  hud.updateCompass(player.yaw, player.position.x, player.position.z, state);
  if (tryLock) {
    requestPointerLockSafe();
  }
}

playBtn.addEventListener('click', () => enterGame(true));
closeUpgradesBtn.addEventListener('click', () => enterGame(true));

// Clicking anywhere on the canvas while unlocked & no modal is open immediately re-locks cursor
canvas.addEventListener('click', () => {
  if (
    !player.isLocked &&
    !launchCinematicActive &&
    !hud.isUpgradeModalOpen() &&
    !hud.isVictoryModalOpen() &&
    !hud.isMenuVisible()
  ) {
    audio.unlock();
    requestPointerLockSafe();
  }
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    suppressPauseOnUnlock = false;
    hud.setUpgradeModalOpen(false, state, handleBuyUpgrade);
    hud.setVictoryModalOpen(false);
    hud.setMenuVisible(false);
    return;
  }
  audio.setBeamActive(false);
  if (suppressPauseOnUnlock) {
    suppressPauseOnUnlock = false;
    return;
  }
  if (!hud.isUpgradeModalOpen() && !hud.isVictoryModalOpen() && !launchCinematicActive) {
    hud.setMenuVisible(true);
    playBtn.textContent = 'RESUME MISSION';
  }
});

document.addEventListener('pointerlockerror', () => {
  // Never strand the player: if no menu is up, the HUD prompts to click canvas to re-lock.
  audio.setBeamActive(false);
});

window.addEventListener('keydown', (e) => {
  if (launchCinematicActive) {
    if (e.code === 'Escape' || e.code === 'Space') {
      e.preventDefault();
      finishVictoryCinematic(true);
    }
    return;
  }
  if (hud.isVictoryModalOpen()) {
    if (e.code === 'Escape') {
      e.preventDefault();
      exitVictoryToSandbox(false);
    }
    return;
  }
  if (e.code === 'Tab') {
    // Allow standard keyboard focus navigation when the Pause/Start menu is open
    if (hud.isMenuVisible()) return;
    e.preventDefault();
    if (!state.batteryOnline) {
      if (player.isLocked) hud.showToast('Rebuild the Battery Bank to power the Upgrade Terminal!');
      return;
    }
    if (hud.isUpgradeModalOpen()) {
      enterGame(true);
    } else {
      openUpgradeModal();
    }
  } else if (e.code === 'Escape') {
    if (hud.isUpgradeModalOpen()) {
      e.preventDefault();
      // Escape isn't a browser user-activation gesture for pointer lock, so close the modal
      // cleanly without popping the pause menu; clicking anywhere on the canvas re-locks aim.
      enterGame(false);
    } else if (!player.isLocked && !hud.isMenuVisible()) {
      hud.setMenuVisible(true);
      playBtn.textContent = 'RESUME MISSION';
    }
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.resize(window.innerWidth, window.innerHeight);
});

// Raycasting & timers
const raycaster = new THREE.Raycaster();
const centerNdc = new THREE.Vector2(0, 0);
const muzzlePos = new THREE.Vector3();
let placeCooldown = 0;
let feedCooldown = 0;
let replenishTimer = 0;
let autoSaveTimer = 0;
let simTimeSec = 0;
let lastTime = performance.now();

function tryFeedMachine(machine: ProcessorMachine, burstCount: number): boolean {
  if (!machine.online) return false;
  let fed = 0;
  for (let i = 0; i < burstCount; i++) {
    const origin = cloud.take(machine.inputType as RawMaterial);
    if (!origin) break;
    fed++;
    machine.inFlightInput++;
    looseItems.spawnArc(machine.inputType, origin, machine.hopperPos, 0.85, 0.18, () => {
      machine.inFlightInput = Math.max(0, machine.inFlightInput - 1);
      machines.feed(machine, 1);
      looseItems.spawnSparks(machine.hopperPos, machine.accentHex, 5, 2.4);
    });
  }
  if (fed > 0) {
    sessionMutated = true;
    audio.playFeedHopper();
    player.triggerRecoil(0.03);
    return true;
  }
  return false;
}

const DIGIT_TO_FILTER: Record<number, CloudFilter> = {
  0: 'all',
  1: 'scrap',
  2: 'silica',
  3: 'copper',
  4: 'auric',
  5: 'hull',
  6: 'glass',
  7: 'conduit',
  8: 'gold',
};

function animate(): void {
  requestAnimationFrame(animate);
  const nowMs = performance.now();
  const dt = Math.min(0.05, (nowMs - lastTime) / 1000);
  lastTime = nowMs;

  const isPaused = hud.isMenuVisible() || hud.isUpgradeModalOpen() || hud.isVictoryModalOpen();

  // Ambient sky rotation keeps the backdrop alive; pause all colony simulation while menus are open
  world.planetGroup.rotation.y += dt * 0.012;
  if (launchCinematicActive) {
    simTimeSec += dt;
    updateLaunchCinematic(dt, simTimeSec);
    post.render();
    return;
  }
  if (isPaused) {
    audio.setBeamActive(false);
    blueprints.refreshInstances(simTimeSec);
    post.render();
    return;
  }

  simTimeSec += dt;
  state.playTimeSec += dt;
  const nowSec = simTimeSec;

  // When 100% is reached, lock in completion time and direct the player to the Starship
  // (putting the player in control of when to trigger the launch sequence!)
  const outpostComplete =
    state.totalBricksNeeded > 0 && state.totalBricksPlaced >= state.totalBricksNeeded;
  if (outpostComplete && !state.victoryAchieved && !launchReadyAnnounced) {
    launchReadyAnnounced = true;
    if (state.completedAtTimeSec === null) {
      state.completedAtTimeSec = state.playTimeSec;
      sessionMutated = true;
      void saveColony();
    }
    blueprints.setStarshipLaunchBeacon(true, true);
    audio.playBuildingComplete();
    hud.showToast(
      'OUTPOST 100% RECLAIMED! Visit the Orbital Drydock & press [E] on the Starship to launch!'
    );
  }

  if (state.fusionOnline && blueprints.fusionTokamak) {
    blueprints.fusionTokamak.rotation.y += dt * 1.9;
    blueprints.fusionTokamak.rotation.z = Math.sin(nowSec * 1.6) * 0.14;
  }
  const prevBatteryRounded = Math.round(state.batteryCharge);
  updatePowerGrid(dt, nowSec);
  if (state.batteryOnline && Math.round(state.batteryCharge) !== prevBatteryRounded) {
    sessionMutated = true;
  }

  placeCooldown = Math.max(0, placeCooldown - dt);
  feedCooldown = Math.max(0, feedCooldown - dt);
  replenishTimer += dt;
  if (replenishTimer > 6) {
    replenishTimer = 0;
    wreckage.ensureReplenishment(looseItems);
  }
  if (saveExpectExisting && player.position.distanceToSquared(initialPlayerPos) > 0.25) {
    sessionMutated = true;
  }
  autoSaveTimer += dt;
  if (autoSaveTimer > 4.0) {
    autoSaveTimer = 0;
    flushSessionSave();
  }
  if (state.habitatOnline) {
    const prevCreditsInt = Math.floor(state.credits);
    addCredits(dt * 2.0);
    if (Math.floor(state.credits) !== prevCreditsInt) {
      sessionMutated = true;
    }
  }

  let activeMode: 'idle' | 'beam' | 'build' | 'vacuum' = 'idle';
  let crosshairMode: 'idle' | 'beam' | 'build' | 'blocked' | 'vacuum' = 'idle';
  beamVisual.hide();

  if (player.isLocked) {
    if (player.justPressedL && state.victoryAchieved) {
      player.clearOneShotInputs();
      startVictoryCinematic(true);
      post.render();
      return;
    }

    // --- Mag-Filter Controls ---
    if (player.justPressedF) {
      const next: CloudFilter =
        state.cloudFilter === 'all'
          ? 'raw'
          : state.cloudFilter === 'raw'
            ? 'blocks'
            : 'all';
      setCloudFilter(next);
    }
    if (player.wheelStep !== 0) {
      const idx = CLOUD_FILTER_ORDER.indexOf(state.cloudFilter);
      const nextIdx = (idx + Math.sign(player.wheelStep) + CLOUD_FILTER_ORDER.length) % CLOUD_FILTER_ORDER.length;
      setCloudFilter(CLOUD_FILTER_ORDER[nextIdx]);
    }
    if (player.justPressedDigit !== null && DIGIT_TO_FILTER[player.justPressedDigit]) {
      setCloudFilter(DIGIT_TO_FILTER[player.justPressedDigit]);
    }

    // --- Cloud Drop (Q / Shift+Q) & Purge Non-Filter (X) ---
    if (player.justPressedQ) {
      const maxDrop = player.shiftDown ? cloud.count : 1;
      const dropped = cloud.takeMatching(state.cloudFilter, maxDrop);
      if (dropped.length > 0) {
        dropItemsToWorld(dropped);
      } else {
        hud.showToast(`No ${getFilterLabel(state.cloudFilter)} items in cloud to drop`);
      }
    }
    if (player.justPressedX) {
      if (state.cloudFilter === 'all') {
        const dropped = cloud.takeMatching('all', cloud.count);
        if (dropped.length > 0) {
          dropItemsToWorld(dropped);
          hud.showToast(`Ejected ${dropped.length} items from Orbital Cloud`);
        }
      } else {
        const purged = cloud.takeNonMatching(state.cloudFilter);
        if (purged.length > 0) {
          dropItemsToWorld(purged);
          hud.showToast(`Purged ${purged.length} non-${getFilterLabel(state.cloudFilter)} items`);
        } else {
          hud.showToast(`Cloud only contains ${getFilterLabel(state.cloudFilter)} items`);
        }
      }
    }

    raycaster.setFromCamera(centerNdc, camera);
    const ray = raycaster.ray;

    // 1. Upgrade Terminal & 1B. Starship Launch Console / Starship (strictly forward-facing ray checks)
    const tmpAimPoint = new THREE.Vector3();
    const tmpAimVec = new THREE.Vector3();
    const rayAimDistance = (point: THREE.Vector3, maxDist: number, maxRadius: number): number => {
      tmpAimVec.copy(point).sub(ray.origin);
      const proj = tmpAimVec.dot(ray.direction);
      if (proj <= 0 || proj > maxDist) return Infinity;
      const perpSq = tmpAimVec.lengthSq() - proj * proj;
      return perpSq <= maxRadius * maxRadius ? proj : Infinity;
    };

    tmpAimPoint.copy(world.terminalPosition).setY(world.terminalPosition.y + 1.4);
    const dTerminal = rayAimDistance(tmpAimPoint, 4.4, 1.05);

    let dStarship = Infinity;
    if (state.drydockOnline) {
      tmpAimPoint.copy(blueprints.starshipConsolePos).setY(blueprints.starshipConsolePos.y + 1.05);
      dStarship = Math.min(dStarship, rayAimDistance(tmpAimPoint, 5.5, 1.25));
      dStarship = Math.min(dStarship, rayAimDistance(blueprints.starshipOrigin, 17.5, 4.0));
    }

    // 2. Wreckage
    const wreckHits = raycaster.intersectObjects(wreckage.activeMeshes, false);
    const wreckHit = wreckHits.length > 0 && wreckHits[0].distance < 13.5 ? wreckHits[0] : null;
    const targetNode: WreckageNode | null = wreckHit
      ? (wreckHit.object.userData.wreckageNode as WreckageNode)
      : null;

    // 3. Machine Hoppers
    const machineHits = raycaster.intersectObjects(machines.getHitMeshes(), false);
    const machineHit = machineHits.length > 0 && machineHits[0].distance < 10.5 ? machineHits[0] : null;
    const targetMachine: ProcessorMachine | null = machineHit
      ? (machineHit.object.userData.machine as ProcessorMachine)
      : null;

    // 4. Mass Launchers
    const launcherHits = raycaster.intersectObjects(launchers.getHitMeshes(), false);
    const launcherHit = launcherHits.length > 0 && launcherHits[0].distance < 9.5 ? launcherHits[0] : null;
    const targetLauncher: MassLauncher | null = launcherHit
      ? (launcherHit.object.userData.launcher as MassLauncher)
      : null;

    // 5. Blueprints
    const slotHit = blueprints.raycastUnplacedSlot(ray, 12.5);

    const dWreck = wreckHit ? wreckHit.distance : Infinity;
    const dMachine = machineHit ? machineHit.distance : Infinity;
    const dLauncher = launcherHit ? launcherHit.distance : Infinity;
    const dSlot = slotHit ? slotHit.distance : Infinity;

    // Unified primary target priority by nearest distance — prompt AND E interaction always agree!
    type AimTarget = 'terminal' | 'starship' | 'launcher' | 'machine' | 'wreck' | 'slot' | 'none';
    let aimTarget: AimTarget = 'none';
    let bestDist = Infinity;
    if (dTerminal < bestDist) {
      bestDist = dTerminal;
      aimTarget = 'terminal';
    }
    if (dStarship < bestDist) {
      bestDist = dStarship;
      aimTarget = 'starship';
    }
    if (targetLauncher && dLauncher < bestDist) {
      bestDist = dLauncher;
      aimTarget = 'launcher';
    }
    if (targetMachine && dMachine < bestDist && (targetMachine.online || !targetNode)) {
      bestDist = dMachine;
      aimTarget = 'machine';
    }
    if (targetNode && dWreck < bestDist) {
      bestDist = dWreck;
      aimTarget = 'wreck';
    }
    if (slotHit && dSlot < bestDist) {
      bestDist = dSlot;
      aimTarget = 'slot';
    }

    // Handle E interact strictly on the displayed aimTarget (proximity hopper feed ONLY when aimTarget === 'none')
    if (player.justPressedE) {
      if (aimTarget === 'terminal') {
        if (state.batteryOnline) {
          openUpgradeModal();
        } else {
          hud.showToast('Terminal Offline — Rebuild the Battery Bank right behind it!');
        }
      } else if (aimTarget === 'starship') {
        if (outpostComplete) {
          player.clearOneShotInputs();
          startVictoryCinematic(state.victoryAchieved);
          post.render();
          return;
        } else {
          const remaining = Math.max(0, state.totalBricksNeeded - state.totalBricksPlaced);
          hud.showToast(
            `Starship Launch Standby — complete all 18 structures (${remaining} blocks remaining)!`
          );
        }
      } else if (aimTarget === 'launcher' && targetLauncher) {
        const route = launchers.cycleRoute(targetLauncher);
        sessionMutated = true;
        audio.playFilterClick();
        hud.showToast(`${MATERIALS[targetLauncher.blockType].shortLabel} Launcher → ${route}`);
      } else if (aimTarget === 'machine' && targetMachine) {
        if (!targetMachine.online) {
          hud.showToast(`${targetMachine.name} offline — complete ${targetMachine.unlockBuildingName} first!`);
        } else if (!tryFeedMachine(targetMachine, 6)) {
          hud.showToast(`No ${MATERIALS[targetMachine.inputType].label} in your Orbital Cloud!`);
        }
      } else if (aimTarget === 'none') {
        const nearestMachine = machines.machines
          .filter((m) => m.online && m.hopperPos.distanceTo(player.position) < 6.8)
          .sort((a, b) => a.hopperPos.distanceTo(player.position) - b.hopperPos.distanceTo(player.position))[0];
        if (nearestMachine && !tryFeedMachine(nearestMachine, 6)) {
          hud.showToast(`No ${MATERIALS[nearestMachine.inputType].label} in your Orbital Cloud!`);
        }
      }
    }

    // Only clear hover when NOT aiming at a blueprint slot (avoids dirtying all 9 instanced buffers every steady-aim frame!)
    if (aimTarget !== 'slot') {
      blueprints.setHoveredSlot(null, false);
    }

    if (aimTarget === 'terminal') {
      if (state.batteryOnline) {
        hud.setTargetPrompt('SUIT UPGRADE TERMINAL [ONLINE]', 'Press E or TAB to open upgrades');
      } else {
        hud.setTargetPrompt(
          'SUIT UPGRADE TERMINAL [OFFLINE]',
          'Rebuild the Battery Bank to restore power',
          true
        );
      }
    } else if (aimTarget === 'starship') {
      if (outpostComplete) {
        hud.setTargetPrompt(
          state.victoryAchieved
            ? 'SECTOR 04 STARSHIP [ORBITAL READY]'
            : '★ SECTOR 04 STARSHIP [LAUNCH READY] ★',
          state.victoryAchieved
            ? 'Press E to Replay Starship Launch Sequence'
            : 'Press E to Initiate Starship Launch Sequence'
        );
      } else {
        hud.setTargetPrompt(
          'STARSHIP LAUNCH CONSOLE [STANDBY]',
          `Complete all 18 structures (${state.totalBricksPlaced}/${state.totalBricksNeeded} blocks) to unlock launch`,
          true
        );
      }
    } else if (aimTarget === 'launcher' && targetLauncher) {
      const route = launchers.getRouteLabel(targetLauncher);
      hud.setTargetPrompt(
        `Mass Launcher (${MATERIALS[targetLauncher.blockType].label}) — ${route}`,
        'Press E to cycle target Catch Pad or Pause'
      );
    } else if (aimTarget === 'machine' && targetMachine) {
      const inMeta = MATERIALS[targetMachine.inputType];
      const outMeta = MATERIALS[targetMachine.outputType];
      if (!targetMachine.online) {
        hud.setTargetPrompt(
          `${targetMachine.name} [OFFLINE]`,
          `Complete the ${targetMachine.unlockBuildingName} structure to activate`,
          true
        );
      } else {
        const held = cloud.countOf(targetMachine.inputType);
        hud.setTargetPrompt(
          `${targetMachine.name} (${inMeta.shortLabel} → 2x ${outMeta.shortLabel})`,
          held > 0
            ? `Hold LMB or Press E to feed ${inMeta.label} (${held} in cloud) | Queue: ${targetMachine.queuedInput}`
            : `Gather ${inMeta.label} with Disassembly Beam | Queue: ${targetMachine.queuedInput}`
        );
        if (player.mouseLeftDown && feedCooldown <= 0 && held > 0) {
          tryFeedMachine(targetMachine, 1);
          feedCooldown = 0.14;
        }
      }
    } else if (aimTarget === 'wreck' && targetNode) {
      crosshairMode = 'beam';
      const pct = Math.ceil((targetNode.hp / targetNode.maxHp) * 100);
      const resLabel = MATERIALS[targetNode.resource].label;
      const wreckName =
        targetNode.resource === 'scrap'
          ? 'Collapsed Hull Wreckage'
          : targetNode.resource === 'silica'
            ? 'Silica Crystal Cluster'
            : targetNode.resource === 'copper'
              ? 'Twisted Copper Conduit Wreck'
              : 'Derelict Reactor Core';
      hud.setTargetPrompt(`${wreckName} (${pct}%)`, `Hold LMB to Disassemble → ${resLabel}`);

      if (player.mouseLeftDown) {
        activeMode = 'beam';
        player.getMuzzleWorldPosition(muzzlePos);
        const dps = getBeamDps(state.upgrades.beam);
        const bonus = getBeamBonusDrop(state.upgrades.beam);
        const maxExtra = getBeamTargets(state.upgrades.beam) - 1;
        const extras =
          maxExtra > 0
            ? wreckage.findNearbyActiveNodes(targetNode.basePosition, targetNode, 5.2, maxExtra)
            : [];

        beamVisual.renderBeams(
          muzzlePos,
          wreckHit!.point,
          extras.map((e) => e.basePosition)
        );
        audio.setBeamActive(true, 1 - targetNode.hp / targetNode.maxHp);

        if (Math.random() < dt * 28) {
          looseItems.spawnSparks(wreckHit!.point, MATERIALS[targetNode.resource].color, 1, 3.0);
        }

        const primaryBroke = wreckage.damageNode(targetNode, dps * dt, bonus, looseItems);
        let anyBroke = primaryBroke;
        for (const ex of extras) {
          if (wreckage.damageNode(ex, dps * 0.72 * dt, bonus, looseItems)) {
            anyBroke = true;
          }
        }
        if (anyBroke) {
          sessionMutated = true;
          audio.playShatter();
          blueprints.updateObstructions(wreckage, true);
        }
      }
    } else if (aimTarget === 'slot' && slotHit) {
      const { slot, building } = slotHit;
      const blocked = blueprints.isSlotObstructed(slot);
      const matMeta = MATERIALS[slot.material];
      const held = cloud.countOf(slot.material);
      const prog = blueprints.getBuildingProgress(building);

      blueprints.setHoveredSlot(slot, blocked);

      if (blocked) {
        crosshairMode = 'blocked';
        hud.setTargetPrompt(
          `${building.name} — OBSTRUCTED`,
          'Use Disassembly Beam (LMB) to clear collapsed wreckage off this pad first!',
          true
        );
      } else if (held > 0) {
        crosshairMode = 'build';
        hud.setTargetPrompt(
          `${building.name} (${prog.placed}/${prog.total}) — Needs ${matMeta.label}`,
          state.upgrades.placement >= 2
            ? `Hold LMB to Stream ${matMeta.label} (${held} in cloud)`
            : `Click LMB to Snap ${matMeta.label} (${held} in cloud)`
        );

        const canStream = state.upgrades.placement >= 2;
        const wantsPlace =
          placeCooldown <= 0 &&
          (player.justClickedLeft || (canStream && player.mouseLeftDown));
        if (wantsPlace) {
          activeMode = 'build';
          const burst = getPlacementBurst(state.upgrades.placement);
          const targets = [slot, ...blueprints.findAdjacentMatchingSlots(slot, burst - 1)];

          let fired = 0;
          for (const tSlot of targets) {
            const origin = cloud.take(tSlot.material);
            if (!origin) break;
            fired++;
            const completed = blueprints.markSlotPlaced(tSlot, nowSec + 0.16);
            state.totalBricksPlaced++;
            addCredits(MATERIALS[tSlot.material].placeCredits);

            looseItems.spawnArc(tSlot.material, origin, tSlot.position, 0.75, 0.16, () => {
              looseItems.spawnSparks(tSlot.position, MATERIALS[tSlot.material].color, 6, 2.8);
              audio.playBrickSnap(tSlot.material === 'glass' || tSlot.material === 'gold');
            });

            if (completed) {
              handleBuildingCompleted(completed);
            }
          }

          if (fired > 0) {
            sessionMutated = true;
            player.triggerRecoil(0.045);
            placeCooldown = getPlacementInterval(state.upgrades.placement);
          }
        }
      } else {
        crosshairMode = 'idle';
        let hint = 'Refine raw salvage at a processor to print this block';
        if (slot.material === 'hull') hint = 'Feed Raw Scrap into the Matter Reclaimer (Hub)';
        else if (slot.material === 'glass') {
          hint = state.silicaPressOnline
            ? 'Feed Silica Shards into the Silica Glass Press (West)'
            : 'Rebuild the Silica Glass Press (West) to unlock Glass Panels';
        } else if (slot.material === 'conduit') {
          hint = state.conduitMillOnline
            ? 'Feed Copper Coils into the Conduit Mill (South-West)'
            : 'Rebuild the Conduit Mill (South-West) to unlock Copper Conduits';
        } else if (slot.material === 'gold') {
          hint = state.coreFabOnline
            ? 'Feed Reactor Cores into the Core Fabricator (South-East)'
            : 'Rebuild the Core Fabricator (South-East) to unlock Gold Trim';
        }
        hud.setTargetPrompt(`${building.name} — Needs ${matMeta.label}`, hint, true);
      }
    } else {
      hud.setTargetPrompt(null);
    }

    if (player.mouseRightDown) {
      activeMode = 'vacuum';
      crosshairMode = 'vacuum';
    }
  } else if (!hud.isUpgradeModalOpen() && !hud.isMenuVisible()) {
    hud.setTargetPrompt(
      'CLICK ANYWHERE TO RESUME AIM',
      'Browser requires a click to re-lock cursor • Press ESC for Pause Menu'
    );
  }

  if (activeMode !== 'beam') {
    audio.setBeamActive(false);
  }

  hud.setCrosshairMode(crosshairMode);

  // Update simulation systems
  player.update(dt, state.upgrades.suit, state.bioDomeOnline, activeMode);
  wreckage.update(dt);
  blueprints.updateObstructions(wreckage, false);

  const cloudCap = getCloudCapacity(state.upgrades.cloud);
  const autoMag = getAutoMagnetRadius(state.upgrades.cloud);
  const canMidAirCatch = state.upgrades.cloud >= 3;
  looseItems.update(
    dt,
    player.position,
    player.mouseRightDown && player.isLocked,
    autoMag,
    state.cloudFilter,
    canMidAirCatch,
    Math.max(0, cloudCap - cloud.count),
    (type, pos) => {
      if (cloud.add(type, cloudCap, pos)) {
        sessionMutated = true;
        audio.playPickup();
      }
    }
  );

  cloud.update(dt, player.position, player.yaw);

  const speedMult = getMachineSpeedMultiplier();
  const autoSpeed = getAutomationSpeed(state.upgrades.automation) * state.gridEfficiency;
  machines.update(dt, speedMult, looseItems, (m) => {
    addCredits(MATERIALS[m.outputType].refineCredits);
    sessionMutated = true;
    audio.playPrintBrick();
  });

  extractors.update(
    dt,
    autoSpeed,
    getExtractorYield(state.upgrades.automation),
    machines,
    looseItems,
    () => {
      sessionMutated = true;
      audio.playMassLaunch();
    }
  );

  launchers.update(dt, speedMult * getAutomationSpeed(state.upgrades.automation), machines, blueprints, looseItems, () => {
    sessionMutated = true;
    audio.playMassLaunch();
  });

  drones.update(
    dt,
    nowSec,
    0.4 + 0.6 * state.gridEfficiency,
    wreckage,
    looseItems,
    machines,
    blueprints,
    (slot, completed) => {
      state.totalBricksPlaced++;
      addCredits(MATERIALS[slot.material].placeCredits);
      sessionMutated = true;
      if (completed) handleBuildingCompleted(completed);
    },
    () => {
      sessionMutated = true;
    }
  );

  blueprints.refreshInstances(nowSec);
  for (const b of blueprints.buildings) {
    const lbl = buildingLabels.get(b.id);
    if (!lbl) continue;
    const prog = blueprints.getBuildingProgress(b);
    if (b.id === 'orbital_drydock' && b.completed && outpostComplete) {
      if (!state.victoryAchieved) {
        lbl.updateText('★ ORBITAL STARSHIP ★', 'READY FOR LAUNCH — PRESS [E]', '#facc15');
      } else {
        lbl.updateText('✓ ORBITAL STARSHIP', 'LAUNCH READY — PRESS [E]', '#34d399');
      }
    } else if (b.completed) {
      lbl.updateText(`✓ ${b.name}`, 'ONLINE', '#34d399');
    } else {
      lbl.updateText(b.name, `${prog.placed} / ${prog.total} BLOCKS`, '#38bdf8');
    }
  }
  const rec = machines.machines[0];
  reclaimerLabel.updateText(
    'Matter Reclaimer',
    rec.queuedInput > 0 ? `REFINING (${rec.queuedInput} QUEUED)` : 'FEED SCRAP → HULL',
    '#fbbf24'
  );
  hud.updateStats(state, cloud.getCounts(), blueprints);
  hud.updateCompass(player.yaw, player.position.x, player.position.z, state);
  player.clearOneShotInputs();

  post.render();
}

playBtn.addEventListener(
  'click',
  () => {
    hud.showToast(
      'Tip: Rebuild the Battery Bank (East) to power upgrades, then Silica Press & Solar Array — or Mass Relay (-20 MW) for brick arcs!'
    );
  },
  { once: true }
);

animate();

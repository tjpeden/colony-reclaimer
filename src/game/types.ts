import * as THREE from 'three';

export type RawMaterial = 'scrap' | 'silica' | 'copper' | 'auric';
export type BlockMaterial = 'hull' | 'glass' | 'conduit' | 'gold';
export type ItemType = RawMaterial | BlockMaterial;

export type CloudFilter = 'all' | 'raw' | 'blocks' | ItemType;

export const CLOUD_FILTER_ORDER: CloudFilter[] = [
  'all',
  'raw',
  'blocks',
  'scrap',
  'silica',
  'copper',
  'auric',
  'hull',
  'glass',
  'conduit',
  'gold',
];

export interface MaterialMeta {
  id: ItemType;
  label: string;
  shortLabel: string;
  color: number;
  cssColor: string;
  emissive: number;
  isBlock: boolean;
  placeCredits: number;
  refineCredits: number;
}

export const MATERIALS: Record<ItemType, MaterialMeta> = {
  scrap: {
    id: 'scrap',
    label: 'Raw Scrap',
    shortLabel: 'SCRAP',
    color: 0xd97736,
    cssColor: '#f59e0b',
    emissive: 0x3b1806,
    isBlock: false,
    placeCredits: 0,
    refineCredits: 0,
  },
  silica: {
    id: 'silica',
    label: 'Silica Shards',
    shortLabel: 'SILICA',
    color: 0x67e8f9,
    cssColor: '#22d3ee',
    emissive: 0x0e4f5c,
    isBlock: false,
    placeCredits: 0,
    refineCredits: 0,
  },
  copper: {
    id: 'copper',
    label: 'Copper Coils',
    shortLabel: 'COPPER',
    color: 0xea7a47,
    cssColor: '#fb7185',
    emissive: 0x5c1d0c,
    isBlock: false,
    placeCredits: 0,
    refineCredits: 0,
  },
  auric: {
    id: 'auric',
    label: 'Reactor Cores',
    shortLabel: 'CORES',
    color: 0xfacc15,
    cssColor: '#facc15',
    emissive: 0x6b4704,
    isBlock: false,
    placeCredits: 0,
    refineCredits: 0,
  },
  hull: {
    id: 'hull',
    label: 'Hull Plates',
    shortLabel: 'HULL',
    color: 0x94a9c4,
    cssColor: '#94a3b8',
    emissive: 0x101c2c,
    isBlock: true,
    placeCredits: 1,
    refineCredits: 2,
  },
  glass: {
    id: 'glass',
    label: 'Glass Panels',
    shortLabel: 'GLASS',
    color: 0x56e0ff,
    cssColor: '#38bdf8',
    emissive: 0x0b4b66,
    isBlock: true,
    placeCredits: 2,
    refineCredits: 3,
  },
  conduit: {
    id: 'conduit',
    label: 'Copper Conduits',
    shortLabel: 'CONDUIT',
    color: 0xf97316,
    cssColor: '#fb923c',
    emissive: 0x7c2d12,
    isBlock: true,
    placeCredits: 2,
    refineCredits: 4,
  },
  gold: {
    id: 'gold',
    label: 'Gold Trim',
    shortLabel: 'GOLD',
    color: 0xfbbf24,
    cssColor: '#fde047',
    emissive: 0x784805,
    isBlock: true,
    placeCredits: 3,
    refineCredits: 6,
  },
};

export function matchesCloudFilter(type: ItemType, filter: CloudFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'raw') return !MATERIALS[type].isBlock;
  if (filter === 'blocks') return MATERIALS[type].isBlock;
  return type === filter;
}

export function getFilterLabel(filter: CloudFilter): string {
  if (filter === 'all') return 'ALL';
  if (filter === 'raw') return 'RAW ONLY';
  if (filter === 'blocks') return 'BLOCKS ONLY';
  return MATERIALS[filter].shortLabel;
}

export type BuildingId =
  | 'battery_bank'
  | 'silica_press'
  | 'conduit_mill'
  | 'solar_array'
  | 'fusion_reactor'
  | 'drone_hangar'
  | 'mass_relay'
  | 'core_fab'
  | 'bio_dome'
  | 'comm_spire'
  | 'pylon_west'
  | 'pylon_east'
  | 'extractor_scrap'
  | 'extractor_silica'
  | 'extractor_copper'
  | 'extractor_auric'
  | 'habitat_quarter'
  | 'orbital_drydock';

export interface BrickSlot {
  id: number;
  /** Stable spatial+material key resilient to blueprint edits across saves */
  key: string;
  buildingId: BuildingId;
  position: THREE.Vector3;
  scale: THREE.Vector3;
  rotationY: number;
  material: BlockMaterial;
  placed: boolean;
  reservedByDrone: boolean;
  placedAt: number;
  layer: number;
  /** True for Orbital Drydock slots that belong to the launchable Starship hull (not gantry/struts) */
  isStarshipHull?: boolean;
}

export interface BuildingDefinition {
  id: BuildingId;
  name: string;
  subtitle: string;
  center: THREE.Vector3;
  radius: number;
  rewardCredits: number;
  rewardPower: number;
  slots: BrickSlot[];
  completed: boolean;
  onCompleteMeshes: THREE.Object3D[];
  /** PointLights kept always-visible at intensity=0 so completion never triggers GLSL shader recompilation */
  onCompleteLights: { light: THREE.PointLight; intensity: number }[];
}

export interface LooseItem {
  id: number;
  type: ItemType;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Euler;
  spin: THREE.Vector3;
  mesh: THREE.Mesh;
  onTray: boolean;
  pullingToPlayer: boolean;
  reservedByDrone: boolean;
  age: number;
  /** True only once resting motionless on terrain (never mid-air) */
  settled: boolean;
  /** Seconds remaining where auto-magnet ignores this dropped item */
  dropIgnoreTimer: number;
  /** Optional catch pad id this brick was launched to */
  catchPadId?: BuildingId;
}

export interface UpgradeLevels {
  beam: number;
  cloud: number;
  placement: number;
  suit: number;
  automation: number;
}

export type GridStatus = 'overclock' | 'nominal' | 'draining' | 'throttled';

export interface GameState {
  credits: number;
  powerGen: number;
  powerLoad: number;
  batteryCharge: number;
  batteryMax: number;
  gridEfficiency: number;
  gridStatus: GridStatus;
  upgrades: UpgradeLevels;
  cloudFilter: CloudFilter;
  batteryOnline: boolean;
  silicaPressOnline: boolean;
  conduitMillOnline: boolean;
  solarOnline: boolean;
  fusionOnline: boolean;
  droneHangarOnline: boolean;
  massRelayOnline: boolean;
  coreFabOnline: boolean;
  bioDomeOnline: boolean;
  commSpireOnline: boolean;
  habitatOnline: boolean;
  drydockOnline: boolean;
  pylonsOnline: number;
  extractorsOnline: number;
  totalBricksPlaced: number;
  totalBricksNeeded: number;
  /** Active in-game play time in seconds (paused menus excluded) */
  playTimeSec: number;
  /** Play time captured at the moment 100% completion was reached */
  completedAtTimeSec: number | null;
  /** Cumulative credits earned across the run (for Mission Complete stats) */
  totalCreditsEarned: number;
  /** True once the player has reached 100% and triggered the endgame finale */
  victoryAchieved: boolean;
}

/** Reserves 100% strictly for full completion (placed >= needed). */
export function calcRebuildPercent(placed: number, needed: number): number {
  if (needed <= 0) return 0;
  if (placed >= needed) return 100;
  return Math.min(99, Math.round((placed / needed) * 100));
}

export function formatPlayTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export interface MissionRank {
  grade: string;
  title: string;
  accent: string;
}

export function computeMissionRank(completedSec: number, totalUpgradeLevels: number): MissionRank {
  // 5 tracks x max level 4 = 20 max total upgrade levels (5 at start)
  if (completedSec <= 1200 && totalUpgradeLevels >= 18) {
    return { grade: 'S+', title: 'CHIEF RECLAIMER', accent: '#facc15' };
  }
  if (completedSec <= 1800) {
    return { grade: 'S', title: 'COLONY ARCHITECT', accent: '#34d399' };
  }
  if (completedSec <= 2700) {
    return { grade: 'A', title: 'MASTER ENGINEER', accent: '#38bdf8' };
  }
  return { grade: 'B', title: 'SECTOR PIONEER', accent: '#a78bfa' };
}

import {
  BuildingId,
  CLOUD_FILTER_ORDER,
  CloudFilter,
  ItemType,
  MATERIALS,
  UpgradeLevels,
} from './types';
import { CATCH_PAD_BUILDING_IDS } from '../world/launchers';
import { BUILDING_SITES } from '../world/layout';
import { MachineId } from '../world/machines';

export const SAVE_KEY = 'colony_reclaimer_save_v3';
export const SAVE_LOCK_NAME = 'colony_reclaimer_save_v3_lock';

export interface SavedLooseItem {
  type: ItemType;
  pos: [number, number, number];
  onTray: boolean;
  catchPadId?: BuildingId;
  dropIgnoreTimer?: number;
}

export interface SavedColonyData {
  version: 3 | 4;
  savedAt: number;
  /** Monotonic save revision for multi-tab stale-write protection */
  revision?: number;
  /** Unique identifier for this colony lifecycle (prevents resurrecting a wiped colony) */
  colonyId?: string;
  credits: number;
  batteryCharge?: number;
  upgrades: UpgradeLevels;
  cloudFilter: CloudFilter;
  /** Stable slot keys (v4+) */
  placedKeysByBuilding?: Partial<Record<BuildingId, string[]>>;
  /** Legacy array indices (v3 saves) */
  placedByBuilding: Partial<Record<BuildingId, number[]>>;
  destroyedWreckageIndices: number[];
  cloudItems: ItemType[];
  looseItems?: SavedLooseItem[];
  machineQueues: Partial<Record<MachineId, number>>;
  launcherRoutes: Partial<Record<MachineId, 'auto' | 'paused' | BuildingId>>;
  playerPos: [number, number, number];
  playerYaw: number;
  playTimeSec?: number;
  completedAtTimeSec?: number | null;
  totalCreditsEarned?: number;
  victoryAchieved?: boolean;
}

const VALID_ITEM_TYPES = new Set<string>(Object.keys(MATERIALS));
const VALID_FILTERS = new Set<string>(CLOUD_FILTER_ORDER);
const VALID_BUILDINGS = new Set<string>(Object.keys(BUILDING_SITES));
const VALID_CATCH_PADS = new Set<string>(CATCH_PAD_BUILDING_IDS);
const VALID_MACHINES = new Set<string>(['reclaimer', 'silica_press', 'conduit_mill', 'core_fab']);

function clampUpgradeLevel(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) return 1;
  return Math.min(4, Math.max(1, v));
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

/**
 * Legacy 51-slot v3 Solar Array (saves without `looseItems`) had 3 duplicate Hull slots at indices 20, 22, 24.
 * Remaps those indices onto the 48-slot layout while leaving 48-slot v3 saves (with `looseItems`) and v4 saves untouched.
 */
function migrateLegacySolarIndex(idx: number): number {
  if (idx === 20) return 15;
  if (idx === 22) return 16;
  if (idx === 24) return 17;
  if (idx > 24) return idx - 3;
  if (idx > 22) return idx - 2;
  if (idx > 20) return idx - 1;
  return idx;
}

export type SaveLoadResult =
  | { status: 'missing' }
  | { status: 'ok'; data: SavedColonyData }
  | { status: 'malformed'; raw: string }
  | { status: 'unsupported'; version: unknown; raw: string }
  | { status: 'error' };

export function loadColonySaveState(): SaveLoadResult {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (raw === null) return { status: 'missing' };
    let parsed: Partial<SavedColonyData> | null;
    try {
      parsed = JSON.parse(raw) as Partial<SavedColonyData> | null;
    } catch {
      return { status: 'malformed', raw };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 'malformed', raw };
    }
    if (parsed.version !== 3 && parsed.version !== 4) {
      if ('version' in parsed && parsed.version !== undefined) {
        return { status: 'unsupported', version: parsed.version, raw };
      }
      return { status: 'malformed', raw };
    }
    const isLegacyV3 = parsed.version === 3;

    const rawUpgrades = (parsed.upgrades ?? {}) as Partial<UpgradeLevels>;
    const upgrades: UpgradeLevels = {
      beam: clampUpgradeLevel(rawUpgrades.beam),
      cloud: clampUpgradeLevel(rawUpgrades.cloud),
      placement: clampUpgradeLevel(rawUpgrades.placement),
      suit: clampUpgradeLevel(rawUpgrades.suit),
      automation: clampUpgradeLevel(rawUpgrades.automation),
    };

    const cloudFilter: CloudFilter =
      typeof parsed.cloudFilter === 'string' && VALID_FILTERS.has(parsed.cloudFilter)
        ? (parsed.cloudFilter as CloudFilter)
        : 'all';

    const cloudItems: ItemType[] = Array.isArray(parsed.cloudItems)
      ? parsed.cloudItems.filter((it): it is ItemType => typeof it === 'string' && VALID_ITEM_TYPES.has(it))
      : [];

    const looseItems: SavedLooseItem[] | undefined = Array.isArray(parsed.looseItems)
      ? parsed.looseItems
          .filter(
            (it): it is SavedLooseItem =>
              !!it &&
              typeof it === 'object' &&
              typeof it.type === 'string' &&
              VALID_ITEM_TYPES.has(it.type) &&
              typeof it.onTray === 'boolean' &&
              Array.isArray(it.pos) &&
              it.pos.length === 3 &&
              it.pos.every(isFiniteNumber)
          )
          .map((it) => ({
            type: it.type,
            pos: [it.pos[0], it.pos[1], it.pos[2]],
            onTray: it.onTray,
            catchPadId:
              typeof it.catchPadId === 'string' && VALID_CATCH_PADS.has(it.catchPadId)
                ? (it.catchPadId as BuildingId)
                : undefined,
            dropIgnoreTimer:
              isFiniteNumber(it.dropIgnoreTimer) && it.dropIgnoreTimer > 0
                ? Math.min(10, it.dropIgnoreTimer)
                : undefined,
          }))
      : undefined;

    // Original 51-slot v3 saves predated looseItems persistence; Round-2 48-slot v3 saves always include looseItems.
    const isOriginal51SlotV3 = isLegacyV3 && !Array.isArray(parsed.looseItems);

    // Strictly validate placedByBuilding using the explicit layout marker before index filtering
    const placedByBuilding: Partial<Record<BuildingId, number[]>> = {};
    if (parsed.placedByBuilding && typeof parsed.placedByBuilding === 'object') {
      for (const [bKey, val] of Object.entries(parsed.placedByBuilding)) {
        if (!VALID_BUILDINGS.has(bKey) || !Array.isArray(val)) continue;
        const needs51SlotSolarRemap = isOriginal51SlotV3 && bKey === 'solar_array';
        const maxValidIdx = bKey === 'solar_array' ? (needs51SlotSolarRemap ? 50 : 47) : 5000;
        const validInts = val.filter((n): n is number => isNonNegativeInt(n) && n <= maxValidIdx);

        const clean: number[] = [];
        const seen = new Set<number>();
        for (const idx of validInts) {
          const mapped = needs51SlotSolarRemap ? migrateLegacySolarIndex(idx) : idx;
          if (!seen.has(mapped)) {
            seen.add(mapped);
            clean.push(mapped);
          }
        }
        if (clean.length > 0) placedByBuilding[bKey as BuildingId] = clean;
      }
    }

    // Strictly validate v4 stable slot keys
    let placedKeysByBuilding: Partial<Record<BuildingId, string[]>> | undefined;
    if (parsed.placedKeysByBuilding && typeof parsed.placedKeysByBuilding === 'object') {
      placedKeysByBuilding = {};
      for (const [bKey, val] of Object.entries(parsed.placedKeysByBuilding)) {
        if (!VALID_BUILDINGS.has(bKey) || !Array.isArray(val)) continue;
        const keys = val.filter((k): k is string => typeof k === 'string' && k.length > 0);
        if (keys.length > 0) placedKeysByBuilding[bKey as BuildingId] = keys;
      }
    }

    // Strictly validate machineQueues without truncating valid manual queues
    const machineQueues: Partial<Record<MachineId, number>> = {};
    if (parsed.machineQueues && typeof parsed.machineQueues === 'object') {
      for (const [mKey, val] of Object.entries(parsed.machineQueues)) {
        if (!VALID_MACHINES.has(mKey) || !isNonNegativeInt(val) || val <= 0) continue;
        machineQueues[mKey as MachineId] = val;
      }
    }

    // Strictly validate launcherRoutes against actual Catch Pad buildings
    const launcherRoutes: Partial<Record<MachineId, 'auto' | 'paused' | BuildingId>> = {};
    if (parsed.launcherRoutes && typeof parsed.launcherRoutes === 'object') {
      for (const [mKey, val] of Object.entries(parsed.launcherRoutes)) {
        if (!VALID_MACHINES.has(mKey) || typeof val !== 'string') continue;
        if (val === 'auto' || val === 'paused' || VALID_CATCH_PADS.has(val)) {
          launcherRoutes[mKey as MachineId] = val as 'auto' | 'paused' | BuildingId;
        }
      }
    }

    const destroyedWreckageIndices: number[] = Array.isArray(parsed.destroyedWreckageIndices)
      ? parsed.destroyedWreckageIndices.filter(isNonNegativeInt)
      : [];

    const playerPos: [number, number, number] =
      Array.isArray(parsed.playerPos) &&
      parsed.playerPos.length === 3 &&
      parsed.playerPos.every(isFiniteNumber)
        ? [parsed.playerPos[0], parsed.playerPos[1], parsed.playerPos[2]]
        : [0, 2.22, 5.2];

    return {
      status: 'ok',
      data: {
        version: parsed.version,
        savedAt: isFiniteNumber(parsed.savedAt) ? parsed.savedAt : Date.now(),
        revision: isNonNegativeInt(parsed.revision) ? parsed.revision : 0,
        colonyId:
          typeof parsed.colonyId === 'string' && parsed.colonyId.trim().length > 0
            ? parsed.colonyId.trim()
            : undefined,
        credits: isFiniteNumber(parsed.credits) ? Math.max(0, parsed.credits) : 0,
        batteryCharge: isFiniteNumber(parsed.batteryCharge) ? Math.max(0, parsed.batteryCharge) : undefined,
        upgrades,
        cloudFilter,
        placedKeysByBuilding,
        placedByBuilding,
        destroyedWreckageIndices,
        cloudItems,
        looseItems,
        machineQueues,
        launcherRoutes,
        playerPos,
        playerYaw: isFiniteNumber(parsed.playerYaw) ? parsed.playerYaw : 0,
        playTimeSec: isFiniteNumber(parsed.playTimeSec) ? Math.max(0, parsed.playTimeSec) : 0,
        completedAtTimeSec:
          isFiniteNumber(parsed.completedAtTimeSec) && parsed.completedAtTimeSec >= 0
            ? parsed.completedAtTimeSec
            : null,
        totalCreditsEarned: isFiniteNumber(parsed.totalCreditsEarned)
          ? Math.max(0, parsed.totalCreditsEarned)
          : undefined,
        victoryAchieved: parsed.victoryAchieved === true,
      },
    };
  } catch {
    return { status: 'error' };
  }
}

export function loadColonySave(): SavedColonyData | null {
  const res = loadColonySaveState();
  return res.status === 'ok' ? res.data : null;
}

export interface SaveWriteGuard {
  expectedRevision: number;
  expectedColonyId?: string;
  expectExisting: boolean;
  /** Exact raw string seen at load when recovering from malformed/unsupported storage */
  expectedLegacyRaw?: string;
  allowOverwriteMalformed?: boolean;
  allowClearUnsupported?: boolean;
}

export type SaveWriteResult = 'ok' | 'conflict' | 'error';

export function generateColonyId(): string {
  return `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

type RawSaveClassification =
  | { kind: 'malformed' }
  | { kind: 'unsupported' }
  | { kind: 'valid'; revision: number; colonyId?: string };

function classifyRawSave(raw: string): RawSaveClassification {
  let parsed: Partial<SavedColonyData> | null;
  try {
    parsed = JSON.parse(raw) as Partial<SavedColonyData> | null;
  } catch {
    return { kind: 'malformed' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { kind: 'malformed' };
  }
  if (parsed.version !== 3 && parsed.version !== 4) {
    return 'version' in parsed && parsed.version !== undefined
      ? { kind: 'unsupported' }
      : { kind: 'malformed' };
  }
  return {
    kind: 'valid',
    revision: isNonNegativeInt(parsed.revision) ? parsed.revision : 0,
    colonyId:
      typeof parsed.colonyId === 'string' && parsed.colonyId.trim().length > 0
        ? parsed.colonyId.trim()
        : undefined,
  };
}

function evaluateSaveGuard(
  existingRaw: string | null,
  guard: SaveWriteGuard,
  mode: 'write' | 'clear'
): 'ok' | 'conflict' {
  if (existingRaw === null) {
    if (mode === 'clear') return 'ok';
    return guard.expectExisting ? 'conflict' : 'ok';
  }

  const classified = classifyRawSave(existingRaw);
  if (classified.kind === 'malformed') {
    if (
      guard.allowOverwriteMalformed &&
      (guard.expectedLegacyRaw === undefined || existingRaw === guard.expectedLegacyRaw)
    ) {
      return 'ok';
    }
    return 'conflict';
  }

  if (classified.kind === 'unsupported') {
    if (
      mode === 'clear' &&
      guard.allowClearUnsupported &&
      (guard.expectedLegacyRaw === undefined || existingRaw === guard.expectedLegacyRaw)
    ) {
      return 'ok';
    }
    return 'conflict';
  }

  // Existing storage contains a valid v3/v4 colony save
  if (!guard.expectExisting) return 'conflict';
  if (classified.revision > guard.expectedRevision) return 'conflict';
  if (guard.expectedColonyId && classified.colonyId && classified.colonyId !== guard.expectedColonyId) {
    return 'conflict';
  }
  if (!guard.expectedColonyId && classified.colonyId && classified.revision > 0) {
    return 'conflict';
  }
  return 'ok';
}

export function isSaveCoordinationAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';
}

export function formatSaveVersion(v: unknown): string {
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
    return String(v);
  }
  if (v === null) return 'null';
  return 'unknown';
}

export type SaveLockResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'unavailable' }
  | { status: 'error'; error: unknown };

let inProcessSaveTail: Promise<void> = Promise.resolve();

/**
 * Serializes all save & reset operations both within this tab and across tabs
 * via the Web Locks API (`navigator.locks`). Refuses to execute uncoordinated
 * writes/resets when Web Locks are unavailable, and catches lock failures cleanly.
 */
export function withSaveLock<T>(fn: () => T | Promise<T>): Promise<SaveLockResult<T>> {
  const run = async (): Promise<SaveLockResult<T>> => {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks || typeof locks.request !== 'function') {
      return { status: 'unavailable' };
    }
    try {
      const value = await locks.request(SAVE_LOCK_NAME, async () => await fn());
      return { status: 'ok', value };
    } catch (error) {
      return { status: 'error', error };
    }
  };
  const next = inProcessSaveTail.then(run, run);
  inProcessSaveTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function writeColonySave(data: SavedColonyData, guard?: SaveWriteGuard): SaveWriteResult {
  try {
    if (guard) {
      const existingRaw = window.localStorage.getItem(SAVE_KEY);
      if (evaluateSaveGuard(existingRaw, guard, 'write') !== 'ok') {
        return 'conflict';
      }
    }
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return 'ok';
  } catch {
    return 'error';
  }
}

export function clearColonySave(guard?: SaveWriteGuard): SaveWriteResult {
  try {
    if (guard) {
      const existingRaw = window.localStorage.getItem(SAVE_KEY);
      if (evaluateSaveGuard(existingRaw, guard, 'clear') !== 'ok') {
        return 'conflict';
      }
    }
    window.localStorage.removeItem(SAVE_KEY);
    return 'ok';
  } catch {
    return 'error';
  }
}

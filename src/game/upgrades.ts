import { UpgradeLevels } from './types';

export type UpgradeTrackId = keyof UpgradeLevels;

export interface UpgradeTier {
  level: number;
  name: string;
  summary: string;
  cost: number;
}

export interface UpgradeTrackDef {
  id: UpgradeTrackId;
  title: string;
  tiers: UpgradeTier[];
}

export const UPGRADE_TRACKS: UpgradeTrackDef[] = [
  {
    id: 'beam',
    title: 'Disassembly Beam',
    tiers: [
      { level: 1, name: 'Standard Plasma Emitter', summary: 'Fractures collapsed wreckage & ore outcrops into loose chunks.', cost: 0 },
      { level: 2, name: 'Thermal Overdrive', summary: '2x fracture speed and +1 bonus chunk per broken ruin.', cost: 115 },
      { level: 3, name: 'Split Arc Beam', summary: 'Chains a secondary beam onto a nearby wreckage piece simultaneously.', cost: 280 },
      { level: 4, name: 'Resonance Cascade', summary: '3-way forked disassembly beam with +2 bonus shatter yield.', cost: 560 },
    ],
  },
  {
    id: 'cloud',
    title: 'Orbital Carry Cloud',
    tiers: [
      { level: 1, name: 'Compact Ring (12)', summary: 'Hold up to 12 items in orbit. Hold RMB to vacuum filtered items.', cost: 0 },
      { level: 2, name: 'Auto-Magnet Ring (24)', summary: '24 capacity + passive auto-magnet pulls filtered items within 5.5m.', cost: 100 },
      { level: 3, name: 'Dual-Halo Vortex (45)', summary: '45 capacity + wide 9.5m auto-magnet & passive mid-air launcher catching.', cost: 260 },
      { level: 4, name: 'Orbital Swarm (80)', summary: '80 capacity + 14.5m crater-sweeping magnet ring.', cost: 520 },
    ],
  },
  {
    id: 'placement',
    title: 'Placement Stream',
    tiers: [
      { level: 1, name: 'Single Magnetic Snap', summary: 'Snap 1 brick per click into matching blueprint slots.', cost: 0 },
      { level: 2, name: 'Hold-to-Stream', summary: 'Hold LMB to rapid-fire bricks across walls at 9 bricks/sec.', cost: 125 },
      { level: 3, name: 'Twin-Nozzle Ribbon', summary: 'Launches 2 bricks simultaneously to ripple-fill adjacent slots.', cost: 300 },
      { level: 4, name: 'Quad-Wave Projector', summary: 'Streams 4 bricks per pulse across a wide radius as you sweep.', cost: 600 },
    ],
  },
  {
    id: 'suit',
    title: 'Low-G Suit & Automation',
    tiers: [
      { level: 1, name: 'Lunar Mag-Boots', summary: 'Standard low-G movement and jump.', cost: 0 },
      { level: 2, name: 'Sprint + Machine Turbo', summary: 'Faster movement + 45% faster Reclaimer/Press/Mill printing.', cost: 135 },
      { level: 3, name: 'Jump Thrusters', summary: 'Hold SPACE in mid-air to hover & ascend tall structures!', cost: 310 },
      { level: 4, name: 'Overclocked Rig + Drones', summary: 'Boosted thrusters, +40% print speed, and +2 extra helper drones.', cost: 580 },
    ],
  },
  {
    id: 'automation',
    title: 'Logistics & Extractors',
    tiers: [
      { level: 1, name: 'Standard Relay Network', summary: 'Baseline Mass Launcher cadence and Deep-Core Extractor rate.', cost: 0 },
      { level: 2, name: 'Magnetic Overdrive', summary: '1.6x Launcher & Extractor speed + 1 extra Salvage Drone.', cost: 160 },
      { level: 3, name: 'Hyper-Arc Capacitors', summary: '2.4x Launcher & Extractor speed + 1 extra Builder Drone.', cost: 340 },
      { level: 4, name: 'Colony Swarm Matrix', summary: '3.4x Launcher & Extractor speed, 2x Extractor ore yield, +2 Drones!', cost: 680 },
    ],
  },
];

export function getCloudCapacity(level: number): number {
  return [12, 24, 45, 80][Math.min(3, Math.max(0, level - 1))];
}

export function getAutoMagnetRadius(level: number): number {
  return [2.2, 5.5, 9.5, 14.5][Math.min(3, Math.max(0, level - 1))];
}

export function getBeamDps(level: number): number {
  return [34, 68, 95, 140][Math.min(3, Math.max(0, level - 1))];
}

export function getBeamTargets(level: number): number {
  return [1, 1, 2, 3][Math.min(3, Math.max(0, level - 1))];
}

export function getBeamBonusDrop(level: number): number {
  return [0, 1, 1, 2][Math.min(3, Math.max(0, level - 1))];
}

export function getPlacementInterval(level: number): number {
  return [0.24, 0.11, 0.095, 0.08][Math.min(3, Math.max(0, level - 1))];
}

export function getPlacementBurst(level: number): number {
  return [1, 1, 2, 4][Math.min(3, Math.max(0, level - 1))];
}

export function getAutomationSpeed(level: number): number {
  return [1.0, 1.6, 2.4, 3.4][Math.min(3, Math.max(0, level - 1))];
}

export function getExtractorYield(level: number): number {
  return level >= 4 ? 2 : 1;
}

export function getNextTier(trackId: UpgradeTrackId, currentLevel: number): UpgradeTier | null {
  const track = UPGRADE_TRACKS.find((t) => t.id === trackId);
  if (!track) return null;
  return track.tiers.find((tier) => tier.level === currentLevel + 1) ?? null;
}

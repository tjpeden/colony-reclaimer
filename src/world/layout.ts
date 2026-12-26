import { BuildingId } from '../game/types';

export interface SiteCoord {
  x: number;
  z: number;
  /** Optional smooth terrain plateau lift in meters */
  plateauHeight?: number;
  plateauRadius?: number;
}

export const CRATER_FLAT_RADIUS = 92;
export const CRATER_MAX_RADIUS = 155;

/** Single source of truth for every landmark, processor, extractor, and plateau in the crater. */
export const BUILDING_SITES: Record<BuildingId, SiteCoord> = {
  // Inner Ring (fast early game)
  battery_bank: { x: 18, z: 6 },
  mass_relay: { x: -18, z: -16 },
  silica_press: { x: -24, z: 5 },

  // Mid Lighting Pylons
  pylon_west: { x: -34, z: -22 },
  pylon_east: { x: 26, z: -22 },

  // Mid Industrial & Power Ring
  conduit_mill: { x: -25, z: 30 },
  core_fab: { x: 30, z: 30 },
  solar_array: { x: 0, z: -44, plateauHeight: 2.4, plateauRadius: 8.5 },
  fusion_reactor: { x: 54, z: 18, plateauHeight: 2.2, plateauRadius: 7.5 },
  drone_hangar: { x: 44, z: -4, plateauHeight: 1.6, plateauRadius: 7.5 },

  // Outer Colony Districts & Flagship Megastructures
  habitat_quarter: { x: 0, z: 48, plateauHeight: 1.2, plateauRadius: 9.5 },
  bio_dome: { x: -42, z: -52, plateauHeight: 2.2, plateauRadius: 9.0 },
  comm_spire: { x: 38, z: -54, plateauHeight: 3.2, plateauRadius: 8.0 },
  orbital_drydock: { x: 68, z: -28, plateauHeight: 2.4, plateauRadius: 10.5 },

  // Outer Rim Deep-Core Ore Extractors (dramatic Quarry Launcher arcs!)
  extractor_scrap: { x: -56, z: 30 },
  extractor_silica: { x: -66, z: -4 },
  extractor_copper: { x: -50, z: 58 },
  extractor_auric: { x: 60, z: 48 },
};

export const FREIGHTER_SITE = { x: -68, z: -54 };

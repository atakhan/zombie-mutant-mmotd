/**
 * World canvas draw order. UI (daisyUI) sits above the canvas, not as a world layer.
 *
 * 0 ground — surface, grid, map fill
 * 1 roads — path network
 * 2 zones — territory / buildable (and similar overlays)
 * 3 actors — buildings, towers, beacons, outbreaks, zombies, workers
 */
export const WORLD_LAYER = {
  ground: 0,
  roads: 1,
  zones: 2,
  actors: 3,
} as const;

export type WorldLayerId = keyof typeof WORLD_LAYER;

export interface WorldLayerDef {
  index: (typeof WORLD_LAYER)[WorldLayerId];
  id: WorldLayerId;
}

export const WORLD_LAYERS: readonly WorldLayerDef[] = [
  { index: WORLD_LAYER.ground, id: "ground" },
  { index: WORLD_LAYER.roads, id: "roads" },
  { index: WORLD_LAYER.zones, id: "zones" },
  { index: WORLD_LAYER.actors, id: "actors" },
];

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BlockMaterial } from '../game/types';

/**
 * Zero-config Blender drop-in asset loader.
 * Auto-discovers `.glb` files in `src/assets/models/` and supports multi-material
 * hard-surface meshes merged cleanly for single-draw-call `InstancedMesh` rendering.
 */
const discoveredModels = import.meta.glob('./models/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export type CustomAssetKey =
  | 'hull_brick'
  | 'glass_brick'
  | 'conduit_brick'
  | 'gold_brick'
  | 'mag_glove'
  | 'drone'
  | 'launcher'
  | 'reclaimer'
  | 'extractor'
  | 'hull_wreck'
  | 'silica_cluster'
  | 'copper_coil'
  | 'reactor_pod';

export interface MergedAssetMesh {
  geometry: THREE.BufferGeometry;
  ghostGeometry: THREE.BufferGeometry;
  materials: THREE.Material[];
}

export interface LoadedAssets {
  bricks: Partial<Record<BlockMaterial, MergedAssetMesh>>;
  mergedProps: Partial<Record<CustomAssetKey, MergedAssetMesh>>;
  scenes: Partial<Record<CustomAssetKey, THREE.Group>>;
  loadedKeys: CustomAssetKey[];
}

function getModelUrl(key: CustomAssetKey): string | null {
  const target = `./models/${key}.glb`;
  return discoveredModels[target] ?? null;
}

/**
 * Merges all mesh primitives in a glTF scene into one grouped BufferGeometry + Material[]
 * so multi-material Blender models drop directly into InstancedMesh or single-Mesh props.
 */
function mergeSceneToGroupedGeometry(root: THREE.Object3D): MergedAssetMesh | null {
  root.updateWorldMatrix(true, true);
  // Batch primitives by shared material so InstancedMesh uses only 1 group per material
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const allNonIndexed: THREE.BufferGeometry[] = [];

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);

    const nonIndexed = g.index ? g.toNonIndexed() : g;
    if (!nonIndexed.attributes.normal) nonIndexed.computeVertexNormals();
    for (const attrName of Object.keys(nonIndexed.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        nonIndexed.deleteAttribute(attrName);
      }
    }
    if (!nonIndexed.attributes.uv) {
      const count = nonIndexed.attributes.position.count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.envMapIntensity = Math.max(mat.envMapIntensity, 1.25);
    }

    const key = mat.uuid;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { mat, geos: [] };
      buckets.set(key, bucket);
    }
    bucket.geos.push(nonIndexed);
    allNonIndexed.push(nonIndexed);
    if (g !== nonIndexed) g.dispose();
  });

  if (buckets.size === 0) return null;

  const perMatGeos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  for (const bucket of buckets.values()) {
    const combined =
      bucket.geos.length === 1 ? bucket.geos[0].clone() : mergeGeometries(bucket.geos, false);
    if (combined) {
      perMatGeos.push(combined);
      mats.push(bucket.mat);
    }
  }

  const merged = mergeGeometries(perMatGeos, true);
  const ghostMerged = mergeGeometries(perMatGeos, false);
  for (const g of allNonIndexed) g.dispose();
  for (const g of perMatGeos) g.dispose();

  if (!merged || !ghostMerged) return null;
  return {
    geometry: merged,
    ghostGeometry: ghostMerged,
    materials: mats,
  };
}

export async function loadCustomAssets(): Promise<LoadedAssets> {
  const loader = new GLTFLoader();
  const result: LoadedAssets = {
    bricks: {},
    mergedProps: {},
    scenes: {},
    loadedKeys: [],
  };

  const keys: CustomAssetKey[] = [
    'hull_brick',
    'glass_brick',
    'conduit_brick',
    'gold_brick',
    'mag_glove',
    'drone',
    'launcher',
    'reclaimer',
    'extractor',
    'hull_wreck',
    'silica_cluster',
    'copper_coil',
    'reactor_pod',
  ];

  await Promise.all(
    keys.map(async (key) => {
      const url = getModelUrl(key);
      if (!url) return;
      try {
        const gltf = await loader.loadAsync(url);
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            if (m.material instanceof THREE.MeshStandardMaterial) {
              m.material.envMapIntensity = Math.max(m.material.envMapIntensity, 1.25);
            }
          }
        });
        result.scenes[key] = gltf.scene;

        if (
          key === 'hull_brick' ||
          key === 'glass_brick' ||
          key === 'conduit_brick' ||
          key === 'gold_brick'
        ) {
          const merged = mergeSceneToGroupedGeometry(gltf.scene);
          if (merged) {
            const matKey = key.replace('_brick', '') as BlockMaterial;
            result.bricks[matKey] = merged;
            result.loadedKeys.push(key);
          }
        } else if (
          key === 'hull_wreck' ||
          key === 'silica_cluster' ||
          key === 'copper_coil' ||
          key === 'reactor_pod'
        ) {
          const merged = mergeSceneToGroupedGeometry(gltf.scene);
          if (merged) {
            result.mergedProps[key] = merged;
            result.loadedKeys.push(key);
          }
        } else {
          result.loadedKeys.push(key);
        }
      } catch (err) {
        console.warn(`[AssetLoader] Failed to load ${key}.glb, falling back to procedural mesh:`, err);
      }
    })
  );

  if (result.loadedKeys.length > 0) {
    console.info('[AssetLoader] Loaded custom Blender models:', result.loadedKeys.join(', '));
  }
  return result;
}

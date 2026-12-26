import * as THREE from 'three';
import { BUILDING_SITES, CRATER_FLAT_RADIUS, CRATER_MAX_RADIUS } from './layout';

export { CRATER_FLAT_RADIUS, CRATER_MAX_RADIUS };

const BUILDING_SITE_LIST = Object.values(BUILDING_SITES);

/** Deterministic smooth grand lunar crater heightfield with gently rolling ridges & site plateaus. */
export function getTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const hubMask = THREE.MathUtils.smoothstep(r, 10, 22);
  const undulation =
    (Math.sin(x * 0.048) * Math.cos(z * 0.048) * 0.85 +
      Math.sin(x * 0.11 + z * 0.09) * 0.28) *
    hubMask;

  // Expansive crater basin inside CRATER_FLAT_RADIUS, rising dramatically into towering rim walls
  let rim = 0;
  if (r > CRATER_FLAT_RADIUS) {
    const t = Math.min(1, (r - CRATER_FLAT_RADIUS) / (CRATER_MAX_RADIUS - CRATER_FLAT_RADIUS));
    rim = t * t * 34.0 + Math.sin(Math.atan2(z, x) * 6) * t * 3.2;
  }

  // Smooth flat mesas for elevated landmark sites
  let plateauLift = 0;
  let flattenMask = 0;
  for (const site of BUILDING_SITE_LIST) {
    const d = Math.hypot(x - site.x, z - site.z);
    const flatR = site.plateauRadius ?? 5.5;
    const blend = 1 - THREE.MathUtils.smoothstep(d, flatR, flatR + 9.0);
    if (blend > 0) {
      flattenMask = Math.max(flattenMask, blend);
      if (site.plateauHeight) {
        plateauLift = Math.max(plateauLift, blend * site.plateauHeight);
      }
    }
  }

  return undulation * (1 - flattenMask * 0.9) + rim + plateauLift;
}

export interface WorldRefs {
  hubLight: THREE.PointLight;
  hubTrimMat: THREE.MeshStandardMaterial;
  terminalGroup: THREE.Group;
  terminalScreenMat: THREE.MeshStandardMaterial;
  terminalPosition: THREE.Vector3;
  terminalLight: THREE.PointLight;
  sunLight: THREE.DirectionalLight;
  planetGroup: THREE.Group;
}

export function buildCraterWorld(scene: THREE.Scene): WorldRefs {
  scene.background = new THREE.Color(0x050814);
  scene.fog = new THREE.FogExp2(0x080e1f, 0.0032);

  // Crisp lunar sun + cool sky bounce
  const hemi = new THREE.HemisphereLight(0x88b4e8, 0x22283a, 0.8);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.15);
  sunLight.position.set(85, 118, 56);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 15;
  sunLight.shadow.camera.far = 340;
  const d = 115;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // Sculpted grand lunar crater mesh
  const segs = 160;
  const size = CRATER_MAX_RADIUS * 2.2;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(0x283244);
  const cMid = new THREE.Color(0x3a475e);
  const cHigh = new THREE.Color(0x556682);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const r = Math.hypot(x, z);
    const noise = (Math.sin(x * 0.24) * Math.cos(z * 0.21) + 1) * 0.5;
    if (y > 4.0) {
      tmp.copy(cMid).lerp(cHigh, Math.min(1, (y - 4.0) / 18));
    } else {
      tmp.copy(cLow).lerp(cMid, noise * 0.65 + THREE.MathUtils.clamp(r / 88, 0, 0.35));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.08,
    flatShading: true,
  });
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // Dramatic lunar rim monoliths & boulders framing the horizon
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x3b485e,
    roughness: 0.9,
    metalness: 0.1,
    flatShading: true,
  });
  const rimRocks = new THREE.InstancedMesh(rockGeo, rockMat, 120);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 120; i++) {
    const angle = (i / 120) * Math.PI * 2 + Math.sin(i * 13.7) * 0.18;
    const dist = 96 + (i % 8) * 7.5;
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const ry = getTerrainHeight(rx, rz);
    dummy.position.set(rx, ry + 0.8, rz);
    dummy.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    const s = 2.4 + (i % 5) * 1.45;
    dummy.scale.set(s * 1.25, s * 0.9, s);
    dummy.updateMatrix();
    rimRocks.setMatrixAt(i, dummy.matrix);
  }
  rimRocks.receiveShadow = true;
  rimRocks.castShadow = true;
  scene.add(rimRocks);

  // Starfield
  const starCount = 1800;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.08 + Math.random() * 0.92);
    const rad = 320 + Math.random() * 90;
    starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = rad * Math.cos(phi);
    starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xdbeafe, size: 1.35, sizeAttenuation: true })
  );
  scene.add(stars);

  // Massive ringed gas giant looming over the crater horizon
  const planetGroup = new THREE.Group();
  planetGroup.position.set(-145, 108, -210);
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(42, 32, 32),
    new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x0c244a,
      roughness: 0.75,
      metalness: 0.1,
    })
  );
  planetGroup.add(planet);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(52, 78, 64),
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.28,
    })
  );
  ring.rotation.x = Math.PI * 0.42;
  ring.rotation.y = 0.35;
  planetGroup.add(ring);
  scene.add(planetGroup);

  // Central Starter Hub Pad (spacious 9.0m landing deck)
  const hubGroup = new THREE.Group();
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(8.8, 9.5, 0.36, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.55 })
  );
  basePlate.position.y = 0.18;
  basePlate.receiveShadow = true;
  hubGroup.add(basePlate);

  const innerPad = new THREE.Mesh(
    new THREE.CylinderGeometry(7.0, 7.0, 0.4, 8),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.35 })
  );
  innerPad.position.y = 0.19;
  innerPad.receiveShadow = true;
  hubGroup.add(innerPad);

  const hubTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x92400e,
    emissiveIntensity: 0.75,
    roughness: 0.3,
    metalness: 0.5,
  });
  const trimRing = new THREE.Mesh(new THREE.TorusGeometry(7.8, 0.12, 8, 8), hubTrimMat);
  trimRing.rotation.x = Math.PI / 2;
  trimRing.rotation.z = Math.PI / 8;
  trimRing.position.y = 0.39;
  hubGroup.add(trimRing);

  const hubLight = new THREE.PointLight(0xfbbf24, 1.8, 32);
  hubLight.position.set(0, 5.2, 0);
  hubGroup.add(hubLight);
  scene.add(hubGroup);

  // Suit & Glove Upgrade Terminal kiosk
  const terminalPosition = new THREE.Vector3(5.6, 0.36, 2.6);
  const terminalGroup = new THREE.Group();
  terminalGroup.position.copy(terminalPosition);
  terminalGroup.rotation.y = -Math.PI * 0.65;

  const pedestal = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 1.35, 0.75),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 })
  );
  pedestal.position.y = 0.68;
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  terminalGroup.add(pedestal);

  const terminalScreenMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.2,
  });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.64, 0.08), terminalScreenMat);
  screen.position.set(0, 1.55, 0.12);
  screen.rotation.x = -0.25;
  terminalGroup.add(screen);

  const terminalLight = new THREE.PointLight(0xef4444, 0.9, 10);
  terminalLight.position.set(0, 2.0, 0.4);
  terminalGroup.add(terminalLight);
  scene.add(terminalGroup);

  return {
    hubLight,
    hubTrimMat,
    terminalGroup,
    terminalScreenMat,
    terminalPosition,
    terminalLight,
    sunLight,
    planetGroup,
  };
}

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BlockMaterial } from '../game/types';

export interface PostPipeline {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  resize: (width: number, height: number) => void;
  render: () => void;
}

/** Builds ACES tone-mapped EffectComposer with tuned sci-fi Bloom. */
export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera
): PostPipeline {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.52, // strength: crisp sci-fi glow without washing out terrain
    0.42, // radius
    0.78  // threshold: only emissive cores, beams, glass, and arcs bloom
  );
  // Sanitize any NaN/Infinity texels before they enter the 5-level separable bloom pyramid
  // (a single NaN pixel in HalfFloatType otherwise expands into a giant pure-black square!)
  bloomPass.materialHighPassFilter.fragmentShader = bloomPass.materialHighPassFilter.fragmentShader
    .replace(
      'void main() {',
      `float sanitizeBloomChannel( float c ) {
        return ( c >= 0.0 && c <= 64.0 ) ? c : ( c > 64.0 ? 64.0 : 0.0 );
      }
      void main() {`
    )
    .replace(
      'vec4 texel = texture2D( tDiffuse, vUv );',
      `vec4 texel = texture2D( tDiffuse, vUv );
      texel.rgb = vec3(
        sanitizeBloomChannel( texel.r ),
        sanitizeBloomChannel( texel.g ),
        sanitizeBloomChannel( texel.b )
      );`
    );
  bloomPass.materialHighPassFilter.needsUpdate = true;
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    composer,
    bloomPass,
    resize: (width: number, height: number) => {
      // EffectComposer.setSize scales all passes (including bloomPass) by renderer pixelRatio
      composer.setSize(width, height);
    },
    render: () => {
      composer.render();
    },
  };
}

/** Generates a procedural sci-fi lunar sky environment map for metallic PBR reflections. */
export function createSpaceEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0a1328);

  // Warm solar highlight panel
  const sunPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshBasicMaterial({ color: 0xfff3d6, side: THREE.DoubleSide })
  );
  sunPanel.position.set(14, 16, 10);
  sunPanel.lookAt(0, 0, 0);
  envScene.add(sunPanel);

  // Cool cyan planetary reflection bounce
  const planetBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 16),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
  );
  planetBounce.position.set(-16, 12, -16);
  planetBounce.lookAt(0, 0, 0);
  envScene.add(planetBounce);

  // Subtle amber lunar horizon bounce
  const rimPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 8),
    new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide })
  );
  rimPanel.position.set(0, -10, 0);
  rimPanel.lookAt(0, 0, 0);
  envScene.add(rimPanel);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

export interface ProceduralBrickMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** Procedurally paints crisp sci-fi panel seams, rivets, and ribbing onto offscreen canvases. */
export function createBrickTextureSet(material: BlockMaterial): ProceduralBrickMaps {
  const size = 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base fill
  if (material === 'hull') {
    cCtx.fillStyle = '#9bb0ca';
    cCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#686868';
    rCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#909090';
    bCtx.fillRect(0, 0, size, size);

    // Subtle brushed steel variation
    cCtx.fillStyle = 'rgba(255,255,255,0.06)';
    cCtx.fillRect(14, 14, size - 28, size - 28);

    // Recessed armor panel border
    cCtx.strokeStyle = '#536780';
    cCtx.lineWidth = 8;
    cCtx.strokeRect(14, 14, size - 28, size - 28);
    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(14, 14, size - 28, size - 28);

    // Center seam + corner bolts
    cCtx.strokeStyle = '#6a7f99';
    cCtx.lineWidth = 4;
    cCtx.beginPath();
    cCtx.moveTo(18, size / 2);
    cCtx.lineTo(size - 18, size / 2);
    cCtx.stroke();
    bCtx.strokeStyle = '#404040';
    bCtx.lineWidth = 4;
    bCtx.beginPath();
    bCtx.moveTo(18, size / 2);
    bCtx.lineTo(size - 18, size / 2);
    bCtx.stroke();

    for (const [rx, ry] of [
      [30, 30],
      [size - 30, 30],
      [30, size - 30],
      [size - 30, size - 30],
    ]) {
      cCtx.fillStyle = '#cbd5e1';
      cCtx.beginPath();
      cCtx.arc(rx, ry, 5, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#e5e5e5';
      bCtx.beginPath();
      bCtx.arc(rx, ry, 5, 0, Math.PI * 2);
      bCtx.fill();
    }
  } else if (material === 'glass') {
    const grad = cCtx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#7dd3fc');
    grad.addColorStop(0.5, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
    cCtx.fillStyle = grad;
    cCtx.fillRect(0, 0, size, size);

    // Sleek dark metallic window frame + diagonal solar sheen
    cCtx.strokeStyle = '#1e3a5f';
    cCtx.lineWidth = 14;
    cCtx.strokeRect(7, 7, size - 14, size - 14);
    cCtx.strokeStyle = 'rgba(224, 242, 254, 0.35)';
    cCtx.lineWidth = 3;
    cCtx.beginPath();
    cCtx.moveTo(22, size - 22);
    cCtx.lineTo(size - 22, 22);
    cCtx.stroke();

    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, size, size);
    bCtx.strokeStyle = '#e0e0e0';
    bCtx.lineWidth = 14;
    bCtx.strokeRect(7, 7, size - 14, size - 14);

    rCtx.fillStyle = '#1c1c1c';
    rCtx.fillRect(0, 0, size, size);
    rCtx.strokeStyle = '#909090';
    rCtx.lineWidth = 14;
    rCtx.strokeRect(7, 7, size - 14, size - 14);
  } else if (material === 'conduit') {
    cCtx.fillStyle = '#c2571a';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#606060';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#505050';
    rCtx.fillRect(0, 0, size, size);

    // Glowing copper coil ribs
    for (let y = 26; y < size - 20; y += 36) {
      cCtx.fillStyle = '#fb923c';
      cCtx.fillRect(20, y, size - 40, 16);
      cCtx.fillStyle = '#fed7aa';
      cCtx.fillRect(28, y + 5, size - 56, 6);
      bCtx.fillStyle = '#efefef';
      bCtx.fillRect(20, y, size - 40, 16);
    }
    cCtx.strokeStyle = '#5c240c';
    cCtx.lineWidth = 10;
    cCtx.strokeRect(6, 6, size - 12, size - 12);
  } else {
    // Gold Trim: brushed gilded paneling with geometric inlay
    const grad = cCtx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.5, '#f59e0b');
    grad.addColorStop(1, '#d97706');
    cCtx.fillStyle = grad;
    cCtx.fillRect(0, 0, size, size);

    cCtx.strokeStyle = '#92400e';
    cCtx.lineWidth = 10;
    cCtx.strokeRect(12, 12, size - 24, size - 24);
    cCtx.strokeStyle = '#fef9c3';
    cCtx.lineWidth = 4;
    cCtx.strokeRect(36, 36, size - 72, size - 72);

    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    bCtx.strokeStyle = '#ffffff';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(36, 36, size - 72, size - 72);

    rCtx.fillStyle = '#282828';
    rCtx.fillRect(0, 0, size, size);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  return { map, bumpMap, roughnessMap };
}

/** Creates an animated hard-light scanline hologram ShaderMaterial for blueprint ghost bricks. */
export function createHologramMaterial(
  colorHex: number,
  opacity = 0.28
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vec4 worldPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          worldPos = instanceMatrix * worldPos;
        #endif
        worldPos = modelMatrix * worldPos;
        vWorldPos = worldPos.xyz;

        mat3 nMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          nMat = nMat * mat3(instanceMatrix);
        #endif
        vec3 rawN = nMat * normal;
        vNormalDir = length(rawN) > 1e-4 ? normalize(rawN) : vec3(0.0, 1.0, 0.0);
        vec3 rawV = cameraPosition - worldPos.xyz;
        vViewDir = length(rawV) > 1e-4 ? normalize(rawV) : vec3(0.0, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;

      varying vec3 vWorldPos;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vec3 n = length(vNormalDir) > 1e-4 ? normalize(vNormalDir) : vec3(0.0, 1.0, 0.0);
        vec3 v = length(vViewDir) > 1e-4 ? normalize(vViewDir) : vec3(0.0, 0.0, 1.0);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);
        // Clamp base strictly > 0 so pow(x, 1.7) never returns NaN when looking dead-on at a face
        float fresnel = pow(max(0.0001, 1.0 - ndotv), 1.7);
        float scan = 0.72 + 0.28 * sin(vWorldPos.y * 16.0 - uTime * 3.8);
        float alpha = clamp((uOpacity * 0.65 + fresnel * 0.55) * scan, 0.08, 0.85);
        vec3 col = uColor * (0.95 + fresnel * 0.9);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

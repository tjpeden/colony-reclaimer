import * as THREE from 'three';
import { LoadedAssets } from '../assets/assetLoader';
import { CRATER_MAX_RADIUS, getTerrainHeight } from '../world/crater';

const EYE_HEIGHT = 1.72;
const GRAVITY = -11.6; // Low-G lunar gravity
const MAX_ALTITUDE = 85; // Keeps flight well inside the 560m camera far plane

export class PlayerController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly position = new THREE.Vector3(0, EYE_HEIGHT + 0.5, 5.2);
  public readonly velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = -0.06;
  public isGrounded = false;
  public isLocked = false;

  // First-person Mag-Glove viewmodel
  public readonly gloveGroup = new THREE.Group();
  private gloveRing: THREE.Object3D;
  private gloveCoreMat: THREE.MeshStandardMaterial;
  public readonly muzzleAnchor = new THREE.Object3D();
  private gloveRecoil = 0;
  private bobTime = 0;

  private keys = new Set<string>();
  public mouseLeftDown = false;
  public mouseRightDown = false;
  public justClickedLeft = false;
  public justPressedE = false;
  public justPressedQ = false;
  public justPressedX = false;
  public justPressedF = false;
  public justPressedL = false;
  public wheelStep = 0;
  public justPressedDigit: number | null = null;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly moveDir = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.syncCamera();

    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.085, 0.36, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 })
    );
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);
    this.gloveGroup.add(sleeve);

    const emitterBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.11, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 })
    );
    emitterBody.position.set(0, 0.01, -0.05);
    this.gloveGroup.add(emitterBody);

    this.gloveCoreMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), this.gloveCoreMat);
    core.position.set(0, 0.02, -0.17);
    this.gloveGroup.add(core);

    this.gloveRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.011, 8, 20),
      this.gloveCoreMat
    );
    this.gloveRing.position.set(0, 0.02, -0.16);
    this.gloveGroup.add(this.gloveRing);

    this.muzzleAnchor.position.set(0, 0.02, -0.2);
    this.gloveGroup.add(this.muzzleAnchor);

    this.gloveGroup.position.set(0.32, -0.26, -0.45);
    this.camera.add(this.gloveGroup);

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (!this.isLocked) return;
      if (e.code === 'KeyE') this.justPressedE = true;
      if (e.code === 'KeyQ') this.justPressedQ = true;
      if (e.code === 'KeyX') this.justPressedX = true;
      if (e.code === 'KeyF') this.justPressedF = true;
      if (e.code === 'KeyL') this.justPressedL = true;
      if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (!Number.isNaN(num)) this.justPressedDigit = num;
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('wheel', (e) => {
      if (!this.isLocked) return;
      if (Math.abs(e.deltaY) > 4) {
        this.wheelStep += e.deltaY > 0 ? 1 : -1;
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.isLocked) return;
      const sens = 0.0021;
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * sens,
        -Math.PI * 0.47,
        Math.PI * 0.47
      );
    });
    domElement.addEventListener('mousedown', (e) => {
      if (!this.isLocked) return;
      if (e.button === 0) {
        this.mouseLeftDown = true;
        this.justClickedLeft = true;
      } else if (e.button === 2) {
        this.mouseRightDown = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseLeftDown = false;
      if (e.button === 2) this.mouseRightDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === domElement;
      if (!this.isLocked) {
        this.mouseLeftDown = false;
        this.mouseRightDown = false;
        this.keys.clear();
        this.clearOneShotInputs();
      }
    });
  }

  public get shiftDown(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  public getLookDirection(out: THREE.Vector3): THREE.Vector3 {
    this.camera.getWorldDirection(out);
    return out;
  }

  public applyCustomAssets(assets: LoadedAssets): void {
    const customGlove = assets.scenes.mag_glove;
    if (!customGlove) return;
    // Dispose procedural fallback viewmodel geometries & materials
    const disposedMats = new Set<THREE.Material>();
    this.gloveGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      }
    });
    this.gloveGroup.clear();
    const clone = customGlove.clone(true);
    let ringMesh: THREE.Mesh | null = null;
    clone.traverse((obj) => {
      if (obj.name.includes('EnergyRing')) {
        this.gloveRing = obj;
        if ((obj as THREE.Mesh).isMesh) ringMesh = obj as THREE.Mesh;
      }
      if ((obj as THREE.Mesh).isMesh && obj.name.includes('EmitterCore')) {
        const m = (obj as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardMaterial) {
          this.gloveCoreMat = m.clone();
          (obj as THREE.Mesh).material = this.gloveCoreMat;
        }
      }
    });
    // Share live mode-shifting material on EnergyRing too!
    if (ringMesh) {
      (ringMesh as THREE.Mesh).material = this.gloveCoreMat;
    }
    this.gloveGroup.add(clone);
    this.gloveGroup.add(this.muzzleAnchor);
  }

  public triggerRecoil(amount = 0.05): void {
    this.gloveRecoil = Math.min(0.11, this.gloveRecoil + amount);
  }

  public getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.muzzleAnchor.getWorldPosition(out);
  }

  public syncCamera(): void {
    this.camera.position.copy(this.position);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  public update(
    dt: number,
    suitLevel: number,
    bioDomeBoost: boolean,
    activeMode: 'idle' | 'beam' | 'build' | 'vacuum'
  ): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    if (this.isLocked) {
      this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

      this.moveDir.set(0, 0, 0);
      if (this.keys.has('KeyW')) this.moveDir.add(this.forward);
      if (this.keys.has('KeyS')) this.moveDir.sub(this.forward);
      if (this.keys.has('KeyD')) this.moveDir.add(this.right);
      if (this.keys.has('KeyA')) this.moveDir.sub(this.right);
      if (this.moveDir.lengthSq() > 0) this.moveDir.normalize();

      const sprintMult = this.shiftDown
        ? suitLevel >= 2 ? 1.82 : 1.48
        : 1.0;
      const baseSpeed = suitLevel >= 2 ? 12.0 : 9.6;
      const targetSpeed = baseSpeed * sprintMult * (bioDomeBoost ? 1.12 : 1.0);

      const accel = this.isGrounded ? 14 : 6.8;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, this.moveDir.x * targetSpeed, Math.min(1, dt * accel));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, this.moveDir.z * targetSpeed, Math.min(1, dt * accel));

      if (this.keys.has('Space')) {
        if (this.isGrounded) {
          this.velocity.y = suitLevel >= 3 ? 9.4 : 8.0;
          this.isGrounded = false;
        } else if (suitLevel >= 3 && this.position.y < MAX_ALTITUDE) {
          const bioMult = bioDomeBoost ? 1.2 : 1.0;
          const thrust = (suitLevel >= 4 ? 25.0 : 19.5) * bioMult;
          const maxVy = (suitLevel >= 4 ? 9.6 : 6.8) * bioMult;
          this.velocity.y = Math.min(maxVy, this.velocity.y + thrust * dt);
        }
      }
    } else {
      this.velocity.x *= Math.max(0, 1 - dt * 10);
      this.velocity.z *= Math.max(0, 1 - dt * 10);
    }

    this.velocity.y += GRAVITY * dt;
    this.position.addScaledVector(this.velocity, dt);

    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    const maxPlayRadius = CRATER_MAX_RADIUS - 20;
    if (distFromCenter > maxPlayRadius) {
      const scale = maxPlayRadius / distFromCenter;
      this.position.x *= scale;
      this.position.z *= scale;
    }

    if (this.position.y > MAX_ALTITUDE) {
      this.position.y = MAX_ALTITUDE;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    let floorY = getTerrainHeight(this.position.x, this.position.z);
    if (distFromCenter < 8.8) {
      floorY = Math.max(floorY, 0.39);
    }
    if (this.position.y <= floorY + EYE_HEIGHT) {
      this.position.y = floorY + EYE_HEIGHT;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    this.camera.position.copy(this.position);

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.isGrounded && horizSpeed > 0.3) {
      this.bobTime += dt * (6 + horizSpeed * 0.55);
    }
    this.gloveRecoil = Math.max(0, this.gloveRecoil - dt * 0.45);

    const bobX = Math.cos(this.bobTime) * 0.012;
    const bobY = Math.abs(Math.sin(this.bobTime)) * 0.014;
    this.gloveGroup.position.set(0.32 + bobX, -0.26 - bobY, -0.45 + this.gloveRecoil);
    this.gloveRing.rotation.z += dt * (activeMode === 'idle' ? 1.4 : 7.5);

    if (activeMode === 'beam') {
      this.gloveCoreMat.color.setHex(0xfb923c);
      this.gloveCoreMat.emissive.setHex(0xea580c);
      this.gloveCoreMat.emissiveIntensity = 2.4;
    } else if (activeMode === 'vacuum') {
      this.gloveCoreMat.color.setHex(0xc084fc);
      this.gloveCoreMat.emissive.setHex(0x9333ea);
      this.gloveCoreMat.emissiveIntensity = 2.1;
    } else if (activeMode === 'build') {
      this.gloveCoreMat.color.setHex(0x2dd4bf);
      this.gloveCoreMat.emissive.setHex(0x0d9488);
      this.gloveCoreMat.emissiveIntensity = 2.0;
    } else {
      this.gloveCoreMat.color.setHex(0x38bdf8);
      this.gloveCoreMat.emissive.setHex(0x0284c7);
      this.gloveCoreMat.emissiveIntensity = 1.2;
    }
  }

  public clearOneShotInputs(): void {
    this.justClickedLeft = false;
    this.justPressedE = false;
    this.justPressedQ = false;
    this.justPressedX = false;
    this.justPressedF = false;
    this.justPressedL = false;
    this.wheelStep = 0;
    this.justPressedDigit = null;
  }
}

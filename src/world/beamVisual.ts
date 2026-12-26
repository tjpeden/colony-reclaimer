import * as THREE from 'three';

const SEGMENTS = 10;

export class DisassemblyBeamVisual {
  private readonly lines: THREE.Line[] = [];
  private readonly impactGlow: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const colors = [0xfb923c, 0x38bdf8, 0x5eead4];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array((SEGMENTS + 1) * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: colors[i],
        transparent: true,
        opacity: i === 0 ? 0.95 : 0.78,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.lines.push(line);
    }

    this.impactGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfde68a })
    );
    this.impactGlow.visible = false;
    scene.add(this.impactGlow);
  }

  public hide(): void {
    for (const l of this.lines) l.visible = false;
    this.impactGlow.visible = false;
  }

  public renderBeams(
    muzzle: THREE.Vector3,
    primaryTarget: THREE.Vector3,
    secondaryTargets: THREE.Vector3[]
  ): void {
    this.updateLine(this.lines[0], muzzle, primaryTarget, 0.06);
    this.impactGlow.visible = true;
    this.impactGlow.position.copy(primaryTarget);
    const s = 0.85 + Math.random() * 0.45;
    this.impactGlow.scale.setScalar(s);

    for (let i = 0; i < 2; i++) {
      const line = this.lines[i + 1];
      if (i < secondaryTargets.length) {
        this.updateLine(line, primaryTarget, secondaryTargets[i], 0.12);
      } else {
        line.visible = false;
      }
    }
  }

  private updateLine(
    line: THREE.Line,
    start: THREE.Vector3,
    end: THREE.Vector3,
    jitter: number
  ): void {
    line.visible = true;
    const attr = line.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const x = THREE.MathUtils.lerp(start.x, end.x, t);
      const y = THREE.MathUtils.lerp(start.y, end.y, t);
      const z = THREE.MathUtils.lerp(start.z, end.z, t);
      const j = i === 0 || i === SEGMENTS ? 0 : jitter * Math.sin(t * Math.PI);
      attr.setXYZ(
        i,
        x + (Math.random() - 0.5) * j,
        y + (Math.random() - 0.5) * j,
        z + (Math.random() - 0.5) * j
      );
    }
    attr.needsUpdate = true;
  }
}

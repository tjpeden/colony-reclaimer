import * as THREE from 'three';

export interface FloatingLabel {
  sprite: THREE.Sprite;
  updateText: (title: string, subtitle: string, accentCss?: string) => void;
}

export function createFloatingLabel(
  scene: THREE.Scene,
  position: THREE.Vector3,
  title: string,
  subtitle: string,
  accentCss = '#38bdf8',
  scale = 3.6
): FloatingLabel {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 148;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.copy(position);
  sprite.scale.set(scale, scale * (148 / 512), 1);
  scene.add(sprite);

  let lastKey = '';

  const updateText = (t: string, sub: string, accent = accentCss): void => {
    const key = `${t}|${sub}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Translucent holographic pill background
    ctx.fillStyle = 'rgba(6, 13, 28, 0.78)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 12, canvas.width - 24, canvas.height - 24, 22);
    ctx.fill();
    ctx.stroke();

    // Title (clamped to pill interior so long names never clip border)
    const maxTextWidth = canvas.width - 56;
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.toUpperCase(), canvas.width / 2, 56, maxTextWidth);

    // Subtitle
    ctx.fillStyle = accent;
    ctx.font = '700 23px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(sub, canvas.width / 2, 102, maxTextWidth);

    texture.needsUpdate = true;
  };

  updateText(title, subtitle, accentCss);
  return { sprite, updateText };
}

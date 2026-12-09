import * as THREE from 'three';
import type { ThemePalette } from '../themes/themes.ts';

const WISH_TRAIL_POINTS = 64;

export class WishingPoolSystem {
  readonly group = new THREE.Group();

  private trailGeo: THREE.BufferGeometry;
  private trailMat: THREE.LineBasicMaterial;
  private trailLine: THREE.Line;
  private headGeo: THREE.SphereGeometry;
  private headMat: THREE.MeshBasicMaterial;
  private headMesh: THREE.Mesh;

  private active = false;
  private progress = 0;
  private positions = new Float32Array(WISH_TRAIL_POINTS * 3);

  constructor(scene: THREE.Scene, theme: ThemePalette) {
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3)
    );
    this.trailMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(theme.highlight),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    this.trailLine = new THREE.Line(this.trailGeo, this.trailMat);
    this.trailLine.frustumCulled = false;

    this.headGeo = new THREE.SphereGeometry(0.22, 12, 12);
    this.headMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.highlight).multiplyScalar(1.3),
      transparent: true,
      opacity: 0.95,
    });
    this.headMesh = new THREE.Mesh(this.headGeo, this.headMat);

    this.group.add(this.trailLine, this.headMesh);
    this.group.visible = false;
    scene.add(this.group);
  }

  applyTheme(theme: ThemePalette): void {
    this.trailMat.color.set(theme.highlight);
    this.headMat.color.set(theme.highlight).multiplyScalar(1.3);
  }

  launchWishMeteor(): void {
    this.active = true;
    this.progress = 0;
    this.group.visible = true;
  }

  update(dt: number, reducedMotion: boolean): void {
    if (!this.active) return;
    this.progress += dt * (reducedMotion ? 1.2 : 0.45);
    if (this.progress >= 1.15) {
      this.active = false;
      this.group.visible = false;
      return;
    }

    const headT = Math.min(1, this.progress);
    const arc = (t: number): [number, number, number] => [
      THREE.MathUtils.lerp(-11, 11, t),
      4.5 + Math.sin(t * Math.PI) * 3.8,
      THREE.MathUtils.lerp(4, -5, t),
    ];

    const [hx, hy, hz] = arc(headT);
    this.headMesh.position.set(hx, hy, hz);
    const fade = 1 - THREE.MathUtils.smoothstep(this.progress, 0.85, 1.15);
    this.headMat.opacity = fade;
    this.trailMat.opacity = fade * 0.9;

    for (let i = 0; i < WISH_TRAIL_POINTS; i++) {
      const sampleT = Math.max(0, headT - (i / WISH_TRAIL_POINTS) * 0.24);
      const [px, py, pz] = arc(sampleT);
      this.positions[i * 3] = px;
      this.positions[i * 3 + 1] = py;
      this.positions[i * 3 + 2] = pz;
    }
    (this.trailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
      true;
  }

  dispose(): void {
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.headGeo.dispose();
    this.headMat.dispose();
    this.group.removeFromParent();
  }
}

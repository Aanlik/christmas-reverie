import * as THREE from 'three';
import type { ThemePalette } from '../themes/themes.ts';

const METEOR_POOL_SIZE = 20;
const HEART_PARTICLE_COUNT = 260;

interface MeteorSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export class MeteorShowerSystem {
  readonly group = new THREE.Group();

  // Fixed pool of streak line segments (2 vertices per meteor)
  private meteorGeo: THREE.BufferGeometry;
  private meteorMat: THREE.LineBasicMaterial;
  private meteorLines: THREE.LineSegments;
  private meteorPositions: Float32Array;
  private slots: MeteorSlot[] = [];
  private lastTriggerAt = -Infinity;

  // Fixed pool for Two-Hand Heart parametric burst
  private heartGeo: THREE.BufferGeometry;
  private heartMat: THREE.PointsMaterial;
  private heartPoints: THREE.Points;
  private heartPos: Float32Array;
  private heartVel: Float32Array;
  private heartLife = 0;
  private heartMaxLife = 3.2;

  constructor(scene: THREE.Scene, theme: ThemePalette) {
    this.meteorPositions = new Float32Array(METEOR_POOL_SIZE * 2 * 3);
    this.meteorGeo = new THREE.BufferGeometry();
    this.meteorGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.meteorPositions, 3)
    );
    this.meteorMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(theme.highlight),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    this.meteorLines = new THREE.LineSegments(this.meteorGeo, this.meteorMat);
    this.meteorLines.frustumCulled = false;

    for (let i = 0; i < METEOR_POOL_SIZE; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
      });
    }

    // Heart burst pool
    this.heartPos = new Float32Array(HEART_PARTICLE_COUNT * 3);
    this.heartVel = new Float32Array(HEART_PARTICLE_COUNT * 3);
    this.heartGeo = new THREE.BufferGeometry();
    this.heartGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.heartPos, 3)
    );
    this.heartMat = new THREE.PointsMaterial({
      color: new THREE.Color('#FF9EC7'),
      size: 0.28,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.heartPoints = new THREE.Points(this.heartGeo, this.heartMat);
    this.heartPoints.visible = false;
    this.heartPoints.frustumCulled = false;

    this.group.add(this.meteorLines, this.heartPoints);
    scene.add(this.group);
  }

  applyTheme(theme: ThemePalette): void {
    this.meteorMat.color.set(theme.highlight);
  }

  triggerShower(nowMs = performance.now()): boolean {
    if (nowMs - this.lastTriggerAt < 2200) return false;
    this.lastTriggerAt = nowMs;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      slot.active = true;
      slot.x = 6 + Math.random() * 14;
      slot.y = 7 + Math.random() * 8;
      slot.z = -8 + Math.random() * 12;
      slot.vx = -(11 + Math.random() * 7);
      slot.vy = -(6 + Math.random() * 4);
      slot.vz = (Math.random() - 0.5) * 2.5;
      slot.maxLife = 1.1 + Math.random() * 0.9;
      slot.life = slot.maxLife + i * 0.08;
    }
    return true;
  }

  triggerHeartBurst(): void {
    this.heartLife = this.heartMaxLife;
    this.heartPoints.visible = true;

    for (let i = 0; i < HEART_PARTICLE_COUNT; i++) {
      const t = (i / HEART_PARTICLE_COUNT) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3) * 0.22;
      const hy =
        (13 * Math.cos(t) -
          5 * Math.cos(2 * t) -
          2 * Math.cos(3 * t) -
          Math.cos(4 * t)) *
          0.22 +
        2.2;
      this.heartPos[i * 3] = hx * 0.2;
      this.heartPos[i * 3 + 1] = 2.0;
      this.heartPos[i * 3 + 2] = 2.4 + (Math.random() - 0.5) * 0.4;

      this.heartVel[i * 3] = (hx - this.heartPos[i * 3]) * 1.6;
      this.heartVel[i * 3 + 1] = (hy - this.heartPos[i * 3 + 1]) * 1.6;
      this.heartVel[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
    }
    (this.heartGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
      true;
  }

  update(dt: number): void {
    let anyMeteor = false;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const baseIdx = i * 6;
      if (!s.active) {
        this.meteorPositions[baseIdx] = 0;
        this.meteorPositions[baseIdx + 1] = -999;
        this.meteorPositions[baseIdx + 2] = 0;
        this.meteorPositions[baseIdx + 3] = 0;
        this.meteorPositions[baseIdx + 4] = -999;
        this.meteorPositions[baseIdx + 5] = 0;
        continue;
      }

      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      if (s.life > s.maxLife) {
        // Staggered launch wait
        continue;
      }

      anyMeteor = true;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const tailScale = 0.14;
      this.meteorPositions[baseIdx] = s.x;
      this.meteorPositions[baseIdx + 1] = s.y;
      this.meteorPositions[baseIdx + 2] = s.z;
      this.meteorPositions[baseIdx + 3] = s.x - s.vx * tailScale;
      this.meteorPositions[baseIdx + 4] = s.y - s.vy * tailScale;
      this.meteorPositions[baseIdx + 5] = s.z - s.vz * tailScale;
    }

    if (anyMeteor || this.meteorLines.visible) {
      this.meteorLines.visible = anyMeteor;
      (
        this.meteorGeo.getAttribute('position') as THREE.BufferAttribute
      ).needsUpdate = true;
    }

    if (this.heartLife > 0) {
      this.heartLife -= dt;
      const tNorm = Math.max(0, this.heartLife / this.heartMaxLife);
      for (let i = 0; i < HEART_PARTICLE_COUNT; i++) {
        this.heartPos[i * 3] += this.heartVel[i * 3] * dt;
        this.heartPos[i * 3 + 1] += this.heartVel[i * 3 + 1] * dt;
        this.heartPos[i * 3 + 2] += this.heartVel[i * 3 + 2] * dt;
        this.heartVel[i * 3] *= 0.94;
        this.heartVel[i * 3 + 1] *= 0.94;
      }
      this.heartMat.opacity = Math.min(1, tNorm * 1.6);
      (
        this.heartGeo.getAttribute('position') as THREE.BufferAttribute
      ).needsUpdate = true;
      if (this.heartLife <= 0) {
        this.heartPoints.visible = false;
      }
    }
  }

  dispose(): void {
    this.meteorGeo.dispose();
    this.meteorMat.dispose();
    this.heartGeo.dispose();
    this.heartMat.dispose();
    this.group.removeFromParent();
  }
}

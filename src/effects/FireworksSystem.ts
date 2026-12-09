import * as THREE from 'three';
import type { FireworksMode } from '../app/types.ts';
import type { ThemePalette } from '../themes/themes.ts';
import { samplePhotoPoints, sampleTextPoints, type SampledPoint } from './TextSampler.ts';

const FIREWORK_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;

  uniform float uPixelRatio;
  uniform float uColorGain;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor * uColorGain;
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio * (18.0 / max(-mvPos.z, 2.5)), 1.0, 22.0);
  }
`;

const FIREWORK_FRAG = /* glsl */ `
  uniform float uSoftMode;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5 || vAlpha <= 0.01) discard;
    // Photo mode uses crisp micro-dots so dense portrait pixels remain sharp and readable
    float shape = uSoftMode > 0.5 ? smoothstep(0.5, 0.28, d) : exp(-d * d * 15.0);
    gl_FragColor = vec4(vColor, shape * vAlpha);
  }
`;

export class FireworksSystem {
  readonly points: THREE.Points;
  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;

  private maxParticles: number;
  private positions: Float32Array;
  private velocities: Float32Array;
  private targets: Float32Array;
  private hasTarget: Uint8Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;

  private active = false;
  private billboardToCamera = false;
  private elapsedShow = 0;
  private nextBurstAt = 0;
  private burstIndex = 0;
  private totalBursts = 5;
  private theme: ThemePalette;
  private onComplete?: () => void;

  constructor(scene: THREE.Scene, maxParticles: number, theme: ThemePalette) {
    this.maxParticles = maxParticles;
    this.theme = theme;

    this.positions = new Float32Array(maxParticles * 3);
    this.velocities = new Float32Array(maxParticles * 3);
    this.targets = new Float32Array(maxParticles * 3);
    this.hasTarget = new Uint8Array(maxParticles);
    this.colors = new Float32Array(maxParticles * 3);
    this.sizes = new Float32Array(maxParticles);
    this.alphas = new Float32Array(maxParticles);
    this.life = new Float32Array(maxParticles);
    this.maxLife = new Float32Array(maxParticles);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: FIREWORK_VERT,
      fragmentShader: FIREWORK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColorGain: { value: 1.45 },
        uSoftMode: { value: 0 },
      },
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.visible = false;
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  applyTheme(theme: ThemePalette): void {
    this.theme = theme;
  }

  async launch(
    mode: FireworksMode,
    greeting: string,
    photoBlob: Blob | null,
    reducedMotion: boolean,
    onComplete: () => void
  ): Promise<void> {
    this.stop();
    this.onComplete = onComplete;
    this.active = true;
    this.elapsedShow = 0;
    this.burstIndex = 0;
    this.totalBursts = mode === 'classic' ? (reducedMotion ? 3 : 6) : mode === 'photo' ? 1 : 3;
    this.nextBurstAt = 0;
    this.points.visible = true;

    const isPhoto = mode === 'photo' && Boolean(photoBlob);
    this.billboardToCamera = mode === 'photo' || mode === 'text';
    this.material.blending = isPhoto
      ? THREE.NormalBlending
      : THREE.AdditiveBlending;
    this.material.uniforms.uColorGain.value = isPhoto ? 1.18 : 1.45;
    this.material.uniforms.uSoftMode.value = isPhoto ? 1 : 0;
    this.material.needsUpdate = true;

    if (mode === 'text') {
      const pts = sampleTextPoints(
        greeting,
        Math.min(this.maxParticles - 200, 3400),
        this.theme.fireworkPalette
      );
      this.spawnTargetBurst(pts, 4.6, false);
      this.burstIndex = 1;
      this.nextBurstAt = 1.6;
    } else if (isPhoto && photoBlob) {
      const pts = await samplePhotoPoints(photoBlob, this.maxParticles - 100);
      if (pts.length > 0) {
        this.spawnTargetBurst(pts, 6.5, true);
        this.burstIndex = 1;
        this.nextBurstAt = 99;
      } else {
        this.spawnClassicBurst(0, 3.2, 0);
      }
    } else {
      this.spawnClassicBurst(0, 3.5, 0);
      this.burstIndex = 1;
      this.nextBurstAt = 1.1;
    }
  }

  stop(): void {
    this.active = false;
    this.billboardToCamera = false;
    this.points.visible = false;
    this.points.rotation.y = 0;
    this.alphas.fill(0);
    this.life.fill(0);
    this.hasTarget.fill(0);
    (this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }

  private spawnClassicBurst(cx: number, cy: number, cz: number): void {
    const count = Math.min(480, Math.floor(this.maxParticles / 4));
    let spawned = 0;
    const palette = this.theme.fireworkPalette.map((h) => new THREE.Color(h));

    for (let i = 0; i < this.maxParticles && spawned < count; i++) {
      if (this.life[i] > 0) continue;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 2.6 + Math.random() * 4.4;

      this.positions[i * 3] = cx;
      this.positions[i * 3 + 1] = cy;
      this.positions[i * 3 + 2] = cz;

      this.velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      this.velocities[i * 3 + 1] = Math.cos(phi) * speed + 1.2;
      this.velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

      this.hasTarget[i] = 0;
      const col = palette[spawned % palette.length];
      this.colors[i * 3] = col.r;
      this.colors[i * 3 + 1] = col.g;
      this.colors[i * 3 + 2] = col.b;
      this.sizes[i] = 2.2 + Math.random() * 2.5;
      this.maxLife[i] = 2.1 + Math.random() * 1.1;
      this.life[i] = this.maxLife[i];
      this.alphas[i] = 1;
      spawned++;
    }
  }

  private spawnTargetBurst(
    pts: SampledPoint[],
    duration: number,
    isPhoto: boolean
  ): void {
    const photoSize = pts.length >= 18000 ? 1.85 : pts.length >= 10000 ? 2.15 : 2.5;
    let idx = 0;
    for (let i = 0; i < this.maxParticles && idx < pts.length; i++) {
      if (this.life[i] > 0) continue;
      const pt = pts[idx];
      this.positions[i * 3] = (Math.random() - 0.5) * 0.8;
      this.positions[i * 3 + 1] = -2.2;
      this.positions[i * 3 + 2] = isPhoto ? 3.8 : 2.6;

      this.targets[i * 3] = pt.x;
      this.targets[i * 3 + 1] = pt.y;
      this.targets[i * 3 + 2] = isPhoto ? 3.8 : 2.6 + (Math.random() - 0.5) * 0.3;

      this.velocities[i * 3] = (Math.random() - 0.5) * 2.5;
      this.velocities[i * 3 + 1] = 2.5 + Math.random() * 2.5;
      this.velocities[i * 3 + 2] = 0;

      this.hasTarget[i] = isPhoto ? 2 : 1;
      this.colors[i * 3] = pt.r;
      this.colors[i * 3 + 1] = pt.g;
      this.colors[i * 3 + 2] = pt.b;
      this.sizes[i] = isPhoto ? photoSize : 3.6 + Math.random() * 1.4;
      this.maxLife[i] = duration;
      this.life[i] = duration;
      this.alphas[i] = 1;
      idx++;
    }
  }

  update(
    dt: number,
    maxDpr: number,
    reducedMotion: boolean,
    camera?: THREE.Camera
  ): void {
    if (!this.active) return;

    if (this.billboardToCamera && camera) {
      this.points.rotation.y = Math.atan2(camera.position.x, camera.position.z);
    }

    this.elapsedShow += dt;
    this.material.uniforms.uPixelRatio.value = Math.min(
      window.devicePixelRatio || 1,
      maxDpr
    );

    if (this.burstIndex < this.totalBursts && this.elapsedShow >= this.nextBurstAt) {
      const spreadX = (this.burstIndex % 2 === 0 ? -1 : 1) * (2.5 + Math.random() * 3.5);
      const spreadY = 2.6 + Math.random() * 3.4;
      const spreadZ = (Math.random() - 0.5) * 3.0;
      this.spawnClassicBurst(spreadX, spreadY, spreadZ);
      this.burstIndex++;
      this.nextBurstAt += reducedMotion ? 1.4 : 1.05;
    }

    let aliveCount = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        continue;
      }
      aliveCount++;
      this.life[i] -= dt;
      const tNorm = Math.max(0, this.life[i] / this.maxLife[i]);

      if (this.hasTarget[i] >= 1) {
        const isPhoto = this.hasTarget[i] === 2;
        const tx = this.targets[i * 3];
        const ty = this.targets[i * 3 + 1];
        const tz = this.targets[i * 3 + 2];
        const holdThreshold = isPhoto ? 0.22 : 0.35;
        const pull = tNorm > holdThreshold ? (isPhoto ? 11.0 : 4.2) : 0.3;
        this.velocities[i * 3] =
          this.velocities[i * 3] * (isPhoto ? 0.70 : 0.88) +
          (tx - this.positions[i * 3]) * pull * dt * 6;
        this.velocities[i * 3 + 1] =
          this.velocities[i * 3 + 1] * (isPhoto ? 0.70 : 0.88) +
          (ty - this.positions[i * 3 + 1]) * pull * dt * 6;
        this.velocities[i * 3 + 2] =
          this.velocities[i * 3 + 2] * (isPhoto ? 0.70 : 0.88) +
          (tz - this.positions[i * 3 + 2]) * pull * dt * 6;

        if (tNorm <= holdThreshold) {
          this.velocities[i * 3 + 1] -= 0.9 * dt;
        }
        this.positions[i * 3] += this.velocities[i * 3] * dt;
        this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
        this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
        this.alphas[i] = Math.min(1, tNorm * (isPhoto ? 4.0 : 2.2));
      } else {
        this.velocities[i * 3] *= 0.975;
        this.velocities[i * 3 + 1] = this.velocities[i * 3 + 1] * 0.975 - 1.65 * dt;
        this.velocities[i * 3 + 2] *= 0.975;

        this.positions[i * 3] += this.velocities[i * 3] * dt;
        this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
        this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
        this.alphas[i] = Math.pow(tNorm, 0.85);
      }
    }

    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;

    if (this.burstIndex >= this.totalBursts && aliveCount === 0) {
      this.stop();
      this.onComplete?.();
    }
  }

  dispose(): void {
    this.stop();
    this.geometry.dispose();
    this.material.dispose();
    this.points.removeFromParent();
  }
}

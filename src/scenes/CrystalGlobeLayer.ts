import * as THREE from 'three';
import type { ResolvedQualityTier } from '../app/types.ts';
import type { ThemePalette } from '../themes/themes.ts';
import { ResourceRegistry } from '../engine/ResourceRegistry.ts';

export class CrystalGlobeLayer {
  readonly group = new THREE.Group();

  private registry = new ResourceRegistry();
  private sphereMesh!: THREE.Mesh;
  private sphereMat!: THREE.MeshPhysicalMaterial | THREE.MeshPhongMaterial;
  private rimRing!: THREE.Mesh;
  private rimMat!: THREE.MeshStandardMaterial;
  private pedestal!: THREE.Mesh;
  private pedestalMat!: THREE.MeshStandardMaterial;
  private innerSnow!: THREE.Points;
  private innerSnowMat!: THREE.PointsMaterial;
  private snowSpeeds!: Float32Array;
  private snowPhase!: Float32Array;

  private active = false;
  private blend = 0;
  private tier: ResolvedQualityTier;

  constructor(
    scene: THREE.Scene,
    tier: ResolvedQualityTier,
    theme: ThemePalette
  ) {
    this.tier = tier;
    this.buildMeshes(theme);
    this.group.visible = false;
    scene.add(this.group);
  }

  private createSnowflakeTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      tex.needsUpdate = true;
      return tex as unknown as THREE.CanvasTexture;
    }
    ctx.translate(64, 64);

    // Soft glowing center
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 56);
    grad.addColorStop(0, 'rgba(255,255,255,0.98)');
    grad.addColorStop(0.32, 'rgba(240,250,255,0.72)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fill();

    // 6-armed crystalline snowflake geometry
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -48);
      ctx.stroke();

      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(-11, -33);
      ctx.moveTo(0, -22);
      ctx.lineTo(11, -33);
      ctx.moveTo(0, -34);
      ctx.lineTo(-8, -42);
      ctx.moveTo(0, -34);
      ctx.lineTo(8, -42);
      ctx.stroke();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildMeshes(theme: ThemePalette): void {
    const sphereGeo = this.registry.track(new THREE.SphereGeometry(7.2, 48, 36));
    if (this.tier === 'low') {
      this.sphereMat = this.registry.track(
        new THREE.MeshPhongMaterial({
          color: new THREE.Color(theme.accent),
          transparent: true,
          opacity: 0,
          shininess: 90,
          specular: new THREE.Color('#ffffff'),
          depthWrite: false,
          side: THREE.FrontSide,
        })
      );
    } else {
      this.sphereMat = this.registry.track(
        new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(theme.highlight),
          transparent: true,
          opacity: 0,
          roughness: 0.08,
          metalness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          ior: 1.45,
          reflectivity: 0.85,
          depthWrite: false,
        })
      );
    }
    this.sphereMesh = new THREE.Mesh(sphereGeo, this.sphereMat);
    this.sphereMesh.position.set(0, 0.8, 0);
    this.group.add(this.sphereMesh);

    const ringGeo = this.registry.track(new THREE.TorusGeometry(4.65, 0.22, 16, 64));
    this.rimMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(theme.accent),
        emissive: new THREE.Color(theme.primary),
        emissiveIntensity: 0.4,
        metalness: 0.8,
        roughness: 0.25,
        transparent: true,
        opacity: 0,
      })
    );
    this.rimRing = new THREE.Mesh(ringGeo, this.rimMat);
    this.rimRing.rotation.x = Math.PI / 2;
    this.rimRing.position.set(0, -5.2, 0);
    this.group.add(this.rimRing);

    const pedGeo = this.registry.track(new THREE.CylinderGeometry(4.6, 5.4, 1.35, 48));
    this.pedestalMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(theme.bgMid),
        metalness: 0.65,
        roughness: 0.35,
        transparent: true,
        opacity: 0,
      })
    );
    this.pedestal = new THREE.Mesh(pedGeo, this.pedestalMat);
    this.pedestal.position.set(0, -5.9, 0);
    this.group.add(this.pedestal);

    // Large, crystalline snowflakes swirling inside the crystal sphere
    const snowCount = this.tier === 'low' ? 260 : 520;
    const pos = new Float32Array(snowCount * 3);
    this.snowSpeeds = new Float32Array(snowCount);
    this.snowPhase = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      const r = Math.cbrt(Math.random()) * 6.45;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = 0.8 + r * Math.cos(ph);
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      this.snowSpeeds[i] = 0.85 + Math.random() * 1.35;
      this.snowPhase[i] = Math.random() * Math.PI * 2;
    }
    const snowGeo = this.registry.track(new THREE.BufferGeometry());
    snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const snowflakeTex = this.registry.track(this.createSnowflakeTexture());
    this.innerSnowMat = this.registry.track(
      new THREE.PointsMaterial({
        color: new THREE.Color('#FFFFFF'),
        map: snowflakeTex,
        size: 0.48,
        transparent: true,
        opacity: 0,
        alphaTest: 0.02,
        depthWrite: false,
        blending: THREE.NormalBlending,
      })
    );
    this.innerSnow = new THREE.Points(snowGeo, this.innerSnowMat);
    this.group.add(this.innerSnow);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.group.visible = true;
    }
  }

  applyTheme(theme: ThemePalette): void {
    this.sphereMat.color.set(this.tier === 'low' ? theme.accent : theme.highlight);
    this.rimMat.color.set(theme.accent);
    this.rimMat.emissive.set(theme.primary);
    this.pedestalMat.color.set(theme.bgMid);
  }

  getBlend(): number {
    return this.blend;
  }

  getSceneContentScale(morph = 0, scatter = 0): number {
    // Sphere radius = 7.2, base floor y = -5.2 -> scale each scene mode cleanly inside the crystal globe:
    // Tree (r~4.35, h~11.4) -> 0.68; Nebula (r~13) -> 0.46; Scatter (r~25) -> 0.26
    const nebulaScale = THREE.MathUtils.lerp(0.68, 0.46, THREE.MathUtils.clamp(morph, 0, 1));
    const activeScale = THREE.MathUtils.lerp(nebulaScale, 0.26, THREE.MathUtils.clamp(scatter, 0, 1));
    return THREE.MathUtils.lerp(1.0, activeScale, this.blend);
  }

  getSceneContentYOffset(morph = 0, scatter = 0): number {
    const viewWeight = THREE.MathUtils.clamp(Math.max(morph, scatter), 0, 1);
    const activeOffset = THREE.MathUtils.lerp(-0.45, 0.35, viewWeight);
    return THREE.MathUtils.lerp(0, activeOffset, this.blend);
  }

  update(dt: number, elapsed: number, reducedMotion: boolean): void {
    const target = this.active ? 1 : 0;
    const speed = reducedMotion ? 4.0 : 2.2;
    this.blend += (target - this.blend) * Math.min(1, dt * speed);

    if (this.blend < 0.01 && !this.active) {
      this.group.visible = false;
      this.group.scale.setScalar(1);
      return;
    }

    this.group.visible = true;
    if (reducedMotion) {
      this.group.scale.setScalar(1);
    } else if (this.active) {
      // Elastic zoom-in pop when entering crystal globe
      const overshoot = Math.sin(this.blend * Math.PI) * 0.06;
      this.group.scale.setScalar(THREE.MathUtils.lerp(0.72, 1.0, this.blend) + overshoot);
    } else {
      // Expand outward as the globe dissolves when exiting
      this.group.scale.setScalar(THREE.MathUtils.lerp(1.35, 1.0, this.blend));
    }

    this.sphereMat.opacity = (this.tier === 'low' ? 0.18 : 0.22) * this.blend;
    this.rimMat.opacity = 0.85 * this.blend;
    this.pedestalMat.opacity = 0.92 * this.blend;
    this.innerSnowMat.opacity = 0.92 * this.blend;

    if (!reducedMotion) {
      const attr = this.innerSnow.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.snowSpeeds.length; i++) {
        let x = arr[i * 3] + Math.sin(elapsed * 1.4 + this.snowPhase[i]) * dt * 0.45;
        let y = arr[i * 3 + 1] - this.snowSpeeds[i] * dt * 1.25;
        let z = arr[i * 3 + 2] + Math.cos(elapsed * 1.2 + this.snowPhase[i]) * dt * 0.45;
        const sw = dt * 0.42;
        const nx = x * Math.cos(sw) - z * Math.sin(sw);
        const nz = x * Math.sin(sw) + z * Math.cos(sw);
        x = nx;
        z = nz;
        const dy = y - 0.8;
        if (dy < -5.3 || x * x + dy * dy + z * z > 42.5) {
          const angle = Math.random() * Math.PI * 2;
          const rad = Math.random() * 4.5;
          y = 6.3 - Math.random() * 1.2;
          x = Math.cos(angle) * rad;
          z = Math.sin(angle) * rad;
        }
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      attr.needsUpdate = true;
      this.rimRing.rotation.z = elapsed * 0.12;
    }
  }

  dispose(): void {
    this.registry.disposeAll();
    this.group.removeFromParent();
  }
}

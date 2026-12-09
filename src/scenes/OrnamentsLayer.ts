import * as THREE from 'three';
import type { ThemePalette } from '../themes/themes.ts';
import { TREE_BASE_RADIUS, TREE_BASE_Y, TREE_HEIGHT } from '../particles/TreeGeometry.ts';
import { ResourceRegistry } from '../engine/ResourceRegistry.ts';

export class OrnamentsLayer {
  readonly group = new THREE.Group();

  private diamondMesh: THREE.InstancedMesh;
  private diamondMaterial: THREE.MeshStandardMaterial;
  private diamondCount: number;
  private diamondBaseTransforms: Array<{
    treePos: THREE.Vector3;
    nebulaPos: THREE.Vector3;
    scatterPos: THREE.Vector3;
    scale: number;
    phase: number;
    birth: number;
  }> = [];

  private ribbonLine: THREE.Line;
  private ribbonMaterial: THREE.LineBasicMaterial;

  private northStarGroup = new THREE.Group();
  private northStarMat: THREE.MeshBasicMaterial;
  private northStarHaloMat: THREE.SpriteMaterial;
  private northStarHalo: THREE.Sprite;

  private pilotStarMesh: THREE.Mesh;
  private pilotStarMat: THREE.MeshBasicMaterial;

  private dummy = new THREE.Object3D();
  private registry = new ResourceRegistry();

  constructor(diamondCount: number, theme: ThemePalette) {
    this.diamondCount = diamondCount;

    // 1. Faceted Diamond Crystals (InstancedMesh)
    const diamondGeo = this.registry.track(new THREE.OctahedronGeometry(0.16, 0));
    this.diamondMaterial = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(theme.diamondColor),
        emissive: new THREE.Color(theme.accent),
        emissiveIntensity: 0.75,
        metalness: 0.85,
        roughness: 0.12,
        flatShading: true,
      })
    );
    this.diamondMesh = new THREE.InstancedMesh(
      diamondGeo,
      this.diamondMaterial,
      diamondCount
    );
    this.diamondMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < diamondCount; i++) {
      const hNorm = 0.08 + (i / Math.max(diamondCount, 1)) * 0.86;
      const y = TREE_BASE_Y + hNorm * TREE_HEIGHT;
      const r = TREE_BASE_RADIUS * (1.0 - hNorm * 0.92) * 0.96;
      const angle = i * 2.39996; // golden angle spiral

      const treePos = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
      const nebR = 6.2 + (i % 7) * 0.9;
      const nebulaPos = new THREE.Vector3(
        Math.cos(angle) * nebR,
        1.2 + Math.sin(i * 1.3) * 2.4,
        Math.sin(angle) * nebR
      );

      const scatterPos = new THREE.Vector3(
        Math.cos(angle * 1.37) * (10.5 + (i % 9) * 1.4),
        -2.5 + ((i * 7) % 11) * 1.15,
        Math.sin(angle * 1.37) * (10.5 + (i % 9) * 1.4)
      );

      this.diamondBaseTransforms.push({
        treePos,
        nebulaPos,
        scatterPos,
        scale: 0.65 + (i % 5) * 0.16,
        phase: i * 0.71,
        birth: 0.22 + hNorm * 0.65,
      });
    }
    this.group.add(this.diamondMesh);

    // 2. Helical Light Ribbon around the Tree
    const ribbonPoints: THREE.Vector3[] = [];
    const ribbonSteps = 220;
    for (let i = 0; i <= ribbonSteps; i++) {
      const t = i / ribbonSteps;
      const y = TREE_BASE_Y + t * TREE_HEIGHT * 0.96;
      const r = TREE_BASE_RADIUS * (1.0 - t * 0.94) * 1.03;
      const angle = t * Math.PI * 2 * 4.5;
      ribbonPoints.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
    }
    const ribbonGeo = this.registry.track(new THREE.BufferGeometry().setFromPoints(ribbonPoints));
    this.ribbonMaterial = this.registry.track(
      new THREE.LineBasicMaterial({
        color: new THREE.Color(theme.ribbonColor),
        transparent: true,
        opacity: 0.42,
      })
    );
    this.ribbonLine = new THREE.Line(ribbonGeo, this.ribbonMaterial);
    this.group.add(this.ribbonLine);

    // 3. Dedicated North Star Topper
    const starCoreGeo = this.registry.track(new THREE.OctahedronGeometry(0.42, 0));
    this.northStarMat = this.registry.track(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(theme.northStarColor).multiplyScalar(1.15),
      })
    );
    const starCore = new THREE.Mesh(starCoreGeo, this.northStarMat);

    const spikeGeo = this.registry.track(new THREE.ConeGeometry(0.08, 1.35, 4));
    const spikeV = new THREE.Mesh(spikeGeo, this.northStarMat);
    const spikeV2 = new THREE.Mesh(spikeGeo, this.northStarMat);
    spikeV2.rotation.z = Math.PI;
    const spikeH1 = new THREE.Mesh(spikeGeo, this.northStarMat);
    spikeH1.rotation.z = Math.PI / 2;
    const spikeH2 = new THREE.Mesh(spikeGeo, this.northStarMat);
    spikeH2.rotation.z = -Math.PI / 2;

    this.northStarGroup.add(starCore, spikeV, spikeV2, spikeH1, spikeH2);
    this.northStarGroup.position.set(0, TREE_BASE_Y + TREE_HEIGHT + 0.55, 0);

    const haloTex = this.registry.track(this.createStarHaloTexture());
    this.northStarHaloMat = this.registry.track(
      new THREE.SpriteMaterial({
        map: haloTex,
        color: new THREE.Color(theme.northStarColor),
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.northStarHalo = new THREE.Sprite(this.northStarHaloMat);
    this.northStarHalo.scale.set(2.9, 2.9, 1);
    this.northStarGroup.add(this.northStarHalo);
    this.group.add(this.northStarGroup);

    // 4. Guiding Pilot Star for Intro Spiral
    const pilotGeo = this.registry.track(new THREE.SphereGeometry(0.18, 12, 12));
    this.pilotStarMat = this.registry.track(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(theme.highlight).multiplyScalar(1.7),
        transparent: true,
        opacity: 0,
      })
    );
    this.pilotStarMesh = new THREE.Mesh(pilotGeo, this.pilotStarMat);
    this.group.add(this.pilotStarMesh);
  }

  private createStarHaloTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  applyTheme(theme: ThemePalette): void {
    this.diamondMaterial.color.set(theme.diamondColor);
    this.diamondMaterial.emissive.set(theme.accent);
    this.ribbonMaterial.color.set(theme.ribbonColor);
    this.northStarMat.color.set(theme.northStarColor).multiplyScalar(1.15);
    this.northStarHaloMat.color.set(theme.northStarColor);
    this.pilotStarMat.color.set(theme.highlight).multiplyScalar(1.7);
  }

  update(
    time: number,
    grow: number,
    morph: number,
    scatter: number,
    audio: number,
    reducedMotion: boolean
  ): void {
    const motion = reducedMotion ? 0 : 1;

    // Diamonds
    for (let i = 0; i < this.diamondCount; i++) {
      const item = this.diamondBaseTransforms[i];
      const reveal = THREE.MathUtils.smoothstep(grow, item.birth - 0.04, item.birth + 0.04);
      this.dummy.position.lerpVectors(item.treePos, item.nebulaPos, morph);
      this.dummy.position.lerp(item.scatterPos, scatter);
      this.dummy.rotation.set(
        time * 0.4 * motion + item.phase,
        time * 0.7 * motion + item.phase,
        0
      );
      const pulse = 1 + Math.sin(time * 2.4 + item.phase) * 0.1 * motion + audio * 0.25;
      this.dummy.scale.setScalar(item.scale * reveal * pulse);
      this.dummy.updateMatrix();
      this.diamondMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.diamondMesh.instanceMatrix.needsUpdate = true;

    // Ribbon fades during nebula/scatter morph
    const ribbonReveal = THREE.MathUtils.smoothstep(grow, 0.25, 0.88);
    this.ribbonMaterial.opacity =
      0.42 * ribbonReveal * Math.max(0, 1 - morph * 0.85 - scatter * 0.95);
    this.ribbonLine.rotation.y = time * 0.04 * motion;

    // North Star ignites at 0.84 -> 1.0
    const starReveal = THREE.MathUtils.smoothstep(grow, 0.82, 0.98);
    const starY = THREE.MathUtils.lerp(
      TREE_BASE_Y + TREE_HEIGHT + 0.55,
      1.3,
      Math.max(morph, scatter) * 0.35
    );
    this.northStarGroup.position.y = starY;
    this.northStarGroup.scale.setScalar(
      Math.max(0.001, starReveal * (1 + audio * 0.22) * (1 - scatter * 0.55))
    );
    this.northStarGroup.rotation.y = time * 0.45 * motion;
    this.northStarHaloMat.opacity = starReveal * (0.72 + 0.2 * Math.sin(time * 2.2) * motion);

    // Guiding Pilot Star during intro (0.16 -> 0.88)
    if (grow > 0.14 && grow < 0.9) {
      const pNorm = THREE.MathUtils.clamp((grow - 0.16) / 0.7, 0, 1);
      const py = TREE_BASE_Y + pNorm * TREE_HEIGHT;
      const pr = TREE_BASE_RADIUS * (1 - pNorm * 0.94) * 1.06;
      const pa = pNorm * Math.PI * 2 * 5.0;
      this.pilotStarMesh.position.set(Math.cos(pa) * pr, py, Math.sin(pa) * pr);
      this.pilotStarMat.opacity = Math.sin(pNorm * Math.PI);
    } else {
      this.pilotStarMat.opacity = 0;
    }
  }

  dispose(): void {
    this.registry.disposeAll();
  }
}

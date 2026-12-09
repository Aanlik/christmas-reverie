import * as THREE from 'three';
import type { ThemePalette } from '../themes/themes.ts';
import type { QualityPreset } from '../engine/QualityManager.ts';
import { ResourceRegistry } from '../engine/ResourceRegistry.ts';
import {
  BACKGROUND_FRAG,
  BACKGROUND_VERT,
  GALAXY_BASE_FRAG,
  GALAXY_BASE_VERT,
  TREE_PARTICLE_FRAG,
  TREE_PARTICLE_VERT,
} from '../particles/TreeShaders.ts';
import {
  buildBackgroundStarsGeometry,
  buildGalaxyBaseGeometry,
  buildTreeNebulaGeometry,
} from '../particles/TreeGeometry.ts';
import { OrnamentsLayer } from './OrnamentsLayer.ts';

export class TreeNebulaScene {
  readonly root = new THREE.Group();

  private registry = new ResourceRegistry();
  private bgMesh: THREE.Mesh;
  private bgMaterial: THREE.ShaderMaterial;
  private bgStars: THREE.Points;
  private bgStarsMat: THREE.PointsMaterial;

  private treePoints: THREE.Points;
  private treeMaterial: THREE.ShaderMaterial;

  private galaxyPoints: THREE.Points;
  private galaxyMaterial: THREE.ShaderMaterial;

  private snowPoints: THREE.Points;
  private snowMaterial: THREE.PointsMaterial;
  private snowVelocities: Float32Array;

  private ornaments: OrnamentsLayer;

  private keyLight: THREE.PointLight;
  private ambientLight: THREE.AmbientLight;

  private growProgress = 0;
  private morphProgress = 0;
  private morphTarget = 0;
  private scatterProgress = 0;
  private scatterTarget = 0;
  private dimTarget = 1;
  private dimCurrent = 1;
  private globeBlend = 0;

  constructor(
    scene: THREE.Scene,
    preset: QualityPreset,
    theme: ThemePalette
  ) {
    // Lighting for faceted diamond crystals
    this.ambientLight = new THREE.AmbientLight('#ffffff', 0.9);
    this.keyLight = new THREE.PointLight('#ffffff', 3.2, 40);
    this.keyLight.position.set(6, 10, 10);
    this.root.add(this.ambientLight, this.keyLight);

    // 1. Deep Space + Low-contrast Aurora Backdrop
    const bgGeo = this.registry.track(new THREE.PlaneGeometry(2, 2));
    this.bgMaterial = this.registry.track(
      new THREE.ShaderMaterial({
        vertexShader: BACKGROUND_VERT,
        fragmentShader: BACKGROUND_FRAG,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uBgDeep: { value: new THREE.Color(theme.bgDeep) },
          uBgMid: { value: new THREE.Color(theme.bgMid) },
          uAuroraTop: { value: new THREE.Color(theme.auroraTop) },
          uAuroraBottom: { value: new THREE.Color(theme.auroraBottom) },
          uTime: { value: 0 },
          uReducedMotion: { value: 0 },
        },
      })
    );
    this.bgMesh = new THREE.Mesh(bgGeo, this.bgMaterial);
    this.bgMesh.renderOrder = -100;
    this.bgMesh.frustumCulled = false;
    this.root.add(this.bgMesh);

    // 2. Sparse Distant Starfield
    const bgStarGeo = this.registry.track(buildBackgroundStarsGeometry(preset.bgStars));
    this.bgStarsMat = this.registry.track(
      new THREE.PointsMaterial({
        color: new THREE.Color(theme.accent),
        size: 0.16,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      })
    );
    this.bgStars = new THREE.Points(bgStarGeo, this.bgStarsMat);
    this.root.add(this.bgStars);

    // 3. Main Tree + Nebula GPU Particle Cloud
    const treeGeo = this.registry.track(
      buildTreeNebulaGeometry(preset.treeParticles, preset.veilParticles)
    );
    this.treeMaterial = this.registry.track(
      new THREE.ShaderMaterial({
        vertexShader: TREE_PARTICLE_VERT,
        fragmentShader: TREE_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, preset.maxDpr) },
          uGrow: { value: 0 },
          uMorph: { value: 0 },
          uScatter: { value: 0 },
          uGlobe: { value: 0 },
          uAudio: { value: 0 },
          uReducedMotion: { value: 0 },
          uDim: { value: 1 },
          uColor0: { value: new THREE.Color(theme.treeColors[0]) },
          uColor1: { value: new THREE.Color(theme.treeColors[1]) },
          uColor2: { value: new THREE.Color(theme.treeColors[2]) },
          uColor3: { value: new THREE.Color(theme.treeColors[3]) },
        },
      })
    );
    this.treePoints = new THREE.Points(treeGeo, this.treeMaterial);
    this.root.add(this.treePoints);

    // 4. Galaxy Base Disc
    const galaxyGeo = this.registry.track(buildGalaxyBaseGeometry(preset.galaxyParticles));
    this.galaxyMaterial = this.registry.track(
      new THREE.ShaderMaterial({
        vertexShader: GALAXY_BASE_VERT,
        fragmentShader: GALAXY_BASE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, preset.maxDpr) },
          uGrow: { value: 0 },
          uMorph: { value: 0 },
          uScatter: { value: 0 },
          uGlobe: { value: 0 },
          uAudio: { value: 0 },
          uReducedMotion: { value: 0 },
          uCrestColor: { value: new THREE.Color(theme.seaCrest) },
          uMidColor: { value: new THREE.Color(theme.seaMid) },
          uDeepColor: { value: new THREE.Color(theme.seaDeep) },
        },
      })
    );
    this.galaxyPoints = new THREE.Points(galaxyGeo, this.galaxyMaterial);
    this.root.add(this.galaxyPoints);

    // 5. Ornaments, Helical Ribbon, North Star & Pilot Star
    this.ornaments = new OrnamentsLayer(preset.diamondCount, theme);
    this.root.add(this.ornaments.group);

    // 6. Winter Snowfall
    const snowCount = preset.snowParticles;
    const snowPos = new Float32Array(snowCount * 3);
    this.snowVelocities = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 32;
      snowPos[i * 3 + 1] = -7 + Math.random() * 22;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 32;
      this.snowVelocities[i] = 0.65 + Math.random() * 1.1;
    }
    const snowGeo = this.registry.track(new THREE.BufferGeometry());
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    this.snowMaterial = this.registry.track(
      new THREE.PointsMaterial({
        color: new THREE.Color(theme.highlight),
        size: 0.11,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.snowPoints = new THREE.Points(snowGeo, this.snowMaterial);
    this.root.add(this.snowPoints);

    scene.add(this.root);
    scene.background = new THREE.Color(theme.bgDeep);
  }

  setTheme(scene: THREE.Scene, theme: ThemePalette): void {
    scene.background = new THREE.Color(theme.bgDeep);
    this.bgMaterial.uniforms.uBgDeep.value.set(theme.bgDeep);
    this.bgMaterial.uniforms.uBgMid.value.set(theme.bgMid);
    this.bgMaterial.uniforms.uAuroraTop.value.set(theme.auroraTop);
    this.bgMaterial.uniforms.uAuroraBottom.value.set(theme.auroraBottom);
    this.bgStarsMat.color.set(theme.accent);

    this.treeMaterial.uniforms.uColor0.value.set(theme.treeColors[0]);
    this.treeMaterial.uniforms.uColor1.value.set(theme.treeColors[1]);
    this.treeMaterial.uniforms.uColor2.value.set(theme.treeColors[2]);
    this.treeMaterial.uniforms.uColor3.value.set(theme.treeColors[3]);

    this.galaxyMaterial.uniforms.uCrestColor.value.set(theme.seaCrest);
    this.galaxyMaterial.uniforms.uMidColor.value.set(theme.seaMid);
    this.galaxyMaterial.uniforms.uDeepColor.value.set(theme.seaDeep);

    this.snowMaterial.color.set(theme.highlight);
    this.ornaments.applyTheme(theme);
  }

  setSnowEnabled(enabled: boolean): void {
    this.snowPoints.visible = enabled;
  }

  setGrow(progress: number): void {
    this.growProgress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  getGrow(): number {
    return this.growProgress;
  }

  setMorphTarget(target: 0 | 1): void {
    this.morphTarget = target;
  }

  getMorphProgress(): number {
    return this.morphProgress;
  }

  setScatterTarget(target: 0 | 1): void {
    this.scatterTarget = target;
  }

  getScatterProgress(): number {
    return this.scatterProgress;
  }

  setVisible(visible: boolean): void {
    this.treePoints.visible = visible;
    this.galaxyPoints.visible = visible;
    this.ornaments.group.visible = visible;
  }

  setFireworksDim(dimmed: boolean): void {
    this.dimTarget = dimmed ? 0.22 : 1.0;
  }

  setGlobeBlend(blend: number): void {
    this.globeBlend = THREE.MathUtils.clamp(blend, 0, 1);
  }

  update(
    dt: number,
    elapsed: number,
    audioEnergy: number,
    reducedMotion: boolean,
    maxDpr: number
  ): void {
    // Interruptible continuous morph (1.4s duration)
    const morphSpeed = reducedMotion ? 2.4 : 0.75;
    if (Math.abs(this.morphTarget - this.morphProgress) > 0.0005) {
      const dir = Math.sign(this.morphTarget - this.morphProgress);
      this.morphProgress = THREE.MathUtils.clamp(
        this.morphProgress + dir * dt * morphSpeed,
        0,
        1
      );
    }
    if (Math.abs(this.scatterTarget - this.scatterProgress) > 0.0005) {
      const dir = Math.sign(this.scatterTarget - this.scatterProgress);
      this.scatterProgress = THREE.MathUtils.clamp(
        this.scatterProgress + dir * dt * morphSpeed,
        0,
        1
      );
    }

    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const reducedVal = reducedMotion ? 1 : 0;
    this.dimCurrent += (this.dimTarget - this.dimCurrent) * Math.min(1, dt * 4.5);

    this.bgMaterial.uniforms.uTime.value = elapsed;
    this.bgMaterial.uniforms.uReducedMotion.value = reducedVal;

    this.treeMaterial.uniforms.uTime.value = elapsed;
    this.treeMaterial.uniforms.uPixelRatio.value = dpr;
    this.treeMaterial.uniforms.uGrow.value = this.growProgress;
    this.treeMaterial.uniforms.uMorph.value = this.morphProgress;
    this.treeMaterial.uniforms.uScatter.value = this.scatterProgress;
    this.treeMaterial.uniforms.uAudio.value = audioEnergy;
    this.treeMaterial.uniforms.uReducedMotion.value = reducedVal;
    this.treeMaterial.uniforms.uDim.value = this.dimCurrent;

    this.galaxyMaterial.uniforms.uTime.value = elapsed;
    this.galaxyMaterial.uniforms.uPixelRatio.value = dpr;
    this.galaxyMaterial.uniforms.uGrow.value = this.growProgress;
    this.galaxyMaterial.uniforms.uMorph.value = this.morphProgress;
    this.galaxyMaterial.uniforms.uScatter.value = this.scatterProgress;
    this.galaxyMaterial.uniforms.uGlobe.value = this.globeBlend;
    this.galaxyMaterial.uniforms.uAudio.value = audioEnergy;
    this.galaxyMaterial.uniforms.uReducedMotion.value = reducedVal;

    this.ornaments.update(
      elapsed,
      this.growProgress,
      this.morphProgress,
      this.scatterProgress,
      audioEnergy,
      reducedMotion
    );

    if (this.snowPoints.visible && !reducedMotion) {
      const posAttr = this.snowPoints.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < this.snowVelocities.length; i++) {
        arr[i * 3 + 1] -= this.snowVelocities[i] * dt;
        arr[i * 3] += Math.sin(elapsed * 0.6 + i) * 0.14 * dt;
        if (arr[i * 3 + 1] < -7) {
          arr[i * 3 + 1] = 15;
        }
      }
      posAttr.needsUpdate = true;
    }

    if (!reducedMotion) {
      this.bgStars.rotation.y = elapsed * 0.008;
    }
  }

  dispose(): void {
    this.ornaments.dispose();
    this.registry.disposeAll();
    this.root.removeFromParent();
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityPreset } from './QualityManager.ts';

export type CameraViewMode = 'orbit' | 'center';

export interface RenderTelemetry {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

interface CameraTransition {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
  fovPeak?: number;
  baseFov?: number;
  endFov?: number;
  bloomBoost?: number;
}

export class RenderEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;

  private container: HTMLElement;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private running = false;
  private paused = false;
  private maxDpr = 2;
  private bloomEnabled = true;
  private baseBloomStrength: number;
  private autoRotate = true;
  private reducedMotion = false;
  private onFrame?: (dt: number, elapsed: number) => void;
  private onContextLostCb?: () => void;
  private elapsed = 0;
  private viewMode: CameraViewMode = 'orbit';
  private camTransition: CameraTransition | null = null;
  private savedFocusCam: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private zoomFovImpulse = 0;
  private lastCamDistance = 0;

  private readonly defaultFov = 42;
  private readonly defaultTarget = new THREE.Vector3(0, 1.3, 0);
  private readonly defaultCamPos = new THREE.Vector3(0, 3.2, 23.5);

  constructor(
    container: HTMLElement,
    preset: QualityPreset,
    onContextLost?: () => void
  ) {
    this.container = container;
    this.maxDpr = preset.maxDpr;
    this.bloomEnabled = preset.bloomEnabled;
    this.baseBloomStrength = preset.bloomStrength;
    this.onContextLostCb = onContextLost;

    const width = Math.max(container.clientWidth || window.innerWidth, 1);
    const height = Math.max(container.clientHeight || window.innerHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxDpr));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#101827');

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 220);
    this.updateResponsiveCamera(width, height, true);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 42;
    this.controls.minPolarAngle = Math.PI * 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.42;
    this.controls.addEventListener('start', () => {
      this.camTransition = null;
    });
    this.controls.update();
    this.lastCamDistance = this.camera.position.distanceTo(this.controls.target);

    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    // High threshold keeps sRGB photos crisp while allowing HDR starlight particles (>1.0) to bloom
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      preset.bloomStrength,
      0.55,
      0.88
    );
    this.bloomPass.enabled = preset.bloomEnabled;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.handleResize = this.handleResize.bind(this);
    this.handleVisibility = this.handleVisibility.bind(this);
    this.handleContextLost = this.handleContextLost.bind(this);

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
  }

  static isWebGL2Supported(): boolean {
    try {
      const canvas = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
    } catch {
      return false;
    }
  }

  start(onFrame: (dt: number, elapsed: number) => void): void {
    this.onFrame = onFrame;
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.paused) {
        this.lastTimestamp = now;
        return;
      }
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
      this.elapsed += dt;

      if (this.camTransition) {
        this.camTransition.elapsed += dt;
        const t = Math.min(1, this.camTransition.elapsed / this.camTransition.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        this.camera.position.lerpVectors(
          this.camTransition.startPos,
          this.camTransition.endPos,
          eased
        );
        this.controls.target.lerpVectors(
          this.camTransition.startTarget,
          this.camTransition.endTarget,
          eased
        );
        const baseFov = this.camTransition.baseFov ?? this.defaultFov;
        const endFov = this.camTransition.endFov ?? baseFov;
        if (this.camTransition.fovPeak !== undefined) {
          const arc = Math.sin(t * Math.PI);
          const fov = THREE.MathUtils.lerp(baseFov, endFov, eased) + this.camTransition.fovPeak * arc;
          this.camera.fov = THREE.MathUtils.clamp(fov, 28, 72);
          this.camera.updateProjectionMatrix();
        }
        if (this.camTransition.bloomBoost !== undefined) {
          const arc = Math.sin(t * Math.PI);
          this.bloomPass.strength = this.baseBloomStrength + this.camTransition.bloomBoost * arc;
        }
        if (t >= 1) {
          this.camera.fov = endFov;
          this.camera.updateProjectionMatrix();
          this.bloomPass.strength = this.baseBloomStrength;
          this.camTransition = null;
        }
      } else {
        const curDist = this.camera.position.distanceTo(this.controls.target);
        const distDelta = this.lastCamDistance - curDist;
        this.lastCamDistance = curDist;
        if (!this.reducedMotion && Math.abs(distDelta) > 0.015) {
          this.zoomFovImpulse = THREE.MathUtils.clamp(
            this.zoomFovImpulse + distDelta * 2.2,
            -5,
            9
          );
        }
        if (Math.abs(this.zoomFovImpulse) > 0.02 || Math.abs(this.camera.fov - this.defaultFov) > 0.05) {
          this.zoomFovImpulse *= Math.exp(-dt * 6.5);
          const targetFov = this.defaultFov + this.zoomFovImpulse;
          this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 10);
          this.camera.updateProjectionMatrix();
        }
      }

      this.lastCamDistance = this.camera.position.distanceTo(this.controls.target);
      this.controls.autoRotate = this.autoRotate && !this.reducedMotion;
      this.controls.update();
      this.onFrame?.(dt, this.elapsed);

      if (this.bloomEnabled) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  applyQualityPreset(preset: QualityPreset): void {
    this.maxDpr = preset.maxDpr;
    this.bloomEnabled = preset.bloomEnabled;
    this.baseBloomStrength = preset.bloomStrength;
    this.bloomPass.enabled = preset.bloomEnabled;
    this.bloomPass.strength = preset.bloomStrength;
    this.handleResize();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.controls.autoRotate = this.autoRotate && !reduced;
  }

  setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    this.controls.autoRotate = enabled && !this.reducedMotion;
  }

  setControlsEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  renderSnapshot(): void {
    if (this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  rotateBy(azimuthDelta: number, polarDelta = 0): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta -= azimuthDelta;
    spherical.phi = THREE.MathUtils.clamp(
      spherical.phi + polarDelta,
      this.controls.minPolarAngle,
      this.controls.maxPolarAngle
    );
    offset.setFromSpherical(spherical);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const prevLen = offset.length();
    const len = THREE.MathUtils.clamp(
      prevLen * factor,
      this.controls.minDistance,
      this.controls.maxDistance
    );
    offset.setLength(len);
    this.camera.position.copy(this.controls.target).add(offset);
    if (!this.reducedMotion) {
      const delta = prevLen - len;
      this.zoomFovImpulse = THREE.MathUtils.clamp(
        this.zoomFovImpulse + delta * 1.6,
        -5,
        9
      );
    }
    this.lastCamDistance = len;
    this.controls.update();
  }

  triggerPhotoWarp(direction: 'in' | 'out', targetWorldPos?: THREE.Vector3): void {
    if (this.reducedMotion) {
      if (direction === 'out' && this.savedFocusCam) {
        this.camera.position.copy(this.savedFocusCam.pos);
        this.controls.target.copy(this.savedFocusCam.target);
        this.camera.fov = this.savedFocusCam.fov;
        this.camera.updateProjectionMatrix();
        this.savedFocusCam = null;
      }
      return;
    }

    if (direction === 'in') {
      if (!this.savedFocusCam) {
        this.savedFocusCam = {
          pos: this.camera.position.clone(),
          target: this.controls.target.clone(),
          fov: this.defaultFov,
        };
      }
      const startPos = this.camera.position.clone();
      const startTarget = this.controls.target.clone();
      const focusPt = targetWorldPos
        ? targetWorldPos.clone()
        : startPos
            .clone()
            .add(new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(10));
      const endPos = startPos.clone().lerp(focusPt, 0.24);
      const endTarget = startTarget.clone().lerp(focusPt, 0.18);
      this.camTransition = {
        startPos,
        endPos,
        startTarget,
        endTarget,
        elapsed: 0,
        duration: 0.55,
        baseFov: this.camera.fov,
        endFov: 44,
        fovPeak: 12,
        bloomBoost: 0.32,
      };
    } else if (this.savedFocusCam) {
      const restore = this.savedFocusCam;
      this.savedFocusCam = null;
      this.camTransition = {
        startPos: this.camera.position.clone(),
        endPos: restore.pos,
        startTarget: this.controls.target.clone(),
        endTarget: restore.target,
        elapsed: 0,
        duration: 0.55,
        baseFov: this.camera.fov,
        endFov: restore.fov,
        fovPeak: -8,
        bloomBoost: 0.18,
      };
    }
  }

  triggerGlobeTransition(
    entering: boolean,
    returnMode: CameraViewMode = 'orbit',
    returnCenterDist = 2.8
  ): void {
    this.savedFocusCam = null;
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    const aspect = w / Math.max(h, 1);
    const distScale =
      aspect < 1 ? Math.min(1.65, 1.08 / Math.max(aspect, 0.45)) : 1.0;

    if (entering) {
      this.viewMode = 'orbit';
      this.controls.minDistance = 9;
      this.controls.maxDistance = 42;
      this.controls.minPolarAngle = Math.PI * 0.16;
      this.controls.maxPolarAngle = Math.PI * 0.62;
      this.controls.autoRotateSpeed = 0.42;

      const offset = this.camera.position.clone().sub(this.controls.target);
      const horiz = Math.hypot(offset.x, offset.z);
      const azimuth = horiz > 0.01 ? Math.atan2(offset.x, offset.z) : 0;
      const globeDist = 22.5 * distScale;
      const endTarget = new THREE.Vector3(0, 0.3, 0);
      const endPos = new THREE.Vector3(
        Math.sin(azimuth) * globeDist,
        2.6,
        Math.cos(azimuth) * globeDist
      );
      if (this.reducedMotion) {
        this.camTransition = null;
        this.camera.position.copy(endPos);
        this.controls.target.copy(endTarget);
        this.controls.update();
      } else {
        this.camTransition = {
          startPos: this.camera.position.clone(),
          endPos,
          startTarget: this.controls.target.clone(),
          endTarget,
          elapsed: 0,
          duration: 0.9,
          baseFov: this.camera.fov,
          endFov: this.defaultFov,
          fovPeak: 9,
          bloomBoost: 0.25,
        };
      }
    } else {
      this.setCameraViewMode(returnMode, this.reducedMotion, returnCenterDist);
      if (!this.reducedMotion && this.camTransition) {
        this.camTransition.duration = 0.85;
        this.camTransition.baseFov = this.camera.fov;
        this.camTransition.endFov = this.defaultFov;
        this.camTransition.fovPeak = returnMode === 'center' ? 11 : -6;
        this.camTransition.bloomBoost = 0.22;
      }
    }
  }

  setCameraViewMode(
    mode: CameraViewMode,
    immediate = false,
    centerDist = 2.8
  ): void {
    const modeChanged = mode !== this.viewMode;
    if (!modeChanged && !immediate && mode !== 'center') return;
    this.viewMode = mode;
    this.savedFocusCam = null;

    const offset = this.camera.position.clone().sub(this.controls.target);
    const horiz = Math.hypot(offset.x, offset.z);
    const azimuth = horiz > 0.01 ? Math.atan2(offset.x, offset.z) : 0;

    let endTarget: THREE.Vector3;
    let endPos: THREE.Vector3;

    if (mode === 'center') {
      this.controls.minDistance = 0.2;
      this.controls.maxDistance = 18.0;
      this.controls.minPolarAngle = Math.PI * 0.22;
      this.controls.maxPolarAngle = Math.PI * 0.78;
      this.controls.autoRotateSpeed = 0.28;
      endTarget = new THREE.Vector3(0, 1.15, 0);
      endPos = new THREE.Vector3(
        Math.sin(azimuth) * centerDist,
        1.15,
        Math.cos(azimuth) * centerDist
      );
    } else {
      this.controls.minDistance = 9;
      this.controls.maxDistance = 42;
      this.controls.minPolarAngle = Math.PI * 0.16;
      this.controls.maxPolarAngle = Math.PI * 0.62;
      this.controls.autoRotateSpeed = 0.42;
      const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
      const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
      const aspect = w / Math.max(h, 1);
      const distScale =
        aspect < 1 ? Math.min(1.65, 1.08 / Math.max(aspect, 0.45)) : 1.0;
      const orbitDist = this.defaultCamPos.z * distScale;
      endTarget = this.defaultTarget.clone();
      endPos = new THREE.Vector3(
        Math.sin(azimuth) * orbitDist,
        this.defaultCamPos.y,
        Math.cos(azimuth) * orbitDist
      );
    }

    if (immediate || this.reducedMotion) {
      this.camTransition = null;
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.camera.fov = this.defaultFov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    } else {
      this.camTransition = {
        startPos: this.camera.position.clone(),
        endPos,
        startTarget: this.controls.target.clone(),
        endTarget,
        elapsed: 0,
        duration: 0.85,
        baseFov: this.camera.fov,
        endFov: this.defaultFov,
        fovPeak: mode === 'center' ? 6 : -3,
      };
    }
  }

  resetCamera(): void {
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    this.updateResponsiveCamera(w, h, true);
    this.controls.target.copy(this.defaultTarget);
    this.setCameraViewMode(this.viewMode, true);
  }

  getInfo(): Omit<RenderTelemetry, 'fps'> {
    const info = this.renderer.info;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
    };
  }

  private updateResponsiveCamera(width: number, height: number, applyPos: boolean): void {
    const aspect = width / Math.max(height, 1);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (!applyPos) return;

    // Pull back on narrow portrait viewports so full tree height + apex remain framed
    const distScale = aspect < 1 ? Math.min(1.65, 1.08 / Math.max(aspect, 0.45)) : 1.0;
    this.camera.position.set(
      this.defaultCamPos.x,
      this.defaultCamPos.y,
      this.defaultCamPos.z * distScale
    );
  }

  private handleResize(): void {
    const width = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const height = Math.max(this.container.clientHeight || window.innerHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxDpr));
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
  }

  private handleVisibility(): void {
    this.paused = document.hidden;
  }

  private handleContextLost(event: Event): void {
    event.preventDefault();
    this.paused = true;
    this.onContextLostCb?.();
  }

  dispose(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.controls.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

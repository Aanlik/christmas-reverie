import * as THREE from 'three';
import type { ConstellationItem } from '../app/types.ts';
import type { ThemePalette } from '../themes/themes.ts';

export const MAX_STROKE_POINTS = 120;
export const MAX_CONSTELLATIONS = 12;

interface RenderedConstellation {
  item: ConstellationItem;
  line: THREE.Line;
  stars: THREE.Points;
}

export class MagicBrushSystem {
  readonly root = new THREE.Group();

  private activePoints: THREE.Vector3[] = [];
  private activeLine: THREE.Line;
  private activeLineGeo: THREE.BufferGeometry;
  private activeLineMat: THREE.LineBasicMaterial;
  private activeStars: THREE.Points;
  private activeStarsMat: THREE.PointsMaterial;

  private saved: RenderedConstellation[] = [];
  private raycaster = new THREE.Raycaster();
  private drawPlane = new THREE.Plane();
  private ndc = new THREE.Vector2();
  private colorHex: string;
  private drawing = false;

  constructor(scene: THREE.Scene, theme: ThemePalette) {
    this.colorHex = theme.highlight;

    this.activeLineGeo = new THREE.BufferGeometry();
    this.activeLineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(theme.highlight),
      transparent: true,
      opacity: 0.9,
    });
    this.activeLine = new THREE.Line(this.activeLineGeo, this.activeLineMat);
    this.activeLine.frustumCulled = false;

    this.activeStarsMat = new THREE.PointsMaterial({
      color: new THREE.Color(theme.accent),
      size: 0.24,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.activeStars = new THREE.Points(this.activeLineGeo, this.activeStarsMat);
    this.activeStars.frustumCulled = false;

    this.root.add(this.activeLine, this.activeStars);
    scene.add(this.root);
  }

  applyTheme(theme: ThemePalette): void {
    this.colorHex = theme.highlight;
    this.activeLineMat.color.set(theme.highlight);
    this.activeStarsMat.color.set(theme.accent);
  }

  projectClientPoint(
    clientX: number,
    clientY: number,
    domElement: HTMLElement,
    camera: THREE.Camera
  ): THREE.Vector3 | null {
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    return this.projectNormalizedPoint(normX, normY, camera);
  }

  projectNormalizedPoint(
    normX: number,
    normY: number,
    camera: THREE.Camera
  ): THREE.Vector3 | null {
    this.ndc.set(normX * 2 - 1, -(normY * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, camera);
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const planeCenter = new THREE.Vector3(0, 1.2, 0);
    this.drawPlane.setFromNormalAndCoplanarPoint(camDir.negate(), planeCenter);

    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.drawPlane, hit) ? hit : null;
  }

  startStroke(worldPoint: THREE.Vector3): void {
    this.drawing = true;
    this.activePoints = [worldPoint.clone()];
    this.syncActiveGeometry();
  }

  addPoint(worldPoint: THREE.Vector3): void {
    if (!this.drawing) return;
    if (this.activePoints.length >= MAX_STROKE_POINTS) return;
    const prev = this.activePoints[this.activePoints.length - 1];
    if (prev && prev.distanceToSquared(worldPoint) < 0.08) return;
    this.activePoints.push(worldPoint.clone());
    this.syncActiveGeometry();
  }

  isDrawing(): boolean {
    return this.drawing;
  }

  finishAndSave(): ConstellationItem | null {
    this.drawing = false;
    if (this.activePoints.length < 3) {
      this.activePoints = [];
      this.syncActiveGeometry();
      return null;
    }

    const item: ConstellationItem = {
      id: `const_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      points: this.activePoints.map((p) => [
        Number(p.x.toFixed(3)),
        Number(p.y.toFixed(3)),
        Number(p.z.toFixed(3)),
      ]),
      color: this.colorHex,
      createdAt: Date.now(),
    };

    this.activePoints = [];
    this.syncActiveGeometry();

    if (this.saved.length >= MAX_CONSTELLATIONS) {
      const oldest = this.saved.shift();
      if (oldest) this.disposeRendered(oldest);
    }
    this.mountConstellation(item);
    return item;
  }

  cancelStroke(): void {
    this.drawing = false;
    this.activePoints = [];
    this.syncActiveGeometry();
  }

  loadConstellations(items: ConstellationItem[]): void {
    for (const c of this.saved) {
      this.disposeRendered(c);
    }
    this.saved = [];
    for (const item of items.slice(-MAX_CONSTELLATIONS)) {
      this.mountConstellation(item);
    }
  }

  undoLast(): ConstellationItem | null {
    const last = this.saved.pop();
    if (!last) return null;
    this.disposeRendered(last);
    return last.item;
  }

  clearAll(): void {
    this.cancelStroke();
    for (const c of this.saved) {
      this.disposeRendered(c);
    }
    this.saved = [];
  }

  getCount(): number {
    return this.saved.length;
  }

  update(elapsed: number, reducedMotion: boolean): void {
    if (!reducedMotion) {
      this.root.rotation.y = Math.sin(elapsed * 0.14) * 0.06;
    }
  }

  private mountConstellation(item: ConstellationItem): void {
    const pts = item.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(item.color),
      transparent: true,
      opacity: 0.72,
    });
    const starsMat = new THREE.PointsMaterial({
      color: new THREE.Color(item.color),
      size: 0.22,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, lineMat);
    const stars = new THREE.Points(geo, starsMat);
    this.root.add(line, stars);
    this.saved.push({ item, line, stars });
  }

  private syncActiveGeometry(): void {
    this.activeLineGeo.setFromPoints(this.activePoints);
    this.activeLine.visible = this.activePoints.length >= 2;
    this.activeStars.visible = this.activePoints.length >= 1;
  }

  private disposeRendered(entry: RenderedConstellation): void {
    entry.line.removeFromParent();
    entry.stars.removeFromParent();
    entry.line.geometry.dispose();
    (entry.line.material as THREE.Material).dispose();
    (entry.stars.material as THREE.Material).dispose();
  }

  dispose(): void {
    this.clearAll();
    this.activeLineGeo.dispose();
    this.activeLineMat.dispose();
    this.activeStarsMat.dispose();
    this.root.removeFromParent();
  }
}

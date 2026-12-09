import * as THREE from 'three';
import type { MemoryItem } from '../app/types.ts';
import type { ThemePalette } from '../themes/themes.ts';
import { TREE_BASE_RADIUS, TREE_BASE_Y, TREE_HEIGHT } from '../particles/TreeGeometry.ts';

interface OrnamentEntry {
  item: MemoryItem;
  group: THREE.Group;
  photoMesh: THREE.Mesh;
  frameMesh: THREE.LineSegments;
  texture: THREE.Texture;
  photoMaterial: THREE.MeshBasicMaterial;
  frameMaterial: THREE.LineBasicMaterial;
  treePos: THREE.Vector3;
  nebulaPos: THREE.Vector3;
  scatterPos: THREE.Vector3;
}

export class PhotoGallery3D {
  readonly root = new THREE.Group();
  private entries: OrnamentEntry[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private themeColor: THREE.Color;
  private focusIndex: number | null = null;
  private focusProgress = 0;
  private loadGeneration = 0;

  constructor(scene: THREE.Scene, theme: ThemePalette) {
    this.themeColor = new THREE.Color(theme.accent);
    scene.add(this.root);
  }

  async setMemories(items: MemoryItem[]): Promise<void> {
    const gen = ++this.loadGeneration;
    if (items.length === 0) {
      this.clearEntries();
      return;
    }

    const decoded = await Promise.allSettled(
      items.map((item) => this.blobToTexture(item.blob))
    );

    const valid: Array<{ item: MemoryItem; texture: THREE.Texture }> = [];
    for (let i = 0; i < decoded.length; i++) {
      const res = decoded[i];
      if (res.status === 'fulfilled') {
        valid.push({ item: items[i], texture: res.value });
      }
    }

    if (gen !== this.loadGeneration) {
      for (const pair of valid) {
        pair.texture.dispose();
      }
      return;
    }

    this.clearEntries();
    const total = valid.length;
    if (total === 0) return;

    const frameGeo = this.createSnowflakeFrameGeometry();

    for (let i = 0; i < total; i++) {
      const { item, texture } = valid[i];
      const aspect =
        texture.image && texture.image.width && texture.image.height
          ? texture.image.width / texture.image.height
          : 0.8;

      const planeH = 0.92;
      const planeW = THREE.MathUtils.clamp(planeH * aspect, 0.58, 1.15);
      const photoGeo = new THREE.PlaneGeometry(planeW, planeH);

      // Keep color <= 0.95 and toneMapped = true so Bloom (>0.88) never blows out photos
      const photoMaterial = new THREE.MeshBasicMaterial({
        map: texture,
        color: new THREE.Color(0.92, 0.92, 0.92),
        side: THREE.DoubleSide,
      });

      const photoMesh = new THREE.Mesh(photoGeo, photoMaterial);
      photoMesh.userData = { memoryIndex: i };

      const frameMaterial = new THREE.LineBasicMaterial({
        color: this.themeColor,
        transparent: true,
        opacity: 0.85,
      });
      const frameMesh = new THREE.LineSegments(frameGeo.clone(), frameMaterial);
      frameMesh.scale.set(planeW * 1.18, planeH * 1.18, 1);

      const group = new THREE.Group();
      group.add(photoMesh, frameMesh);

      // Tree slot: spiral snowflake ornament
      const hNorm = 0.14 + ((i + 0.5) / total) * 0.72;
      const ty = TREE_BASE_Y + hNorm * TREE_HEIGHT;
      const tr = TREE_BASE_RADIUS * (1 - hNorm * 0.9) * 1.07;
      const ta = i * 2.39996 + 0.4;
      const treePos = new THREE.Vector3(Math.cos(ta) * tr, ty, Math.sin(ta) * tr);

      // Nebula slot: circular orbital gallery ring
      const na = (i / total) * Math.PI * 2;
      const nr = 8.4;
      const nebulaPos = new THREE.Vector3(
        Math.cos(na) * nr,
        1.1 + Math.sin(na * 2) * 0.85,
        Math.sin(na) * nr
      );

      // Scattered slot: wider drifting constellation halo
      const sr = 11.2 + (i % 3) * 2.2;
      const sa = na + (i % 2 === 0 ? 0.35 : -0.35);
      const scatterPos = new THREE.Vector3(
        Math.cos(sa) * sr,
        ((i % 5) - 2) * 1.4 + 0.8,
        Math.sin(sa) * sr
      );

      group.position.copy(treePos);
      this.root.add(group);

      this.entries.push({
        item,
        group,
        photoMesh,
        frameMesh,
        texture,
        photoMaterial,
        frameMaterial,
        treePos,
        nebulaPos,
        scatterPos,
      });
    }
    frameGeo.dispose();
  }

  private createSnowflakeFrameGeometry(): THREE.BufferGeometry {
    const pts: number[] = [];
    // Outer beveled diamond-octagonal frame
    const w = 0.54;
    const h = 0.54;
    const c = 0.12;
    const ring: Array<[number, number]> = [
      [-w + c, h],
      [w - c, h],
      [w, h - c],
      [w, -h + c],
      [w - c, -h],
      [-w + c, -h],
      [-w, -h + c],
      [-w, h - c],
    ];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      pts.push(a[0], a[1], 0.01, b[0], b[1], 0.01);
    }
    // Corner snowflake prongs
    for (const [sx, sy] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      pts.push(sx * w * 0.9, sy * h * 0.9, 0.01, sx * (w + 0.12), sy * (h + 0.12), 0.01);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return geo;
  }

  private async blobToTexture(blob: Blob): Promise<THREE.Texture> {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to load texture blob'));
        image.src = url;
      });
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      return tex;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  applyTheme(theme: ThemePalette): void {
    this.themeColor.set(theme.accent);
    for (const entry of this.entries) {
      entry.frameMaterial.color.copy(this.themeColor);
    }
  }

  setFocusedIndex(idx: number | null): void {
    if (this.focusIndex !== idx) {
      this.focusIndex = idx;
      this.focusProgress = 0;
    }
  }

  pickAtScreenPoint(
    clientX: number,
    clientY: number,
    domElement: HTMLElement,
    camera: THREE.Camera
  ): number | null {
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, camera);

    const targets = this.entries.map((e) => e.photoMesh);
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const idx = hits[0].object.userData?.memoryIndex;
    return typeof idx === 'number' ? idx : null;
  }

  update(
    dt: number,
    elapsed: number,
    grow: number,
    morph: number,
    scatter: number,
    camera: THREE.Camera,
    reducedMotion: boolean
  ): void {
    const visibleFactor = THREE.MathUtils.smoothstep(grow, 0.52, 0.92);
    this.root.visible = visibleFactor > 0.01;
    if (!this.root.visible) return;

    if (this.focusIndex !== null) {
      this.focusProgress = Math.min(1, this.focusProgress + dt * 1.45);
    }

    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const focusWorldPos = camera.position.clone().add(camForward.multiplyScalar(7.5));

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      const basePos = new THREE.Vector3()
        .lerpVectors(entry.treePos, entry.nebulaPos, morph)
        .lerp(entry.scatterPos, scatter);

      // Gentle circular orbit drift in nebula/scatter mode
      const driftWeight = Math.max(morph, scatter * 0.75);
      if (driftWeight > 0.05 && !reducedMotion) {
        const orbitAngle = elapsed * 0.1 * driftWeight;
        const c = Math.cos(orbitAngle);
        const s = Math.sin(orbitAngle);
        const rx = basePos.x * c - basePos.z * s;
        const rz = basePos.x * s + basePos.z * c;
        basePos.x = rx;
        basePos.z = rz;
      }

      if (this.focusIndex === i) {
        // 360-degree swoop toward viewer
        const t = this.focusProgress;
        const eased = 1 - Math.pow(1 - t, 3);
        entry.group.position.lerpVectors(basePos, focusWorldPos, eased);
        entry.group.lookAt(camera.position);
        if (!reducedMotion) {
          entry.group.rotateY((1 - eased) * Math.PI * 2);
        }
        const s = THREE.MathUtils.lerp(1.0, 2.2, eased);
        entry.group.scale.setScalar(s * visibleFactor);
      } else {
        entry.group.position.copy(basePos);
        entry.group.lookAt(camera.position);
        const s =
          THREE.MathUtils.lerp(0.85, 1.35, Math.max(morph, scatter)) *
          visibleFactor;
        entry.group.scale.setScalar(s);
      }
    }
  }

  getCount(): number {
    return this.entries.length;
  }

  private clearEntries(): void {
    for (const entry of this.entries) {
      entry.group.removeFromParent();
      entry.photoMesh.geometry.dispose();
      entry.frameMesh.geometry.dispose();
      entry.photoMaterial.dispose();
      entry.frameMaterial.dispose();
      entry.texture.dispose();
    }
    this.entries = [];
  }

  dispose(): void {
    this.clearEntries();
    this.root.removeFromParent();
  }
}

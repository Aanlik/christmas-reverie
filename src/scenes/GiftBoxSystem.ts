import * as THREE from 'three';
import type { ThemePalette } from '../themes/themes.ts';
import { ResourceRegistry } from '../engine/ResourceRegistry.ts';

interface GiftSlot {
  index: number;
  group: THREE.Group;
  boxMesh: THREE.Mesh;
  lidGroup: THREE.Group;
  opened: boolean;
  openAnim: number;
  basePos: THREE.Vector3;
}

type WrapStyle = 'crimson-snowflake' | 'nordic-plaid' | 'ivory-holly';

const GIFT_STYLES: Array<{
  style: WrapStyle;
  ribbon: string;
  trim: string;
  glow: string;
}> = [
  {
    style: 'crimson-snowflake',
    ribbon: '#F6D276',
    trim: '#FFE9A8',
    glow: '#FF9F68',
  },
  {
    style: 'nordic-plaid',
    ribbon: '#FFE3A3',
    trim: '#F0C065',
    glow: '#FFD57E',
  },
  {
    style: 'ivory-holly',
    ribbon: '#C72C3B',
    trim: '#E8B86B',
    glow: '#FFB5C5',
  },
];

export const MAX_GIFT_BOXES = 12;

export class GiftBoxSystem {
  readonly root = new THREE.Group();
  private slots: GiftSlot[] = [];
  private openedIndices = new Set<number>();
  private registry = new ResourceRegistry();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  // Shared geometries & materials across dynamic N gift boxes
  private bodyGeo: THREE.BoxGeometry;
  private lidGeo: THREE.BoxGeometry;
  private trimGeo: THREE.BoxGeometry;
  private bandAGeo: THREE.BoxGeometry;
  private bandBGeo: THREE.BoxGeometry;
  private lidBandAGeo: THREE.BoxGeometry;
  private lidBandBGeo: THREE.BoxGeometry;
  private bowLoopGeo: THREE.TorusGeometry;
  private knotGeo: THREE.SphereGeometry;
  private tailGeo: THREE.BoxGeometry;
  private haloGeo: THREE.PlaneGeometry;

  private styleSets: Array<{
    boxMat: THREE.MeshStandardMaterial;
    ribbonMat: THREE.MeshStandardMaterial;
    trimMat: THREE.MeshStandardMaterial;
    haloMat: THREE.MeshBasicMaterial;
  }> = [];

  constructor(scene: THREE.Scene, _theme: ThemePalette, initialCount = 3) {
    const hemiLight = new THREE.HemisphereLight('#fff6e8', '#222b3d', 1.15);
    const warmKey = new THREE.PointLight('#FFE6B8', 1.6, 18);
    warmKey.position.set(0, -1.5, 6.2);
    this.root.add(hemiLight, warmKey);

    this.bodyGeo = this.registry.track(new THREE.BoxGeometry(0.96, 0.78, 0.96));
    this.lidGeo = this.registry.track(new THREE.BoxGeometry(1.06, 0.2, 1.06));
    this.trimGeo = this.registry.track(new THREE.BoxGeometry(1.09, 0.04, 1.09));
    this.bandAGeo = this.registry.track(new THREE.BoxGeometry(1.0, 0.8, 0.16));
    this.bandBGeo = this.registry.track(new THREE.BoxGeometry(0.16, 0.8, 1.0));
    this.lidBandAGeo = this.registry.track(new THREE.BoxGeometry(1.09, 0.22, 0.17));
    this.lidBandBGeo = this.registry.track(new THREE.BoxGeometry(0.17, 0.22, 1.09));
    this.bowLoopGeo = this.registry.track(new THREE.TorusGeometry(0.145, 0.042, 10, 20));
    this.knotGeo = this.registry.track(new THREE.SphereGeometry(0.068, 12, 12));
    this.tailGeo = this.registry.track(new THREE.BoxGeometry(0.09, 0.025, 0.28));
    this.haloGeo = this.registry.track(new THREE.PlaneGeometry(1.9, 1.9));
    const haloTex = this.registry.track(this.createFloorGlowTexture());

    for (const cfg of GIFT_STYLES) {
      const wrapTex = this.registry.track(this.createWrappingTexture(cfg.style));
      this.styleSets.push({
        boxMat: this.registry.track(
          new THREE.MeshStandardMaterial({
            map: wrapTex,
            roughness: 0.42,
            metalness: 0.14,
          })
        ),
        ribbonMat: this.registry.track(
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(cfg.ribbon),
            emissive: new THREE.Color(cfg.ribbon),
            emissiveIntensity: 0.14,
            roughness: 0.22,
            metalness: 0.68,
          })
        ),
        trimMat: this.registry.track(
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(cfg.trim),
            roughness: 0.24,
            metalness: 0.78,
          })
        ),
        haloMat: this.registry.track(
          new THREE.MeshBasicMaterial({
            map: haloTex,
            color: new THREE.Color(cfg.glow),
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        ),
      });
    }

    this.setBoxCount(initialCount);
    scene.add(this.root);
  }

  setBoxCount(rawCount: number): void {
    const count = Math.max(0, Math.min(MAX_GIFT_BOXES, Math.floor(rawCount)));
    for (const slot of this.slots) {
      slot.group.removeFromParent();
    }
    this.slots = [];

    for (let index = 0; index < count; index++) {
      const set = this.styleSets[index % this.styleSets.length];

      // Distribute boxes nicely around front arc (for <=4) or full ring around tree base
      const pos = this.computeBoxPosition(index, count);

      const group = new THREE.Group();
      group.position.copy(pos);
      group.rotation.y = Math.atan2(pos.x, pos.z) * 0.45 + (index % 2 === 0 ? 0.2 : -0.2);

      const boxMesh = new THREE.Mesh(this.bodyGeo, set.boxMat);
      boxMesh.userData = { giftIndex: index };
      const bandA = new THREE.Mesh(this.bandAGeo, set.ribbonMat);
      const bandB = new THREE.Mesh(this.bandBGeo, set.ribbonMat);

      const lidGroup = new THREE.Group();
      const isOpened = this.openedIndices.has(index);
      lidGroup.position.y = isOpened ? 0.87 : 0.45;
      lidGroup.rotation.z = isOpened ? 0.35 : 0;

      const lidMesh = new THREE.Mesh(this.lidGeo, set.boxMat);
      lidMesh.userData = { giftIndex: index };
      const lidTrim = new THREE.Mesh(this.trimGeo, set.trimMat);
      lidTrim.position.y = -0.09;
      const lidBandA = new THREE.Mesh(this.lidBandAGeo, set.ribbonMat);
      const lidBandB = new THREE.Mesh(this.lidBandBGeo, set.ribbonMat);

      const knot = new THREE.Mesh(this.knotGeo, set.ribbonMat);
      knot.position.y = 0.15;

      const bowAngles = [0.35, -0.35, Math.PI / 2 + 0.35, Math.PI / 2 - 0.35];
      for (let b = 0; b < 4; b++) {
        const loop = new THREE.Mesh(this.bowLoopGeo, set.ribbonMat);
        const ang = (b * Math.PI) / 2 + Math.PI / 4;
        loop.position.set(Math.cos(ang) * 0.12, 0.17, Math.sin(ang) * 0.12);
        loop.rotation.set(0.45 * Math.sin(ang), ang, bowAngles[b]);
        lidGroup.add(loop);
      }

      const tailL = new THREE.Mesh(this.tailGeo, set.ribbonMat);
      tailL.position.set(-0.16, 0.11, 0.18);
      tailL.rotation.set(0.18, -0.45, 0);
      const tailR = new THREE.Mesh(this.tailGeo, set.ribbonMat);
      tailR.position.set(0.16, 0.11, 0.18);
      tailR.rotation.set(0.18, 0.45, 0);

      lidGroup.add(lidMesh, lidTrim, lidBandA, lidBandB, knot, tailL, tailR);

      const halo = new THREE.Mesh(this.haloGeo, set.haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.39;

      group.add(halo, boxMesh, bandA, bandB, lidGroup);
      this.root.add(group);
      this.slots.push({
        index,
        group,
        boxMesh,
        lidGroup,
        opened: isOpened,
        openAnim: isOpened ? 1 : 0,
        basePos: pos,
      });
    }
  }

  private computeBoxPosition(index: number, total: number): THREE.Vector3 {
    if (total === 1) return new THREE.Vector3(0.12, -4.82, 4.15);
    if (total <= 4) {
      const span = Math.PI * 0.85;
      const t = total === 1 ? 0.5 : index / (total - 1);
      const angle = (t - 0.5) * span;
      const r = 3.85 + (index % 2) * 0.55;
      return new THREE.Vector3(Math.sin(angle) * r, -4.82, Math.cos(angle) * r);
    }
    const angle = (index / total) * Math.PI * 2 + 0.25;
    const r = 3.55 + (index % 3) * 0.55;
    return new THREE.Vector3(Math.sin(angle) * r, -4.82, Math.cos(angle) * r);
  }

  getBoxCount(): number {
    return this.slots.length;
  }

  private createWrappingTexture(style: WrapStyle): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    if (style === 'crimson-snowflake') {
      const g = ctx.createLinearGradient(0, 0, 256, 256);
      g.addColorStop(0, '#B82330');
      g.addColorStop(0.5, '#991824');
      g.addColorStop(1, '#C52D3A');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);

      ctx.strokeStyle = 'rgba(255, 224, 150, 0.16)';
      ctx.lineWidth = 6;
      for (let i = -256; i < 512; i += 32) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 256, 256);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 232, 168, 0.75)';
      ctx.lineWidth = 2;
      for (let y = 32; y < 256; y += 64) {
        for (let x = 32; x < 256; x += 64) {
          this.drawMiniStar(ctx, x + ((y / 64) % 2) * 24, y, 11);
        }
      }
    } else if (style === 'nordic-plaid') {
      ctx.fillStyle = '#175C3B';
      ctx.fillRect(0, 0, 256, 256);

      ctx.fillStyle = 'rgba(13, 62, 39, 0.65)';
      for (let i = 0; i < 256; i += 64) {
        ctx.fillRect(i, 0, 26, 256);
        ctx.fillRect(0, i, 256, 26);
      }
      ctx.fillStyle = 'rgba(196, 44, 54, 0.42)';
      for (let i = 36; i < 256; i += 64) {
        ctx.fillRect(i, 0, 10, 256);
        ctx.fillRect(0, i, 256, 10);
      }
      ctx.fillStyle = 'rgba(255, 222, 145, 0.72)';
      for (let i = 40; i < 256; i += 64) {
        ctx.fillRect(i, 0, 2, 256);
        ctx.fillRect(0, i, 256, 2);
      }
    } else {
      const g = ctx.createLinearGradient(0, 0, 256, 256);
      g.addColorStop(0, '#F7F0E4');
      g.addColorStop(1, '#E8DCC8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);

      for (let y = 32; y < 256; y += 64) {
        for (let x = 32; x < 256; x += 64) {
          const cx = x + ((y / 64) % 2) * 20;
          ctx.strokeStyle = '#2A7A50';
          ctx.lineWidth = 2.2;
          this.drawMiniStar(ctx, cx, y, 10);
          ctx.fillStyle = '#C92B39';
          ctx.beginPath();
          ctx.arc(cx - 4, y + 4, 3.2, 0, Math.PI * 2);
          ctx.arc(cx + 4, y + 4, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private drawMiniStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number
  ): void {
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * radius, cy - Math.sin(a) * radius);
      ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      ctx.stroke();
    }
  }

  private createFloorGlowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  applyTheme(_theme: ThemePalette): void {
    // Festive Christmas gift boxes preserve their natural holiday wrapping colors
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

    const targets: THREE.Object3D[] = [];
    for (const s of this.slots) {
      targets.push(s.boxMesh, s.lidGroup);
    }
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    let obj: THREE.Object3D | null = hits[0].object;
    while (obj) {
      if (typeof obj.userData?.giftIndex === 'number') {
        return obj.userData.giftIndex;
      }
      obj = obj.parent;
    }
    return null;
  }

  openGift(index: number): boolean {
    const slot = this.slots[index];
    if (!slot || slot.opened) return false;
    slot.opened = true;
    this.openedIndices.add(index);
    return true;
  }

  isOpened(index: number): boolean {
    return Boolean(this.slots[index]?.opened);
  }

  update(
    dt: number,
    elapsed: number,
    grow: number,
    morph: number,
    reducedMotion: boolean
  ): void {
    const reveal = THREE.MathUtils.smoothstep(grow, 0.7, 0.95) * (1 - morph * 0.9);
    this.root.visible = reveal > 0.05;
    if (!this.root.visible) return;

    for (const slot of this.slots) {
      if (slot.opened && slot.openAnim < 1) {
        slot.openAnim = Math.min(1, slot.openAnim + dt * 2.2);
      }
      const bob =
        !slot.opened && !reducedMotion
          ? Math.sin(elapsed * 1.8 + slot.index * 1.7) * 0.07
          : 0;
      slot.group.position.set(
        slot.basePos.x,
        slot.basePos.y + bob,
        slot.basePos.z
      );
      slot.group.scale.setScalar(reveal);
      slot.lidGroup.position.y = 0.45 + slot.openAnim * 0.42;
      slot.lidGroup.rotation.z = slot.openAnim * 0.35;
    }
  }

  dispose(): void {
    this.registry.disposeAll();
    this.root.removeFromParent();
  }
}

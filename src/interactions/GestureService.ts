import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { CameraStatus, GestureKind, SceneState } from '../app/types.ts';
import { classifyLandmarks, classifyTwoHands } from './GestureClassifier.ts';
import {
  GestureArbitrator,
  type ArbitratedCommand,
  type ArbitratorContext,
} from './GestureArbitrator.ts';

const MEDIAPIPE_CACHE_NAME = 'reverie-mediapipe-v2';
let cachedModulePromise: Promise<typeof import('@mediapipe/tasks-vision')> | null =
  null;
let cachedVisionPromise: Promise<unknown> | null = null;
const assetMemoryCache = new Map<string, Uint8Array>();
const wasmBlobUrlCache = new Map<string, string>();
const inFlightAssets = new Map<
  string,
  {
    promise: Promise<Uint8Array>;
    listeners: Set<(loaded: number, total: number) => void>;
    loaded: number;
    total: number;
  }
>();

function loadMediaPipeModule() {
  if (!cachedModulePromise) {
    cachedModulePromise = import('@mediapipe/tasks-vision');
  }
  return cachedModulePromise;
}

async function getVisionFileset(wasmPath: string) {
  const { FilesetResolver } = await loadMediaPipeModule();
  if (!cachedVisionPromise) {
    cachedVisionPromise = FilesetResolver.forVisionTasks(wasmPath).catch((err) => {
      cachedVisionPromise = null;
      throw err;
    });
  }
  return cachedVisionPromise as ReturnType<typeof FilesetResolver.forVisionTasks>;
}

async function gunzipBytes(gzBytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([gzBytes.buffer as ArrayBuffer]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function fetchRangeSlice(url: string, start: number, end: number): Promise<Uint8Array> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
      });
      if (res.status !== 206 && res.status !== 200) {
        throw new Error(`Slice HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (res.status === 200 && bytes.byteLength > end - start + 1) {
        return bytes.slice(start, end + 1);
      }
      return bytes;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function downloadSlicedAsset(
  url: string,
  concurrency: number,
  notify: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  const canDecompress = typeof DecompressionStream === 'function';
  if (canDecompress) {
    try {
      const gzUrl = `${url}.gz`;
      const head = await fetch(gzUrl, { method: 'HEAD' });
      const acceptRanges = head.headers.get('accept-ranges') || '';
      const contentEnc = head.headers.get('content-encoding') || '';
      const len = Number.parseInt(head.headers.get('content-length') || '0', 10);
      if (
        head.ok &&
        !contentEnc &&
        acceptRanges.toLowerCase().includes('bytes') &&
        Number.isFinite(len) &&
        len > 256 * 1024
      ) {
        const slices = Math.min(8, Math.max(4, concurrency));
        const partSize = Math.ceil(len / slices);
        const ranges: Array<{ idx: number; start: number; end: number }> = [];
        for (let i = 0; i < slices; i++) {
          const start = i * partSize;
          if (start >= len) break;
          const end = Math.min(len - 1, (i + 1) * partSize - 1);
          ranges.push({ idx: i, start, end });
        }

        let loaded = 0;
        notify(0, len);
        const parts = await Promise.all(
          ranges.map(async ({ idx, start, end }) => {
            const bytes = await fetchRangeSlice(gzUrl, start, end);
            loaded += bytes.byteLength;
            notify(Math.min(loaded, len), len);
            return { idx, start, bytes };
          })
        );
        const assembled = new Uint8Array(len);
        for (const p of parts) {
          assembled.set(p.bytes, p.start);
        }
        return await gunzipBytes(assembled);
      }
    } catch {
      // Fall back to direct fetch of uncompressed asset below
    }
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Asset fetch failed (${res.status})`);
  const total = Number.parseInt(res.headers.get('content-length') || '0', 10) || 1;
  notify(0, total);
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  notify(bytes.byteLength, Math.max(total, bytes.byteLength));
  return bytes;
}

async function fetchSlicedAsset(
  url: string,
  concurrency = 6,
  onProgress?: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  const mem = assetMemoryCache.get(url);
  if (mem && mem.byteLength > 0) {
    onProgress?.(mem.byteLength, mem.byteLength);
    return mem;
  }

  const existing = inFlightAssets.get(url);
  if (existing) {
    if (onProgress) {
      existing.listeners.add(onProgress);
      if (existing.total > 0) {
        onProgress(existing.loaded, existing.total);
      }
    }
    return existing.promise;
  }

  const entry = {
    listeners: new Set<(loaded: number, total: number) => void>(),
    loaded: 0,
    total: 1,
    promise: Promise.resolve(new Uint8Array(0)),
  };
  if (onProgress) {
    entry.listeners.add(onProgress);
  }
  const notify = (loaded: number, total: number) => {
    entry.loaded = loaded;
    entry.total = total;
    for (const cb of entry.listeners) {
      cb(loaded, total);
    }
  };

  entry.promise = (async () => {
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(MEDIAPIPE_CACHE_NAME);
        const cached = await cache.match(url);
        if (cached && cached.ok) {
          const bytes = new Uint8Array(await cached.arrayBuffer());
          if (bytes.byteLength > 0) {
            assetMemoryCache.set(url, bytes);
            notify(bytes.byteLength, bytes.byteLength);
            return bytes;
          }
        }
      } catch {
        // Ignore cache read error
      }
    }

    const bytes = await downloadSlicedAsset(url, concurrency, notify);
    assetMemoryCache.set(url, bytes);

    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(MEDIAPIPE_CACHE_NAME);
        await cache.put(
          url,
          new Response(bytes.buffer as ArrayBuffer, {
            headers: { 'Content-Type': 'application/octet-stream' },
          })
        );
      } catch {
        // Ignore cache write error
      }
    }
    return bytes;
  })().finally(() => {
    inFlightAssets.delete(url);
  });

  inFlightAssets.set(url, entry);
  return entry.promise;
}

function getWasmBlobUrl(wasmUrl: string, bytes: Uint8Array): string {
  const existing = wasmBlobUrlCache.get(wasmUrl);
  if (existing) return existing;
  const blobUrl = URL.createObjectURL(
    new Blob([bytes.buffer as ArrayBuffer], { type: 'application/wasm' })
  );
  wasmBlobUrlCache.set(wasmUrl, blobUrl);
  return blobUrl;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('Operation timed out')),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface GestureDiagnostics {
  status: CameraStatus;
  pose: GestureKind;
  confidence: number;
  inferenceHz: number;
  handCount: number;
  loadProgress?: number;
}

export interface GestureFeatureFlags {
  brushMode: boolean;
  twoHandZoomEnabled: boolean;
  twoHandGlobeEnabled: boolean;
  twoHandHeartEnabled: boolean;
  swipeMeteorEnabled: boolean;
  swipeThemeEnabled: boolean;
}

export interface GestureServiceCallbacks {
  getSceneState: () => SceneState;
  isSuppressed: () => boolean;
  getFeatureFlags: () => GestureFeatureFlags;
  onBrushStrokePoint?: (normX: number, normY: number, pinching: boolean) => void;
  onCommand: (cmd: ArbitratedCommand) => void;
  onDiagnostics: (diag: GestureDiagnostics) => void;
}

export class GestureService {
  private videoEl: HTMLVideoElement;
  private callbacks: GestureServiceCallbacks;
  private arbitrator = new GestureArbitrator();

  private handLandmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private running = false;
  private wasPinching = false;
  private status: CameraStatus = 'idle';
  private lastInferMs = 0;
  private inferTimestamps: number[] = [];
  private readonly minInferIntervalMs = 50; // ~20 Hz throttled inference

  constructor(videoEl: HTMLVideoElement, callbacks: GestureServiceCallbacks) {
    this.videoEl = videoEl;
    this.callbacks = callbacks;
  }

  getStatus(): CameraStatus {
    return this.status;
  }

  prewarm(): void {
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    if (
      nav.connection?.saveData ||
      nav.connection?.effectiveType === '2g' ||
      nav.connection?.effectiveType === 'slow-2g'
    ) {
      return;
    }
    const { wasmPath, modelPath } = this.resolveAssetPaths();
    void (async () => {
      try {
        const [, vision] = await Promise.all([
          loadMediaPipeModule(),
          getVisionFileset(wasmPath),
        ]);
        const wasmAbsUrl = new URL(vision.wasmBinaryPath, window.location.href).href;
        await Promise.allSettled([
          fetchSlicedAsset(wasmAbsUrl, 6),
          fetchSlicedAsset(modelPath, 6),
        ]);
      } catch {
        // Ignore silent prewarm errors
      }
    })();
  }

  private resolveAssetPaths(): { wasmPath: string; modelPath: string } {
    const base =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env
        ?.BASE_URL || './';
    const wasmPath = new URL('mediapipe/wasm', window.location.href).href;
    const modelPath = new URL(
      `${base.endsWith('/') ? base : `${base}/`}mediapipe/models/hand_landmarker.task`,
      window.location.href
    ).href;
    return { wasmPath, modelPath };
  }

  async enable(): Promise<CameraStatus> {
    if (this.running) return this.status;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus(window.isSecureContext ? 'unavailable' : 'insecure-context');
      return this.status;
    }

    this.setStatus('requesting');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setStatus('denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.setStatus('unavailable');
      } else {
        this.setStatus('error');
      }
      return this.status;
    }

    try {
      this.videoEl.srcObject = this.stream;
      await this.videoEl.play();
    } catch {
      this.stopTracks();
      this.setStatus('error');
      return this.status;
    }

    this.setStatus('loading-model', 0);

    try {
      const { wasmPath, modelPath } = this.resolveAssetPaths();
      const [{ HandLandmarker }, vision] = await Promise.all([
        loadMediaPipeModule(),
        getVisionFileset(wasmPath),
      ]);

      const wasmAbsUrl = new URL(vision.wasmBinaryPath, window.location.href).href;
      let wasmLoaded = 0;
      let wasmTotal = 3_000_000;
      let modelLoaded = 0;
      let modelTotal = 6_000_000;
      const emitProgress = () => {
        const ratio = Math.min(
          0.98,
          (wasmLoaded + modelLoaded) / Math.max(1, wasmTotal + modelTotal)
        );
        this.setStatus('loading-model', ratio);
      };

      const [wasmBytes, modelBytes] = await Promise.all([
        fetchSlicedAsset(wasmAbsUrl, 6, (l, t) => {
          wasmLoaded = l;
          wasmTotal = Math.max(t, 1);
          emitProgress();
        }),
        fetchSlicedAsset(modelPath, 6, (l, t) => {
          modelLoaded = l;
          modelTotal = Math.max(t, 1);
          emitProgress();
        }),
      ]);

      const wasmBlobUrl = getWasmBlobUrl(wasmAbsUrl, wasmBytes);
      const localVision = { ...vision, wasmBinaryPath: wasmBlobUrl };

      const isMobile =
        typeof navigator !== 'undefined' &&
        /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

      const createLandmarker = (delegate: 'GPU' | 'CPU') =>
        HandLandmarker.createFromOptions(localVision, {
          baseOptions: {
            modelAssetBuffer: modelBytes.slice(),
            delegate,
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });

      if (isMobile) {
        // Mobile Safari/Chrome often stall on WebGL GPU TFLite delegate; CPU initializes cleanly
        this.handLandmarker = await createLandmarker('CPU');
      } else {
        try {
          this.handLandmarker = await withTimeout(createLandmarker('GPU'), 6000);
        } catch {
          this.handLandmarker = await createLandmarker('CPU');
        }
      }
    } catch {
      this.disable();
      this.setStatus('error');
      return this.status;
    }

    this.running = true;
    this.arbitrator.reset();
    this.setStatus('active');
    this.loop();
    return this.status;
  }

  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);

    if (
      document.hidden ||
      !this.handLandmarker ||
      this.videoEl.readyState < 2 ||
      this.videoEl.videoWidth === 0
    ) {
      return;
    }

    const now = performance.now();
    if (now - this.lastInferMs < this.minInferIntervalMs) {
      return;
    }
    this.lastInferMs = now;

    this.inferTimestamps.push(now);
    while (
      this.inferTimestamps.length > 0 &&
      now - this.inferTimestamps[0] > 1000
    ) {
      this.inferTimestamps.shift();
    }

    const res = this.handLandmarker.detectForVideo(this.videoEl, now);
    const hands = res.landmarks || [];
    const handCount = hands.length;
    const flags = this.callbacks.getFeatureFlags();
    const ctx: ArbitratorContext = {
      scene: this.callbacks.getSceneState(),
      suppressed: this.callbacks.isSuppressed(),
      ...flags,
    };

    if (handCount === 0) {
      this.wasPinching = false;
      this.arbitrator.process(
        { kind: 'NONE', confidence: 0, palmX: 0.5, palmY: 0.5, pinchRatio: 1 },
        ctx,
        now
      );
      this.callbacks.onDiagnostics({
        status: this.status,
        pose: 'NONE',
        confidence: 0,
        inferenceHz: this.inferTimestamps.length,
        handCount: 0,
      });
      return;
    }

    const primary = hands[0];
    const singleResult = classifyLandmarks(primary, this.wasPinching);
    this.wasPinching = singleResult.kind === 'PINCH';

    // In Magic Brush mode, lock all other gestures and only stream index/pinch drawing points
    if (flags.brushMode) {
      if (
        !ctx.suppressed &&
        typeof singleResult.indexTipX === 'number' &&
        typeof singleResult.indexTipY === 'number' &&
        (singleResult.isIndexOnly || singleResult.kind === 'PINCH')
      ) {
        this.callbacks.onBrushStrokePoint?.(
          singleResult.indexTipX,
          singleResult.indexTipY,
          singleResult.kind === 'PINCH'
        );
      }
      this.arbitrator.reset();
      this.callbacks.onDiagnostics({
        status: this.status,
        pose: singleResult.kind === 'PINCH' ? 'PINCH' : 'NONE',
        confidence: singleResult.confidence,
        inferenceHz: this.inferTimestamps.length,
        handCount,
      });
      return;
    }

    let finalResult = singleResult;
    if (handCount >= 2) {
      const twoHand = classifyTwoHands(hands[0], hands[1]);
      if (twoHand) {
        finalResult = twoHand;
      }
    } else {
      // Losing second hand immediately halts two-hand zoom tracking
      this.arbitrator.resetTwoHandZoom();
    }

    const commands = this.arbitrator.process(finalResult, ctx, now);
    for (const cmd of commands) {
      this.callbacks.onCommand(cmd);
    }

    this.callbacks.onDiagnostics({
      status: this.status,
      pose: finalResult.kind,
      confidence: finalResult.confidence,
      inferenceHz: this.inferTimestamps.length,
      handCount,
    });
  };

  disable(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopTracks();
    this.videoEl.srcObject = null;
    if (this.handLandmarker) {
      try {
        this.handLandmarker.close();
      } catch {
        // Ignore close error
      }
      this.handLandmarker = null;
    }
    this.arbitrator.reset();
    this.wasPinching = false;
    this.inferTimestamps = [];
    this.setStatus('idle');
  }

  private stopTracks(): void {
    if (!this.stream) return;
    for (const track of this.stream.getTracks()) {
      track.stop();
    }
    this.stream = null;
  }

  private setStatus(next: CameraStatus, loadProgress?: number): void {
    this.status = next;
    this.callbacks.onDiagnostics({
      status: next,
      pose: 'NONE',
      confidence: 0,
      inferenceHz: 0,
      handCount: 0,
      loadProgress,
    });
  }

  dispose(): void {
    this.disable();
  }
}

import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { CameraStatus, GestureKind, SceneState } from '../app/types.ts';
import { classifyLandmarks, classifyTwoHands } from './GestureClassifier.ts';
import {
  GestureArbitrator,
  type ArbitratedCommand,
  type ArbitratorContext,
} from './GestureArbitrator.ts';

export interface GestureDiagnostics {
  status: CameraStatus;
  pose: GestureKind;
  confidence: number;
  inferenceHz: number;
  handCount: number;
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

    this.setStatus('loading-model');

    try {
      const base =
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env
          ?.BASE_URL || './';
      const wasmPath = new URL('mediapipe/wasm', window.location.href).href;
      const modelPath = new URL(
        `${base.endsWith('/') ? base : `${base}/`}mediapipe/models/hand_landmarker.task`,
        window.location.href
      ).href;

      const { FilesetResolver, HandLandmarker } = await import(
        '@mediapipe/tasks-vision'
      );
      const vision = await FilesetResolver.forVisionTasks(wasmPath);
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
    } catch {
      try {
        const wasmPath = new URL('mediapipe/wasm', window.location.href).href;
        const modelPath = new URL(
          'mediapipe/models/hand_landmarker.task',
          window.location.href
        ).href;
        const { FilesetResolver, HandLandmarker } = await import(
        '@mediapipe/tasks-vision'
      );
      const vision = await FilesetResolver.forVisionTasks(wasmPath);
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
        });
      } catch {
        this.disable();
        this.setStatus('error');
        return this.status;
      }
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

  private setStatus(next: CameraStatus): void {
    this.status = next;
    this.callbacks.onDiagnostics({
      status: next,
      pose: 'NONE',
      confidence: 0,
      inferenceHz: 0,
      handCount: 0,
    });
  }

  dispose(): void {
    this.disable();
  }
}

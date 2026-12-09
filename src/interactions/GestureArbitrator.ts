import type { GestureKind, SceneState } from '../app/types.ts';
import type { ClassificationResult } from './GestureClassifier.ts';

export type ArbitratedCommand =
  | { type: 'AGGREGATE_OR_CLOSE' }
  | { type: 'SCATTER_OR_EXIT_PHOTO' }
  | { type: 'GRAB_PHOTO' }
  | { type: 'TRIGGER_FIREWORKS' }
  | { type: 'ROTATE_NEBULA'; deltaX: number; deltaY: number }
  | { type: 'ZOOM_SCENE'; factor: number }
  | { type: 'TOGGLE_GLOBE' }
  | { type: 'TRIGGER_HEART_BURST' }
  | { type: 'TRIGGER_METEOR_SHOWER' }
  | { type: 'THEME_NEXT' }
  | { type: 'THEME_PREV' };

export interface ArbitratorConfig {
  holdConfirmMs: number;
  cooldownMs: number;
  victoryHoldMs: number;
  twoHandHoldMs: number;
  rotateDeadzone: number;
  rotateGain: number;
  swipeWindowMs: number;
  swipeThresholdX: number;
  palmSwipeThresholdX: number;
}

export interface ArbitratorContext {
  scene: SceneState;
  suppressed: boolean;
  brushMode: boolean;
  twoHandZoomEnabled: boolean;
  twoHandGlobeEnabled: boolean;
  twoHandHeartEnabled: boolean;
  swipeMeteorEnabled: boolean;
  swipeThemeEnabled: boolean;
}

const DEFAULT_CONFIG: ArbitratorConfig = {
  holdConfirmMs: 280,
  cooldownMs: 950,
  victoryHoldMs: 420,
  twoHandHoldMs: 460,
  rotateDeadzone: 0.008,
  rotateGain: 4.8,
  swipeWindowMs: 360,
  swipeThresholdX: 0.22,
  palmSwipeThresholdX: 0.28,
};

export class GestureArbitrator {
  private config: ArbitratorConfig;
  private candidateKind: GestureKind = 'NONE';
  private candidateStartMs = 0;
  private latchedDiscreteKind: GestureKind = 'NONE';
  private lastDiscreteFireMs = -Infinity;
  private lastMeteorFireMs = -Infinity;
  private lastThemeSwipeMs = -Infinity;
  private pinchArmed = true;

  private lastPalmX: number | null = null;
  private lastPalmY: number | null = null;
  private smoothDx = 0;
  private smoothDy = 0;

  private lastTwoHandDist: number | null = null;
  private indexHistory: Array<{ x: number; y: number; t: number }> = [];
  private palmHistory: Array<{ x: number; y: number; t: number }> = [];

  constructor(config: Partial<ArbitratorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  reset(): void {
    this.candidateKind = 'NONE';
    this.candidateStartMs = 0;
    this.latchedDiscreteKind = 'NONE';
    this.pinchArmed = true;
    this.lastPalmX = null;
    this.lastPalmY = null;
    this.smoothDx = 0;
    this.smoothDy = 0;
    this.lastTwoHandDist = null;
    this.indexHistory = [];
    this.palmHistory = [];
  }

  resetTwoHandZoom(): void {
    this.lastTwoHandDist = null;
  }

  process(
    result: ClassificationResult,
    sceneOrCtx: SceneState | ArbitratorContext,
    timestampMs: number,
    suppressedLegacy = false
  ): ArbitratedCommand[] {
    const ctx: ArbitratorContext =
      typeof sceneOrCtx === 'string'
        ? {
            scene: sceneOrCtx,
            suppressed: suppressedLegacy,
            brushMode: false,
            twoHandZoomEnabled: true,
            twoHandGlobeEnabled: true,
            twoHandHeartEnabled: true,
            swipeMeteorEnabled: true,
            swipeThemeEnabled: true,
          }
        : sceneOrCtx;

    if (ctx.suppressed || ctx.brushMode || ctx.scene === 'BOOT' || ctx.scene === 'ERROR') {
      this.reset();
      return [];
    }

    const commands: ArbitratedCommand[] = [];

    if (result.kind !== 'PINCH' && result.pinchRatio > 0.56) {
      this.pinchArmed = true;
    }

    if (result.kind !== this.candidateKind) {
      this.candidateKind = result.kind;
      this.candidateStartMs = timestampMs;
      this.latchedDiscreteKind = 'NONE';
    }

    if (result.kind !== 'OPEN_PALM') {
      this.lastPalmX = null;
      this.lastPalmY = null;
      this.smoothDx = 0;
      this.smoothDy = 0;
      this.palmHistory = [];
    }

    if (result.kind !== 'TWO_HAND_ZOOM') {
      this.lastTwoHandDist = null;
    }

    // Single-index-finger left swipe -> meteor shower (suppressed in brush mode)
    if (
      !ctx.brushMode &&
      ctx.swipeMeteorEnabled &&
      result.isIndexOnly &&
      typeof result.indexTipX === 'number' &&
      typeof result.indexTipY === 'number'
    ) {
      this.indexHistory.push({
        x: result.indexTipX,
        y: result.indexTipY,
        t: timestampMs,
      });
      this.indexHistory = this.indexHistory.filter(
        (p) => timestampMs - p.t <= this.config.swipeWindowMs
      );
      if (
        this.indexHistory.length >= 3 &&
        timestampMs - this.lastMeteorFireMs >= 2500
      ) {
        const first = this.indexHistory[0];
        const last = this.indexHistory[this.indexHistory.length - 1];
        const dx = last.x - first.x;
        const dy = Math.abs(last.y - first.y);
        if (dx <= -this.config.swipeThresholdX && dy < 0.16) {
          commands.push({ type: 'TRIGGER_METEOR_SHOWER' });
          this.lastMeteorFireMs = timestampMs;
          this.indexHistory = [];
        }
      }
    } else {
      this.indexHistory = [];
    }

    // Fast horizontal palm swipe -> switch visual theme (suppressed in brush mode)
    let swipedTheme = false;
    if (
      !ctx.brushMode &&
      ctx.swipeThemeEnabled &&
      result.kind === 'OPEN_PALM'
    ) {
      this.palmHistory.push({
        x: result.palmX,
        y: result.palmY,
        t: timestampMs,
      });
      this.palmHistory = this.palmHistory.filter(
        (p) => timestampMs - p.t <= 320
      );
      if (
        this.palmHistory.length >= 3 &&
        timestampMs - this.lastThemeSwipeMs >= 1200
      ) {
        const first = this.palmHistory[0];
        const last = this.palmHistory[this.palmHistory.length - 1];
        const dx = last.x - first.x;
        const dy = Math.abs(last.y - first.y);
        if (Math.abs(dx) >= this.config.palmSwipeThresholdX && dy < 0.14) {
          commands.push({ type: dx > 0 ? 'THEME_NEXT' : 'THEME_PREV' });
          this.lastThemeSwipeMs = timestampMs;
          this.palmHistory = [];
          this.smoothDx = 0;
          this.smoothDy = 0;
          swipedTheme = true;
        }
      }
    }

    // Continuous two-hand zoom
    if (
      result.kind === 'TWO_HAND_ZOOM' &&
      ctx.twoHandZoomEnabled &&
      typeof result.twoHandDistance === 'number'
    ) {
      if (this.lastTwoHandDist !== null) {
        const delta = result.twoHandDistance - this.lastTwoHandDist;
        if (Math.abs(delta) > 0.03) {
          const factor = Math.max(0.88, Math.min(1.12, 1 - delta * 0.35));
          commands.push({ type: 'ZOOM_SCENE', factor });
        }
      }
      this.lastTwoHandDist = result.twoHandDistance;
      return commands;
    }

    const holdDuration = timestampMs - this.candidateStartMs;
    const requiredHold =
      result.kind === 'VICTORY'
        ? this.config.victoryHoldMs
        : result.kind === 'TWO_HAND_GLOBE' || result.kind === 'TWO_HAND_HEART'
          ? this.config.twoHandHoldMs
          : this.config.holdConfirmMs;

    // Continuous palm movement rotation in NEBULA or SCATTER mode
    if (
      !swipedTheme &&
      result.kind === 'OPEN_PALM' &&
      (ctx.scene === 'NEBULA' || ctx.scene === 'SCATTER') &&
      holdDuration >= 120
    ) {
      if (this.lastPalmX !== null && this.lastPalmY !== null) {
        const rawDx = result.palmX - this.lastPalmX;
        const rawDy = result.palmY - this.lastPalmY;
        const dx = Math.abs(rawDx) > this.config.rotateDeadzone ? rawDx : 0;
        const dy = Math.abs(rawDy) > this.config.rotateDeadzone ? rawDy : 0;
        this.smoothDx = this.smoothDx * 0.65 + dx * 0.35;
        this.smoothDy = this.smoothDy * 0.65 + dy * 0.35;
        if (Math.abs(this.smoothDx) > 0.001 || Math.abs(this.smoothDy) > 0.001) {
          commands.push({
            type: 'ROTATE_NEBULA',
            deltaX: this.smoothDx * this.config.rotateGain,
            deltaY: this.smoothDy * this.config.rotateGain * 0.55,
          });
        }
      }
      this.lastPalmX = result.palmX;
      this.lastPalmY = result.palmY;
    }

    // Discrete rising-edge triggers
    if (
      !swipedTheme &&
      result.kind !== 'NONE' &&
      holdDuration >= requiredHold &&
      this.latchedDiscreteKind !== result.kind &&
      timestampMs - this.lastDiscreteFireMs >= this.config.cooldownMs
    ) {
      if (result.kind === 'FIST') {
        if (
          ctx.scene === 'SCATTER' ||
          ctx.scene === 'NEBULA' ||
          ctx.scene === 'PHOTO_FOCUS' ||
          ctx.scene === 'GLOBE'
        ) {
          commands.push({ type: 'AGGREGATE_OR_CLOSE' });
          this.latchedDiscreteKind = 'FIST';
          this.lastDiscreteFireMs = timestampMs;
        } else if (ctx.scene === 'TREE') {
          this.latchedDiscreteKind = 'FIST';
        }
      } else if (result.kind === 'OPEN_PALM') {
        if (
          ctx.scene === 'TREE' ||
          ctx.scene === 'NEBULA' ||
          ctx.scene === 'PHOTO_FOCUS'
        ) {
          commands.push({ type: 'SCATTER_OR_EXIT_PHOTO' });
          this.latchedDiscreteKind = 'OPEN_PALM';
          this.lastDiscreteFireMs = timestampMs;
        } else {
          this.latchedDiscreteKind = 'OPEN_PALM';
        }
      } else if (result.kind === 'PINCH' && this.pinchArmed) {
        if (
          ctx.scene === 'NEBULA' ||
          ctx.scene === 'SCATTER' ||
          ctx.scene === 'TREE' ||
          ctx.scene === 'PHOTO_FOCUS'
        ) {
          commands.push({ type: 'GRAB_PHOTO' });
          this.pinchArmed = false;
          this.latchedDiscreteKind = 'PINCH';
          this.lastDiscreteFireMs = timestampMs;
        }
      } else if (result.kind === 'VICTORY') {
        if (
          ctx.scene === 'TREE' ||
          ctx.scene === 'NEBULA' ||
          ctx.scene === 'SCATTER'
        ) {
          commands.push({ type: 'TRIGGER_FIREWORKS' });
          this.latchedDiscreteKind = 'VICTORY';
          this.lastDiscreteFireMs = timestampMs;
        }
      } else if (result.kind === 'TWO_HAND_GLOBE' && ctx.twoHandGlobeEnabled) {
        if (
          ctx.scene === 'TREE' ||
          ctx.scene === 'NEBULA' ||
          ctx.scene === 'SCATTER' ||
          ctx.scene === 'GLOBE'
        ) {
          commands.push({ type: 'TOGGLE_GLOBE' });
          this.latchedDiscreteKind = 'TWO_HAND_GLOBE';
          this.lastDiscreteFireMs = timestampMs;
        }
      } else if (result.kind === 'TWO_HAND_HEART' && ctx.twoHandHeartEnabled) {
        commands.push({ type: 'TRIGGER_HEART_BURST' });
        this.latchedDiscreteKind = 'TWO_HAND_HEART';
        this.lastDiscreteFireMs = timestampMs;
      }
    }

    return commands;
  }
}

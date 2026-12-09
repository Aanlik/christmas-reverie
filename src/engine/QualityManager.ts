import type { QualityTier, ResolvedQualityTier } from '../app/types.ts';

export interface QualityPreset {
  tier: ResolvedQualityTier;
  treeParticles: number;
  veilParticles: number;
  galaxyParticles: number;
  snowParticles: number;
  bgStars: number;
  diamondCount: number;
  maxDpr: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  fireworkMaxParticles: number;
}

export const QUALITY_PRESETS: Record<ResolvedQualityTier, QualityPreset> = {
  high: {
    tier: 'high',
    treeParticles: 52000,
    veilParticles: 18000,
    galaxyParticles: 24000,
    snowParticles: 1600,
    bgStars: 2200,
    diamondCount: 72,
    maxDpr: 2,
    bloomEnabled: true,
    bloomStrength: 0.42,
    fireworkMaxParticles: 26000,
  },
  medium: {
    tier: 'medium',
    treeParticles: 28000,
    veilParticles: 9000,
    galaxyParticles: 13000,
    snowParticles: 950,
    bgStars: 1200,
    diamondCount: 44,
    maxDpr: 1.5,
    bloomEnabled: true,
    bloomStrength: 0.34,
    fireworkMaxParticles: 15000,
  },
  low: {
    tier: 'low',
    treeParticles: 11000,
    veilParticles: 3500,
    galaxyParticles: 5500,
    snowParticles: 450,
    bgStars: 600,
    diamondCount: 22,
    maxDpr: 1,
    bloomEnabled: false,
    bloomStrength: 0,
    fireworkMaxParticles: 8500,
  },
};

export class QualityManager {
  private configured: QualityTier = 'auto';
  private resolved: ResolvedQualityTier = 'high';
  private frameTimes: number[] = [];
  private lastSwitchAt = 0;
  private onChange?: (preset: QualityPreset) => void;

  constructor(initialTier: QualityTier = 'auto', onChange?: (preset: QualityPreset) => void) {
    this.configured = initialTier;
    this.resolved = initialTier === 'auto' ? this.detectInitialTier() : initialTier;
    this.onChange = onChange;
  }

  private detectInitialTier(): ResolvedQualityTier {
    if (typeof navigator === 'undefined') return 'medium';
    const cores = navigator.hardwareConcurrency || 4;
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || /Mobi|Android/i.test(navigator.userAgent));
    if (isMobile || cores <= 2) return 'medium';
    return 'high';
  }

  setConfiguredTier(tier: QualityTier): QualityPreset {
    this.configured = tier;
    this.frameTimes = [];
    const next = tier === 'auto' ? this.detectInitialTier() : tier;
    if (next !== this.resolved) {
      this.resolved = next;
      this.onChange?.(this.getPreset());
    }
    return this.getPreset();
  }

  getConfiguredTier(): QualityTier {
    return this.configured;
  }

  getPreset(): QualityPreset {
    return QUALITY_PRESETS[this.resolved];
  }

  recordFrame(dtSeconds: number, nowMs: number): number {
    this.frameTimes.push(dtSeconds);
    if (this.frameTimes.length > 90) {
      this.frameTimes.shift();
    }
    const avgDt =
      this.frameTimes.reduce((acc, v) => acc + v, 0) / this.frameTimes.length;
    const fps = avgDt > 0 ? 1 / avgDt : 60;

    if (this.configured !== 'auto' || this.frameTimes.length < 60) {
      return fps;
    }

    const sinceSwitch = nowMs - this.lastSwitchAt;
    // Downgrade quickly if sustained < 28fps for > 3s, upgrade slowly only if > 56fps for > 10s
    if (fps < 28 && sinceSwitch > 3000) {
      if (this.resolved === 'high') {
        this.resolved = 'medium';
        this.lastSwitchAt = nowMs;
        this.onChange?.(this.getPreset());
      } else if (this.resolved === 'medium') {
        this.resolved = 'low';
        this.lastSwitchAt = nowMs;
        this.onChange?.(this.getPreset());
      }
    } else if (fps > 56 && sinceSwitch > 10000) {
      if (this.resolved === 'low') {
        this.resolved = 'medium';
        this.lastSwitchAt = nowMs;
        this.onChange?.(this.getPreset());
      } else if (this.resolved === 'medium') {
        this.resolved = 'high';
        this.lastSwitchAt = nowMs;
        this.onChange?.(this.getPreset());
      }
    }
    return fps;
  }
}

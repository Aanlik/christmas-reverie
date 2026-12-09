export type SceneState =
  | 'BOOT'
  | 'INTRO'
  | 'TREE'
  | 'NEBULA'
  | 'SCATTER'
  | 'PHOTO_FOCUS'
  | 'FIREWORKS'
  | 'GLOBE'
  | 'ERROR';

export type ThemeId =
  | 'silver-diamond'
  | 'champagne-gold'
  | 'rose-wish'
  | 'emerald-aurora'
  | 'cyber-era'
  | 'cosmic-core';

export type QualityTier = 'auto' | 'low' | 'medium' | 'high';
export type ResolvedQualityTier = 'low' | 'medium' | 'high';
export type Locale = 'zh-CN' | 'en';
export type FireworksMode = 'classic' | 'text' | 'photo';
export type HolidayMode = 'christmas' | 'newyear';

export interface MemoryItem {
  id: string;
  blob: Blob;
  title: string;
  note: string;
  date?: string;
  createdAt: number;
  updatedAt: number;
  isPlaceholder?: boolean;
  fullImageUrl?: string;
  fullLoaded?: boolean;
}

export interface ConstellationItem {
  id: string;
  points: Array<[number, number, number]>;
  color: string;
  createdAt: number;
}

export interface WishItem {
  id: string;
  text: string;
  createdAt: number;
}

export interface AppSettings {
  schemaVersion: number;
  theme: ThemeId;
  quality: QualityTier;
  customTitle: string;
  greeting: string;
  volume: number;
  muted: boolean;
  snow: boolean;
  reducedMotion: boolean;
  autoHideHud: boolean;
  locale: Locale;
  holidayMode: HolidayMode;
  twoHandZoomEnabled: boolean;
  twoHandGlobeEnabled: boolean;
  twoHandHeartEnabled: boolean;
  swipeMeteorEnabled: boolean;
  swipeThemeEnabled: boolean;
  randomFireworksEnabled: boolean;
  autoOpenMemoryEnabled: boolean;
  autoOpenMemoryIntervalSec: number;
  useCustomAudio: boolean;
  giftLetters: string[];
}

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'loading-model'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'insecure-context'
  | 'error';

export type GestureKind =
  | 'NONE'
  | 'FIST'
  | 'OPEN_PALM'
  | 'PINCH'
  | 'VICTORY'
  | 'SINGLE_INDEX_LEFT'
  | 'PALM_SWIPE_LEFT'
  | 'PALM_SWIPE_RIGHT'
  | 'TWO_HAND_ZOOM'
  | 'TWO_HAND_GLOBE'
  | 'TWO_HAND_HEART';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

export interface GestureEvent {
  kind: GestureKind;
  confidence: number;
  timestamp: number;
  x?: number;
  y?: number;
  deltaX?: number;
  deltaY?: number;
  handCount: number;
}

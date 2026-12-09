import type { GestureKind, NormalizedLandmark } from '../app/types.ts';

export interface ClassificationResult {
  kind: GestureKind;
  confidence: number;
  palmX: number;
  palmY: number;
  pinchRatio: number;
  indexTipX?: number;
  indexTipY?: number;
  isIndexOnly?: boolean;
  twoHandDistance?: number;
}

const PINCH_ENGAGE_RATIO = 0.42;
const PINCH_RELEASE_RATIO = 0.56;

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Classifies 21 MediaPipe hand landmarks into discrete single-hand gestures.
 * Mirrors X coordinate (1 - x) so left/right motion matches mirrored webcam preview.
 */
export function classifyLandmarks(
  landmarks: NormalizedLandmark[],
  wasPinching: boolean
): ClassificationResult {
  if (!landmarks || landmarks.length < 21) {
    return {
      kind: 'NONE',
      confidence: 0,
      palmX: 0.5,
      palmY: 0.5,
      pinchRatio: 1,
    };
  }

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmScale = Math.max(0.05, dist2D(wrist, middleMcp));

  const isExtended = (tip: number, pip: number) =>
    dist2D(landmarks[tip], wrist) > dist2D(landmarks[pip], wrist) * 1.15;
  const isCurled = (tip: number, pip: number) =>
    dist2D(landmarks[tip], wrist) < dist2D(landmarks[pip], wrist) * 1.07;

  const idxExt = isExtended(8, 6);
  const idxCurl = isCurled(8, 6);
  const midExt = isExtended(12, 10);
  const midCurl = isCurled(12, 10);
  const ringExt = isExtended(16, 14);
  const ringCurl = isCurled(16, 14);
  const pinkyExt = isExtended(20, 18);
  const pinkyCurl = isCurled(20, 18);

  const pinchDist = dist2D(landmarks[4], landmarks[8]);
  const pinchRatio = pinchDist / palmScale;

  const palmX = 1 - (wrist.x + middleMcp.x) * 0.5;
  const palmY = (wrist.y + middleMcp.y) * 0.5;
  const indexTipX = 1 - landmarks[8].x;
  const indexTipY = landmarks[8].y;
  const isIndexOnly = idxExt && midCurl && ringCurl && pinkyCurl;

  // 1. Fist
  if (idxCurl && midCurl && ringCurl && pinkyCurl && pinchRatio > 0.32) {
    return {
      kind: 'FIST',
      confidence: 0.92,
      palmX,
      palmY,
      pinchRatio,
      indexTipX,
      indexTipY,
      isIndexOnly: false,
    };
  }

  // 2. Pinch with hysteresis
  const pinchThreshold = wasPinching ? PINCH_RELEASE_RATIO : PINCH_ENGAGE_RATIO;
  if (pinchRatio < pinchThreshold && (midExt || ringExt || pinkyExt)) {
    const conf = Math.max(0.75, Math.min(0.98, 1 - pinchRatio / 0.8));
    return {
      kind: 'PINCH',
      confidence: conf,
      palmX,
      palmY,
      pinchRatio,
      indexTipX,
      indexTipY,
      isIndexOnly: false,
    };
  }

  // 3. Victory
  if (idxExt && midExt && ringCurl && pinkyCurl) {
    return {
      kind: 'VICTORY',
      confidence: 0.88,
      palmX,
      palmY,
      pinchRatio,
      indexTipX,
      indexTipY,
      isIndexOnly: false,
    };
  }

  // 4. Open Palm
  if (idxExt && midExt && ringExt && pinkyExt) {
    return {
      kind: 'OPEN_PALM',
      confidence: 0.94,
      palmX,
      palmY,
      pinchRatio,
      indexTipX,
      indexTipY,
      isIndexOnly: false,
    };
  }

  return {
    kind: 'NONE',
    confidence: isIndexOnly ? 0.8 : 0.4,
    palmX,
    palmY,
    pinchRatio,
    indexTipX,
    indexTipY,
    isIndexOnly,
  };
}

/**
 * Classifies single-user two-hand gestures (both hands belong to the same user):
 * - TWO_HAND_HEART: index tips close + thumb tips close while wrists remain separated
 * - TWO_HAND_GLOBE: both palm centers close together (palms cupped/clamped together)
 * - TWO_HAND_ZOOM: both hands open/visible and cleanly separated
 */
export function classifyTwoHands(
  handA: NormalizedLandmark[],
  handB: NormalizedLandmark[]
): ClassificationResult | null {
  if (!handA || handA.length < 21 || !handB || handB.length < 21) {
    return null;
  }

  const palmScaleA = Math.max(0.05, dist2D(handA[0], handA[9]));
  const palmScaleB = Math.max(0.05, dist2D(handB[0], handB[9]));
  const avgPalm = (palmScaleA + palmScaleB) * 0.5;

  const centerA = {
    x: (handA[0].x + handA[9].x) * 0.5,
    y: (handA[0].y + handA[9].y) * 0.5,
    z: 0,
  };
  const centerB = {
    x: (handB[0].x + handB[9].x) * 0.5,
    y: (handB[0].y + handB[9].y) * 0.5,
    z: 0,
  };

  const palmDistNorm = dist2D(centerA, centerB) / avgPalm;
  const wristDistNorm = dist2D(handA[0], handB[0]) / avgPalm;
  const indexTipsDistNorm = dist2D(handA[8], handB[8]) / avgPalm;
  const thumbTipsDistNorm = dist2D(handA[4], handB[4]) / avgPalm;

  const avgX = 1 - (centerA.x + centerB.x) * 0.5;
  const avgY = (centerA.y + centerB.y) * 0.5;

  // Mutual exclusion: Heart requires tips touching while wrists stay apart;
  // Globe requires palm centers & wrists brought closely together.
  if (
    indexTipsDistNorm < 0.72 &&
    thumbTipsDistNorm < 0.78 &&
    wristDistNorm > 1.25
  ) {
    return {
      kind: 'TWO_HAND_HEART',
      confidence: 0.86,
      palmX: avgX,
      palmY: avgY,
      pinchRatio: 1,
      twoHandDistance: palmDistNorm,
    };
  }

  if (palmDistNorm < 0.95 && wristDistNorm < 1.1) {
    return {
      kind: 'TWO_HAND_GLOBE',
      confidence: 0.88,
      palmX: avgX,
      palmY: avgY,
      pinchRatio: 1,
      twoHandDistance: palmDistNorm,
    };
  }

  if (palmDistNorm >= 1.1) {
    return {
      kind: 'TWO_HAND_ZOOM',
      confidence: 0.9,
      palmX: avgX,
      palmY: avgY,
      pinchRatio: 1,
      twoHandDistance: palmDistNorm,
    };
  }

  return null;
}

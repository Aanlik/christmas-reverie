import { describe, it, expect } from 'vitest';
import type { NormalizedLandmark } from '../app/types.ts';
import { classifyLandmarks } from '../interactions/GestureClassifier.ts';
import { GestureArbitrator } from '../interactions/GestureArbitrator.ts';

/**
 * Generates synthetic 21-point MediaPipe hand landmarks (clearly labeled as synthetic test fixtures).
 * Wrist at (0.5, 0.7), Middle MCP at (0.5, 0.5) => palmScale = 0.2.
 */
function makeSyntheticHand(opts: {
  palmX?: number;
  palmY?: number;
  idxExt?: boolean;
  midExt?: boolean;
  ringExt?: boolean;
  pinkyExt?: boolean;
  pinch?: boolean;
}): NormalizedLandmark[] {
  const cx = opts.palmX ?? 0.5;
  const cy = opts.palmY ?? 0.6;
  const lm: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({
    x: cx,
    y: cy,
    z: 0,
  }));

  // Wrist (0) and Middle MCP (9)
  lm[0] = { x: cx, y: cy + 0.1, z: 0 };
  lm[9] = { x: cx, y: cy - 0.1, z: 0 };

  const setFinger = (mcp: number, pip: number, tip: number, xOff: number, ext: boolean) => {
    lm[mcp] = { x: cx + xOff, y: cy - 0.08, z: 0 };
    lm[pip] = { x: cx + xOff, y: cy - 0.14, z: 0 };
    lm[tip] = ext
      ? { x: cx + xOff, y: cy - 0.26, z: 0 } // tip far from wrist (> 1.15x pip)
      : { x: cx + xOff, y: cy - 0.09, z: 0 }; // tip curled closer to wrist
  };

  setFinger(5, 6, 8, -0.06, Boolean(opts.idxExt));
  setFinger(9, 10, 12, -0.01, Boolean(opts.midExt));
  setFinger(13, 14, 16, 0.04, Boolean(opts.ringExt));
  setFinger(17, 18, 20, 0.08, Boolean(opts.pinkyExt));

  if (opts.pinch) {
    lm[8] = { x: cx - 0.05, y: cy - 0.15, z: 0 };
    lm[4] = { x: cx - 0.045, y: cy - 0.145, z: 0 }; // ~0.007 dist -> ratio ~0.035
  } else {
    lm[4] = { x: cx - 0.14, y: cy - 0.04, z: 0 }; // thumb away from index tip
  }

  return lm;
}

describe('GestureClassifier & GestureArbitrator (synthetic landmarks)', () => {
  it('classifies FIST, OPEN_PALM, PINCH, and VICTORY accurately', () => {
    const fist = classifyLandmarks(makeSyntheticHand({}), false);
    expect(fist.kind).toBe('FIST');

    const palm = classifyLandmarks(
      makeSyntheticHand({ idxExt: true, midExt: true, ringExt: true, pinkyExt: true }),
      false
    );
    expect(palm.kind).toBe('OPEN_PALM');

    const pinch = classifyLandmarks(
      makeSyntheticHand({ midExt: true, ringExt: true, pinkyExt: true, pinch: true }),
      false
    );
    expect(pinch.kind).toBe('PINCH');

    const victory = classifyLandmarks(
      makeSyntheticHand({ idxExt: true, midExt: true }),
      false
    );
    expect(victory.kind).toBe('VICTORY');
  });

  it('prevents repeated triggers during 10s stationary palm and sustained fist', () => {
    const arb = new GestureArbitrator();
    const palm = classifyLandmarks(
      makeSyntheticHand({ idxExt: true, midExt: true, ringExt: true, pinkyExt: true }),
      false
    );

    // Trigger TREE -> SCATTER once after holdConfirmMs
    let cmds: string[] = [];
    for (let t = 0; t <= 10000; t += 50) {
      const scene = cmds.includes('SCATTER_OR_EXIT_PHOTO') ? 'SCATTER' : 'TREE';
      const out = arb.process(palm, scene, t, false);
      cmds.push(...out.map((c) => c.type));
    }
    expect(cmds.filter((c) => c === 'SCATTER_OR_EXIT_PHOTO')).toHaveLength(1);
    expect(cmds.filter((c) => c === 'ROTATE_NEBULA')).toHaveLength(0);

    // Sustained fist in TREE triggers 0 times; in NEBULA triggers once
    arb.reset();
    const fist = classifyLandmarks(makeSyntheticHand({}), false);
    const fistCmds: string[] = [];
    for (let t = 0; t <= 3000; t += 50) {
      const scene = fistCmds.length > 0 ? 'TREE' : 'NEBULA';
      const out = arb.process(fist, scene, t, false);
      fistCmds.push(...out.map((c) => c.type));
    }
    expect(fistCmds).toEqual(['AGGREGATE_OR_CLOSE']);
  });

  it('requires pinch release before re-triggering and suppresses input during editing', () => {
    const arb = new GestureArbitrator();
    const pinch = classifyLandmarks(
      makeSyntheticHand({ midExt: true, ringExt: true, pinkyExt: true, pinch: true }),
      false
    );
    const release = classifyLandmarks(
      makeSyntheticHand({ idxExt: true, midExt: true, ringExt: true, pinkyExt: true }),
      false
    );

    // Suppressed during editing
    expect(arb.process(pinch, 'NEBULA', 500, true)).toEqual([]);

    // Hold pinch -> fires once
    arb.process(pinch, 'NEBULA', 1000, false);
    const first = arb.process(pinch, 'NEBULA', 1350, false);
    expect(first.map((c) => c.type)).toEqual(['GRAB_PHOTO']);

    // Holding pinch longer past cooldown still does not re-fire until released
    const stillHolding = arb.process(pinch, 'PHOTO_FOCUS', 2600, false);
    expect(stillHolding).toEqual([]);

    // Release pinch, wait cooldown, pinch again -> fires second time
    arb.process(release, 'PHOTO_FOCUS', 2800, false);
    arb.process(pinch, 'PHOTO_FOCUS', 3200, false);
    const second = arb.process(pinch, 'PHOTO_FOCUS', 3550, false);
    expect(second.map((c) => c.type)).toEqual(['GRAB_PHOTO']);
  });
});

import { describe, it, expect } from 'vitest';
import { StateMachine } from '../app/StateMachine.ts';

describe('StateMachine', () => {
  it('follows valid lifecycle transitions and restores priorScene after fireworks', () => {
    const sm = new StateMachine();
    expect(sm.getSnapshot().scene).toBe('BOOT');

    expect(sm.dispatch({ type: 'INIT_COMPLETE' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('INTRO');

    expect(sm.dispatch({ type: 'SKIP_INTRO' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('TREE');

    // Continuous 21x TREE -> NEBULA -> SCATTER -> TREE toggles without losing state
    for (let i = 0; i < 21; i++) {
      expect(sm.dispatch({ type: 'TOGGLE_SCENE' })).toBe(true);
    }
    expect(sm.getSnapshot().scene).toBe('TREE');

    // NEBULA -> FIREWORKS -> NEBULA
    sm.dispatch({ type: 'TOGGLE_SCENE' });
    expect(sm.getSnapshot().scene).toBe('NEBULA');
    expect(sm.dispatch({ type: 'START_FIREWORKS', mode: 'text' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('FIREWORKS');
    expect(sm.getSnapshot().fireworksMode).toBe('text');
    expect(sm.dispatch({ type: 'FIREWORKS_FINISHED' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('NEBULA');
  });

  it('rejects invalid transitions and restores priorScene after PHOTO_FOCUS', () => {
    const sm = new StateMachine();
    expect(sm.dispatch({ type: 'TOGGLE_SCENE' })).toBe(false); // Cannot toggle in BOOT
    sm.dispatch({ type: 'INIT_COMPLETE', skipIntro: true });
    expect(sm.getSnapshot().scene).toBe('TREE');

    sm.dispatch({ type: 'SET_NEBULA' });
    sm.dispatch({ type: 'FOCUS_PHOTO', index: 3 });
    expect(sm.getSnapshot().scene).toBe('PHOTO_FOCUS');
    expect(sm.getSnapshot().focusedPhotoIndex).toBe(3);

    sm.dispatch({ type: 'CLOSE_FOCUS' });
    expect(sm.getSnapshot().scene).toBe('NEBULA');
    expect(sm.getSnapshot().focusedPhotoIndex).toBeNull();
  });
});

import type { StateMachine } from '../app/StateMachine.ts';

export interface InputHandlerCallbacks {
  onReplayIntro: () => void;
  onToggleFullscreen: () => void;
  onToggleHud: () => void;
  onToggleMute: () => void;
  onFocusOrNextPhoto: () => void;
  onCancelOrClose: () => void;
  onRotate: (azimuthDelta: number, polarDelta: number) => void;
  onZoom?: (factor: number) => void;
}

export function isTypingInInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export class InputController {
  private machine: StateMachine;
  private cb: InputHandlerCallbacks;
  private boundKeyDown: (e: KeyboardEvent) => void;

  constructor(machine: StateMachine, cb: InputHandlerCallbacks) {
    this.machine = machine;
    this.cb = cb;
    this.boundKeyDown = this.handleKeyDown.bind(this);
    window.addEventListener('keydown', this.boundKeyDown);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (isTypingInInput(e.target)) {
      if (e.key === 'Escape' && e.target instanceof HTMLElement) {
        e.target.blur();
      }
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const scene = this.machine.getSnapshot().scene;

    switch (e.code) {
      case 'Space': {
        e.preventDefault();
        if (scene === 'INTRO') {
          this.machine.dispatch({ type: 'SKIP_INTRO' });
        } else if (scene === 'TREE' || scene === 'NEBULA') {
          this.machine.dispatch({ type: 'TOGGLE_SCENE' });
        }
        break;
      }
      case 'KeyG': {
        e.preventDefault();
        this.cb.onFocusOrNextPhoto();
        break;
      }
      case 'Escape': {
        e.preventDefault();
        this.cb.onCancelOrClose();
        break;
      }
      case 'KeyF': {
        e.preventDefault();
        this.cb.onToggleFullscreen();
        break;
      }
      case 'KeyH': {
        e.preventDefault();
        this.cb.onToggleHud();
        break;
      }
      case 'KeyM': {
        e.preventDefault();
        this.cb.onToggleMute();
        break;
      }
      case 'KeyR': {
        e.preventDefault();
        this.cb.onReplayIntro();
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        this.cb.onRotate(-0.14, 0);
        break;
      }
      case 'ArrowRight': {
        e.preventDefault();
        this.cb.onRotate(0.14, 0);
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        this.cb.onRotate(0, -0.08);
        break;
      }
      case 'ArrowDown': {
        e.preventDefault();
        this.cb.onRotate(0, 0.08);
        break;
      }
      case 'Equal':
      case 'NumpadAdd': {
        e.preventDefault();
        this.cb.onZoom?.(0.88);
        break;
      }
      case 'Minus':
      case 'NumpadSubtract': {
        e.preventDefault();
        this.cb.onZoom?.(1.14);
        break;
      }
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
  }
}

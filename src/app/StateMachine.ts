import type { FireworksMode, SceneState } from './types.ts';

export type AppAction =
  | { type: 'INIT_COMPLETE'; skipIntro?: boolean }
  | { type: 'INIT_FAILED'; reason: string }
  | { type: 'SKIP_INTRO' }
  | { type: 'INTRO_FINISHED' }
  | { type: 'REPLAY_INTRO' }
  | { type: 'TOGGLE_SCENE' }
  | { type: 'SET_TREE' }
  | { type: 'SET_NEBULA' }
  | { type: 'SET_SCATTER' }
  | { type: 'RESTORE_BASE_SCENE' }
  | { type: 'FOCUS_PHOTO'; index: number }
  | { type: 'CLOSE_FOCUS' }
  | { type: 'START_FIREWORKS'; mode?: FireworksMode }
  | { type: 'CANCEL_FIREWORKS' }
  | { type: 'FIREWORKS_FINISHED' }
  | { type: 'ENTER_GLOBE' }
  | { type: 'EXIT_GLOBE' }
  | { type: 'TOGGLE_GLOBE' };

export interface StateSnapshot {
  scene: SceneState;
  priorScene: 'TREE' | 'NEBULA' | 'SCATTER';
  lastBaseScene: 'TREE' | 'NEBULA';
  focusedPhotoIndex: number | null;
  fireworksMode: FireworksMode;
  errorMessage: string | null;
}

type Listener = (next: StateSnapshot, prev: StateSnapshot, action: AppAction) => void;

export class StateMachine {
  private state: StateSnapshot = {
    scene: 'BOOT',
    priorScene: 'TREE',
    lastBaseScene: 'TREE',
    focusedPhotoIndex: null,
    fireworksMode: 'classic',
    errorMessage: null,
  };

  private listeners = new Set<Listener>();

  getSnapshot(): StateSnapshot {
    return { ...this.state };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispatch(action: AppAction): boolean {
    const prev = this.state;
    const next = this.reduce(prev, action);
    if (!next) return false;
    this.state = next;
    for (const listener of this.listeners) {
      listener(this.getSnapshot(), prev, action);
    }
    return true;
  }

  private reduce(prev: StateSnapshot, action: AppAction): StateSnapshot | null {
    switch (action.type) {
      case 'INIT_COMPLETE': {
        if (prev.scene !== 'BOOT') return null;
        return {
          ...prev,
          scene: action.skipIntro ? 'TREE' : 'INTRO',
          priorScene: 'TREE',
          lastBaseScene: 'TREE',
          errorMessage: null,
        };
      }
      case 'INIT_FAILED': {
        return {
          ...prev,
          scene: 'ERROR',
          errorMessage: action.reason,
        };
      }
      case 'SKIP_INTRO':
      case 'INTRO_FINISHED': {
        if (prev.scene !== 'INTRO') return null;
        return {
          ...prev,
          scene: 'TREE',
          priorScene: 'TREE',
          lastBaseScene: 'TREE',
        };
      }
      case 'REPLAY_INTRO': {
        if (prev.scene === 'BOOT' || prev.scene === 'ERROR') return null;
        return {
          ...prev,
          scene: 'INTRO',
          priorScene: 'TREE',
          lastBaseScene: 'TREE',
          focusedPhotoIndex: null,
        };
      }
      case 'TOGGLE_SCENE': {
        if (prev.scene === 'TREE') {
          return {
            ...prev,
            scene: 'NEBULA',
            priorScene: 'NEBULA',
            lastBaseScene: 'NEBULA',
          };
        }
        if (prev.scene === 'NEBULA') {
          return {
            ...prev,
            scene: 'SCATTER',
            priorScene: 'SCATTER',
          };
        }
        if (prev.scene === 'SCATTER') {
          return {
            ...prev,
            scene: 'TREE',
            priorScene: 'TREE',
            lastBaseScene: 'TREE',
          };
        }
        return null;
      }
      case 'SET_TREE': {
        if (
          prev.scene === 'NEBULA' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS' ||
          prev.scene === 'GLOBE'
        ) {
          return {
            ...prev,
            scene: 'TREE',
            priorScene: 'TREE',
            lastBaseScene: 'TREE',
            focusedPhotoIndex: null,
          };
        }
        return null;
      }
      case 'SET_NEBULA': {
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS' ||
          prev.scene === 'GLOBE'
        ) {
          return {
            ...prev,
            scene: 'NEBULA',
            priorScene: 'NEBULA',
            lastBaseScene: 'NEBULA',
            focusedPhotoIndex: null,
          };
        }
        return null;
      }
      case 'SET_SCATTER': {
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'NEBULA' ||
          prev.scene === 'PHOTO_FOCUS' ||
          prev.scene === 'GLOBE'
        ) {
          const base =
            prev.scene === 'TREE' || prev.scene === 'NEBULA'
              ? prev.scene
              : prev.lastBaseScene;
          return {
            ...prev,
            scene: 'SCATTER',
            priorScene: 'SCATTER',
            lastBaseScene: base,
            focusedPhotoIndex: null,
          };
        }
        return null;
      }
      case 'RESTORE_BASE_SCENE': {
        if (prev.scene !== 'SCATTER') return null;
        return {
          ...prev,
          scene: prev.lastBaseScene,
          priorScene: prev.lastBaseScene,
          focusedPhotoIndex: null,
        };
      }
      case 'FOCUS_PHOTO': {
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'NEBULA' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS'
        ) {
          const baseScene =
            prev.scene === 'PHOTO_FOCUS' ? prev.priorScene : prev.scene;
          return {
            ...prev,
            scene: 'PHOTO_FOCUS',
            priorScene: baseScene,
            focusedPhotoIndex: action.index,
          };
        }
        return null;
      }
      case 'CLOSE_FOCUS': {
        if (prev.scene !== 'PHOTO_FOCUS') return null;
        return {
          ...prev,
          scene: prev.priorScene,
          focusedPhotoIndex: null,
        };
      }
      case 'START_FIREWORKS': {
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'NEBULA' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS' ||
          prev.scene === 'GLOBE'
        ) {
          const prior =
            prev.scene === 'PHOTO_FOCUS' || prev.scene === 'GLOBE'
              ? prev.priorScene
              : prev.scene;
          return {
            ...prev,
            scene: 'FIREWORKS',
            priorScene: prior,
            focusedPhotoIndex: null,
            fireworksMode: action.mode ?? 'classic',
          };
        }
        return null;
      }
      case 'CANCEL_FIREWORKS':
      case 'FIREWORKS_FINISHED': {
        if (prev.scene !== 'FIREWORKS') return null;
        return {
          ...prev,
          scene: prev.priorScene,
        };
      }
      case 'ENTER_GLOBE': {
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'NEBULA' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS'
        ) {
          const prior =
            prev.scene === 'PHOTO_FOCUS' ? prev.priorScene : prev.scene;
          return {
            ...prev,
            scene: 'GLOBE',
            priorScene: prior,
            focusedPhotoIndex: null,
          };
        }
        return null;
      }
      case 'EXIT_GLOBE': {
        if (prev.scene !== 'GLOBE') return null;
        return {
          ...prev,
          scene: prev.priorScene,
        };
      }
      case 'TOGGLE_GLOBE': {
        if (prev.scene === 'GLOBE') {
          return {
            ...prev,
            scene: prev.priorScene,
          };
        }
        if (
          prev.scene === 'TREE' ||
          prev.scene === 'NEBULA' ||
          prev.scene === 'SCATTER' ||
          prev.scene === 'PHOTO_FOCUS'
        ) {
          const prior =
            prev.scene === 'PHOTO_FOCUS' ? prev.priorScene : prev.scene;
          return {
            ...prev,
            scene: 'GLOBE',
            priorScene: prior,
            focusedPhotoIndex: null,
          };
        }
        return null;
      }
      default:
        return null;
    }
  }
}

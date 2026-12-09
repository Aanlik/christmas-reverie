import type { MemoryItem } from '../app/types.ts';
import type { Locale } from '../app/types.ts';
import { t } from '../ui/i18n.ts';

export interface MemoryCardCallbacks {
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onSaveNote: (id: string, title: string, date: string, note: string) => void;
  onDelete: (id: string) => void;
  onUserInteract?: () => void;
  onAutoFlipComplete?: () => void;
}

export interface MemoryCardShowOptions {
  autoFlip?: boolean;
  reducedMotion?: boolean;
}

export class MemoryCardModal {
  readonly backdrop: HTMLDivElement;
  private warpEl: HTMLDivElement;
  private inner: HTMLDivElement;
  private imgEl: HTMLImageElement;
  private frontTitleEl: HTMLSpanElement;
  private frontBadgeEl: HTMLSpanElement;

  private titleInput: HTMLInputElement;
  private dateInput: HTMLInputElement;
  private noteInput: HTMLTextAreaElement;

  private flipBtn: HTMLButtonElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private deleteBtn: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;

  private currentItem: MemoryItem | null = null;
  private currentUrl: string | null = null;
  private flipped = false;
  private swipeStart: { x: number; y: number; time: number } | null = null;
  private suppressTapFlip = false;
  private openedAt = 0;
  private locale: Locale = 'zh-CN';
  private cb: MemoryCardCallbacks;
  private autoFlipToBackTimer: number | null = null;
  private autoFlipToFrontTimer: number | null = null;
  private autoFlipDoneTimer: number | null = null;
  private closeAnimTimer: number | null = null;

  constructor(parent: HTMLElement, cb: MemoryCardCallbacks) {
    this.cb = cb;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'memory-modal-backdrop';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');

    this.warpEl = document.createElement('div');
    this.warpEl.className = 'memory-warp-burst';

    const shell = document.createElement('div');
    shell.className = 'memory-card-shell';

    this.inner = document.createElement('div');
    this.inner.className = 'memory-card-inner';

    // Front Face
    const front = document.createElement('div');
    front.className = 'memory-face memory-face-front';

    const photoWrap = document.createElement('div');
    photoWrap.className = 'memory-photo-wrap';
    this.imgEl = document.createElement('img');
    this.imgEl.alt = 'Memory photo';
    photoWrap.appendChild(this.imgEl);

    const caption = document.createElement('div');
    caption.className = 'memory-caption';
    this.frontTitleEl = document.createElement('span');
    this.frontBadgeEl = document.createElement('span');
    this.frontBadgeEl.className = 'hint-text';
    caption.append(this.frontTitleEl, this.frontBadgeEl);
    front.append(photoWrap, caption);

    // Back Face (Editable Note)
    const back = document.createElement('div');
    back.className = 'memory-face memory-face-back';

    this.titleInput = document.createElement('input');
    this.titleInput.type = 'text';
    this.titleInput.maxLength = 80;
    this.titleInput.className = 'field-input';

    this.dateInput = document.createElement('input');
    this.dateInput.type = 'text';
    this.dateInput.maxLength = 32;
    this.dateInput.className = 'field-input';

    this.noteInput = document.createElement('textarea');
    this.noteInput.maxLength = 1000;
    this.noteInput.className = 'field-textarea';
    this.noteInput.style.flex = '1';

    back.append(this.titleInput, this.dateInput, this.noteInput);
    this.inner.append(front, back);

    // Controls
    const controls = document.createElement('div');
    controls.className = 'memory-controls';

    this.prevBtn = document.createElement('button');
    this.prevBtn.className = 'pill-btn';
    this.flipBtn = document.createElement('button');
    this.flipBtn.className = 'pill-btn';
    this.nextBtn = document.createElement('button');
    this.nextBtn.className = 'pill-btn';
    this.deleteBtn = document.createElement('button');
    this.deleteBtn.className = 'danger-btn';
    this.closeBtn = document.createElement('button');
    this.closeBtn.className = 'pill-btn';

    controls.append(
      this.prevBtn,
      this.flipBtn,
      this.nextBtn,
      this.deleteBtn,
      this.closeBtn
    );

    shell.append(this.inner, controls);
    this.backdrop.append(this.warpEl, shell);
    parent.appendChild(this.backdrop);

    this.flipBtn.addEventListener('click', () => {
      this.cancelAutoFlipByUser();
      this.toggleFlip();
    });
    this.prevBtn.addEventListener('click', () => {
      this.cancelAutoFlipByUser();
      this.cb.onPrev();
    });
    this.nextBtn.addEventListener('click', () => {
      this.cancelAutoFlipByUser();
      this.cb.onNext();
    });
    this.closeBtn.addEventListener('click', () => {
      this.cancelAutoFlipByUser();
      this.cb.onClose();
    });
    this.deleteBtn.addEventListener('click', () => {
      this.cancelAutoFlipByUser();
      if (this.currentItem && !this.currentItem.isPlaceholder) {
        this.cb.onDelete(this.currentItem.id);
      }
    });

    const saveHandler = () => {
      this.cancelAutoFlipByUser();
      if (!this.currentItem || this.currentItem.isPlaceholder) return;
      this.frontTitleEl.textContent = this.titleInput.value;
      this.cb.onSaveNote(
        this.currentItem.id,
        this.titleInput.value.slice(0, 80),
        this.dateInput.value.slice(0, 32),
        this.noteInput.value.slice(0, 1000)
      );
    };
    const focusHandler = () => this.cancelAutoFlipByUser();
    this.titleInput.addEventListener('focus', focusHandler);
    this.dateInput.addEventListener('focus', focusHandler);
    this.noteInput.addEventListener('focus', focusHandler);
    this.titleInput.addEventListener('input', saveHandler);
    this.dateInput.addEventListener('input', saveHandler);
    this.noteInput.addEventListener('input', saveHandler);

    this.backdrop.addEventListener('click', (e) => {
      if (performance.now() - this.openedAt < 450) return;
      if (e.target === this.backdrop) {
        this.cb.onClose();
      }
    });

    // Mobile touch gestures: horizontal swipe to switch memory photos, tap photo to flip
    this.inner.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          const t0 = e.touches[0];
          this.swipeStart = {
            x: t0.clientX,
            y: t0.clientY,
            time: Date.now(),
          };
          this.suppressTapFlip = false;
        } else {
          this.swipeStart = null;
        }
      },
      { passive: true }
    );

    this.inner.addEventListener(
      'touchend',
      (e) => {
        if (!this.swipeStart || e.changedTouches.length === 0) return;
        const tEnd = e.changedTouches[0];
        const dx = tEnd.clientX - this.swipeStart.x;
        const dy = tEnd.clientY - this.swipeStart.y;
        const elapsed = Date.now() - this.swipeStart.time;
        this.swipeStart = null;
        if (
          !this.flipped &&
          elapsed < 550 &&
          Math.abs(dx) > 55 &&
          Math.abs(dx) > Math.abs(dy) * 1.35
        ) {
          this.suppressTapFlip = true;
          this.cancelAutoFlipByUser();
          if (dx < 0) {
            this.cb.onNext();
          } else {
            this.cb.onPrev();
          }
        }
      },
      { passive: true }
    );

    photoWrap.addEventListener('click', () => {
      if (performance.now() - this.openedAt < 450) {
        return;
      }
      if (this.suppressTapFlip) {
        this.suppressTapFlip = false;
        return;
      }
      this.cancelAutoFlipByUser();
      if (!this.flipped) {
        this.toggleFlip();
      }
    });

    this.applyLocale('zh-CN');
  }

  applyLocale(locale: Locale): void {
    this.locale = locale;
    const dict = t(locale);
    this.prevBtn.textContent = dict.cardPrev;
    this.nextBtn.textContent = dict.cardNext;
    this.deleteBtn.textContent = dict.cardDelete;
    this.closeBtn.textContent = dict.cardClose;
    this.titleInput.placeholder = dict.cardTitlePlaceholder;
    this.dateInput.placeholder = dict.cardDatePlaceholder;
    this.noteInput.placeholder = dict.cardNotePlaceholder;
    this.flipBtn.textContent = this.flipped ? dict.cardFlipFront : dict.cardFlip;
    if (this.currentItem?.isPlaceholder) {
      this.frontBadgeEl.textContent = dict.cardPlaceholderBadge;
    }
  }

  show(item: MemoryItem, opts?: MemoryCardShowOptions): void {
    this.openedAt = performance.now();
    this.clearCloseAnimTimer();
    this.clearAutoFlipTimers();

    this.currentItem = item;
    this.setFlipped(false);
    this.revokeCurrentUrl();
    this.currentUrl = URL.createObjectURL(item.blob);
    this.imgEl.src = this.currentUrl;
    this.frontTitleEl.textContent = item.title;
    this.titleInput.value = item.title;
    this.dateInput.value = item.date ?? '';
    this.noteInput.value = item.note;

    const isPlaceholder = Boolean(item.isPlaceholder);
    this.titleInput.disabled = isPlaceholder;
    this.dateInput.disabled = isPlaceholder;
    this.noteInput.disabled = isPlaceholder;
    this.deleteBtn.style.display = isPlaceholder ? 'none' : 'inline-flex';
    this.frontBadgeEl.textContent = isPlaceholder
      ? t(this.locale).cardPlaceholderBadge
      : item.date ?? '';

    this.backdrop.classList.remove('closing');
    if (opts?.reducedMotion) {
      this.backdrop.classList.remove('opening');
      this.backdrop.classList.add('open');
    } else {
      this.backdrop.classList.add('open', 'opening');
      const finishOpen = () => {
        this.backdrop.classList.remove('opening');
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(finishOpen));
      } else {
        finishOpen();
      }
    }

    if (opts?.autoFlip !== false) {
      this.scheduleAutoFlipSequence();
    }
  }

  hide(immediate = false): void {
    this.clearAutoFlipTimers();
    this.clearCloseAnimTimer();

    const wasOpen = this.backdrop.classList.contains('open');
    this.backdrop.classList.remove('opening');

    if (immediate || !wasOpen) {
      this.backdrop.classList.remove('open', 'closing');
      this.currentItem = null;
      this.revokeCurrentUrl();
      return;
    }

    this.backdrop.classList.remove('open');
    this.backdrop.classList.add('closing');
    this.closeAnimTimer = window.setTimeout(() => {
      this.closeAnimTimer = null;
      this.backdrop.classList.remove('closing');
      this.currentItem = null;
      this.revokeCurrentUrl();
    }, 340);
  }

  isOpen(): boolean {
    return this.backdrop.classList.contains('open');
  }

  upgradeImageBlob(itemId: string, blob: Blob): void {
    if (!this.currentItem || this.currentItem.id !== itemId || !this.isOpen()) {
      return;
    }
    this.revokeCurrentUrl();
    this.currentUrl = URL.createObjectURL(blob);
    this.imgEl.src = this.currentUrl;
  }

  isFlipped(): boolean {
    return this.flipped;
  }

  setFlipped(flipped: boolean): void {
    this.flipped = flipped;
    this.inner.classList.toggle('flipped', this.flipped);
    this.flipBtn.textContent = this.flipped
      ? t(this.locale).cardFlipFront
      : t(this.locale).cardFlip;
  }

  toggleFlip(): void {
    this.setFlipped(!this.flipped);
  }

  private scheduleAutoFlipSequence(): void {
    this.autoFlipToBackTimer = window.setTimeout(() => {
      this.autoFlipToBackTimer = null;
      if (!this.isOpen()) return;
      this.setFlipped(true);
      this.autoFlipToFrontTimer = window.setTimeout(() => {
        this.autoFlipToFrontTimer = null;
        if (!this.isOpen()) return;
        this.setFlipped(false);
        this.autoFlipDoneTimer = window.setTimeout(() => {
          this.autoFlipDoneTimer = null;
          if (!this.isOpen()) return;
          this.cb.onAutoFlipComplete?.();
        }, 2200);
      }, 4000);
    }, 3000);
  }

  private cancelAutoFlipByUser(): void {
    this.clearAutoFlipTimers();
    this.cb.onUserInteract?.();
  }

  private clearAutoFlipTimers(): void {
    if (this.autoFlipToBackTimer !== null) {
      clearTimeout(this.autoFlipToBackTimer);
      this.autoFlipToBackTimer = null;
    }
    if (this.autoFlipToFrontTimer !== null) {
      clearTimeout(this.autoFlipToFrontTimer);
      this.autoFlipToFrontTimer = null;
    }
    if (this.autoFlipDoneTimer !== null) {
      clearTimeout(this.autoFlipDoneTimer);
      this.autoFlipDoneTimer = null;
    }
  }

  private clearCloseAnimTimer(): void {
    if (this.closeAnimTimer !== null) {
      clearTimeout(this.closeAnimTimer);
      this.closeAnimTimer = null;
    }
  }

  private revokeCurrentUrl(): void {
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
  }

  dispose(): void {
    this.clearAutoFlipTimers();
    this.clearCloseAnimTimer();
    this.revokeCurrentUrl();
    this.backdrop.remove();
  }
}

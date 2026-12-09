import type {
  AppSettings,
  FireworksMode,
  HolidayMode,
  QualityTier,
  SceneState,
  ThemeId,
  WishItem,
} from '../app/types.ts';
import type { GestureDiagnostics } from '../interactions/GestureService.ts';
import { getHolidayDefaultTitle } from '../app/HolidayHelper.ts';
import { THEME_ORDER, THEMES } from '../themes/themes.ts';
import { t } from './i18n.ts';

export interface HudCallbacks {
  onToggleScene: () => void;
  onOpenPhotos: () => void;
  onRequestFireworks: (mode: FireworksMode) => void;
  onCancelFireworks: () => void;
  onToggleGlobe: () => void;
  onToggleBrush: () => void;
  onUndoConstellation: () => void;
  onClearConstellations: () => void;
  onTriggerMeteor: () => void;
  onSubmitWish: (text: string) => void;
  onDeleteWish: (id: string) => void;
  onToggleMusic: () => void;
  onToggleCamera: () => void;
  onReplayIntro: () => void;
  onSkipIntro: () => void;
  onCycleTheme: () => void;
  onSelectTheme: (id: ThemeId) => void;
  onToggleFullscreen: () => void;
  onToggleLocale: () => void;
  onToggleHud: () => void;
  onResetView: () => void;
  onBeforeOpenOverlay: () => void;
  onUploadPhotos: (files: FileList) => void;
  onUploadAudio: (file: File) => void;
  onUseBuiltInAudio: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onExportPoster: () => void;
  onClearAllData: () => void;
  onDismissOnboarding: () => void;
}

export class HudController {
  readonly root: HTMLDivElement;
  readonly videoEl: HTMLVideoElement;

  private cb: HudCallbacks;
  private titleEl: HTMLHeadingElement;
  private greetingEl: HTMLParagraphElement;

  private settingsBtn: HTMLButtonElement;
  private themeBtn: HTMLButtonElement;
  private fullscreenBtn: HTMLButtonElement;
  private langBtn: HTMLButtonElement;
  private hideHudTopBtn: HTMLButtonElement;

  private bottomBar: HTMLElement;
  private sceneToggleBtn: HTMLButtonElement;
  private photosBtn: HTMLButtonElement;
  private fireworksBtn: HTMLButtonElement;
  private globeBtn: HTMLButtonElement;
  private brushBtn: HTMLButtonElement;
  private meteorBtn: HTMLButtonElement;
  private wishBtn: HTMLButtonElement;
  private musicBtn: HTMLButtonElement;
  private cameraBtn: HTMLButtonElement;
  private replayBtn: HTMLButtonElement;
  private skipIntroBtn: HTMLButtonElement;
  private restoreHudBtn: HTMLButtonElement;

  private brushBar: HTMLDivElement;
  private brushHintEl: HTMLSpanElement;
  private brushUndoBtn: HTMLButtonElement;
  private brushClearBtn: HTMLButtonElement;
  private brushExitBtn: HTMLButtonElement;

  private holidayBanner: HTMLDivElement;
  private holidaySuggestText: HTMLSpanElement;
  private holidaySuggestBtn: HTMLButtonElement;

  private gestureWidgetEl: HTMLElement;
  private gestureDot: HTMLSpanElement;
  private gestureText: HTMLSpanElement;
  private gestureCollapseBtn: HTMLButtonElement;
  private gestureBodyEl: HTMLDivElement;
  private gestureDiagEl: HTMLDivElement;
  private gestureCollapsed = false;
  private gestureStatus: GestureDiagnostics['status'] = 'idle';
  private gestureAutoCollapseTimer: number | null = null;
  private lastDiag: GestureDiagnostics | null = null;

  private drawer: HTMLElement;
  private drawerTitle: HTMLHeadingElement;
  private themeChips = new Map<ThemeId, HTMLButtonElement>();
  private holidaySelect: HTMLSelectElement;
  private customTitleInput: HTMLInputElement;
  private greetingInput: HTMLInputElement;
  private photoUploadInput: HTMLInputElement;
  private uploadProgressWrap: HTMLDivElement;
  private uploadProgressFill: HTMLDivElement;
  private uploadProgressLabel: HTMLSpanElement;
  private giftLettersListEl: HTMLDivElement;
  private addGiftBtn: HTMLButtonElement;
  private audioUploadInput: HTMLInputElement;
  private audioStatusEl: HTMLParagraphElement;
  private audioUploadProgressWrap: HTMLDivElement;
  private audioUploadProgressFill: HTMLDivElement;
  private audioUploadProgressLabel: HTMLSpanElement;
  private volumeSlider: HTMLInputElement;
  private muteToggle: HTMLInputElement;
  private snowToggle: HTMLInputElement;
  private reducedMotionToggle: HTMLInputElement;
  private autoHideHudToggle: HTMLInputElement;
  private randomFireworksToggle: HTMLInputElement;
  private autoOpenMemoryToggle: HTMLInputElement;
  private autoOpenIntervalInput: HTMLInputElement;
  private qualitySelect: HTMLSelectElement;
  private cameraDrawerBtn: HTMLButtonElement;
  private previewToggleBtn: HTMLButtonElement;
  private twoHandZoomToggle: HTMLInputElement;
  private twoHandGlobeToggle: HTMLInputElement;
  private twoHandHeartToggle: HTMLInputElement;
  private swipeMeteorToggle: HTMLInputElement;
  private swipeThemeToggle: HTMLInputElement;
  private backupImportInput: HTMLInputElement;
  private clearDataBtn: HTMLButtonElement;

  private onboardingOverlay: HTMLDivElement;
  private fireworksOverlay: HTMLDivElement;
  private wishOverlay: HTMLDivElement;
  private wishInput: HTMLInputElement;
  private wishListEl: HTMLDivElement;
  private giftOverlay: HTMLDivElement;
  private giftLetterBodyEl: HTMLDivElement;
  private countdownBanner: HTMLDivElement;
  private countdownNum: HTMLDivElement;
  private countdownLabel: HTMLDivElement;
  private countdownCancelBtn: HTMLButtonElement;
  private toastStack: HTMLDivElement;

  private previewVisible = true;
  private currentSettings: AppSettings;
  private cloudAudioName: string | null = null;
  private usingCustomAudioTrack = false;

  constructor(
    parent: HTMLElement,
    initialSettings: AppSettings,
    cb: HudCallbacks
  ) {
    this.currentSettings = { ...initialSettings };
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.className = 'hud-root';

    // Header
    const header = document.createElement('header');
    header.className = 'hud-header hud-fadeable';
    this.titleEl = document.createElement('h1');
    this.titleEl.className = 'hud-title';
    this.greetingEl = document.createElement('p');
    this.greetingEl.className = 'hud-greeting';
    header.append(this.titleEl, this.greetingEl);

    // Top-right controls
    const topRight = document.createElement('div');
    topRight.className = 'top-right-actions hud-fadeable';
    this.themeBtn = this.makeBtn('pill-btn', () => this.cb.onCycleTheme());
    this.langBtn = this.makeBtn('pill-btn', () => this.cb.onToggleLocale());
    this.fullscreenBtn = this.makeBtn('pill-btn', () =>
      this.cb.onToggleFullscreen()
    );
    this.hideHudTopBtn = this.makeBtn('pill-btn', () => this.cb.onToggleHud());
    this.settingsBtn = this.makeBtn('pill-btn', () => this.toggleDrawer());
    topRight.append(
      this.themeBtn,
      this.langBtn,
      this.fullscreenBtn,
      this.hideHudTopBtn,
      this.settingsBtn
    );

    // Bottom Dock
    this.bottomBar = document.createElement('nav');
    this.bottomBar.className = 'bottom-bar hud-fadeable';
    this.bottomBar.setAttribute('aria-label', 'Scene controls');
    this.sceneToggleBtn = this.makeBtn('pill-btn', () => this.cb.onToggleScene());
    this.photosBtn = this.makeBtn('pill-btn', () => this.cb.onOpenPhotos());
    this.fireworksBtn = this.makeBtn('pill-btn', () => this.openFireworksPicker());
    this.globeBtn = this.makeBtn('pill-btn', () => this.cb.onToggleGlobe());
    this.brushBtn = this.makeBtn('pill-btn', () => this.cb.onToggleBrush());
    this.meteorBtn = this.makeBtn('pill-btn', () => this.cb.onTriggerMeteor());
    this.wishBtn = this.makeBtn('pill-btn', () => this.openWishModal());
    this.musicBtn = this.makeBtn('pill-btn', () => this.cb.onToggleMusic());
    this.cameraBtn = this.makeBtn('pill-btn', () => this.cb.onToggleCamera());
    this.replayBtn = this.makeBtn('pill-btn', () => this.cb.onReplayIntro());
    this.bottomBar.append(
      this.sceneToggleBtn,
      this.photosBtn,
      this.fireworksBtn,
      this.globeBtn,
      this.brushBtn,
      this.meteorBtn,
      this.wishBtn,
      this.musicBtn,
      this.cameraBtn,
      this.replayBtn
    );

    // Magic Brush Toolbar
    this.brushBar = document.createElement('div');
    this.brushBar.className = 'brush-bar hud-fadeable';
    this.brushHintEl = document.createElement('span');
    this.brushHintEl.className = 'hint-text';
    this.brushUndoBtn = this.makeBtn('pill-btn', () =>
      this.cb.onUndoConstellation()
    );
    this.brushClearBtn = this.makeBtn('pill-btn', () =>
      this.cb.onClearConstellations()
    );
    this.brushExitBtn = this.makeBtn('pill-btn active', () =>
      this.cb.onToggleBrush()
    );
    this.brushBar.append(
      this.brushHintEl,
      this.brushUndoBtn,
      this.brushClearBtn,
      this.brushExitBtn
    );

    // Holiday suggestion banner (Dec 29 - Jan 5)
    this.holidayBanner = document.createElement('div');
    this.holidayBanner.className = 'holiday-banner hud-fadeable';
    this.holidaySuggestText = document.createElement('span');
    this.holidaySuggestBtn = this.makeBtn('pill-btn active', () => {
      this.holidayBanner.classList.remove('open');
      this.cb.onUpdateSettings({ holidayMode: 'newyear' });
    });
    const holidayDismiss = this.makeBtn('icon-btn', () =>
      this.holidayBanner.classList.remove('open')
    );
    holidayDismiss.textContent = '✕';
    this.holidayBanner.append(
      this.holidaySuggestText,
      this.holidaySuggestBtn,
      holidayDismiss
    );

    this.skipIntroBtn = this.makeBtn('pill-btn skip-intro-btn hud-fadeable', () =>
      this.cb.onSkipIntro()
    );
    this.restoreHudBtn = this.makeBtn('pill-btn hud-restore-btn', () =>
      this.cb.onToggleHud()
    );

    // Top-left Collapsible Gesture & Camera Widget
    this.gestureWidgetEl = document.createElement('aside');
    this.gestureWidgetEl.className = 'gesture-widget hud-fadeable';
    const headerRow = document.createElement('div');
    headerRow.className = 'gesture-header-row';
    const statusLine = document.createElement('div');
    statusLine.className = 'gesture-status-line';
    this.gestureDot = document.createElement('span');
    this.gestureDot.className = 'status-dot';
    this.gestureText = document.createElement('span');
    statusLine.append(this.gestureDot, this.gestureText);

    this.gestureCollapseBtn = this.makeBtn('gesture-collapse-btn', () => {});
    this.gestureCollapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setGestureCollapsed(!this.gestureCollapsed);
    });
    headerRow.append(statusLine, this.gestureCollapseBtn);

    this.gestureBodyEl = document.createElement('div');
    this.gestureBodyEl.className = 'gesture-body';

    this.gestureDiagEl = document.createElement('div');
    this.gestureDiagEl.className = 'hint-text';

    this.videoEl = document.createElement('video');
    this.videoEl.className = 'cam-preview hidden';
    this.videoEl.playsInline = true;
    this.videoEl.muted = true;

    this.gestureBodyEl.append(this.gestureDiagEl, this.videoEl);
    this.gestureWidgetEl.append(headerRow, this.gestureBodyEl);
    this.gestureWidgetEl.addEventListener('click', () => {
      if (this.gestureCollapsed) {
        this.setGestureCollapsed(false);
      }
    });

    // Settings Drawer
    this.drawer = document.createElement('aside');
    this.drawer.className = 'settings-drawer';
    this.drawer.setAttribute('aria-label', 'Settings');
    const drawerHead = document.createElement('div');
    drawerHead.className = 'drawer-header';
    this.drawerTitle = document.createElement('h2');
    const closeDrawerBtn = this.makeBtn('icon-btn', () =>
      this.toggleDrawer(false)
    );
    closeDrawerBtn.textContent = '✕';
    closeDrawerBtn.setAttribute('aria-label', 'Close settings');
    drawerHead.append(this.drawerTitle, closeDrawerBtn);

    const drawerBody = document.createElement('div');
    drawerBody.className = 'drawer-body';

    // 1. Themes (6)
    const themeSec = document.createElement('section');
    themeSec.className = 'drawer-section';
    const themeHeading = document.createElement('h3');
    themeHeading.dataset.i18n = 'sectionTheme';
    const themeGrid = document.createElement('div');
    themeGrid.className = 'theme-grid';
    for (const id of THEME_ORDER) {
      const th = THEMES[id];
      const chip = document.createElement('button');
      chip.className = 'theme-chip';
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.background = `linear-gradient(135deg, ${th.bgDeep}, ${th.accent})`;
      const label = document.createElement('span');
      chip.append(swatch, label);
      chip.addEventListener('click', () => this.cb.onSelectTheme(id));
      this.themeChips.set(id, chip);
      themeGrid.appendChild(chip);
    }
    themeSec.append(themeHeading, themeGrid);

    // 2. Holiday Mode & Greeting
    const greetSec = document.createElement('section');
    greetSec.className = 'drawer-section';
    const holidayHeading = document.createElement('h3');
    holidayHeading.dataset.i18n = 'sectionHoliday';
    this.holidaySelect = document.createElement('select');
    this.holidaySelect.className = 'field-select';
    for (const m of ['christmas', 'newyear'] as HolidayMode[]) {
      const opt = document.createElement('option');
      opt.value = m;
      this.holidaySelect.appendChild(opt);
    }
    this.holidaySelect.addEventListener('change', () => {
      this.cb.onUpdateSettings({
        holidayMode: this.holidaySelect.value as HolidayMode,
      });
    });

    const greetHeading = document.createElement('h3');
    greetHeading.dataset.i18n = 'sectionGreeting';
    greetHeading.style.marginTop = '6px';
    this.customTitleInput = document.createElement('input');
    this.customTitleInput.className = 'field-input';
    this.customTitleInput.maxLength = 40;
    this.customTitleInput.value = initialSettings.customTitle;
    this.customTitleInput.addEventListener('input', () => {
      this.cb.onUpdateSettings({
        customTitle: this.customTitleInput.value.slice(0, 40),
      });
    });

    this.greetingInput = document.createElement('input');
    this.greetingInput.className = 'field-input';
    this.greetingInput.maxLength = 80;
    this.greetingInput.value = initialSettings.greeting;
    this.greetingInput.addEventListener('input', () => {
      this.cb.onUpdateSettings({
        greeting: this.greetingInput.value.slice(0, 80),
      });
    });
    const greetHint = document.createElement('p');
    greetHint.className = 'hint-text';
    greetHint.dataset.i18n = 'greetingHint';
    greetSec.append(
      holidayHeading,
      this.holidaySelect,
      greetHeading,
      this.customTitleInput,
      this.greetingInput,
      greetHint
    );

    // 3. Memories Upload + Progress Bar
    const memSec = document.createElement('section');
    memSec.className = 'drawer-section';
    const memHeading = document.createElement('h3');
    memHeading.dataset.i18n = 'sectionMemories';
    this.photoUploadInput = document.createElement('input');
    this.photoUploadInput.type = 'file';
    this.photoUploadInput.multiple = true;
    this.photoUploadInput.accept = 'image/jpeg,image/png,image/webp';
    this.photoUploadInput.style.display = 'none';
    this.photoUploadInput.addEventListener('change', () => {
      if (this.photoUploadInput.files && this.photoUploadInput.files.length > 0) {
        this.cb.onUploadPhotos(this.photoUploadInput.files);
        this.photoUploadInput.value = '';
      }
    });
    const uploadPhotoBtn = this.makeBtn('pill-btn', () =>
      this.photoUploadInput.click()
    );
    uploadPhotoBtn.dataset.i18n = 'uploadPhotos';

    this.uploadProgressWrap = document.createElement('div');
    this.uploadProgressWrap.className = 'upload-progress-wrap';
    this.uploadProgressLabel = document.createElement('span');
    this.uploadProgressLabel.className = 'hint-text';
    const progressTrack = document.createElement('div');
    progressTrack.className = 'upload-progress-track';
    this.uploadProgressFill = document.createElement('div');
    this.uploadProgressFill.className = 'upload-progress-fill';
    progressTrack.appendChild(this.uploadProgressFill);
    this.uploadProgressWrap.append(this.uploadProgressLabel, progressTrack);

    const photoHint = document.createElement('p');
    photoHint.className = 'hint-text';
    photoHint.dataset.i18n = 'photoLimitHint';
    memSec.append(
      memHeading,
      uploadPhotoBtn,
      this.uploadProgressWrap,
      this.photoUploadInput,
      photoHint
    );

    // 4. Dynamic Gift Box Letters (1 letter = 1 box)
    const giftSec = document.createElement('section');
    giftSec.className = 'drawer-section';
    const giftHeading = document.createElement('h3');
    giftHeading.dataset.i18n = 'sectionGifts';
    this.giftLettersListEl = document.createElement('div');
    this.giftLettersListEl.style.display = 'flex';
    this.giftLettersListEl.style.flexDirection = 'column';
    this.giftLettersListEl.style.gap = '6px';

    this.addGiftBtn = this.makeBtn('pill-btn', () => {
      const letters = [...this.currentSettings.giftLetters];
      if (letters.length >= 12) return;
      letters.push(
        this.currentSettings.locale === 'zh-CN'
          ? '愿冬夜星光为你带来温暖与好运。'
          : 'May winter starlight bring you warmth and joy.'
      );
      this.cb.onUpdateSettings({ giftLetters: letters });
    });
    this.addGiftBtn.dataset.i18n = 'addGiftLetterBtn';
    giftSec.append(giftHeading, this.giftLettersListEl, this.addGiftBtn);
    this.renderGiftLetterRows(initialSettings.giftLetters);

    // 5. Sound
    const soundSec = document.createElement('section');
    soundSec.className = 'drawer-section';
    const soundHeading = document.createElement('h3');
    soundHeading.dataset.i18n = 'sectionSound';
    const volRow = this.makeRow('volumeLabel');
    this.volumeSlider = document.createElement('input');
    this.volumeSlider.type = 'range';
    this.volumeSlider.min = '0';
    this.volumeSlider.max = '1';
    this.volumeSlider.step = '0.02';
    this.volumeSlider.value = String(initialSettings.volume);
    this.volumeSlider.addEventListener('input', () => {
      this.cb.onUpdateSettings({ volume: Number(this.volumeSlider.value) });
    });
    volRow.appendChild(this.volumeSlider);

    const muteRow = this.makeRow('muteLabel');
    this.muteToggle = this.makeCheckbox(initialSettings.muted, (checked) =>
      this.cb.onUpdateSettings({ muted: checked })
    );
    muteRow.appendChild(this.muteToggle);

    this.audioUploadInput = document.createElement('input');
    this.audioUploadInput.type = 'file';
    this.audioUploadInput.accept = 'audio/*';
    this.audioUploadInput.style.display = 'none';
    this.audioUploadInput.addEventListener('change', () => {
      const f = this.audioUploadInput.files?.[0];
      if (f) {
        this.cb.onUploadAudio(f);
        this.audioUploadInput.value = '';
      }
    });
    const uploadAudioBtn = this.makeBtn('pill-btn', () =>
      this.audioUploadInput.click()
    );
    uploadAudioBtn.dataset.i18n = 'uploadAudio';
    const builtInAudioBtn = this.makeBtn('pill-btn', () =>
      this.cb.onUseBuiltInAudio()
    );
    builtInAudioBtn.dataset.i18n = 'useBuiltInAudio';

    this.audioUploadProgressWrap = document.createElement('div');
    this.audioUploadProgressWrap.className = 'upload-progress-wrap';
    this.audioUploadProgressLabel = document.createElement('span');
    this.audioUploadProgressLabel.className = 'hint-text';
    const audioProgressTrack = document.createElement('div');
    audioProgressTrack.className = 'upload-progress-track';
    this.audioUploadProgressFill = document.createElement('div');
    this.audioUploadProgressFill.className = 'upload-progress-fill';
    audioProgressTrack.appendChild(this.audioUploadProgressFill);
    this.audioUploadProgressWrap.append(
      this.audioUploadProgressLabel,
      audioProgressTrack
    );

    this.audioStatusEl = document.createElement('p');
    this.audioStatusEl.className = 'hint-text';

    soundSec.append(
      soundHeading,
      volRow,
      muteRow,
      uploadAudioBtn,
      this.audioUploadProgressWrap,
      this.audioStatusEl,
      builtInAudioBtn,
      this.audioUploadInput
    );

    // 6. Performance
    const perfSec = document.createElement('section');
    perfSec.className = 'drawer-section';
    const perfHeading = document.createElement('h3');
    perfHeading.dataset.i18n = 'sectionPerformance';

    const qualRow = this.makeRow('qualityLabel');
    this.qualitySelect = document.createElement('select');
    this.qualitySelect.className = 'field-select';
    this.qualitySelect.style.width = '150px';
    for (const val of ['auto', 'high', 'medium', 'low'] as QualityTier[]) {
      const opt = document.createElement('option');
      opt.value = val;
      this.qualitySelect.appendChild(opt);
    }
    this.qualitySelect.value = initialSettings.quality;
    this.qualitySelect.addEventListener('change', () => {
      this.cb.onUpdateSettings({
        quality: this.qualitySelect.value as QualityTier,
      });
    });
    qualRow.appendChild(this.qualitySelect);

    const snowRow = this.makeRow('snowLabel');
    this.snowToggle = this.makeCheckbox(initialSettings.snow, (checked) =>
      this.cb.onUpdateSettings({ snow: checked })
    );
    snowRow.appendChild(this.snowToggle);

    const motionRow = this.makeRow('reducedMotionLabel');
    this.reducedMotionToggle = this.makeCheckbox(
      initialSettings.reducedMotion,
      (checked) => this.cb.onUpdateSettings({ reducedMotion: checked })
    );
    motionRow.appendChild(this.reducedMotionToggle);

    const autoHideRow = this.makeRow('autoHideHudLabel');
    this.autoHideHudToggle = this.makeCheckbox(
      initialSettings.autoHideHud,
      (checked) => this.cb.onUpdateSettings({ autoHideHud: checked })
    );
    autoHideRow.appendChild(this.autoHideHudToggle);

    const viewActions = document.createElement('div');
    viewActions.style.display = 'flex';
    viewActions.style.gap = '8px';
    const resetViewBtn = this.makeBtn('pill-btn', () => this.cb.onResetView());
    resetViewBtn.dataset.i18n = 'btnResetView';
    const hideHudBtn = this.makeBtn('pill-btn', () => this.cb.onToggleHud());
    hideHudBtn.dataset.i18n = 'btnHideHud';
    viewActions.append(resetViewBtn, hideHudBtn);

    perfSec.append(perfHeading, qualRow, snowRow, motionRow, autoHideRow, viewActions);

    // 6.5 Atmosphere & Auto-Tour
    const autoSec = document.createElement('section');
    autoSec.className = 'drawer-section';
    const autoHeading = document.createElement('h3');
    autoHeading.dataset.i18n = 'sectionAutoExperience';

    const randFwRow = this.makeRow('randomFireworksLabel');
    this.randomFireworksToggle = this.makeCheckbox(
      initialSettings.randomFireworksEnabled,
      (checked) => this.cb.onUpdateSettings({ randomFireworksEnabled: checked })
    );
    randFwRow.appendChild(this.randomFireworksToggle);

    const autoMemRow = this.makeRow('autoOpenMemoryLabel');
    this.autoOpenMemoryToggle = this.makeCheckbox(
      initialSettings.autoOpenMemoryEnabled,
      (checked) => this.cb.onUpdateSettings({ autoOpenMemoryEnabled: checked })
    );
    autoMemRow.appendChild(this.autoOpenMemoryToggle);

    const autoIntRow = this.makeRow('autoOpenIntervalLabel');
    this.autoOpenIntervalInput = document.createElement('input');
    this.autoOpenIntervalInput.type = 'number';
    this.autoOpenIntervalInput.min = '5';
    this.autoOpenIntervalInput.max = '120';
    this.autoOpenIntervalInput.step = '1';
    this.autoOpenIntervalInput.className = 'field-input';
    this.autoOpenIntervalInput.style.width = '84px';
    this.autoOpenIntervalInput.value = String(initialSettings.autoOpenMemoryIntervalSec);
    this.autoOpenIntervalInput.addEventListener('change', () => {
      const parsed = Math.round(Number(this.autoOpenIntervalInput.value) || 12);
      const clamped = Math.min(120, Math.max(5, parsed));
      this.autoOpenIntervalInput.value = String(clamped);
      this.cb.onUpdateSettings({ autoOpenMemoryIntervalSec: clamped });
    });
    autoIntRow.appendChild(this.autoOpenIntervalInput);

    autoSec.append(autoHeading, randFwRow, autoMemRow, autoIntRow);

    // 7. Single & Two-Hand Gestures
    const gestSec = document.createElement('section');
    gestSec.className = 'drawer-section';
    const gestHeading = document.createElement('h3');
    gestHeading.dataset.i18n = 'sectionGesture';
    this.cameraDrawerBtn = this.makeBtn('pill-btn', () =>
      this.cb.onToggleCamera()
    );
    this.previewToggleBtn = this.makeBtn('pill-btn', () => {
      this.previewVisible = !this.previewVisible;
      this.syncVideoVisibility();
    });
    this.previewToggleBtn.dataset.i18n = 'cameraPreviewToggle';

    const zoomRow = this.makeRow('twoHandZoomLabel');
    this.twoHandZoomToggle = this.makeCheckbox(
      initialSettings.twoHandZoomEnabled,
      (v) => this.cb.onUpdateSettings({ twoHandZoomEnabled: v })
    );
    zoomRow.appendChild(this.twoHandZoomToggle);

    const globeRow = this.makeRow('twoHandGlobeLabel');
    this.twoHandGlobeToggle = this.makeCheckbox(
      initialSettings.twoHandGlobeEnabled,
      (v) => this.cb.onUpdateSettings({ twoHandGlobeEnabled: v })
    );
    globeRow.appendChild(this.twoHandGlobeToggle);

    const heartRow = this.makeRow('twoHandHeartLabel');
    this.twoHandHeartToggle = this.makeCheckbox(
      initialSettings.twoHandHeartEnabled,
      (v) => this.cb.onUpdateSettings({ twoHandHeartEnabled: v })
    );
    heartRow.appendChild(this.twoHandHeartToggle);

    const swipeRow = this.makeRow('swipeMeteorLabel');
    this.swipeMeteorToggle = this.makeCheckbox(
      initialSettings.swipeMeteorEnabled,
      (v) => this.cb.onUpdateSettings({ swipeMeteorEnabled: v })
    );
    swipeRow.appendChild(this.swipeMeteorToggle);

    const swipeThemeRow = this.makeRow('swipeThemeLabel');
    this.swipeThemeToggle = this.makeCheckbox(
      initialSettings.swipeThemeEnabled,
      (v) => this.cb.onUpdateSettings({ swipeThemeEnabled: v })
    );
    swipeThemeRow.appendChild(this.swipeThemeToggle);

    const camPrivacy = document.createElement('p');
    camPrivacy.className = 'hint-text';
    camPrivacy.dataset.i18n = 'cameraPrivacyNote';

    const guideTitle = document.createElement('h3');
    guideTitle.dataset.i18n = 'gestureGuideTitle';
    guideTitle.style.marginTop = '6px';

    const gestureGuideUl = document.createElement('ul');
    gestureGuideUl.className = 'hint-text';
    gestureGuideUl.style.paddingLeft = '16px';
    gestureGuideUl.style.margin = '2px 0 0';
    gestureGuideUl.dataset.gestureGuideList = 'true';

    const touchTitle = document.createElement('h3');
    touchTitle.dataset.i18n = 'touchGuideTitle';
    touchTitle.style.marginTop = '6px';

    const touchGuideUl = document.createElement('ul');
    touchGuideUl.className = 'hint-text';
    touchGuideUl.style.paddingLeft = '16px';
    touchGuideUl.style.margin = '2px 0 0';
    touchGuideUl.dataset.touchGuideList = 'true';

    const shortcutsTitle = document.createElement('h3');
    shortcutsTitle.dataset.i18n = 'shortcutsTitle';
    shortcutsTitle.style.marginTop = '6px';

    const shortcutsUl = document.createElement('ul');
    shortcutsUl.className = 'hint-text';
    shortcutsUl.style.paddingLeft = '16px';
    shortcutsUl.style.margin = '2px 0 0';
    shortcutsUl.dataset.shortcutsList = 'true';

    gestSec.append(
      gestHeading,
      this.cameraDrawerBtn,
      this.previewToggleBtn,
      zoomRow,
      globeRow,
      heartRow,
      swipeRow,
      swipeThemeRow,
      camPrivacy,
      guideTitle,
      gestureGuideUl,
      touchTitle,
      touchGuideUl,
      shortcutsTitle,
      shortcutsUl
    );

    // 8. Export, Import, Poster & Clear Data
    const dataSec = document.createElement('section');
    dataSec.className = 'drawer-section';
    const dataHeading = document.createElement('h3');
    dataHeading.dataset.i18n = 'sectionData';

    const exportPosterBtn = this.makeBtn('pill-btn', () =>
      this.cb.onExportPoster()
    );
    exportPosterBtn.dataset.i18n = 'exportPosterBtn';

    const exportBackupBtn = this.makeBtn('pill-btn', () => {
      if (window.confirm(t(this.currentSettings.locale).exportPrivacyWarn)) {
        this.cb.onExportBackup();
      }
    });
    exportBackupBtn.dataset.i18n = 'exportBackupBtn';

    this.backupImportInput = document.createElement('input');
    this.backupImportInput.type = 'file';
    this.backupImportInput.accept = 'application/json,.json';
    this.backupImportInput.style.display = 'none';
    this.backupImportInput.addEventListener('change', () => {
      const f = this.backupImportInput.files?.[0];
      if (f) {
        this.cb.onImportBackup(f);
        this.backupImportInput.value = '';
      }
    });
    const importBackupBtn = this.makeBtn('pill-btn', () =>
      this.backupImportInput.click()
    );
    importBackupBtn.dataset.i18n = 'importBackupBtn';

    this.clearDataBtn = document.createElement('button');
    this.clearDataBtn.className = 'danger-btn';
    this.clearDataBtn.dataset.i18n = 'clearDataBtn';
    this.clearDataBtn.addEventListener('click', () => {
      if (window.confirm(t(this.currentSettings.locale).clearDataConfirm)) {
        this.cb.onClearAllData();
      }
    });

    dataSec.append(
      dataHeading,
      exportPosterBtn,
      exportBackupBtn,
      importBackupBtn,
      this.backupImportInput,
      this.clearDataBtn
    );

    drawerBody.append(
      themeSec,
      greetSec,
      memSec,
      giftSec,
      soundSec,
      perfSec,
      autoSec,
      gestSec,
      dataSec
    );
    this.drawer.append(drawerHead, drawerBody);

    // Onboarding overlay
    this.onboardingOverlay = document.createElement('div');
    this.onboardingOverlay.className = 'center-overlay open';
    const onbCard = document.createElement('div');
    onbCard.className = 'dialog-card';
    const onbTitle = document.createElement('h2');
    onbTitle.dataset.i18n = 'onboardingTitle';
    const onbDesc = document.createElement('p');
    onbDesc.dataset.i18n = 'onboardingDesc';
    const onbGestures = document.createElement('p');
    onbGestures.className = 'hint-text';
    onbGestures.dataset.i18n = 'onboardingGestures';
    const onbStartBtn = this.makeBtn('pill-btn active', () => {
      this.onboardingOverlay.classList.remove('open');
      this.scheduleIdleGestureCollapse(3200);
      this.cb.onDismissOnboarding();
    });
    onbStartBtn.style.alignSelf = 'center';
    onbStartBtn.dataset.i18n = 'onboardingStart';
    onbCard.append(onbTitle, onbDesc, onbGestures, onbStartBtn);
    this.onboardingOverlay.appendChild(onbCard);

    // Fireworks Picker
    this.fireworksOverlay = document.createElement('div');
    this.fireworksOverlay.className = 'center-overlay';
    const fwCard = document.createElement('div');
    fwCard.className = 'dialog-card';
    const fwTitle = document.createElement('h2');
    fwTitle.dataset.i18n = 'fireworksSelectTitle';
    const fwBtns = document.createElement('div');
    fwBtns.style.display = 'flex';
    fwBtns.style.flexDirection = 'column';
    fwBtns.style.gap = '10px';
    for (const mode of ['classic', 'text', 'photo'] as FireworksMode[]) {
      const btn = this.makeBtn('pill-btn', () => {
        this.fireworksOverlay.classList.remove('open');
        this.cb.onRequestFireworks(mode);
      });
      btn.style.justifyContent = 'center';
      btn.dataset.i18n =
        mode === 'classic' ? 'fwClassic' : mode === 'text' ? 'fwText' : 'fwPhoto';
      fwBtns.appendChild(btn);
    }
    const fwClose = this.makeBtn('icon-btn', () =>
      this.fireworksOverlay.classList.remove('open')
    );
    fwClose.style.alignSelf = 'center';
    fwClose.textContent = '✕';
    fwCard.append(fwTitle, fwBtns, fwClose);
    this.fireworksOverlay.appendChild(fwCard);
    this.fireworksOverlay.addEventListener('click', (e) => {
      if (e.target === this.fireworksOverlay) {
        this.fireworksOverlay.classList.remove('open');
      }
    });

    // Wishing Pool Modal
    this.wishOverlay = document.createElement('div');
    this.wishOverlay.className = 'center-overlay';
    const wishCard = document.createElement('div');
    wishCard.className = 'dialog-card';
    const wishTitle = document.createElement('h2');
    wishTitle.dataset.i18n = 'wishTitle';
    this.wishInput = document.createElement('input');
    this.wishInput.type = 'text';
    this.wishInput.maxLength = 120;
    this.wishInput.className = 'field-input';
    const wishSendBtn = this.makeBtn('pill-btn active', () => {
      const txt = this.wishInput.value.trim().slice(0, 120);
      if (!txt) return;
      this.wishInput.value = '';
      this.wishOverlay.classList.remove('open');
      this.cb.onSubmitWish(txt);
    });
    wishSendBtn.style.justifyContent = 'center';
    wishSendBtn.dataset.i18n = 'wishSend';
    this.wishListEl = document.createElement('div');
    this.wishListEl.className = 'wish-list';
    const wishCloseBtn = this.makeBtn('pill-btn', () =>
      this.wishOverlay.classList.remove('open')
    );
    wishCloseBtn.style.alignSelf = 'center';
    wishCloseBtn.dataset.i18n = 'wishClose';
    wishCard.append(
      wishTitle,
      this.wishInput,
      wishSendBtn,
      this.wishListEl,
      wishCloseBtn
    );
    this.wishOverlay.appendChild(wishCard);
    this.wishOverlay.addEventListener('click', (e) => {
      if (e.target === this.wishOverlay) {
        this.wishOverlay.classList.remove('open');
      }
    });

    // Gift Letter Modal
    this.giftOverlay = document.createElement('div');
    this.giftOverlay.className = 'center-overlay';
    const giftCard = document.createElement('div');
    giftCard.className = 'dialog-card';
    const giftTitle = document.createElement('h2');
    giftTitle.dataset.i18n = 'giftModalTitle';
    this.giftLetterBodyEl = document.createElement('div');
    this.giftLetterBodyEl.className = 'gift-letter-box';
    const giftCloseBtn = this.makeBtn('pill-btn active', () =>
      this.giftOverlay.classList.remove('open')
    );
    giftCloseBtn.style.alignSelf = 'center';
    giftCloseBtn.dataset.i18n = 'giftClose';
    giftCard.append(giftTitle, this.giftLetterBodyEl, giftCloseBtn);
    this.giftOverlay.appendChild(giftCard);
    this.giftOverlay.addEventListener('click', (e) => {
      if (e.target === this.giftOverlay) {
        this.giftOverlay.classList.remove('open');
      }
    });

    // Countdown banner
    this.countdownBanner = document.createElement('div');
    this.countdownBanner.className = 'countdown-banner';
    this.countdownLabel = document.createElement('div');
    this.countdownNum = document.createElement('div');
    this.countdownNum.className = 'countdown-number';
    this.countdownCancelBtn = this.makeBtn('pill-btn', () =>
      this.cb.onCancelFireworks()
    );
    this.countdownBanner.append(
      this.countdownLabel,
      this.countdownNum,
      this.countdownCancelBtn
    );

    this.toastStack = document.createElement('div');
    this.toastStack.className = 'toast-stack';

    this.root.append(
      header,
      topRight,
      this.bottomBar,
      this.brushBar,
      this.holidayBanner,
      this.skipIntroBtn,
      this.restoreHudBtn,
      this.gestureWidgetEl,
      this.drawer,
      this.onboardingOverlay,
      this.fireworksOverlay,
      this.wishOverlay,
      this.giftOverlay,
      this.countdownBanner,
      this.toastStack
    );
    parent.appendChild(this.root);

    this.applySettings(initialSettings);
    this.scheduleIdleGestureCollapse(6500);
  }

  private makeBtn(className: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private makeRow(i18nKey: string): HTMLLabelElement {
    const row = document.createElement('label');
    row.className = 'row-between';
    const span = document.createElement('span');
    span.dataset.i18n = i18nKey;
    row.appendChild(span);
    return row;
  }

  private makeCheckbox(
    initial: boolean,
    onChange: (checked: boolean) => void
  ): HTMLInputElement {
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = initial;
    inp.addEventListener('change', () => onChange(inp.checked));
    return inp;
  }

  applySettings(settings: AppSettings): void {
    this.currentSettings = { ...settings };
    const dict = t(settings.locale);
    const theme = THEMES[settings.theme];

    document.documentElement.lang = settings.locale;
    document.documentElement.style.setProperty('--bg-deep', theme.bgDeep);
    document.documentElement.style.setProperty('--ui-accent', theme.uiAccent);

    this.titleEl.textContent =
      settings.customTitle.trim() ||
      getHolidayDefaultTitle(settings.holidayMode, settings.locale);
    this.greetingEl.textContent = settings.greeting || dict.defaultGreeting;

    this.themeBtn.textContent = dict.btnTheme;
    this.langBtn.textContent = dict.btnLang;
    this.fullscreenBtn.textContent = dict.btnFullscreen;
    this.hideHudTopBtn.textContent = dict.btnHideShort;
    this.settingsBtn.textContent = dict.btnSettings;

    this.photosBtn.textContent = dict.btnPhotos;
    this.fireworksBtn.textContent = dict.btnFireworks;
    this.globeBtn.textContent = dict.btnGlobe;
    this.brushBtn.textContent = dict.btnBrush;
    this.meteorBtn.textContent = dict.btnMeteor;
    this.wishBtn.textContent = dict.btnWish;
    this.cameraBtn.textContent = dict.btnCamera;
    this.replayBtn.textContent = dict.btnReplay;
    this.skipIntroBtn.textContent = dict.btnSkipIntro;
    this.restoreHudBtn.textContent = dict.appTitle;

    this.brushHintEl.textContent = dict.brushHint;
    this.brushUndoBtn.textContent = dict.brushUndo;
    this.brushClearBtn.textContent = dict.brushClear;
    this.brushExitBtn.textContent = dict.brushExit;

    this.holidaySuggestText.textContent = dict.holidaySuggestBanner;
    this.holidaySuggestBtn.textContent = dict.holidaySuggestAction;
    this.wishInput.placeholder = dict.wishPlaceholder;

    if (!this.cameraBtn.classList.contains('active')) {
      this.cameraDrawerBtn.textContent = dict.cameraEnable;
    } else {
      this.cameraDrawerBtn.textContent = dict.cameraDisable;
    }
    this.syncGestureCollapsedUI();

    this.drawerTitle.textContent = dict.settingsTitle;
    this.customTitleInput.placeholder = dict.customTitlePlaceholder;
    if (document.activeElement !== this.customTitleInput) {
      this.customTitleInput.value = settings.customTitle;
    }
    this.greetingInput.placeholder = dict.greetingPlaceholder;
    if (document.activeElement !== this.greetingInput) {
      this.greetingInput.value = settings.greeting;
    }

    this.holidaySelect.options[0].textContent = dict.holidayChristmas;
    this.holidaySelect.options[1].textContent = dict.holidayNewYear;
    this.holidaySelect.value = settings.holidayMode;

    const editingGiftRow =
      document.activeElement instanceof HTMLInputElement &&
      this.giftLettersListEl.contains(document.activeElement);
    if (!editingGiftRow) {
      this.renderGiftLetterRows(settings.giftLetters);
    }
    this.addGiftBtn.disabled = settings.giftLetters.length >= 12;

    this.volumeSlider.value = String(settings.volume);
    this.muteToggle.checked = settings.muted;
    this.snowToggle.checked = settings.snow;
    this.reducedMotionToggle.checked = settings.reducedMotion;
    this.autoHideHudToggle.checked = settings.autoHideHud;
    this.randomFireworksToggle.checked = settings.randomFireworksEnabled;
    this.autoOpenMemoryToggle.checked = settings.autoOpenMemoryEnabled;
    if (document.activeElement !== this.autoOpenIntervalInput) {
      this.autoOpenIntervalInput.value = String(settings.autoOpenMemoryIntervalSec);
    }
    this.qualitySelect.value = settings.quality;
    this.twoHandZoomToggle.checked = settings.twoHandZoomEnabled;
    this.twoHandGlobeToggle.checked = settings.twoHandGlobeEnabled;
    this.twoHandHeartToggle.checked = settings.twoHandHeartEnabled;
    this.swipeMeteorToggle.checked = settings.swipeMeteorEnabled;
    this.swipeThemeToggle.checked = settings.swipeThemeEnabled;

    const opts = this.qualitySelect.options;
    opts[0].textContent = dict.qualityAuto;
    opts[1].textContent = dict.qualityHigh;
    opts[2].textContent = dict.qualityMedium;
    opts[3].textContent = dict.qualityLow;

    for (const [id, chip] of this.themeChips.entries()) {
      chip.classList.toggle('active', id === settings.theme);
      const th = THEMES[id];
      const span = chip.querySelectorAll('span')[1];
      if (span) {
        span.textContent = settings.locale === 'zh-CN' ? th.nameZh : th.nameEn;
      }
    }

    const tagged = this.root.querySelectorAll<HTMLElement>('[data-i18n]');
    for (const el of tagged) {
      const key = el.dataset.i18n as keyof typeof dict;
      const val = dict[key];
      if (typeof val === 'string') {
        el.textContent = val;
      }
    }

    const gestureGuideUl = this.root.querySelector<HTMLUListElement>(
      '[data-gesture-guide-list]'
    );
    if (gestureGuideUl) {
      gestureGuideUl.innerHTML = '';
      for (const line of dict.gestureGuideList) {
        const li = document.createElement('li');
        li.textContent = line;
        gestureGuideUl.appendChild(li);
      }
    }

    const touchGuideUl = this.root.querySelector<HTMLUListElement>(
      '[data-touch-guide-list]'
    );
    if (touchGuideUl) {
      touchGuideUl.innerHTML = '';
      for (const line of dict.touchGuideList) {
        const li = document.createElement('li');
        li.textContent = line;
        touchGuideUl.appendChild(li);
      }
    }

    const shortcutsUl = this.root.querySelector<HTMLUListElement>(
      '[data-shortcuts-list]'
    );
    if (shortcutsUl) {
      shortcutsUl.innerHTML = '';
      for (const line of dict.shortcutsList) {
        const li = document.createElement('li');
        li.textContent = line;
        shortcutsUl.appendChild(li);
      }
    }

    this.countdownLabel.textContent = dict.fwCountdown;
    this.countdownCancelBtn.textContent = dict.fwCancel;
    this.renderCloudAudioStatus();
  }

  setCloudAudioStatus(trackName: string | null, usingCustom: boolean): void {
    this.cloudAudioName = trackName;
    this.usingCustomAudioTrack = usingCustom;
    this.renderCloudAudioStatus();
  }

  private renderCloudAudioStatus(): void {
    const dict = t(this.currentSettings.locale);
    if (this.usingCustomAudioTrack && this.cloudAudioName) {
      this.audioStatusEl.textContent = `${dict.audioCloudDefaultPrefix}${this.cloudAudioName}`;
    } else {
      this.audioStatusEl.textContent = dict.audioBuiltInDefault;
    }
  }

  setAudioUploadProgress(
    progress: { ratio: number; filename?: string; done?: boolean } | null
  ): void {
    if (!progress) {
      this.audioUploadProgressWrap.classList.remove('open');
      this.audioUploadProgressFill.style.width = '0%';
      this.audioUploadProgressLabel.textContent = '';
      return;
    }
    const dict = t(this.currentSettings.locale);
    const pct = Math.min(100, Math.max(0, Math.round(progress.ratio * 100)));
    this.audioUploadProgressWrap.classList.add('open');
    this.audioUploadProgressFill.style.width = `${pct}%`;
    this.audioUploadProgressLabel.textContent = progress.done
      ? `${dict.audioUploadProgressDone}${progress.filename ? ` (${progress.filename})` : ''}`
      : `${dict.audioUploadProgressPrefix} (${pct}%)`;
  }

  updateSceneUI(
    scene: SceneState,
    musicPlaying: boolean,
    brushMode = false
  ): void {
    const dict = t(this.currentSettings.locale);
    if (scene === 'TREE') {
      this.sceneToggleBtn.textContent = dict.btnTree;
    } else if (scene === 'NEBULA') {
      this.sceneToggleBtn.textContent = dict.btnNebula;
    } else if (scene === 'SCATTER') {
      this.sceneToggleBtn.textContent = dict.btnScatter;
    } else {
      this.sceneToggleBtn.textContent = dict.btnNebula;
    }
    this.sceneToggleBtn.classList.toggle(
      'active',
      scene === 'NEBULA' || scene === 'SCATTER'
    );
    this.globeBtn.classList.toggle('active', scene === 'GLOBE');
    this.brushBtn.classList.toggle('active', brushMode);
    this.brushBar.classList.toggle('open', brushMode);
    this.skipIntroBtn.style.display = scene === 'INTRO' ? 'inline-flex' : 'none';
    this.musicBtn.textContent = dict.btnMusic;
    this.musicBtn.classList.toggle('active', musicPlaying);
  }

  setUploadProgress(
    progress: { current: number; total: number; ratio: number; done?: boolean } | null
  ): void {
    if (!progress) {
      this.uploadProgressWrap.classList.remove('open');
      this.uploadProgressFill.style.width = '0%';
      this.uploadProgressLabel.textContent = '';
      return;
    }
    const dict = t(this.currentSettings.locale);
    const pct = Math.min(100, Math.max(0, Math.round(progress.ratio * 100)));
    this.uploadProgressWrap.classList.add('open');
    this.uploadProgressFill.style.width = `${pct}%`;
    this.uploadProgressLabel.textContent = progress.done
      ? `${dict.uploadProgressDone} (${progress.current}/${progress.total})`
      : `${dict.uploadProgressPrefix} ${progress.current}/${progress.total} (${pct}%)`;
  }

  private renderGiftLetterRows(letters: string[]): void {
    const dict = t(this.currentSettings.locale);
    this.giftLettersListEl.innerHTML = '';
    letters.forEach((text, idx) => {
      const row = document.createElement('div');
      row.className = 'gift-letter-row';

      const idxEl = document.createElement('span');
      idxEl.className = 'gift-letter-idx';
      idxEl.textContent = `#${idx + 1}`;

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 400;
      inp.className = 'field-input';
      inp.placeholder = dict.giftLetterPlaceholder;
      inp.value = text;
      inp.addEventListener('input', () => {
        const next = [...this.currentSettings.giftLetters];
        next[idx] = inp.value.slice(0, 400);
        this.cb.onUpdateSettings({ giftLetters: next });
      });

      const delBtn = this.makeBtn('icon-btn', () => {
        const next = this.currentSettings.giftLetters.filter((_, i) => i !== idx);
        this.cb.onUpdateSettings({ giftLetters: next });
      });
      delBtn.textContent = '✕';
      delBtn.setAttribute('aria-label', `Remove gift box ${idx + 1}`);

      row.append(idxEl, inp, delBtn);
      this.giftLettersListEl.appendChild(row);
    });
  }

  setWishes(wishes: WishItem[]): void {
    const dict = t(this.currentSettings.locale);
    this.wishListEl.innerHTML = '';
    if (wishes.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'hint-text';
      empty.textContent = dict.wishEmpty;
      this.wishListEl.appendChild(empty);
      return;
    }
    for (const w of wishes.slice().reverse()) {
      const row = document.createElement('div');
      row.className = 'wish-item';
      const span = document.createElement('span');
      span.textContent = w.text;
      const del = this.makeBtn('icon-btn', () => this.cb.onDeleteWish(w.id));
      del.textContent = '✕';
      row.append(span, del);
      this.wishListEl.appendChild(row);
    }
  }

  showHolidaySuggestion(show: boolean): void {
    this.holidayBanner.classList.toggle('open', show);
  }

  openWishModal(): void {
    this.cb.onBeforeOpenOverlay();
    this.toggleDrawer(false);
    this.closeModals();
    this.wishOverlay.classList.add('open');
  }

  showGiftLetter(letter: string): void {
    this.cb.onBeforeOpenOverlay();
    this.toggleDrawer(false);
    this.closeModals();
    this.giftLetterBodyEl.textContent = letter;
    this.giftOverlay.classList.add('open');
  }

  closeModals(): void {
    this.fireworksOverlay.classList.remove('open');
    this.wishOverlay.classList.remove('open');
    this.giftOverlay.classList.remove('open');
  }

  isAnyOverlayOpen(): boolean {
    return (
      this.wishOverlay.classList.contains('open') ||
      this.giftOverlay.classList.contains('open') ||
      this.fireworksOverlay.classList.contains('open')
    );
  }

  private scheduleIdleGestureCollapse(delayMs: number): void {
    if (this.gestureAutoCollapseTimer !== null) {
      clearTimeout(this.gestureAutoCollapseTimer);
      this.gestureAutoCollapseTimer = null;
    }
    if (this.gestureStatus !== 'idle') return;
    this.gestureAutoCollapseTimer = window.setTimeout(() => {
      this.gestureAutoCollapseTimer = null;
      if (this.gestureStatus === 'idle' && !this.gestureCollapsed) {
        this.setGestureCollapsed(true);
      }
    }, delayMs);
  }

  setGestureCollapsed(collapsed: boolean): void {
    if (this.gestureAutoCollapseTimer !== null) {
      clearTimeout(this.gestureAutoCollapseTimer);
      this.gestureAutoCollapseTimer = null;
    }
    this.gestureCollapsed = collapsed;
    this.syncGestureCollapsedUI();
  }

  private syncGestureCollapsedUI(): void {
    const dict = t(this.currentSettings.locale);
    this.gestureWidgetEl.classList.toggle('collapsed', this.gestureCollapsed);
    this.gestureCollapseBtn.textContent = this.gestureCollapsed
      ? '▸'
      : dict.gestureCollapseBtn;
    this.gestureCollapseBtn.setAttribute(
      'aria-expanded',
      String(!this.gestureCollapsed)
    );
    this.gestureCollapseBtn.title = this.gestureCollapsed
      ? dict.gestureExpandBtn
      : dict.gestureCollapseBtn;
    this.renderGestureStatusText();
  }

  private renderGestureStatusText(): void {
    const dict = t(this.currentSettings.locale);
    const diag = this.lastDiag;
    const status = diag?.status ?? this.gestureStatus;

    if (this.gestureCollapsed) {
      this.gestureText.textContent =
        status === 'active'
          ? dict.gestureCollapsedActive
          : dict.gestureCollapsedIdle;
      return;
    }

    if (status === 'idle') this.gestureText.textContent = dict.gestureIdle;
    else if (status === 'requesting')
      this.gestureText.textContent = dict.gestureRequesting;
    else if (status === 'loading-model') {
      const pct =
        typeof diag?.loadProgress === 'number'
          ? ` ${Math.round(diag.loadProgress * 100)}%`
          : '';
      this.gestureText.textContent = `${dict.gestureLoadingModel}${pct}`;
    }
    else if (status === 'denied')
      this.gestureText.textContent = dict.gestureDenied;
    else if (status === 'unavailable')
      this.gestureText.textContent = dict.gestureUnavailable;
    else if (status === 'insecure-context')
      this.gestureText.textContent = dict.gestureInsecure;
    else if (status === 'error')
      this.gestureText.textContent = dict.gestureError;
    else {
      const poseKey = `pose${diag?.pose ?? 'NONE'}` as keyof typeof dict;
      this.gestureText.textContent = String(
        dict[poseKey] || dict.gestureActive
      );
    }
  }

  updateGestureDiagnostics(diag: GestureDiagnostics): void {
    const dict = t(this.currentSettings.locale);
    const prevStatus = this.gestureStatus;
    this.gestureStatus = diag.status;
    this.lastDiag = diag;

    if (diag.status !== 'idle' && this.gestureAutoCollapseTimer !== null) {
      clearTimeout(this.gestureAutoCollapseTimer);
      this.gestureAutoCollapseTimer = null;
    }

    if (prevStatus === 'idle' && diag.status !== 'idle') {
      this.gestureCollapsed = false;
    }

    const isActive = diag.status === 'active';
    this.cameraBtn.textContent = dict.btnCamera;
    this.cameraBtn.classList.toggle('active', isActive);
    this.cameraDrawerBtn.textContent = isActive
      ? dict.cameraDisable
      : dict.cameraEnable;

    this.gestureDot.className = 'status-dot';
    if (isActive) this.gestureDot.classList.add('active');
    else if (
      diag.status === 'denied' ||
      diag.status === 'unavailable' ||
      diag.status === 'insecure-context' ||
      diag.status === 'error'
    ) {
      this.gestureDot.classList.add('warn');
    }

    this.gestureDiagEl.textContent = isActive
      ? `${diag.inferenceHz} Hz · conf ${Math.round(diag.confidence * 100)}% · hands ${diag.handCount}`
      : '';

    this.syncGestureCollapsedUI();
    this.syncVideoVisibility(isActive);
  }

  private syncVideoVisibility(activeOverride?: boolean): void {
    const active = activeOverride ?? this.cameraBtn.classList.contains('active');
    this.videoEl.classList.toggle('hidden', !active || !this.previewVisible);
  }

  toggleDrawer(force?: boolean): void {
    const open =
      typeof force === 'boolean'
        ? force
        : !this.drawer.classList.contains('open');
    if (open) {
      this.cb.onBeforeOpenOverlay();
      this.closeModals();
    }
    this.drawer.classList.toggle('open', open);
  }

  isDrawerOpen(): boolean {
    return this.drawer.classList.contains('open');
  }

  setHudHidden(hidden: boolean): void {
    this.root.classList.toggle('hud-hidden', hidden);
  }

  isHudHidden(): boolean {
    return this.root.classList.contains('hud-hidden');
  }

  openFireworksPicker(): void {
    this.cb.onBeforeOpenOverlay();
    this.toggleDrawer(false);
    this.closeModals();
    this.fireworksOverlay.classList.add('open');
  }

  setCountdown(seconds: number | null): void {
    if (seconds === null) {
      this.countdownBanner.classList.remove('open');
    } else {
      this.countdownNum.textContent = String(seconds);
      this.countdownBanner.classList.add('open');
    }
  }

  showToast(message: string): void {
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = message;
    this.toastStack.appendChild(item);
    window.setTimeout(() => {
      item.remove();
    }, 3400);
  }

  dispose(): void {
    if (this.gestureAutoCollapseTimer !== null) {
      clearTimeout(this.gestureAutoCollapseTimer);
      this.gestureAutoCollapseTimer = null;
    }
    this.root.remove();
  }
}

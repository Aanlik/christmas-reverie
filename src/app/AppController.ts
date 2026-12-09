import type {
  AppSettings,
  ConstellationItem,
  FireworksMode,
  MemoryItem,
  ThemeId,
  WishItem,
} from './types.ts';
import { StateMachine } from './StateMachine.ts';
import {
  getHolidayDefaultGreeting,
  getHolidayDefaultTitle,
  shouldSuggestNewYear,
} from './HolidayHelper.ts';
import { RenderEngine } from '../engine/RenderEngine.ts';
import { QualityManager } from '../engine/QualityManager.ts';
import { TreeNebulaScene } from '../scenes/TreeNebulaScene.ts';
import { CrystalGlobeLayer } from '../scenes/CrystalGlobeLayer.ts';
import { MagicBrushSystem } from '../scenes/MagicBrushSystem.ts';
import { GiftBoxSystem } from '../scenes/GiftBoxSystem.ts';
import { PhotoGallery3D } from '../memories/PhotoGallery3D.ts';
import { generatePlaceholderMemories } from '../memories/ProceduralPlaceholders.ts';
import { MAX_MEMORIES, processImageFile } from '../memories/ImageProcessor.ts';
import { MemoryCardModal } from '../memories/MemoryCardModal.ts';
import { FireworksSystem } from '../effects/FireworksSystem.ts';
import { MeteorShowerSystem } from '../effects/MeteorShowerSystem.ts';
import { WishingPoolSystem } from '../effects/WishingPoolSystem.ts';
import { GestureService } from '../interactions/GestureService.ts';
import type { ArbitratedCommand } from '../interactions/GestureArbitrator.ts';
import { InputController, isTypingInInput } from '../interactions/InputController.ts';
import { AudioManager } from '../audio/AudioManager.ts';
import {
  DEFAULT_GIFT_LETTERS,
  DEFAULT_SETTINGS,
  MemoryDB,
  QuotaExceededStorageError,
  migrateSettings,
} from '../storage/MemoryDB.ts';
import { ServerPhotoStore } from '../storage/ServerPhotoStore.ts';
import {
  capturePosterBlob,
  createBackupBundle,
  triggerFileDownload,
  validateAndParseBackup,
} from '../storage/BackupService.ts';
import { getNextThemeId, getPrevThemeId, THEMES } from '../themes/themes.ts';
import { HudController } from '../ui/HudController.ts';
import { t } from '../ui/i18n.ts';

const FIREWORK_MODES: FireworksMode[] = ['classic', 'text', 'photo'];

export function pickRandomFireworksMode(
  rand: () => number = Math.random
): FireworksMode {
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rand())) * FIREWORK_MODES.length);
  return FIREWORK_MODES[idx];
}

export function mapHandBrushToCenter(
  nx: number,
  ny: number,
  anchorX: number,
  anchorY: number
): { x: number; y: number } {
  const x = Math.min(0.95, Math.max(0.05, 0.5 + (nx - anchorX) * 1.4));
  const y = Math.min(0.92, Math.max(0.08, 0.5 + (ny - anchorY) * 1.4));
  return { x, y };
}

export class AppController {
  private container: HTMLElement;
  private machine = new StateMachine();
  private db = new MemoryDB();
  private serverPhotos = new ServerPhotoStore();
  private qualityManager!: QualityManager;
  private renderEngine!: RenderEngine;
  private scene3D!: TreeNebulaScene;
  private globe3D!: CrystalGlobeLayer;
  private brush3D!: MagicBrushSystem;
  private gifts3D!: GiftBoxSystem;
  private gallery3D!: PhotoGallery3D;
  private fireworks!: FireworksSystem;
  private meteors!: MeteorShowerSystem;
  private wishingPool!: WishingPoolSystem;
  private audio = new AudioManager();
  private hud!: HudController;
  private cardModal!: MemoryCardModal;
  private gestureService!: GestureService;
  private inputController!: InputController;

  private settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    giftLetters: [...DEFAULT_GIFT_LETTERS],
  };
  private userMemories: MemoryItem[] = [];
  private activeMemories: MemoryItem[] = [];
  private constellations: ConstellationItem[] = [];
  private wishes: WishItem[] = [];

  private brushMode = false;
  private handBrushDrawing = false;
  private handBrushAnchor: { x: number; y: number } | null = null;
  private introElapsed = 0;
  private readonly introDuration = 9.5;
  private countdownTimer: number | null = null;
  private countdownActive = false;
  private autoHideTimer: number | null = null;
  private serverSaveTimer: number | null = null;
  private randomFireworksTimer: number | null = null;
  private autoOpenMemoryTimer: number | null = null;
  private gesturePrewarmTimer: number | null = null;
  private isCurrentFocusAutoOpened = false;
  private lastAutoOpenedIndex: number | null = null;
  private pendingNoteSaves = new Map<
    string,
    { timer: number; title: string; date: string; note: string }
  >();
  private pendingAutoPlayUnlock = false;
  private userPausedMusic = false;
  private cloudAudioName: string | null = null;
  private refreshMemoriesInFlight: Promise<void> | null = null;
  private refreshMemoriesQueued = false;
  private photoFireworkCursor = 0;
  private pointerDownPos: { x: number; y: number } | null = null;
  private activePointers = new Map<
    number,
    { startX: number; startY: number; lastX: number; lastY: number; startTime: number }
  >();
  private multiTouchPeak = 0;
  private multiTouchStartTime = 0;
  private multiTouchMoved = false;
  private lastCanvasTap: { time: number; x: number; y: number } | null = null;
  private stageEl!: HTMLDivElement;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  async start(): Promise<void> {
    await this.db.init();
    this.settings = await this.db.loadSettings();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      this.settings.reducedMotion = true;
    }

    if (!RenderEngine.isWebGL2Supported()) {
      this.removeBootLoader();
      this.renderUnsupportedFallback();
      this.machine.dispatch({ type: 'INIT_FAILED', reason: 'WebGL2 unsupported' });
      return;
    }

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'stage-canvas';
    this.container.appendChild(this.stageEl);
    this.removeBootLoader();

    this.qualityManager = new QualityManager(this.settings.quality, (preset) => {
      this.renderEngine?.applyQualityPreset(preset);
    });
    const preset = this.qualityManager.getPreset();

    this.renderEngine = new RenderEngine(this.stageEl, preset, () => {
      this.hud?.showToast('WebGL context lost — please reload page');
    });
    this.renderEngine.setReducedMotion(this.settings.reducedMotion);

    const theme = THEMES[this.settings.theme];
    this.scene3D = new TreeNebulaScene(this.renderEngine.scene, preset, theme);
    this.scene3D.setSnowEnabled(this.settings.snow);

    this.globe3D = new CrystalGlobeLayer(
      this.renderEngine.scene,
      preset.tier,
      theme
    );
    this.brush3D = new MagicBrushSystem(this.renderEngine.scene, theme);
    this.gifts3D = new GiftBoxSystem(
      this.renderEngine.scene,
      theme,
      this.settings.giftLetters.length
    );
    this.gallery3D = new PhotoGallery3D(this.renderEngine.scene, theme);
    this.fireworks = new FireworksSystem(
      this.renderEngine.scene,
      preset.fireworkMaxParticles,
      theme
    );
    this.meteors = new MeteorShowerSystem(this.renderEngine.scene, theme);
    this.wishingPool = new WishingPoolSystem(this.renderEngine.scene, theme);

    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);

    this.hud = new HudController(this.container, this.settings, {
      onToggleScene: () => {
        if (this.brushMode) this.toggleBrushMode(false);
        this.hud.closeModals();
        this.hud.toggleDrawer(false);
        const sc = this.machine.getSnapshot().scene;
        if (sc === 'INTRO') {
          this.machine.dispatch({ type: 'SKIP_INTRO' });
        } else if (sc === 'GLOBE') {
          this.machine.dispatch({ type: 'EXIT_GLOBE' });
        } else if (sc === 'PHOTO_FOCUS') {
          this.machine.dispatch({ type: 'CLOSE_FOCUS' });
        } else {
          this.machine.dispatch({ type: 'TOGGLE_SCENE' });
        }
      },
      onOpenPhotos: () => {
        if (this.brushMode) this.toggleBrushMode(false);
        this.hud.closeModals();
        this.hud.toggleDrawer(false);
        this.openFocusedOrFirstPhoto();
      },
      onRequestFireworks: (mode) => this.beginFireworksCountdown(mode),
      onCancelFireworks: () => this.cancelFireworks(),
      onToggleGlobe: () => {
        if (this.brushMode) this.toggleBrushMode(false);
        this.hud.closeModals();
        this.hud.toggleDrawer(false);
        const sc = this.machine.getSnapshot().scene;
        if (sc === 'INTRO') {
          this.machine.dispatch({ type: 'SKIP_INTRO' });
        } else if (sc === 'FIREWORKS') {
          this.cancelFireworks();
        }
        this.machine.dispatch({ type: 'TOGGLE_GLOBE' });
      },
      onToggleBrush: () => this.toggleBrushMode(),
      onUndoConstellation: () => void this.undoLastConstellation(),
      onClearConstellations: () => void this.clearConstellations(),
      onTriggerMeteor: () => this.meteors.triggerShower(),
      onSubmitWish: (text) => void this.submitWish(text),
      onDeleteWish: (id) => void this.deleteWish(id),
      onToggleMusic: () => void this.toggleMusic(),
      onToggleCamera: () => void this.toggleCamera(),
      onReplayIntro: () => {
        if (this.brushMode) this.toggleBrushMode(false);
        this.hud.closeModals();
        this.hud.toggleDrawer(false);
        this.machine.dispatch({ type: 'REPLAY_INTRO' });
      },
      onSkipIntro: () => this.machine.dispatch({ type: 'SKIP_INTRO' }),
      onCycleTheme: () => this.selectTheme(getNextThemeId(this.settings.theme)),
      onSelectTheme: (id) => this.selectTheme(id),
      onToggleFullscreen: () => void this.toggleFullscreen(),
      onToggleLocale: () => {
        const nextLocale = this.settings.locale === 'zh-CN' ? 'en' : 'zh-CN';
        void this.updateSettings({ locale: nextLocale });
        void this.refreshMemoriesDisplay();
      },
      onToggleHud: () => this.hud.setHudHidden(!this.hud.isHudHidden()),
      onResetView: () => this.renderEngine.resetCamera(),
      onBeforeOpenOverlay: () => {
        if (this.brushMode) this.toggleBrushMode(false);
        if (this.machine.getSnapshot().scene === 'PHOTO_FOCUS') {
          this.machine.dispatch({ type: 'CLOSE_FOCUS' });
        }
      },
      onUploadPhotos: (files) => void this.handleUploadPhotos(files),
      onUploadAudio: (file) => void this.handleUploadAudio(file),
      onUseBuiltInAudio: () => {
        this.pendingAutoPlayUnlock = false;
        this.audio.useBuiltInSynth();
        this.hud.setCloudAudioStatus(this.cloudAudioName, false);
        void this.updateSettings({ useCustomAudio: false });
        this.hud.updateSceneUI(
          this.machine.getSnapshot().scene,
          this.audio.isPlaying(),
          this.brushMode
        );
      },
      onUpdateSettings: (patch) => void this.updateSettings(patch),
      onExportBackup: () => void this.exportBackup(),
      onImportBackup: (file) => void this.importBackup(file),
      onExportPoster: () => void this.exportPoster(),
      onClearAllData: () => void this.clearAllData(),
      onDismissOnboarding: () => {
        this.audio.unlockOnUserGesture();
        if (this.pendingAutoPlayUnlock) {
          this.unlockDefaultAudioOnGesture();
        }
        if (
          this.settings.holidayMode === 'christmas' &&
          shouldSuggestNewYear()
        ) {
          this.hud.showHolidaySuggestion(true);
        }
      },
    });

    this.cardModal = new MemoryCardModal(this.container, {
      onPrev: () => {
        this.flushPendingNoteSaves();
        this.isCurrentFocusAutoOpened = false;
        this.stepPhoto(-1);
      },
      onNext: () => {
        this.flushPendingNoteSaves();
        this.isCurrentFocusAutoOpened = false;
        this.stepPhoto(1);
      },
      onClose: () => {
        this.flushPendingNoteSaves();
        this.isCurrentFocusAutoOpened = false;
        this.machine.dispatch({ type: 'CLOSE_FOCUS' });
      },
      onSaveNote: (id, title, date, note) =>
        void this.saveMemoryNote(id, title, date, note),
      onDelete: (id) => void this.deleteMemory(id),
      onUserInteract: () => {
        this.isCurrentFocusAutoOpened = false;
      },
      onAutoFlipComplete: () => {
        if (
          this.isCurrentFocusAutoOpened &&
          this.machine.getSnapshot().scene === 'PHOTO_FOCUS'
        ) {
          this.isCurrentFocusAutoOpened = false;
          this.machine.dispatch({ type: 'CLOSE_FOCUS' });
        }
      },
    });

    this.gestureService = new GestureService(this.hud.videoEl, {
      getSceneState: () => this.machine.getSnapshot().scene,
      isSuppressed: () =>
        this.countdownActive ||
        this.hud.isDrawerOpen() ||
        this.hud.isAnyOverlayOpen() ||
        isTypingInInput(document.activeElement),
      getFeatureFlags: () => ({
        brushMode: this.brushMode,
        twoHandZoomEnabled: this.settings.twoHandZoomEnabled,
        twoHandGlobeEnabled: this.settings.twoHandGlobeEnabled,
        twoHandHeartEnabled: this.settings.twoHandHeartEnabled,
        swipeMeteorEnabled: this.settings.swipeMeteorEnabled,
        swipeThemeEnabled: this.settings.swipeThemeEnabled,
      }),
      onBrushStrokePoint: (nx, ny, pinching) =>
        this.handleHandBrushPoint(nx, ny, pinching),
      onCommand: (cmd) => this.handleGestureCommand(cmd),
      onDiagnostics: (diag) => this.hud.updateGestureDiagnostics(diag),
    });

    this.inputController = new InputController(this.machine, {
      onReplayIntro: () => this.machine.dispatch({ type: 'REPLAY_INTRO' }),
      onToggleFullscreen: () => void this.toggleFullscreen(),
      onToggleHud: () => this.hud.setHudHidden(!this.hud.isHudHidden()),
      onToggleMute: () =>
        void this.updateSettings({ muted: !this.settings.muted }),
      onFocusOrNextPhoto: () => this.openOrAdvancePhoto(),
      onCancelOrClose: () => this.handleEscape(),
      onRotate: (az, pol) => this.renderEngine.rotateBy(az, pol),
      onZoom: (factor) => this.renderEngine.zoomBy(factor),
    });

    this.machine.subscribe((next, prev) => this.onStateChange(next, prev));

    const dom = this.renderEngine.renderer.domElement;
    dom.addEventListener('pointerdown', this.onCanvasPointerDown);
    dom.addEventListener('pointermove', this.onCanvasPointerMove);
    dom.addEventListener('pointerup', this.onCanvasPointerUp);
    dom.addEventListener('pointercancel', this.onCanvasPointerUp);

    window.addEventListener('pointermove', this.onUserActivity, { passive: true });
    window.addEventListener('pointerdown', this.onUserActivity, { passive: true });
    window.addEventListener('keydown', this.onUserActivity, { passive: true });
    window.addEventListener('touchstart', this.onUserActivity, { passive: true });
    window.addEventListener('beforeunload', this.onBeforeUnload);
    window.addEventListener('click', this.onEarlyUserGesture, { passive: true });
    window.addEventListener('touchend', this.onEarlyUserGesture, { passive: true });
    window.addEventListener('keydown', this.onEarlyUserGesture, { passive: true });
    this.resetAutoHideTimer();

    // Start 3D scene immediately before loading memories so slow/multi-photo clients never block on first paint
    this.machine.dispatch({
      type: 'INIT_COMPLETE',
      skipIntro: this.settings.reducedMotion,
    });
    if (this.settings.randomFireworksEnabled) {
      this.scheduleRandomFireworks(true);
    }

    this.renderEngine.start((dt, elapsed) => this.onFrame(dt, elapsed));

    void this.loadInitialDataAsync();
    this.gesturePrewarmTimer = window.setTimeout(() => {
      this.gesturePrewarmTimer = null;
      this.gestureService.prewarm();
    }, 3500);

    (window as unknown as Record<string, unknown>).__REVERIE_DEBUG__ = {
      getState: () => this.machine.getSnapshot(),
      getRenderInfo: () => this.renderEngine.getInfo(),
      getTheme: () => this.settings.theme,
      getMemoryCount: () => this.userMemories.length,
      getConstellationCount: () => this.constellations.length,
      getWishCount: () => this.wishes.length,
      isBrushMode: () => this.brushMode,
    };
  }

  private removeBootLoader(): void {
    const loader = document.getElementById('boot-loader');
    if (loader) {
      loader.remove();
    }
  }

  private async loadInitialDataAsync(): Promise<void> {
    const [constellationsRes, wishesRes] = await Promise.allSettled([
      this.db.listConstellations(),
      this.db.listWishes(),
    ]);

    if (constellationsRes.status === 'fulfilled') {
      this.constellations = constellationsRes.value;
    }
    if (wishesRes.status === 'fulfilled') {
      this.wishes = wishesRes.value;
    }

    // Do not wait on /api/health before hitting settings/audio/memories — fire them directly in parallel!
    void this.serverPhotos.checkAvailability();

    // Fast path: load settings + audio metadata immediately without waiting for photo downloads
    const fastSettingsAndAudio = (async () => {
      const [serverSettingsRes, audioMetaRes] = await Promise.allSettled([
        this.serverPhotos.loadSettings(),
        this.serverPhotos.getAudioMeta(),
      ]);

      if (serverSettingsRes.status === 'fulfilled' && serverSettingsRes.value) {
        const merged = migrateSettings({
          ...this.settings,
          ...serverSettingsRes.value,
        });
        this.applySyncedSettings(merged);
        void this.db.saveSettings(merged).catch(() => {});
      }

      const audioMeta =
        audioMetaRes.status === 'fulfilled' ? audioMetaRes.value : null;

      if (audioMeta?.exists && audioMeta.url) {
        this.cloudAudioName = audioMeta.originalName || 'custom-audio';
        const useCustom = this.settings.useCustomAudio !== false;
        this.hud.setCloudAudioStatus(this.cloudAudioName, useCustom);
        if (useCustom && !this.userPausedMusic) {
          const version = audioMeta.updatedAt ? `?v=${audioMeta.updatedAt}` : '';
          this.audio.loadCustomAudioUrl(`${audioMeta.url}${version}`);
          await this.startDefaultCustomAudio();
        }
      } else {
        this.hud.setCloudAudioStatus(null, false);
      }
    })();

    // Progressive slow path: load constellations, wishes, and photos concurrently without blocking audio/settings
    const slowSceneData = (async () => {
      const [serverConstRes, serverWishesRes, serverMemoriesRes] =
        await Promise.allSettled([
          this.serverPhotos.listConstellations(),
          this.serverPhotos.listWishes(),
          this.serverPhotos.listMemories((batch) => {
            if (batch.length > 0) {
              this.userMemories = batch;
              void this.scheduleRefreshMemoriesDisplay();
            }
          }),
        ]);

      if (serverConstRes.status === 'fulfilled') {
        if (serverConstRes.value.length > 0) {
          this.constellations = serverConstRes.value;
        } else if (this.constellations.length > 0 && this.serverPhotos.isAvailable()) {
          void this.serverPhotos.saveConstellations(this.constellations);
        }
      }

      if (serverWishesRes.status === 'fulfilled') {
        if (serverWishesRes.value.length > 0) {
          this.wishes = serverWishesRes.value;
        } else if (this.wishes.length > 0 && this.serverPhotos.isAvailable()) {
          void this.serverPhotos.saveWishes(this.wishes);
        }
      }

      if (serverMemoriesRes.status === 'fulfilled') {
        this.userMemories = serverMemoriesRes.value;
      } else {
        try {
          this.userMemories = await this.db.listMemories();
        } catch {
          this.userMemories = [];
        }
      }

      this.brush3D.loadConstellations(this.constellations);
      this.hud.setWishes(this.wishes);

      try {
        await this.scheduleRefreshMemoriesDisplay();
      } catch {
        // Keep running even if gallery texture setup partially fails
      }
    })();

    await Promise.allSettled([fastSettingsAndAudio, slowSceneData]);
  }

  private applySyncedSettings(next: AppSettings): void {
    const prevTheme = this.settings.theme;
    const prevSnow = this.settings.snow;
    const prevReduced = this.settings.reducedMotion;
    const prevAutoHide = this.settings.autoHideHud;
    const prevQuality = this.settings.quality;
    const prevGifts = this.settings.giftLetters;

    this.settings = next;
    this.hud.applySettings(this.settings);
    this.cardModal.applyLocale(this.settings.locale);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);

    if (this.settings.theme !== prevTheme) {
      const theme = THEMES[this.settings.theme];
      this.scene3D.setTheme(this.renderEngine.scene, theme);
      this.globe3D.applyTheme(theme);
      this.brush3D.applyTheme(theme);
      this.gifts3D.applyTheme(theme);
      this.gallery3D.applyTheme(theme);
      this.fireworks.applyTheme(theme);
      this.meteors.applyTheme(theme);
      this.wishingPool.applyTheme(theme);
    }
    if (this.settings.snow !== prevSnow) {
      const sc = this.machine.getSnapshot().scene;
      this.scene3D.setSnowEnabled(sc === 'GLOBE' ? false : this.settings.snow);
    }
    if (this.settings.reducedMotion !== prevReduced) {
      this.renderEngine.setReducedMotion(this.settings.reducedMotion);
    }
    if (this.settings.autoHideHud !== prevAutoHide) {
      if (!this.settings.autoHideHud) {
        this.hud.setHudHidden(false);
      }
      this.resetAutoHideTimer();
    }
    if (this.settings.giftLetters.length !== prevGifts.length) {
      this.gifts3D.setBoxCount(this.settings.giftLetters.length);
    }
    if (this.settings.quality !== prevQuality) {
      this.qualityManager.setConfiguredTier(this.settings.quality);
    }
    if (this.settings.randomFireworksEnabled) {
      this.scheduleRandomFireworks(true);
    } else {
      this.clearRandomFireworks();
    }
    const sc = this.machine.getSnapshot().scene;
    if (
      this.settings.autoOpenMemoryEnabled &&
      (sc === 'NEBULA' || sc === 'SCATTER')
    ) {
      this.scheduleAutoOpenMemory();
    } else {
      this.clearAutoOpenMemory();
    }
  }

  private onEarlyUserGesture = (): void => {
    this.detachEarlyGestureListeners();
    if (!this.userPausedMusic) {
      this.audio.unlockOnUserGesture();
    }
    if (this.pendingAutoPlayUnlock) {
      this.unlockDefaultAudioOnGesture();
    }
  };

  private detachEarlyGestureListeners(): void {
    window.removeEventListener('click', this.onEarlyUserGesture);
    window.removeEventListener('touchend', this.onEarlyUserGesture);
    window.removeEventListener('keydown', this.onEarlyUserGesture);
  }

  private async startDefaultCustomAudio(): Promise<void> {
    if (!this.audio.isUsingCustomTrack() || this.userPausedMusic) return;
    try {
      await this.audio.play();
      this.pendingAutoPlayUnlock = false;
      this.detachAutoPlayUnlockListeners();
      this.hud.updateSceneUI(
        this.machine.getSnapshot().scene,
        this.audio.isPlaying(),
        this.brushMode
      );
    } catch {
      this.pendingAutoPlayUnlock = true;
      window.addEventListener('click', this.onUnlockAudio, { passive: true });
      window.addEventListener('keydown', this.onUnlockAudio, { passive: true });
      window.addEventListener('touchend', this.onUnlockAudio, { passive: true });
    }
  }

  private detachAutoPlayUnlockListeners(): void {
    window.removeEventListener('click', this.onUnlockAudio);
    window.removeEventListener('keydown', this.onUnlockAudio);
    window.removeEventListener('touchend', this.onUnlockAudio);
  }

  private unlockDefaultAudioOnGesture(): void {
    if (!this.pendingAutoPlayUnlock) return;
    if (this.settings.useCustomAudio === false || !this.audio.isUsingCustomTrack()) {
      this.pendingAutoPlayUnlock = false;
      this.detachAutoPlayUnlockListeners();
      return;
    }
    this.pendingAutoPlayUnlock = false;
    void this.audio
      .play()
      .then(() => {
        this.detachAutoPlayUnlockListeners();
        this.hud.updateSceneUI(
          this.machine.getSnapshot().scene,
          this.audio.isPlaying(),
          this.brushMode
        );
      })
      .catch(() => {
        this.pendingAutoPlayUnlock = true;
      });
  }

  private onUnlockAudio = (): void => {
    this.unlockDefaultAudioOnGesture();
  };

  private onFrame(dt: number, elapsed: number): void {
    this.qualityManager.recordFrame(dt, performance.now());
    const snapshot = this.machine.getSnapshot();

    if (snapshot.scene === 'INTRO') {
      this.introElapsed += dt;
      const progress = Math.min(1, this.introElapsed / this.introDuration);
      this.scene3D.setGrow(progress);
      if (progress >= 1) {
        this.machine.dispatch({ type: 'INTRO_FINISHED' });
      }
    } else if (snapshot.scene !== 'BOOT' && snapshot.scene !== 'ERROR') {
      this.scene3D.setGrow(1);
    }

    const audioEnergy = this.audio.getEnergy();
    this.scene3D.update(
      dt,
      elapsed,
      audioEnergy,
      this.settings.reducedMotion,
      this.qualityManager.getPreset().maxDpr
    );

    this.globe3D.update(dt, elapsed, this.settings.reducedMotion);
    const morph = this.scene3D.getMorphProgress();
    const scatter = this.scene3D.getScatterProgress();
    const globeScale = this.globe3D.getSceneContentScale(morph, scatter);
    const globeYOffset = this.globe3D.getSceneContentYOffset(morph, scatter);
    this.scene3D.setGlobeBlend(this.globe3D.getBlend());
    this.scene3D.root.scale.setScalar(globeScale);
    this.scene3D.root.position.y = globeYOffset;
    this.gallery3D.root.scale.setScalar(globeScale);
    this.gallery3D.root.position.y = globeYOffset;
    this.gifts3D.root.scale.setScalar(globeScale);
    this.gifts3D.root.position.y = globeYOffset;

    this.gifts3D.update(
      dt,
      elapsed,
      this.scene3D.getGrow(),
      morph,
      this.settings.reducedMotion
    );

    this.gallery3D.update(
      dt,
      elapsed,
      this.scene3D.getGrow(),
      morph,
      scatter,
      this.renderEngine.camera,
      this.settings.reducedMotion
    );

    this.brush3D.update(elapsed, this.settings.reducedMotion);
    this.fireworks.update(
      dt,
      this.qualityManager.getPreset().maxDpr,
      this.settings.reducedMotion,
      this.renderEngine.camera
    );
    this.meteors.update(dt);
    this.wishingPool.update(dt, this.settings.reducedMotion);
  }

  private onStateChange(
    next: ReturnType<StateMachine['getSnapshot']>,
    prev: ReturnType<StateMachine['getSnapshot']>
  ): void {
    this.hud.updateSceneUI(next.scene, this.audio.isPlaying(), this.brushMode);
    this.scene3D.setFireworksDim(next.scene === 'FIREWORKS');
    this.globe3D.setActive(next.scene === 'GLOBE');
    // Crystal Globe mode disables outer page snow so only large snowflakes drift inside the globe
    this.scene3D.setSnowEnabled(
      next.scene === 'GLOBE' ? false : this.settings.snow
    );

    if (prev.scene === 'PHOTO_FOCUS' && next.scene !== 'PHOTO_FOCUS') {
      this.flushPendingNoteSaves();
      this.isCurrentFocusAutoOpened = false;
      this.cardModal.hide();
      if (
        next.scene === 'TREE' ||
        next.scene === 'NEBULA' ||
        next.scene === 'SCATTER'
      ) {
        this.renderEngine.triggerPhotoWarp('out');
      }
    }

    const exitingGlobe = prev.scene === 'GLOBE' && next.scene !== 'GLOBE';
    const returningFromFocus =
      prev.scene === 'PHOTO_FOCUS' &&
      (next.scene === 'TREE' || next.scene === 'NEBULA' || next.scene === 'SCATTER');

    if (next.scene === 'INTRO') {
      this.renderEngine.setCameraViewMode('orbit');
      this.introElapsed = 0;
      this.scene3D.setGrow(0);
      this.scene3D.setMorphTarget(0);
      this.scene3D.setScatterTarget(0);
      this.scene3D.setVisible(true);
      this.cardModal.hide(true);
      this.fireworks.stop();
    } else if (next.scene === 'TREE') {
      if (exitingGlobe) {
        this.renderEngine.triggerGlobeTransition(false, 'orbit');
      } else if (!returningFromFocus) {
        this.renderEngine.setCameraViewMode('orbit');
      }
      this.scene3D.setGrow(1);
      this.scene3D.setMorphTarget(0);
      this.scene3D.setScatterTarget(0);
      this.scene3D.setVisible(true);
      this.gallery3D.setFocusedIndex(null);
    } else if (next.scene === 'NEBULA') {
      if (exitingGlobe) {
        this.renderEngine.triggerGlobeTransition(false, 'center', 2.8);
      } else if (!returningFromFocus) {
        this.renderEngine.setCameraViewMode('center', false, 2.8);
      }
      this.scene3D.setGrow(1);
      this.scene3D.setMorphTarget(1);
      this.scene3D.setScatterTarget(0);
      this.scene3D.setVisible(true);
      this.gallery3D.setFocusedIndex(null);
    } else if (next.scene === 'SCATTER') {
      if (exitingGlobe) {
        this.renderEngine.triggerGlobeTransition(false, 'center', 4.8);
      } else if (!returningFromFocus) {
        this.renderEngine.setCameraViewMode('center', false, 4.8);
      }
      this.scene3D.setGrow(1);
      this.scene3D.setMorphTarget(0);
      this.scene3D.setScatterTarget(1);
      this.scene3D.setVisible(true);
      this.gallery3D.setFocusedIndex(null);
    } else if (next.scene === 'PHOTO_FOCUS') {
      const idx = next.focusedPhotoIndex ?? 0;
      const worldPos = this.gallery3D.getPhotoWorldPosition(idx);
      this.gallery3D.setFocusedIndex(idx);
      if (prev.scene !== 'PHOTO_FOCUS') {
        this.renderEngine.triggerPhotoWarp('in', worldPos ?? undefined);
      }
      const item = this.activeMemories[idx];
      if (item) {
        this.cardModal.show(item, {
          autoFlip: true,
          reducedMotion: this.settings.reducedMotion,
        });
        if (item.fullImageUrl && !item.fullLoaded) {
          const fullUrl = item.fullImageUrl;
          void this.serverPhotos
            .fetchFullImage(fullUrl)
            .then((fullBlob) => {
              item.blob = fullBlob;
              item.fullLoaded = true;
              this.cardModal.upgradeImageBlob(item.id, fullBlob);
            })
            .catch(() => {
              // Keep thumbnail visible if full-res fetch fails
            });
        }
      }
    } else if (next.scene === 'FIREWORKS') {
      this.renderEngine.setCameraViewMode('orbit');
      this.cardModal.hide(true);
      let firstPhoto: Blob | null = null;
      if (this.userMemories.length > 0) {
        const idx = this.photoFireworkCursor % this.userMemories.length;
        this.photoFireworkCursor++;
        firstPhoto = this.userMemories[idx]?.blob ?? null;
      } else {
        firstPhoto = this.activeMemories[0]?.blob ?? null;
      }
      const text =
        this.settings.greeting.trim() || t(this.settings.locale).defaultGreeting;
      void this.fireworks.launch(
        next.fireworksMode,
        text,
        firstPhoto,
        this.settings.reducedMotion,
        () => {
          this.machine.dispatch({ type: 'FIREWORKS_FINISHED' });
        }
      );
    } else if (next.scene === 'GLOBE') {
      this.renderEngine.triggerGlobeTransition(true);
      this.cardModal.hide(true);
      this.gallery3D.setFocusedIndex(null);
    }

    if (next.scene === 'NEBULA' || next.scene === 'SCATTER') {
      if (this.settings.autoOpenMemoryEnabled) {
        this.scheduleAutoOpenMemory();
      }
    } else {
      this.clearAutoOpenMemory();
    }

    if (
      prev.scene === 'FIREWORKS' &&
      next.scene !== 'FIREWORKS' &&
      this.settings.randomFireworksEnabled
    ) {
      this.scheduleRandomFireworks(false);
    }
  }

  private handleGestureCommand(cmd: ArbitratedCommand): void {
    switch (cmd.type) {
      case 'AGGREGATE_OR_CLOSE': {
        const sc = this.machine.getSnapshot().scene;
        if (sc === 'SCATTER') {
          this.machine.dispatch({ type: 'RESTORE_BASE_SCENE' });
        } else if (sc === 'PHOTO_FOCUS') {
          this.machine.dispatch({ type: 'CLOSE_FOCUS' });
        } else if (sc === 'GLOBE') {
          this.machine.dispatch({ type: 'EXIT_GLOBE' });
        } else {
          this.machine.dispatch({ type: 'SET_TREE' });
        }
        break;
      }
      case 'SCATTER_OR_EXIT_PHOTO': {
        const sc = this.machine.getSnapshot().scene;
        if (sc === 'PHOTO_FOCUS') {
          this.machine.dispatch({ type: 'CLOSE_FOCUS' });
        } else {
          this.machine.dispatch({ type: 'SET_SCATTER' });
        }
        break;
      }
      case 'GRAB_PHOTO': {
        this.openOrAdvancePhoto();
        break;
      }
      case 'TRIGGER_FIREWORKS': {
        this.beginFireworksCountdown(pickRandomFireworksMode());
        break;
      }
      case 'ROTATE_NEBULA': {
        this.renderEngine.rotateBy(cmd.deltaX, cmd.deltaY);
        break;
      }
      case 'ZOOM_SCENE': {
        this.renderEngine.zoomBy(cmd.factor);
        break;
      }
      case 'TOGGLE_GLOBE': {
        this.machine.dispatch({ type: 'TOGGLE_GLOBE' });
        break;
      }
      case 'TRIGGER_HEART_BURST': {
        this.meteors.triggerHeartBurst();
        break;
      }
      case 'TRIGGER_METEOR_SHOWER': {
        this.meteors.triggerShower();
        break;
      }
      case 'THEME_NEXT': {
        this.selectTheme(getNextThemeId(this.settings.theme));
        break;
      }
      case 'THEME_PREV': {
        this.selectTheme(getPrevThemeId(this.settings.theme));
        break;
      }
    }
  }

  private toggleBrushMode(force?: boolean): void {
    const next = typeof force === 'boolean' ? force : !this.brushMode;
    if (next) {
      // Mutual exclusion: exit drawer/modals/photo/globe/fireworks before entering Brush mode
      this.hud.toggleDrawer(false);
      this.hud.closeModals();
      const sc = this.machine.getSnapshot().scene;
      if (sc === 'PHOTO_FOCUS') this.machine.dispatch({ type: 'CLOSE_FOCUS' });
      else if (sc === 'GLOBE') this.machine.dispatch({ type: 'EXIT_GLOBE' });
      else if (sc === 'FIREWORKS') this.cancelFireworks();
    }
    this.brushMode = next;
    this.renderEngine.setControlsEnabled(!this.brushMode);
    this.stageEl.classList.toggle('brush-cursor', this.brushMode);
    if (!this.brushMode) {
      this.brush3D.cancelStroke();
      this.handBrushDrawing = false;
      this.handBrushAnchor = null;
    }
    this.hud.updateSceneUI(
      this.machine.getSnapshot().scene,
      this.audio.isPlaying(),
      this.brushMode
    );
  }

  private handleHandBrushPoint(
    normX: number,
    normY: number,
    pinching: boolean
  ): void {
    if (!this.brushMode) return;
    if (pinching) {
      if (this.handBrushDrawing) {
        this.handBrushDrawing = false;
        this.handBrushAnchor = null;
        void this.saveFinishedConstellation();
      }
      return;
    }
    if (!this.handBrushDrawing || !this.handBrushAnchor) {
      this.handBrushAnchor = { x: normX, y: normY };
    }
    const centered = mapHandBrushToCenter(
      normX,
      normY,
      this.handBrushAnchor.x,
      this.handBrushAnchor.y
    );
    const worldPt = this.brush3D.projectNormalizedPoint(
      centered.x,
      centered.y,
      this.renderEngine.camera
    );
    if (!worldPt) return;
    if (!this.handBrushDrawing) {
      this.handBrushDrawing = true;
      this.brush3D.startStroke(worldPt);
    } else {
      this.brush3D.addPoint(worldPt);
    }
  }

  private async saveFinishedConstellation(): Promise<void> {
    const saved = this.brush3D.finishAndSave();
    if (!saved) return;
    this.constellations.push(saved);
    try {
      await this.db.putConstellation(saved);
      if (this.serverPhotos.isAvailable()) {
        void this.serverPhotos.saveConstellations(this.constellations);
      }
      this.hud.showToast(t(this.settings.locale).toastConstellationSaved);
    } catch (err) {
      if (err instanceof QuotaExceededStorageError) {
        this.hud.showToast(t(this.settings.locale).toastQuotaError);
      }
    }
  }

  private async undoLastConstellation(): Promise<void> {
    const removed = this.brush3D.undoLast();
    if (!removed) return;
    this.constellations = this.constellations.filter((c) => c.id !== removed.id);
    await this.db.deleteConstellation(removed.id);
    if (this.serverPhotos.isAvailable()) {
      void this.serverPhotos.saveConstellations(this.constellations);
    }
  }

  private async clearConstellations(): Promise<void> {
    const prev = [...this.constellations];
    this.brush3D.clearAll();
    this.constellations = [];
    for (const c of prev) {
      await this.db.deleteConstellation(c.id);
    }
    if (this.serverPhotos.isAvailable()) {
      void this.serverPhotos.saveConstellations([]);
    }
  }

  private onCanvasPointerDown = (e: PointerEvent): void => {
    if (this.brushMode) {
      const pt = this.brush3D.projectClientPoint(
        e.clientX,
        e.clientY,
        this.renderEngine.renderer.domElement,
        this.renderEngine.camera
      );
      if (pt) this.brush3D.startStroke(pt);
      return;
    }

    const now = performance.now();
    this.activePointers.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startTime: now,
    });

    if (this.activePointers.size === 1) {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.multiTouchPeak = 1;
      this.multiTouchStartTime = now;
      this.multiTouchMoved = false;
    } else {
      // Multi-touch gesture in progress: suppress single-tap selection
      this.pointerDownPos = null;
      this.multiTouchPeak = Math.max(this.multiTouchPeak, this.activePointers.size);
    }
  };

  private onCanvasPointerMove = (e: PointerEvent): void => {
    if (this.brushMode) {
      if (!this.brush3D.isDrawing()) return;
      const pt = this.brush3D.projectClientPoint(
        e.clientX,
        e.clientY,
        this.renderEngine.renderer.domElement,
        this.renderEngine.camera
      );
      if (pt) this.brush3D.addPoint(pt);
      return;
    }

    const info = this.activePointers.get(e.pointerId);
    if (!info) return;
    info.lastX = e.clientX;
    info.lastY = e.clientY;
    if (
      this.multiTouchPeak >= 2 &&
      Math.hypot(e.clientX - info.startX, e.clientY - info.startY) > 18
    ) {
      this.multiTouchMoved = true;
    }
  };

  private onCanvasPointerUp = (e: PointerEvent): void => {
    if (this.brushMode) {
      if (this.brush3D.isDrawing()) {
        void this.saveFinishedConstellation();
      }
      return;
    }

    this.activePointers.delete(e.pointerId);

    if (this.multiTouchPeak >= 2) {
      if (this.activePointers.size === 0) {
        const duration = performance.now() - this.multiTouchStartTime;
        const peak = this.multiTouchPeak;
        const moved = this.multiTouchMoved;
        this.multiTouchPeak = 0;
        this.multiTouchMoved = false;
        this.pointerDownPos = null;
        this.lastCanvasTap = null;

        if (!moved && duration < 320 && e.type !== 'pointercancel') {
          if (peak === 2) {
            this.handleTouchTwoFingerTap();
          } else if (peak >= 3) {
            this.beginFireworksCountdown(pickRandomFireworksMode());
          }
        }
      }
      return;
    }

    this.multiTouchPeak = 0;

    if (!this.pointerDownPos || e.type === 'pointercancel') {
      this.pointerDownPos = null;
      return;
    }
    const dist = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y
    );
    this.pointerDownPos = null;
    const tapThreshold = e.pointerType === 'touch' ? 24 : 6;
    if (dist > tapThreshold) return;

    const sc = this.machine.getSnapshot().scene;
    if (sc !== 'TREE' && sc !== 'NEBULA' && sc !== 'SCATTER' && sc !== 'GLOBE') {
      return;
    }

    if (sc !== 'GLOBE') {
      const dom = this.renderEngine.renderer.domElement;
      const giftIdx = this.gifts3D.pickAtScreenPoint(
        e.clientX,
        e.clientY,
        dom,
        this.renderEngine.camera
      );
      if (giftIdx !== null) {
        this.lastCanvasTap = null;
        this.gifts3D.openGift(giftIdx);
        const letter =
          this.settings.giftLetters[giftIdx] ||
          DEFAULT_GIFT_LETTERS[giftIdx] ||
          DEFAULT_GIFT_LETTERS[0];
        this.hud.showGiftLetter(letter);
        return;
      }

      const hitIdx = this.gallery3D.pickAtScreenPoint(
        e.clientX,
        e.clientY,
        dom,
        this.renderEngine.camera,
        e.pointerType === 'touch'
      );
      if (hitIdx !== null) {
        this.lastCanvasTap = null;
        this.machine.dispatch({ type: 'FOCUS_PHOTO', index: hitIdx });
        return;
      }
    }

    // Empty-canvas double-tap cycles Tree -> Nebula -> Scatter -> Tree (or exits Globe)
    const now = performance.now();
    if (
      this.lastCanvasTap &&
      now - this.lastCanvasTap.time < 320 &&
      Math.hypot(e.clientX - this.lastCanvasTap.x, e.clientY - this.lastCanvasTap.y) <= 36
    ) {
      this.lastCanvasTap = null;
      if (sc === 'GLOBE') {
        this.machine.dispatch({ type: 'EXIT_GLOBE' });
      } else {
        this.machine.dispatch({ type: 'TOGGLE_SCENE' });
      }
      return;
    }
    this.lastCanvasTap = { time: now, x: e.clientX, y: e.clientY };
  };

  private handleTouchTwoFingerTap(): void {
    const sc = this.machine.getSnapshot().scene;
    if (sc === 'SCATTER') {
      this.machine.dispatch({ type: 'RESTORE_BASE_SCENE' });
    } else if (sc === 'TREE' || sc === 'NEBULA') {
      this.machine.dispatch({ type: 'SET_SCATTER' });
    } else if (sc === 'GLOBE') {
      this.machine.dispatch({ type: 'EXIT_GLOBE' });
    }
  }

  private async submitWish(text: string): Promise<void> {
    const wish: WishItem = {
      id: `wish_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: text.slice(0, 120),
      createdAt: Date.now(),
    };
    this.wishes.push(wish);
    this.hud.setWishes(this.wishes);
    this.hud.showToast(t(this.settings.locale).toastWishSent);
    // Delay meteor launch briefly so the closed wish modal has faded out completely
    window.setTimeout(() => {
      this.wishingPool.launchWishMeteor();
    }, 180);
    try {
      await this.db.putWish(wish);
      if (this.serverPhotos.isAvailable()) {
        void this.serverPhotos.saveWishes(this.wishes);
      }
    } catch (err) {
      if (err instanceof QuotaExceededStorageError) {
        this.hud.showToast(t(this.settings.locale).toastQuotaError);
      }
    }
  }

  private async deleteWish(id: string): Promise<void> {
    this.wishes = this.wishes.filter((w) => w.id !== id);
    this.hud.setWishes(this.wishes);
    await this.db.deleteWish(id);
    if (this.serverPhotos.isAvailable()) {
      void this.serverPhotos.saveWishes(this.wishes);
    }
  }

  private async exportBackup(): Promise<void> {
    await Promise.all(
      this.userMemories.map(async (item) => {
        if (item.fullImageUrl && !item.fullLoaded) {
          try {
            item.blob = await this.serverPhotos.fetchFullImage(item.fullImageUrl);
            item.fullLoaded = true;
          } catch {
            // Keep existing blob if full fetch fails
          }
        }
      })
    );
    const bundle = await createBackupBundle(
      this.settings,
      this.userMemories,
      this.constellations,
      this.wishes
    );
    const json = JSON.stringify(bundle, null, 2);
    triggerFileDownload(
      new Blob([json], { type: 'application/json' }),
      `christmas-reverie-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
  }

  private async importBackup(file: File): Promise<void> {
    const dict = t(this.settings.locale);
    try {
      const text = await file.text();
      const parsed = validateAndParseBackup(text);

      // Only clear and replace after full schema validation passes (A22)
      await this.db.clearAll();
      this.settings = parsed.settings;
      await this.db.saveSettings(this.settings);

      if (this.serverPhotos.isAvailable()) {
        await this.serverPhotos.clearAll();
      }
      this.userMemories = [];
      for (const m of parsed.memories) {
        if (this.serverPhotos.isAvailable()) {
          await this.serverPhotos.saveMemory(m);
        } else {
          await this.db.putMemory(m);
        }
        this.userMemories.push(m);
      }
      this.constellations = [];
      for (const c of parsed.constellations) {
        await this.db.putConstellation(c);
        this.constellations.push(c);
      }
      this.wishes = [];
      for (const w of parsed.wishes) {
        await this.db.putWish(w);
        this.wishes.push(w);
      }

      this.selectTheme(this.settings.theme);
      await this.updateSettings(this.settings);
      if (this.serverPhotos.isAvailable()) {
        await this.serverPhotos.saveConstellations(this.constellations);
        await this.serverPhotos.saveWishes(this.wishes);
      }
      this.brush3D.loadConstellations(this.constellations);
      this.hud.setWishes(this.wishes);
      await this.refreshMemoriesDisplay();
      this.hud.showToast(dict.toastBackupImported);
    } catch {
      this.hud.showToast(dict.toastBackupInvalid);
    }
  }

  private async exportPoster(): Promise<void> {
    this.renderEngine.renderSnapshot();
    const title =
      this.settings.customTitle.trim() ||
      getHolidayDefaultTitle(this.settings.holidayMode, this.settings.locale);
    const greeting =
      this.settings.greeting.trim() || t(this.settings.locale).defaultGreeting;
    const blob = await capturePosterBlob(
      this.renderEngine.renderer.domElement,
      title,
      greeting,
      THEMES[this.settings.theme].accent
    );
    triggerFileDownload(blob, 'christmas-reverie-poster.png');
    this.hud.showToast(t(this.settings.locale).toastPosterSaved);
  }

  private openFocusedOrFirstPhoto(): void {
    if (this.activeMemories.length === 0) return;
    const sc = this.machine.getSnapshot().scene;
    if (sc === 'INTRO') {
      this.machine.dispatch({ type: 'SKIP_INTRO' });
    } else if (sc === 'GLOBE') {
      this.machine.dispatch({ type: 'EXIT_GLOBE' });
    }
    this.machine.dispatch({ type: 'FOCUS_PHOTO', index: 0 });
  }

  private openOrAdvancePhoto(): void {
    if (this.activeMemories.length === 0) return;
    const snap = this.machine.getSnapshot();
    if (snap.scene === 'PHOTO_FOCUS') {
      this.stepPhoto(1);
    } else {
      this.machine.dispatch({ type: 'FOCUS_PHOTO', index: 0 });
    }
  }

  private stepPhoto(delta: number): void {
    if (this.activeMemories.length === 0) return;
    const cur = this.machine.getSnapshot().focusedPhotoIndex ?? 0;
    const next =
      (cur + delta + this.activeMemories.length) % this.activeMemories.length;
    this.machine.dispatch({ type: 'FOCUS_PHOTO', index: next });
  }

  private beginFireworksCountdown(mode: FireworksMode): void {
    const sc = this.machine.getSnapshot().scene;
    if (sc === 'INTRO') {
      this.machine.dispatch({ type: 'SKIP_INTRO' });
    }
    if (this.machine.getSnapshot().scene === 'FIREWORKS') {
      return;
    }
    // Launch fireworks immediately without countdown
    this.machine.dispatch({ type: 'START_FIREWORKS', mode });
  }

  private cancelFireworks(): void {
    if (this.countdownActive) {
      this.clearCountdown();
    }
    if (this.machine.getSnapshot().scene === 'FIREWORKS') {
      this.fireworks.stop();
      this.machine.dispatch({ type: 'CANCEL_FIREWORKS' });
    }
  }

  private clearCountdown(): void {
    this.countdownActive = false;
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.hud.setCountdown(null);
  }

  private handleEscape(): void {
    if (this.countdownActive) {
      this.cancelFireworks();
      return;
    }
    if (this.hud.isAnyOverlayOpen()) {
      this.hud.closeModals();
      return;
    }
    if (this.brushMode) {
      this.toggleBrushMode(false);
      return;
    }
    const sc = this.machine.getSnapshot().scene;
    if (sc === 'FIREWORKS') {
      this.cancelFireworks();
      return;
    }
    if (sc === 'GLOBE') {
      this.machine.dispatch({ type: 'EXIT_GLOBE' });
      return;
    }
    if (sc === 'PHOTO_FOCUS') {
      this.machine.dispatch({ type: 'CLOSE_FOCUS' });
      return;
    }
    if (this.hud.isDrawerOpen()) {
      this.hud.toggleDrawer(false);
    }
  }

  private async toggleMusic(): Promise<void> {
    this.pendingAutoPlayUnlock = false;
    this.detachEarlyGestureListeners();
    const playing = await this.audio.togglePlay();
    this.userPausedMusic = !playing;
    this.hud.updateSceneUI(
      this.machine.getSnapshot().scene,
      playing,
      this.brushMode
    );
  }

  private async toggleCamera(): Promise<void> {
    if (this.gestureService.getStatus() === 'active') {
      this.gestureService.disable();
    } else {
      await this.gestureService.enable();
    }
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.hud.showToast(t(this.settings.locale).toastFullscreenError);
    }
  }

  private selectTheme(id: ThemeId): void {
    void this.updateSettings({ theme: id });
    const theme = THEMES[id];
    this.scene3D.setTheme(this.renderEngine.scene, theme);
    this.globe3D.applyTheme(theme);
    this.brush3D.applyTheme(theme);
    this.gifts3D.applyTheme(theme);
    this.gallery3D.applyTheme(theme);
    this.fireworks.applyTheme(theme);
    this.meteors.applyTheme(theme);
    this.wishingPool.applyTheme(theme);
    if (this.userMemories.length === 0) {
      void this.refreshMemoriesDisplay();
    }
  }

  private async updateSettings(patch: Partial<AppSettings>): Promise<void> {
    const prevHoliday = this.settings.holidayMode;
    this.settings = { ...this.settings, ...patch };

    if (
      patch.holidayMode &&
      patch.holidayMode !== prevHoliday &&
      patch.greeting === undefined
    ) {
      this.settings.greeting = getHolidayDefaultGreeting(
        patch.holidayMode,
        this.settings.locale
      );
    }

    this.hud.applySettings(this.settings);
    this.cardModal.applyLocale(this.settings.locale);

    if (patch.volume !== undefined) {
      this.audio.setVolume(patch.volume);
    }
    if (patch.muted !== undefined) {
      this.audio.setMuted(patch.muted);
    }
    if (patch.snow !== undefined) {
      const sc = this.machine.getSnapshot().scene;
      this.scene3D.setSnowEnabled(sc === 'GLOBE' ? false : patch.snow);
    }
    if (patch.reducedMotion !== undefined) {
      this.renderEngine.setReducedMotion(patch.reducedMotion);
    }
    if (patch.autoHideHud !== undefined) {
      if (!patch.autoHideHud) {
        this.hud.setHudHidden(false);
      }
      this.resetAutoHideTimer();
    }
    if (patch.giftLetters !== undefined) {
      this.gifts3D.setBoxCount(this.settings.giftLetters.length);
    }
    if (patch.quality !== undefined) {
      this.qualityManager.setConfiguredTier(patch.quality);
    }
    if (patch.randomFireworksEnabled !== undefined) {
      if (patch.randomFireworksEnabled) {
        this.scheduleRandomFireworks(true);
      } else {
        this.clearRandomFireworks();
      }
    }
    if (
      patch.autoOpenMemoryEnabled !== undefined ||
      patch.autoOpenMemoryIntervalSec !== undefined
    ) {
      const sc = this.machine.getSnapshot().scene;
      if (
        this.settings.autoOpenMemoryEnabled &&
        (sc === 'NEBULA' || sc === 'SCATTER')
      ) {
        this.scheduleAutoOpenMemory();
      } else if (!this.settings.autoOpenMemoryEnabled) {
        this.clearAutoOpenMemory();
      }
    }

    try {
      await this.db.saveSettings(this.settings);
    } catch (err) {
      if (err instanceof QuotaExceededStorageError) {
        this.hud.showToast(t(this.settings.locale).toastQuotaError);
      }
    }

    if (this.serverPhotos.isAvailable()) {
      if (this.serverSaveTimer !== null) {
        clearTimeout(this.serverSaveTimer);
      }
      const snapshot = { ...this.settings, giftLetters: [...this.settings.giftLetters] };
      this.serverSaveTimer = window.setTimeout(() => {
        void this.serverPhotos.saveSettings(snapshot);
      }, 250);
    }
  }

  private async handleUploadPhotos(files: FileList): Promise<void> {
    const dict = t(this.settings.locale);
    const list = Array.from(files);
    const total = list.length;
    let added = 0;
    let hadInvalid = false;
    let hitLimit = false;

    for (let i = 0; i < total; i++) {
      const file = list[i];
      if (this.userMemories.length >= MAX_MEMORIES) {
        hitLimit = true;
        break;
      }
      this.hud.setUploadProgress({
        current: i + 1,
        total,
        ratio: i / Math.max(1, total),
      });
      try {
        const mem = await processImageFile(file);
        this.hud.setUploadProgress({
          current: i + 1,
          total,
          ratio: (i + 0.25) / Math.max(1, total),
        });
        if (this.serverPhotos.isAvailable()) {
          await this.serverPhotos.saveMemory(mem, (fileRatio) => {
            this.hud.setUploadProgress({
              current: i + 1,
              total,
              ratio: (i + 0.25 + fileRatio * 0.75) / Math.max(1, total),
            });
          });
        } else {
          await this.db.putMemory(mem);
        }
        this.userMemories.push(mem);
        added++;
      } catch (err) {
        if (err instanceof QuotaExceededStorageError) {
          this.hud.showToast(dict.toastQuotaError);
          break;
        }
        hadInvalid = true;
      }
    }

    if (total > 0) {
      this.hud.setUploadProgress({
        current: total,
        total,
        ratio: 1,
        done: true,
      });
      window.setTimeout(() => this.hud.setUploadProgress(null), 900);
    }

    if (added > 0) {
      await this.refreshMemoriesDisplay();
      this.hud.showToast(dict.toastPhotoAdded);
    }
    if (hitLimit) this.hud.showToast(dict.toastPhotoLimit);
    if (hadInvalid) this.hud.showToast(dict.toastPhotoInvalid);
  }

  private async handleUploadAudio(file: File): Promise<void> {
    try {
      this.pendingAutoPlayUnlock = false;
      this.hud.setAudioUploadProgress({ ratio: 0.05, filename: file.name });
      await this.audio.loadCustomAudio(file);
      if (!this.audio.isPlaying()) {
        await this.audio.play();
      }
      this.hud.updateSceneUI(
        this.machine.getSnapshot().scene,
        this.audio.isPlaying(),
        this.brushMode
      );

      if (!this.serverPhotos.isAvailable()) {
        await this.serverPhotos.checkAvailability();
      }
      if (this.serverPhotos.isAvailable()) {
        try {
          const meta = await this.serverPhotos.uploadAudio(file, (ratio) => {
            this.hud.setAudioUploadProgress({
              ratio: 0.08 + ratio * 0.92,
              filename: file.name,
            });
          });
          this.cloudAudioName = meta.originalName || file.name;
          this.hud.setCloudAudioStatus(this.cloudAudioName, true);
          this.hud.setAudioUploadProgress({
            ratio: 1,
            filename: this.cloudAudioName,
            done: true,
          });
          window.setTimeout(() => this.hud.setAudioUploadProgress(null), 1400);
          await this.updateSettings({ useCustomAudio: true });
          const snapshot = {
            ...this.settings,
            giftLetters: [...this.settings.giftLetters],
          };
          void this.serverPhotos.saveSettings(snapshot).catch(() => {});
          this.hud.showToast(t(this.settings.locale).toastAudioSavedServer);
        } catch {
          this.hud.setAudioUploadProgress(null);
          this.hud.showToast(t(this.settings.locale).toastAudioError);
        }
      } else {
        this.hud.setAudioUploadProgress(null);
      }
    } catch {
      this.hud.setAudioUploadProgress(null);
      this.hud.showToast(t(this.settings.locale).toastAudioError);
    }
  }

  private async saveMemoryNote(
    id: string,
    title: string,
    date: string,
    note: string
  ): Promise<void> {
    const item = this.userMemories.find((m) => m.id === id);
    if (!item) return;
    item.title = title;
    item.date = date;
    item.note = note;
    item.updatedAt = Date.now();
    try {
      await this.db.putMemory(item);
    } catch (err) {
      if (err instanceof QuotaExceededStorageError) {
        this.hud.showToast(t(this.settings.locale).toastQuotaError);
      }
    }
    if (this.serverPhotos.isAvailable()) {
      const prev = this.pendingNoteSaves.get(id);
      if (prev) clearTimeout(prev.timer);
      const timer = window.setTimeout(() => {
        this.pendingNoteSaves.delete(id);
        void this.serverPhotos.updateNote(id, title, date, note).catch(() => {});
      }, 300);
      this.pendingNoteSaves.set(id, { timer, title, date, note });
    }
  }

  private flushPendingNoteSaves(): void {
    if (!this.serverPhotos.isAvailable() || this.pendingNoteSaves.size === 0) {
      return;
    }
    for (const [id, entry] of this.pendingNoteSaves.entries()) {
      clearTimeout(entry.timer);
      void this.serverPhotos
        .updateNote(id, entry.title, entry.date, entry.note)
        .catch(() => {});
    }
    this.pendingNoteSaves.clear();
  }

  private async deleteMemory(id: string): Promise<void> {
    if (this.serverPhotos.isAvailable()) {
      await this.serverPhotos.deleteMemory(id);
    } else {
      await this.db.deleteMemory(id);
    }
    this.userMemories = this.userMemories.filter((m) => m.id !== id);
    await this.refreshMemoriesDisplay();
    this.machine.dispatch({ type: 'CLOSE_FOCUS' });
  }

  private scheduleRefreshMemoriesDisplay(): Promise<void> {
    if (this.refreshMemoriesInFlight) {
      this.refreshMemoriesQueued = true;
      return this.refreshMemoriesInFlight;
    }
    this.refreshMemoriesInFlight = (async () => {
      do {
        this.refreshMemoriesQueued = false;
        await this.refreshMemoriesDisplay();
      } while (this.refreshMemoriesQueued);
    })().finally(() => {
      this.refreshMemoriesInFlight = null;
    });
    return this.refreshMemoriesInFlight;
  }

  private async refreshMemoriesDisplay(): Promise<void> {
    if (this.userMemories.length > 0) {
      this.activeMemories = [...this.userMemories];
    } else {
      this.activeMemories = await generatePlaceholderMemories(
        THEMES[this.settings.theme],
        this.settings.locale
      );
    }
    await this.gallery3D.setMemories(this.activeMemories);
  }

  private async clearAllData(): Promise<void> {
    this.flushPendingNoteSaves();
    await this.db.clearAll();
    if (this.serverPhotos.isAvailable()) {
      await this.serverPhotos.clearAll();
      await this.serverPhotos.saveWishes([]);
      await this.serverPhotos.saveConstellations([]);
      await this.serverPhotos.deleteAudio();
    }
    this.audio.useBuiltInSynth();
    this.cloudAudioName = null;
    this.hud.setCloudAudioStatus(null, false);
    this.userMemories = [];
    this.constellations = [];
    this.wishes = [];
    this.brush3D.clearAll();
    this.hud.setWishes([]);
    this.settings = {
      ...DEFAULT_SETTINGS,
      giftLetters: [...DEFAULT_GIFT_LETTERS],
    };
    this.selectTheme(this.settings.theme);
    await this.updateSettings({
      ...this.settings,
      giftLetters: [...DEFAULT_GIFT_LETTERS],
    });
    await this.refreshMemoriesDisplay();
    this.hud.showToast(t(this.settings.locale).toastDataCleared);
  }

  private renderUnsupportedFallback(): void {
    const dict = t(this.settings.locale);
    const wrap = document.createElement('div');
    wrap.className = 'center-overlay open';
    const card = document.createElement('div');
    card.className = 'dialog-card';
    const h2 = document.createElement('h2');
    h2.textContent = dict.webglErrorTitle;
    const p = document.createElement('p');
    p.textContent = dict.webglErrorDesc;
    card.append(h2, p);
    wrap.appendChild(card);
    this.container.appendChild(wrap);
  }

  private onUserActivity = (): void => {
    if (!this.settings.autoHideHud) return;
    if (this.hud?.isHudHidden()) {
      this.hud.setHudHidden(false);
    }
    this.resetAutoHideTimer();
  };

  private resetAutoHideTimer(): void {
    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
    if (!this.settings.autoHideHud) return;
    this.autoHideTimer = window.setTimeout(() => {
      if (
        !this.settings.autoHideHud ||
        this.brushMode ||
        this.hud.isDrawerOpen() ||
        this.hud.isAnyOverlayOpen() ||
        this.cardModal.isOpen()
      ) {
        this.resetAutoHideTimer();
        return;
      }
      this.hud.setHudHidden(true);
    }, 4500);
  }

  private scheduleRandomFireworks(soon = false): void {
    this.clearRandomFireworks();
    if (!this.settings.randomFireworksEnabled) return;
    const delayMs = soon
      ? 4500 + Math.random() * 2500
      : 12000 + Math.random() * 12000;
    this.randomFireworksTimer = window.setTimeout(() => {
      this.randomFireworksTimer = null;
      if (!this.settings.randomFireworksEnabled) return;
      const sc = this.machine.getSnapshot().scene;
      const busy =
        this.brushMode ||
        this.hud.isDrawerOpen() ||
        this.hud.isAnyOverlayOpen() ||
        this.countdownActive ||
        this.cardModal.isOpen();
      if (!busy && (sc === 'TREE' || sc === 'NEBULA' || sc === 'SCATTER')) {
        this.beginFireworksCountdown(pickRandomFireworksMode());
      } else {
        this.scheduleRandomFireworks(true);
      }
    }, delayMs);
  }

  private clearRandomFireworks(): void {
    if (this.randomFireworksTimer !== null) {
      clearTimeout(this.randomFireworksTimer);
      this.randomFireworksTimer = null;
    }
  }

  private scheduleAutoOpenMemory(): void {
    this.clearAutoOpenMemory();
    if (!this.settings.autoOpenMemoryEnabled) return;
    const sc = this.machine.getSnapshot().scene;
    if (sc !== 'NEBULA' && sc !== 'SCATTER') return;
    const intervalSec = Math.min(
      120,
      Math.max(5, this.settings.autoOpenMemoryIntervalSec || 12)
    );
    this.autoOpenMemoryTimer = window.setTimeout(() => {
      this.autoOpenMemoryTimer = null;
      if (!this.settings.autoOpenMemoryEnabled) return;
      const curScene = this.machine.getSnapshot().scene;
      if (curScene !== 'NEBULA' && curScene !== 'SCATTER') return;
      const blocked =
        this.brushMode ||
        this.hud.isDrawerOpen() ||
        this.hud.isAnyOverlayOpen() ||
        this.countdownActive ||
        this.cardModal.isOpen() ||
        this.activeMemories.length === 0;
      if (blocked) {
        this.scheduleAutoOpenMemory();
        return;
      }
      let idx = Math.floor(Math.random() * this.activeMemories.length);
      if (
        this.activeMemories.length > 1 &&
        idx === this.lastAutoOpenedIndex
      ) {
        idx = (idx + 1) % this.activeMemories.length;
      }
      this.lastAutoOpenedIndex = idx;
      this.isCurrentFocusAutoOpened = true;
      this.machine.dispatch({ type: 'FOCUS_PHOTO', index: idx });
    }, intervalSec * 1000);
  }

  private clearAutoOpenMemory(): void {
    if (this.autoOpenMemoryTimer !== null) {
      clearTimeout(this.autoOpenMemoryTimer);
      this.autoOpenMemoryTimer = null;
    }
  }

  private onBeforeUnload = (): void => {
    this.flushPendingNoteSaves();
  };

  dispose(): void {
    this.flushPendingNoteSaves();
    this.clearRandomFireworks();
    this.clearAutoOpenMemory();
    if (this.gesturePrewarmTimer !== null) {
      clearTimeout(this.gesturePrewarmTimer);
      this.gesturePrewarmTimer = null;
    }
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.detachEarlyGestureListeners();
    this.detachAutoPlayUnlockListeners();
    if (this.serverSaveTimer !== null) {
      clearTimeout(this.serverSaveTimer);
      this.serverSaveTimer = null;
    }
    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
    const dom = this.renderEngine?.renderer?.domElement;
    if (dom) {
      dom.removeEventListener('pointerdown', this.onCanvasPointerDown);
      dom.removeEventListener('pointermove', this.onCanvasPointerMove);
      dom.removeEventListener('pointerup', this.onCanvasPointerUp);
      dom.removeEventListener('pointercancel', this.onCanvasPointerUp);
    }
    window.removeEventListener('pointermove', this.onUserActivity);
    window.removeEventListener('pointerdown', this.onUserActivity);
    window.removeEventListener('keydown', this.onUserActivity);
    window.removeEventListener('touchstart', this.onUserActivity);
    this.clearCountdown();
    this.inputController?.dispose();
    this.gestureService?.dispose();
    this.audio.dispose();
    this.cardModal?.dispose();
    this.hud?.dispose();
    this.wishingPool?.dispose();
    this.meteors?.dispose();
    this.fireworks?.dispose();
    this.gallery3D?.dispose();
    this.gifts3D?.dispose();
    this.brush3D?.dispose();
    this.globe3D?.dispose();
    this.scene3D?.dispose();
    this.renderEngine?.dispose();
    this.db.dispose();
  }
}

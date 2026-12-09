export class AudioManager {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private customObjectUrl: string | null = null;
  private usingCustomTrack = false;
  private gestureUnlocked = false;

  private synthTimer: number | null = null;
  private noteIndex = 0;
  private playing = false;
  private volume = 0.72;
  private muted = false;

  // Original gentle holiday celesta/music-box progression (public-domain intervals)
  private readonly melody = [
    659.25, 659.25, 659.25, 0,
    659.25, 659.25, 659.25, 0,
    659.25, 783.99, 523.25, 587.33,
    659.25, 0, 0, 0,
    698.46, 698.46, 698.46, 698.46,
    698.46, 659.25, 659.25, 659.25,
    659.25, 587.33, 587.33, 659.25,
    587.33, 0, 783.99, 0,
  ];

  private ensureContext(): boolean {
    if (typeof AudioContext === 'undefined') return false;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    return true;
  }

  async togglePlay(): Promise<boolean> {
    if (this.playing) {
      this.pause();
      return false;
    }
    await this.play();
    return this.playing;
  }

  async play(): Promise<void> {
    if (!this.ensureContext()) return;
    const resumePromise =
      this.ctx!.state === 'suspended' ? this.ctx!.resume() : Promise.resolve();

    if (this.usingCustomTrack && this.audioEl) {
      this.stopSynthLoop();
      this.ensureMediaSource();
      // Trigger HTMLAudioElement.play() synchronously within the same gesture tick
      const playPromise = this.audioEl.play();
      await Promise.all([resumePromise, playPromise]);
      this.playing = true;
    } else {
      await resumePromise;
      this.playing = true;
      this.startSynthLoop();
    }
  }

  pause(): void {
    this.playing = false;
    this.stopSynthLoop();
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.min(1, Math.max(0, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  hasCustomTrack(): boolean {
    return Boolean(this.audioEl);
  }

  isUsingCustomTrack(): boolean {
    return this.usingCustomTrack && Boolean(this.audioEl);
  }

  isGestureUnlocked(): boolean {
    return this.gestureUnlocked;
  }

  unlockOnUserGesture(): void {
    if (!this.ensureContext()) return;
    if (this.ctx!.state === 'suspended') {
      void this.ctx!.resume().catch(() => {});
    }
    this.gestureUnlocked = true;

    if (this.usingCustomTrack && this.audioEl) {
      if (!this.playing) {
        void this.play().catch(() => {});
      }
      return;
    }

    if (!this.audioEl) {
      const audio = this.ensureAudioElement();
      this.ensureMediaSource();
      const silentUrl = this.createSilentWavBlobUrl();
      this.revokeCustomObjectUrl();
      this.customObjectUrl = silentUrl;
      audio.loop = false;
      audio.src = silentUrl;
      const p = audio.play();
      void p
        .then(() => {
          if (!this.usingCustomTrack && this.audioEl === audio) {
            audio.pause();
            audio.currentTime = 0;
            this.revokeCustomObjectUrl();
          }
        })
        .catch(() => {
          // Ignore if gesture did not unlock media element
        });
    }
  }

  async loadCustomAudio(file: File): Promise<void> {
    if (file.size <= 0 || file.size > 30 * 1024 * 1024) {
      throw new Error('Audio file exceeds 30MB limit');
    }
    const url = URL.createObjectURL(file);
    try {
      await this.probeAudioUrl(url);
      const audio = this.ensureAudioElement();
      this.revokeCustomObjectUrl();
      this.customObjectUrl = url;
      audio.loop = true;
      audio.preload = 'auto';
      audio.src = url;
      audio.load();
      this.usingCustomTrack = true;
      if (this.playing) {
        await this.play();
      }
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  loadCustomAudioUrl(url: string): void {
    const audio = this.ensureAudioElement();
    this.revokeCustomObjectUrl();
    audio.loop = true;
    audio.preload = 'auto';
    audio.src = url;
    audio.load();
    this.usingCustomTrack = true;

    if (this.playing) {
      void this.play().catch(() => {});
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audioEl) {
      const audio = new Audio();
      audio.loop = true;
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      this.audioEl = audio;
    }
    return this.audioEl;
  }

  private ensureMediaSource(): void {
    if (!this.ctx || !this.masterGain || !this.audioEl || this.mediaSource) {
      return;
    }
    this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
    this.mediaSource.connect(this.masterGain);
  }

  private async probeAudioUrl(url: string): Promise<void> {
    if (!this.ensureContext()) {
      throw new Error('Web Audio unavailable');
    }
    const probe = new Audio();
    probe.src = url;
    probe.preload = 'auto';
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        probe.oncanplay = null;
        probe.oncanplaythrough = null;
        probe.onerror = null;
        probe.src = '';
      };
      const done = () => {
        cleanup();
        resolve();
      };
      probe.oncanplay = done;
      probe.oncanplaythrough = done;
      probe.onerror = () => {
        cleanup();
        reject(new Error('Audio decode failed'));
      };
    });
  }

  private createSilentWavBlobUrl(): string {
    // 44-byte minimal PCM mono WAV with 2 silent samples
    const buf = new ArrayBuffer(48);
    const view = new DataView(buf);
    const writeStr = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i++) {
        view.setUint8(offset + i, s.charCodeAt(i));
      }
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 40, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, 4, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }

  private revokeCustomObjectUrl(): void {
    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
      this.customObjectUrl = null;
    }
  }

  useBuiltInSynth(): void {
    this.usingCustomTrack = false;
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.playing) {
      this.startSynthLoop();
    }
  }

  getEnergy(): number {
    if (!this.playing || !this.analyser || !this.freqBuffer) {
      return 0;
    }
    this.analyser.getByteFrequencyData(this.freqBuffer);
    let sum = 0;
    const bins = Math.min(24, this.freqBuffer.length);
    for (let i = 0; i < bins; i++) {
      sum += this.freqBuffer[i];
    }
    return sum / (bins * 255);
  }

  private startSynthLoop(): void {
    if (this.synthTimer !== null) return;
    const triggerNote = () => {
      if (!this.playing || !this.ctx || !this.masterGain) return;
      const freq = this.melody[this.noteIndex % this.melody.length];
      this.noteIndex++;
      if (freq > 0) {
        this.playCelestaNote(freq);
      }
    };
    triggerNote();
    this.synthTimer = window.setInterval(triggerNote, 360);
  }

  private stopSynthLoop(): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  private playCelestaNote(freq: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now);

    const harmGain = this.ctx.createGain();
    harmGain.gain.setValueAtTime(0.18, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.24, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    osc.connect(env);
    harmonic.connect(harmGain);
    harmGain.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + 0.95);
    harmonic.stop(now + 0.95);
  }

  private cleanupCustomAudio(): void {
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaSource = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    this.revokeCustomObjectUrl();
  }

  dispose(): void {
    this.pause();
    this.cleanupCustomAudio();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

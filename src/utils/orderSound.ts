class OrderSoundEngine {
  private ctx: AudioContext | null = null;
  private queue: string[] = [];
  private isPlaying = false;
  private isMuted = false;
  private isEnabled = false;

  getState() {
    return {
      isEnabled: this.isEnabled,
      isMuted: this.isMuted,
      contextState: this.ctx?.state ?? 'uninitialized',
    };
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.queue = [];
    }
  }

  setEnabledPreference(enabled: boolean) {
    if (!enabled) {
      this.isEnabled = false;
      this.queue = [];
    } else if (this.ctx && this.ctx.state === 'running') {
      this.isEnabled = true;
    }
  }

  async unlockAudio(): Promise<{ ok: boolean; message: string }> {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return { ok: false, message: 'Web Audio API is not supported in this browser.' };
      }

      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (this.ctx.state !== 'running') {
        this.isEnabled = false;
        return {
          ok: false,
          message: 'Browser blocked automatic audio. Please click ENABLE ORDER SOUND again.',
        };
      }

      // Play a brief silent/soft unlock pulse to confirm hardware output is active
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.03);

      this.isEnabled = true;
      return { ok: true, message: 'Order sound notifications active.' };
    } catch {
      this.isEnabled = false;
      return {
        ok: false,
        message: 'Could not unlock audio playback. Please interact with the page and try again.',
      };
    }
  }

  /**
   * Loud, distinctive, short 3-tone ascending carnival chime (C6 -> E6 -> G6)
   * engineered to cut through busy carnival ambient noise without harshness.
   */
  async playThreeToneChime(forcePlay = false): Promise<boolean> {
    if (!forcePlay && (!this.isEnabled || this.isMuted)) {
      return false;
    }

    try {
      if (!this.ctx) {
        const res = await this.unlockAudio();
        if (!res.ok) return false;
      }
      if (!this.ctx) return false;
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      if (this.ctx.state !== 'running') {
        this.isEnabled = false;
        return false;
      }

      const now = this.ctx.currentTime;
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, now);
      compressor.knee.setValueAtTime(10, now);
      compressor.ratio.setValueAtTime(6, now);
      compressor.attack.setValueAtTime(0.003, now);
      compressor.release.setValueAtTime(0.15, now);
      compressor.connect(this.ctx.destination);

      // Distinct 3-tone motif: C6 (1046.5Hz), E6 (1318.5Hz), G6 (1567.98Hz)
      const tones = [
        { freq: 1046.5, start: 0, duration: 0.19 },
        { freq: 1318.51, start: 0.21, duration: 0.19 },
        { freq: 1567.98, start: 0.42, duration: 0.34 },
      ];

      for (const tone of tones) {
        const t0 = now + tone.start;
        const t1 = t0 + tone.duration;

        const oscMain = this.ctx.createOscillator();
        const oscHarmonic = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        oscMain.type = 'triangle';
        oscMain.frequency.setValueAtTime(tone.freq, t0);

        oscHarmonic.type = 'sine';
        oscHarmonic.frequency.setValueAtTime(tone.freq * 2, t0);

        const harmonicGain = this.ctx.createGain();
        harmonicGain.gain.setValueAtTime(0.28, t0);

        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.85, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.45, t0 + tone.duration * 0.55);
        gain.gain.exponentialRampToValueAtTime(0.0001, t1);

        oscMain.connect(gain);
        oscHarmonic.connect(harmonicGain);
        harmonicGain.connect(gain);
        gain.connect(compressor);

        oscMain.start(t0);
        oscHarmonic.start(t0);
        oscMain.stop(t1 + 0.02);
        oscHarmonic.stop(t1 + 0.02);
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 860);
      });
      return true;
    } catch {
      return false;
    }
  }

  enqueueOrderChime(orderId: string) {
    if (!this.isEnabled || this.isMuted) return;
    if (this.queue.includes(orderId)) return;
    this.queue.push(orderId);
    void this.drainQueue();
  }

  private async drainQueue() {
    if (this.isPlaying) return;
    this.isPlaying = true;
    try {
      while (this.queue.length > 0) {
        if (!this.isEnabled || this.isMuted) {
          this.queue = [];
          break;
        }
        this.queue.shift();
        await this.playThreeToneChime(false);
        if (this.queue.length > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, 180));
        }
      }
    } finally {
      this.isPlaying = false;
    }
  }
}

export const orderSoundEngine = new OrderSoundEngine();

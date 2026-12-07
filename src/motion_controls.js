export class MotionController {
  constructor(opts = {}) {
    this.onStroke = typeof opts.onStroke === 'function' ? opts.onStroke : null;
    this.onP2Stroke = typeof opts.onP2Stroke === 'function' ? opts.onP2Stroke : null;
    this.onAimDelta = typeof opts.onAimDelta === 'function' ? opts.onAimDelta : null;
    this.onPullbackChange = typeof opts.onPullbackChange === 'function' ? opts.onPullbackChange : null;
    this.onSpinChange = typeof opts.onSpinChange === 'function' ? opts.onSpinChange : null;
    this.onRoomState = typeof opts.onRoomState === 'function' ? opts.onRoomState : null;
    this.onStatusChange = typeof opts.onStatusChange === 'function' ? opts.onStatusChange : null;

    this.roomId = (opts.roomId || 'default').trim().toLowerCase() || 'default';
    this.role = (opts.role || 'p1').toLowerCase() === 'p2' ? 'p2' : 'p1';
    this.webcamCanvasId = opts.webcamCanvasId || 'webcam-canvas';
    this.webcamCanvas = opts.webcamCanvas || null;
    this.webcamCtx = null;

    // Optical flow & MediaPipe Hands state
    this.flowWidth = 64;
    this.flowHeight = 48;
    this.offscreenCanvas = document.createElement('canvas');
    this.offscreenCanvas.width = this.flowWidth;
    this.offscreenCanvas.height = this.flowHeight;
    this.offscreenCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
    this.prevLuma = new Float32Array(this.flowWidth * this.flowHeight);
    this.motionEnergyMap = new Float32Array(this.flowWidth * this.flowHeight);
    this.hasPrevFrame = false;

    this.videoElem = null;
    this.webcamStream = null;
    this.webcamActive = false;
    this.mpHands = null;
    this._mpLoading = false;
    this._mpBusy = false;
    this.latestHandLandmarks = null;
    this.latestHandSeenAt = 0;
    this._hasNewHandResult = false;
    this._lastVideoTime = -1;

    this.smoothedCentroid = { x: 0.5, y: 0.5 };
    this.motionVector = { vx: 0, vy: 0, mag: 0 };
    this._webcamTrail = [];
    this._webcamPullback = 0;
    this.lastWebcamTriggerMs = 0;

    // Pocket Cue phone polling state
    this.phonePollIntervalMs = Math.max(120, opts.phonePollIntervalMs || 140);
    this.phonePollTimer = null;
    this.phoneState = {
      connected: false,
      lastSeenMs: -1,
      orientation: { pitch: 0, roll: 0, yaw: 0, accelMag: 0, aimDelta: 0, pullback: 0, spinX: 0, spinY: 0 },
      lastSwing: null,
    };
    this.p2PhoneState = {
      connected: false,
      lastSeenMs: -1,
      orientation: { pitch: 0, roll: 0, yaw: 0, accelMag: 0, aimDelta: 0, pullback: 0, spinX: 0, spinY: 0 },
      lastSwing: null,
    };
    this.lastProcessedPhoneSeq = 0;
    this.phonePollInitialized = false;
    this.lastProcessedP2PhoneSeq = 0;
    this.p2PhonePollInitialized = false;

    this.lastVisualStroke = { timestamp: 0, power: 0, source: 'ready' };
    this._rafId = null;
    this._disposed = false;

    this.startPhonePolling();
    this._startHudRenderLoop();
  }

  setRoomConfig({ roomId, role } = {}) {
    if (roomId) {
      this.roomId = String(roomId).trim().toLowerCase() || 'default';
      this.phonePollInitialized = false;
      this.p2PhonePollInitialized = false;
      this.lastProcessedPhoneSeq = 0;
      this.lastProcessedP2PhoneSeq = 0;
    }
    if (role) {
      this.role = String(role).toLowerCase() === 'p2' ? 'p2' : 'p1';
    }
  }

  async _ensureMediaPipeHands() {
    if (this.mpHands || this._mpLoading) return;
    this._mpLoading = true;
    const loadScript = (src) =>
      new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) {
          resolve();
          return;
        }
        const s = document.createElement('script');
        s.src = src;
        s.crossOrigin = 'anonymous';
        s.onload = () => resolve();
        s.onerror = (err) => reject(err);
        document.head.appendChild(s);
      });

    try {
      if (!window.Hands) {
        await loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');
      }
      if (window.Hands) {
        const hands = new window.Hands({
          locateFile: (file) =>
            file.endsWith('.js')
              ? `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
              : `./assets/mediapipe/hands/${file}`,
        });
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 1,
          minDetectionConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
        hands.onResults((res) => {
          this._mpBusy = false;
          if (res && res.multiHandLandmarks && res.multiHandLandmarks.length > 0) {
            this.latestHandLandmarks = res.multiHandLandmarks[0];
            this.latestHandSeenAt = performance.now();
            this._hasNewHandResult = true;
          } else {
            this.latestHandLandmarks = null;
          }
        });
        await hands.initialize();
        this.mpHands = hands;
      }
    } catch (err) {
      console.warn('[MotionController] MediaPipe Hands fallback to Optical Flow:', err);
    } finally {
      this._mpLoading = false;
    }
  }

  async enableWebcam() {
    if (this.webcamActive) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._notifyStatus({ webcam: false, error: 'Camera requires HTTPS' });
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      this.webcamStream = stream;
      if (!this.videoElem) {
        this.videoElem = document.createElement('video');
        this.videoElem.playsInline = true;
        this.videoElem.muted = true;
      }
      this.videoElem.srcObject = stream;
      await this.videoElem.play();
      this.webcamActive = true;
      this.hasPrevFrame = false;
      this.latestHandLandmarks = null;
      this._mpBusy = false;
      this._webcamTrail = [];
      this._ensureMediaPipeHands();
      this._notifyStatus({ webcam: true, phone: this.phoneState.connected, p1Phone: this.phoneState.connected, p2Phone: this.p2PhoneState.connected });
      return true;
    } catch (err) {
      console.warn('[MotionController] Webcam permission denied:', err);
      this.webcamActive = false;
      this._notifyStatus({ webcam: false, error: err?.message || 'Camera denied' });
      return false;
    }
  }

  disableWebcam() {
    if (this.webcamStream) {
      this.webcamStream.getTracks().forEach((t) => t.stop());
      this.webcamStream = null;
    }
    if (this.videoElem) this.videoElem.srcObject = null;
    this.webcamActive = false;
    this.hasPrevFrame = false;
    this.latestHandLandmarks = null;
    this._webcamPullback = 0;
    this._notifyStatus({ webcam: false, phone: this.phoneState.connected, p1Phone: this.phoneState.connected, p2Phone: this.p2PhoneState.connected });
  }

  _processWebcamFrame() {
    if (!this.webcamActive || !this.videoElem || this.videoElem.readyState < 2) return;
    const now = performance.now();
    const videoChanged = this.videoElem.currentTime !== this._lastVideoTime;

    if (videoChanged) {
      this._lastVideoTime = this.videoElem.currentTime;
      if (this.mpHands && !this._mpBusy) {
        this._mpBusy = true;
        this.mpHands.send({ image: this.videoElem }).catch(() => {
          this._mpBusy = false;
        });
      }
    }

    // 1. MediaPipe Hand Tracking Path
    if (this.latestHandLandmarks && now - this.latestHandSeenAt < 260) {
      if (!this._hasNewHandResult) return;
      this._hasNewHandResult = false;
      const lm = this.latestHandLandmarks;
      const wrist = lm[0];
      const mid = lm[9];
      const x = 1 - (wrist.x * 0.45 + mid.x * 0.55);
      const y = wrist.y * 0.45 + mid.y * 0.55;
      this.smoothedCentroid.x = this.smoothedCentroid.x * 0.45 + x * 0.55;
      this.smoothedCentroid.y = this.smoothedCentroid.y * 0.45 + y * 0.55;
      this._pushWebcamSample(this.smoothedCentroid.x, this.smoothedCentroid.y, now, true);
      return;
    }

    // 2. Optical Flow Fallback Path
    if (!videoChanged) return;
    const w = this.flowWidth;
    const h = this.flowHeight;
    const ctx = this.offscreenCtx;
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(this.videoElem, -w, 0, w, h);
    ctx.restore();
    const px = ctx.getImageData(0, 0, w, h).data;
    let totalE = 0, sumX = 0, sumY = 0;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const idx = j * w + i;
        const p4 = idx * 4;
        const luma = (px[p4] * 0.299 + px[p4 + 1] * 0.587 + px[p4 + 2] * 0.114) / 255;
        if (this.hasPrevFrame) {
          const diff = Math.abs(luma - this.prevLuma[idx]);
          const e = diff > 0.11 ? diff : 0;
          this.motionEnergyMap[idx] = this.motionEnergyMap[idx] * 0.45 + e * 0.55;
          if (e > 0.13) {
            totalE += e;
            sumX += (i / w) * e;
            sumY += (j / h) * e;
          }
        }
        this.prevLuma[idx] = luma;
      }
    }
    if (!this.hasPrevFrame) {
      this.hasPrevFrame = true;
      return;
    }
    if (totalE > 3.6) {
      const cx = sumX / totalE;
      const cy = sumY / totalE;
      this.smoothedCentroid.x = this.smoothedCentroid.x * 0.4 + cx * 0.6;
      this.smoothedCentroid.y = this.smoothedCentroid.y * 0.4 + cy * 0.6;
      this._pushWebcamSample(this.smoothedCentroid.x, this.smoothedCentroid.y, now, false);
    } else {
      this.motionVector.vx *= 0.72;
      this.motionVector.vy *= 0.72;
      this.motionVector.mag *= 0.72;
    }
  }

  _pushWebcamSample(x, y, now, isMediaPipe) {
    // Horizontal hand zone gently steers cue aim angle around the cue ball
    const deadzone = 0.11;
    const offset = x - 0.5;
    if (Math.abs(offset) > deadzone && this.onAimDelta) {
      const steer = Math.sign(offset) * Math.min(1, (Math.abs(offset) - deadzone) / 0.35);
      this.onAimDelta(steer * 0.032, 'webcam');
    }

    // Pull hand downward to charge pullback, thrust briskly upward to strike!
    const pull = Math.max(0, Math.min(1, (y - 0.48) / 0.36));
    this._webcamPullback = this._webcamPullback * 0.65 + pull * 0.35;
    if (this._webcamPullback > 0.06 && this.onPullbackChange) {
      this.onPullbackChange(this._webcamPullback, 'webcam');
    }

    this._webcamTrail.push({ x, y, t: now });
    while (this._webcamTrail.length > 6 || (this._webcamTrail.length > 2 && now - this._webcamTrail[0].t > 180)) {
      this._webcamTrail.shift();
    }
    if (this._webcamTrail.length < 2) return;

    const first = this._webcamTrail[0];
    const last = this._webcamTrail[this._webcamTrail.length - 1];
    const dt = Math.max(0.025, (last.t - first.t) / 1000);
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const vx = dx / dt;
    const vy = dy / dt;
    this.motionVector.vx = vx * 0.6;
    this.motionVector.vy = vy * 0.6;
    this.motionVector.mag = Math.hypot(this.motionVector.vx, this.motionVector.vy);

    // Upward cue thrust gesture fires the shot with speed-mapped power!
    const thrustThresh = isMediaPipe ? -0.95 : -1.25;
    if (vy < thrustThresh && Math.abs(vy) > Math.abs(vx) * 1.15 && now - this.lastWebcamTriggerMs > 650) {
      this.lastWebcamTriggerMs = now;
      this._webcamTrail = [last];
      const power = Math.max(0.24, Math.min(1.0, Math.abs(vy) / 2.6));
      this._webcamPullback = 0;
      this.lastVisualStroke = { timestamp: now, power, source: 'webcam' };
      if (this.onStroke) {
        this.onStroke({ role: this.role, source: 'webcam', power });
      }
    }
  }

  startPhonePolling() {
    if (this.phonePollTimer) return;
    const poll = async () => {
      let ok = false;
      if (!this._disposed) {
        try {
          const qs = `?room=${encodeURIComponent(this.roomId || 'default')}&role=${encodeURIComponent(this.role || 'p1')}&touch=1`;
          const res = await fetch(`/api/match/state${qs}`, { cache: 'no-store' });
          if (res.ok) {
            ok = true;
            const data = await res.json();
            if (this.onRoomState) this.onRoomState(data);

            const p1 = data.p1 || data;
            const p2 = data.p2 || null;
            const prevP1 = this.phoneState.connected;
            const prevP2 = this.p2PhoneState.connected;

            this.phoneState.connected = Boolean(p1?.connected);
            this.phoneState.lastSeenMs = Number(p1?.lastSeenMs ?? -1);
            if (p2) {
              this.p2PhoneState.connected = Boolean(p2.connected);
              this.p2PhoneState.lastSeenMs = Number(p2.lastSeenMs ?? -1);
            }

            const activeRacket = this.role === 'p2' && p2 ? p2 : p1;
            if (activeRacket?.orientation) {
              const o = activeRacket.orientation;
              this.phoneState.orientation = {
                pitch: Number(o.pitch || 0),
                roll: Number(o.roll || 0),
                yaw: Number(o.yaw || 0),
                accelMag: Number(o.accelMag || 0),
                aimDelta: Number(o.aimDelta || 0),
                pullback: Number(o.pullback || 0),
                spinX: Number(o.spinX || 0),
                spinY: Number(o.spinY || 0),
              };
              // Stream live phone aim tilt & spin pad updates
              if (activeRacket.connected) {
                const rollSteer = Math.abs(o.roll || 0) > 8 ? Math.max(-1, Math.min(1, (o.roll || 0) / 38)) * 0.025 : 0;
                const combinedAim = Number(o.aimDelta || 0) + rollSteer;
                if (Math.abs(combinedAim) > 0.0005 && this.onAimDelta) {
                  this.onAimDelta(combinedAim, 'phone', this.role);
                }
                if (Number(o.pullback || 0) > 0.02 && this.onPullbackChange) {
                  this.onPullbackChange(Number(o.pullback), 'phone', this.role);
                }
                if (typeof o.spinX === 'number' && typeof o.spinY === 'number' && o.hasSpin && this.onSpinChange) {
                  this.onSpinChange(o.spinX, o.spinY, 'phone', this.role);
                }
              }
            }

            const anyPhone = this.phoneState.connected || this.p2PhoneState.connected;
            if (prevP1 !== this.phoneState.connected || prevP2 !== this.p2PhoneState.connected) {
              this._notifyStatus({
                webcam: this.webcamActive,
                phone: anyPhone,
                p1Phone: this.phoneState.connected,
                p2Phone: this.p2PhoneState.connected,
              });
            }

            // Process P1 stroke events
            if (p1?.lastSwing && typeof p1.lastSwing.seq === 'number') {
              const seq = p1.lastSwing.seq;
              if (!this.phonePollInitialized) {
                this.phonePollInitialized = true;
                const age = Date.now() - Number(p1.lastSwing.serverTimeMs || 0);
                this.lastProcessedPhoneSeq = age < 1400 ? seq - 1 : seq;
              }
              if (seq > this.lastProcessedPhoneSeq) {
                this.lastProcessedPhoneSeq = seq;
                this._handleIncomingPhoneEvent(p1.lastSwing, 'p1');
              }
            } else if (!this.phonePollInitialized) {
              this.phonePollInitialized = true;
              this.lastProcessedPhoneSeq = 0;
            }

            // Process P2 stroke events
            if (p2?.lastSwing && typeof p2.lastSwing.seq === 'number') {
              const seq = p2.lastSwing.seq;
              if (!this.p2PhonePollInitialized) {
                this.p2PhonePollInitialized = true;
                const age = Date.now() - Number(p2.lastSwing.serverTimeMs || 0);
                this.lastProcessedP2PhoneSeq = age < 1400 ? seq - 1 : seq;
              }
              if (seq > this.lastProcessedP2PhoneSeq) {
                this.lastProcessedP2PhoneSeq = seq;
                this._handleIncomingPhoneEvent(p2.lastSwing, 'p2');
              }
            } else if (!this.p2PhonePollInitialized) {
              this.p2PhonePollInitialized = true;
              this.lastProcessedP2PhoneSeq = 0;
            }
          }
        } catch (err) {
          ok = false;
        }
      }
      return ok;
    };

    const gen = (this._phonePollGen = (this._phonePollGen || 0) + 1);
    const loop = async () => {
      if (gen !== this._phonePollGen || this._disposed || !this.phonePollTimer) return;
      const ok = await poll();
      if (gen !== this._phonePollGen || this._disposed || !this.phonePollTimer) return;
      this._phonePollBackoffMs = ok ? 0 : Math.min(8000, Math.max(1000, (this._phonePollBackoffMs || 0) * 2));
      const delay = this._phonePollBackoffMs || (this.roomId === 'default' ? 1000 : this.phonePollIntervalMs);
      this.phonePollTimer = setTimeout(loop, delay);
    };
    this._phonePollBackoffMs = 0;
    this.phonePollTimer = setTimeout(loop, 0);
  }

  _handleIncomingPhoneEvent(ev, role) {
    const power = Math.max(0.14, Math.min(1.0, Number(ev.power ?? ((Number(ev.speed || 1.1) - 0.5) / 1.15))));
    const payload = {
      role,
      source: ev.source || 'phone',
      action: ev.action || (ev.type === 'toss' ? 'confirm' : 'stroke'),
      power,
      aimDelta: Number(ev.aimDelta ?? ev.angleX ?? 0),
      spinX: typeof ev.spinX === 'number' ? ev.spinX : null,
      spinY: typeof ev.spinY === 'number' ? ev.spinY : null,
    };
    this.lastVisualStroke = { timestamp: performance.now(), power, source: 'phone' };
    if (role === 'p2') {
      if (this.onP2Stroke) this.onP2Stroke(payload);
    } else {
      if (this.onStroke) this.onStroke(payload);
    }
  }

  sendP2Action(payload = {}) {
    return fetch(`/api/racket/swing?room=${encodeURIComponent(this.roomId)}&role=p2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room: this.roomId,
        role: 'p2',
        type: 'swing',
        action: payload.action || 'stroke',
        power: payload.power ?? 0.6,
        speed: 0.5 + (payload.power ?? 0.6) * 1.15,
        aimDelta: payload.aimDelta ?? 0,
        spinX: payload.spinX ?? 0,
        spinY: payload.spinY ?? 0,
        source: payload.source || 'desktop_p2',
      }),
    }).catch(() => {});
  }

  stopPhonePolling() {
    this._phonePollGen = (this._phonePollGen || 0) + 1;
    if (this.phonePollTimer) {
      clearTimeout(this.phonePollTimer);
      this.phonePollTimer = null;
    }
  }

  triggerHapticFeedback({ kind = 'hit', grade = 'NICE SHOT', shotType = 'POOL', speedKmh = 42, intensity = 1, role = null } = {}) {
    const targetRole = role || this.role || 'p1';
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        if (kind === 'foul') navigator.vibrate([25, 45, 25]);
        else if (kind === 'pocket') navigator.vibrate([35, 25, 65]);
        else navigator.vibrate([Math.round(24 * Math.min(1.6, intensity))]);
      } catch {}
    }
    if (this.roomId === 'default') return;
    fetch('/api/racket/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room: this.roomId,
        role: targetRole,
        kind,
        grade,
        shotType,
        speedKmh: Math.round(Number(speedKmh || 40)),
        intensity: Number(intensity || 1),
      }),
    }).catch(() => {});
  }

  _startHudRenderLoop() {
    const loop = () => {
      if (this._disposed) return;
      if (this.webcamActive) this._processWebcamFrame();
      if (!this.webcamCanvas) {
        this.webcamCanvas = document.getElementById(this.webcamCanvasId);
        if (this.webcamCanvas) this.webcamCtx = this.webcamCanvas.getContext('2d');
      }
      if (this.webcamCanvas && this.webcamCtx && this.webcamActive) {
        this._drawWebcamOverlay(this.webcamCtx, this.webcamCanvas.width, this.webcamCanvas.height);
      }
      this._rafId = requestAnimationFrame(loop);
    };
    this._rafId = requestAnimationFrame(loop);
  }

  _drawWebcamOverlay(ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    if (this.videoElem && this.videoElem.readyState >= 2) {
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(this.videoElem, -w, 0, w, h);
      ctx.restore();
    }

    const now = performance.now();
    // Draw hand landmarks or motion energy
    if (this.latestHandLandmarks && now - this.latestHandSeenAt < 260) {
      const lm = this.latestHandLandmarks;
      ctx.fillStyle = '#4eff7a';
      for (const pt of lm) {
        ctx.beginPath();
        ctx.arc((1 - pt.x) * w, pt.y * h, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Center aim crosshair & cue thrust indicator
    const cx = this.smoothedCentroid.x * w;
    const cy = this.smoothedCentroid.y * h;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();

    ctx.strokeStyle = '#ffea28';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.stroke();

    // Pullback bar
    const p = this._webcamPullback;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(6, h - 10, w - 12, 5);
    ctx.fillStyle = p > 0.7 ? '#ffea28' : '#25a8f5';
    ctx.fillRect(6, h - 10, (w - 12) * p, 5);
  }

  _notifyStatus(st) {
    if (this.onStatusChange) this.onStatusChange(st);
  }

  dispose() {
    this._disposed = true;
    this.disableWebcam();
    this.stopPhonePolling();
    if (this._rafId) cancelAnimationFrame(this._rafId);
  }
}

export default MotionController;

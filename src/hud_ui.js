import { renderAllHudMiiAvatars } from './mii_avatars.js';

const BALL_HEX = {
  1: '#f5c71a',
  2: '#1d56d8',
  3: '#e12d24',
  4: '#6e2cc4',
  5: '#f36d1c',
  6: '#178c49',
  7: '#8f1f2b',
  8: '#181c22',
  9: '#f5c71a',
  10: '#1d56d8',
  11: '#e12d24',
  12: '#6e2cc4',
  13: '#f36d1c',
  14: '#178c49',
  15: '#8f1f2b',
};

export class HudUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.bannerTimer = null;
    this.selectedRacksToWin = 2;
    this.selectedDifficulty = 'casual';
    this.currentRoomId = 'default';
    this.currentTunnelUrl = window.location.origin;
    this.playerRole = 'p1';
    this._lastRoomStatus = {};
    this._lastOtherReady = false;
    this._currentPhase = 'TITLE';
    this._isBreakShot = true;
    this._currentPower = 0;
    this._draggingPower = false;
    this._draggingSpin = false;
    this._spinX = 0;
    this._spinY = 0;

    // Modals
    this.elTitleModal = document.getElementById('title-modal');
    this.elCompanionModal = document.getElementById('companion-modal');
    this.elVictoryModal = document.getElementById('victory-modal');

    // Scoreboard & Ball Trays
    this.elGamesPlayer = document.getElementById('games-pill-player');
    this.elGamesOpponent = document.getElementById('games-pill-opponent');
    this.elScorePlayer = document.getElementById('score-player-text');
    this.elScoreOpponent = document.getElementById('score-opponent-text');
    this.elTurnStatus = document.getElementById('turn-status-text');
    this.elPlayerTurnBox = document.getElementById('player-turn-box');
    this.elOpponentTurnBox = document.getElementById('opponent-turn-box');
    this.elPlayerGroupLabel = document.getElementById('player-group-label');
    this.elOpponentGroupLabel = document.getElementById('opponent-group-label');
    this.elOpponentNameLabel = document.getElementById('opponent-name-label');
    this.elPlayerBallTray = document.getElementById('player-ball-tray');
    this.elOpponentBallTray = document.getElementById('opponent-ball-tray');

    // Presence, Banners & Replay
    this.elOpponentPresencePill = document.getElementById('opponent-presence-pill');
    this.elOpponentPresenceText = document.getElementById('opponent-presence-text');
    this.elBannerLayer = document.getElementById('center-banner-layer');
    this.elBannerText = document.getElementById('center-banner-text');
    this.elBannerSub = document.getElementById('center-banner-sub');
    this.elReplayBadge = document.getElementById('replay-badge');

    // Power Gauge & Spin Pad
    this.elGaugeModeTitle = document.getElementById('gauge-mode-title');
    this.elGaugeSpeedReadout = document.getElementById('gauge-speed-readout');
    this.elPowerTrack = document.getElementById('power-bar-track');
    this.elPowerFill = document.getElementById('power-bar-fill');
    this.elPowerThumb = document.getElementById('power-bar-thumb');
    this.elQuickShootBtn = document.getElementById('btn-quick-shoot');
    this.elSpinPad = document.getElementById('spin-ball-pad');
    this.elSpinDot = document.getElementById('spin-tip-dot');
    this.elSpinReadout = document.getElementById('spin-readout');
    this.elSpinReset = document.getElementById('btn-spin-reset');

    // Bottom Dock Status Controls
    this.elAudioDot = document.getElementById('audio-status-dot');
    this.elAudioLabel = document.getElementById('audio-track-label');
    this.elCameraLabel = document.getElementById('camera-mode-label');
    this.elWebcamPip = document.getElementById('webcam-pip-card');
    this.elWebcamDot = document.getElementById('webcam-status-dot');
    this.elPhoneDot = document.getElementById('phone-status-dot');
    this.elPhoneLabel = document.getElementById('phone-status-label');

    renderAllHudMiiAvatars();
    this._bindEvents();
    this._initUrlParamsState();
    this.setSpinIndicator(0, 0);
  }

  _initUrlParamsState() {
    const params = new URLSearchParams(window.location.search);
    const room = (params.get('room') || '').trim().toUpperCase();
    const role = (params.get('role') || 'p1').trim().toLowerCase() === 'p2' ? 'p2' : 'p1';
    const mode = (params.get('mode') || params.get('difficulty') || '').toLowerCase();
    this.playerRole = role;

    if (room && room !== 'DEFAULT') {
      this.currentRoomId = room;
      this._setDifficultySelection('1v1', { notify: false });
    } else if (['casual', 'pro', '1v1'].includes(mode)) {
      this._setDifficultySelection(mode, { notify: false });
    }

    if (role === 'p2') {
      const youTag = document.querySelector('.you-tag');
      if (youTag) youTag.textContent = 'Player 1';
      const oppTag = document.getElementById('setup-opponent-label');
      if (oppTag) oppTag.textContent = 'You';
    }

    this.updateMultiplayerRoomInfo({
      roomId: this.currentRoomId,
      tunnelUrl: this.currentTunnelUrl,
      role: this.playerRole,
    });
  }

  _setDifficultySelection(diff, { notify = true } = {}) {
    const clean = ['casual', 'pro', '1v1'].includes(diff) ? diff : 'casual';
    this.selectedDifficulty = clean;

    document.querySelectorAll('#difficulty-mode-group .wii-green-choice').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.difficulty === clean);
    });

    const lengthSection = document.getElementById('match-length-section');
    if (clean === '1v1') {
      if (lengthSection) lengthSection.classList.add('hidden');
      this.selectedRacksToWin = 1;
      this.configureRackBubbles(1);
      if (notify) this.callbacks.onSelectMatchLength?.(1);
    } else {
      if (lengthSection) lengthSection.classList.remove('hidden');
      const selectedBtn = document.querySelector('#match-length-group .wii-green-choice.selected');
      const totalRacks = parseInt(selectedBtn?.dataset?.games || '3', 10);
      this.selectedRacksToWin = Math.ceil(totalRacks / 2);
      this.configureRackBubbles(this.selectedRacksToWin);
      if (notify) this.callbacks.onSelectMatchLength?.(this.selectedRacksToWin);
    }

    const oppSetupLabel = document.getElementById('setup-opponent-label');
    if (oppSetupLabel && this.playerRole !== 'p2') {
      oppSetupLabel.textContent = clean === '1v1' ? 'Player 2' : clean === 'pro' ? 'Matt (Pro)' : 'Club AI';
    }

    this.updateOpponentPresence(this._lastRoomStatus || {});
    if (notify) this.callbacks.onSelectDifficulty?.(clean);
  }

  _bindEvents() {
    // Difficulty selection
    document.querySelectorAll('#difficulty-mode-group .wii-green-choice').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._setDifficultySelection(btn.dataset.difficulty || 'casual', { notify: true });
      });
    });

    // Match length (racks) selection
    const lengthButtons = document.querySelectorAll('#match-length-group .wii-green-choice');
    lengthButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        lengthButtons.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        const totalRacks = parseInt(btn.dataset.games || '3', 10);
        this.selectedRacksToWin = Math.ceil(totalRacks / 2);
        this.configureRackBubbles(this.selectedRacksToWin);
        this.callbacks.onSelectMatchLength?.(this.selectedRacksToWin);
      });
    });

    // Start match
    document.getElementById('btn-start-match')?.addEventListener('click', () => {
      this.hideTitleModal();
      this.callbacks.onStartMatch?.({
        racksToWin: this.selectedRacksToWin,
        difficulty: this.selectedDifficulty,
      });
    });

    // Utility buttons
    document.getElementById('btn-audio-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleAudio?.();
    });

    document.getElementById('btn-camera-cycle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCycleCamera?.();
    });

    document.getElementById('btn-replay-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleReplay?.();
    });

    document.getElementById('btn-webcam-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleWebcam?.();
    });

    document.getElementById('btn-phone-racket')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openMultiplayerModal();
    });

    document.getElementById('btn-close-companion')?.addEventListener('click', () => {
      this.elCompanionModal?.classList.add('hidden');
    });

    // Victory actions
    document.getElementById('btn-play-again')?.addEventListener('click', () => {
      this.hideVictoryModal();
      this.callbacks.onPlayAgain?.();
    });

    document.getElementById('btn-return-title')?.addEventListener('click', () => {
      this.hideVictoryModal();
      this.showTitleModal();
    });

    // Interactive Cue-Ball Spin / English Pad
    if (this.elSpinPad) {
      const updateSpinFromEvent = (e) => {
        const rect = this.elSpinPad.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const radius = rect.width * 0.44;
        let dx = (e.clientX - cx) / radius;
        let dy = -(e.clientY - cy) / radius; // Up = positive Follow/Topspin
        const mag = Math.hypot(dx, dy);
        if (mag > 0.9) {
          dx = (dx / mag) * 0.9;
          dy = (dy / mag) * 0.9;
        }
        if (mag < 0.09) {
          dx = 0;
          dy = 0;
        }
        this.setSpinIndicator(dx, dy);
        this.callbacks.onSpinChange?.(dx, dy);
      };

      this.elSpinPad.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this._draggingSpin = true;
        try {
          this.elSpinPad.setPointerCapture(e.pointerId);
        } catch {}
        updateSpinFromEvent(e);
      });

      this.elSpinPad.addEventListener('pointermove', (e) => {
        if (!this._draggingSpin) return;
        e.stopPropagation();
        updateSpinFromEvent(e);
      });

      const endSpinDrag = (e) => {
        if (!this._draggingSpin) return;
        e.stopPropagation();
        this._draggingSpin = false;
      };
      this.elSpinPad.addEventListener('pointerup', endSpinDrag);
      this.elSpinPad.addEventListener('pointercancel', endSpinDrag);

      this.elSpinPad.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.setSpinIndicator(0, 0);
        this.callbacks.onSpinChange?.(0, 0);
      });
    }

    this.elSpinReset?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setSpinIndicator(0, 0);
      this.callbacks.onSpinChange?.(0, 0);
    });

    // Interactive Power Bar (drag to set power, release to strike)
    if (this.elPowerTrack) {
      const calcPower = (e) => {
        const rect = this.elPowerTrack.getBoundingClientRect();
        return Math.max(0.08, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      };

      this.elPowerTrack.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (this._currentPhase === 'BALL_IN_HAND') {
          this.callbacks.onQuickShoot?.(0.5);
          return;
        }
        this._draggingPower = true;
        try {
          this.elPowerTrack.setPointerCapture(e.pointerId);
        } catch {}
        const p = calcPower(e);
        this._currentPower = p;
        this.updatePowerGauge({
          power: p,
          label: 'RELEASE TO STRIKE',
          readout: `${Math.round(p * 100)}% POWER`,
        });
      });

      this.elPowerTrack.addEventListener('pointermove', (e) => {
        if (!this._draggingPower) return;
        e.stopPropagation();
        const p = calcPower(e);
        this._currentPower = p;
        this.updatePowerGauge({
          power: p,
          label: 'RELEASE TO STRIKE',
          readout: `${Math.round(p * 100)}% POWER`,
        });
      });

      const releasePower = (e) => {
        if (!this._draggingPower) return;
        e.stopPropagation();
        this._draggingPower = false;
        const p = calcPower(e);
        this.callbacks.onQuickShoot?.(p);
      };
      this.elPowerTrack.addEventListener('pointerup', releasePower);
      this.elPowerTrack.addEventListener('pointercancel', () => {
        this._draggingPower = false;
      });
    }

    // Quick Shoot / Confirm Ball button
    this.elQuickShootBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const power = this._currentPower > 0.16 ? this._currentPower : this._isBreakShot ? 0.9 : 0.65;
      this.callbacks.onQuickShoot?.(power);
    });
  }

  async openMultiplayerModal() {
    if (!this.elCompanionModal) return;
    if ((!this.currentRoomId || this.currentRoomId === 'default') && this.callbacks.onEnsureRoom) {
      try {
        const res = await this.callbacks.onEnsureRoom();
        if (res?.roomId) this.currentRoomId = String(res.roomId).toUpperCase();
      } catch {}
    }
    try {
      const resp = await fetch(`/api/tunnel/status?room=${encodeURIComponent(this.currentRoomId)}`, { cache: 'no-store' });
      if (resp.ok) {
        const data = await resp.json();
        if (data.tunnelUrl) this.currentTunnelUrl = data.tunnelUrl;
      }
    } catch {}

    this.updateMultiplayerRoomInfo({
      roomId: this.currentRoomId,
      tunnelUrl: this.currentTunnelUrl,
    });
    this.elCompanionModal.classList.remove('hidden');
  }

  hideTitleModal() {
    document.documentElement.classList.add('autoplay-mode');
    if (this.elTitleModal) {
      this.elTitleModal.classList.add('hidden');
      this.elTitleModal.style.display = 'none';
    }
  }

  showTitleModal() {
    document.documentElement.classList.remove('autoplay-mode');
    if (this.elTitleModal) {
      this.elTitleModal.classList.remove('hidden');
      this.elTitleModal.style.display = 'flex';
    }
  }

  hideVictoryModal() {
    this.elVictoryModal?.classList.add('hidden');
  }

  showVictoryModal({ playerWon, playerRacks = 0, opponentRacks = 0 }) {
    if (!this.elVictoryModal) return;
    const banner = document.getElementById('victory-result-banner');
    const scoreEl = document.getElementById('victory-match-score');
    const ratingEl = document.getElementById('skill-rating-value');

    if (banner) {
      banner.textContent = playerWon ? 'YOU WIN!' : 'TRY AGAIN!';
      banner.style.color = playerWon ? '#eab308' : '#0284c7';
    }
    if (scoreEl) {
      scoreEl.textContent = `Final Racks: ${playerRacks} - ${opponentRacks}`;
    }
    if (ratingEl) {
      ratingEl.textContent = String(playerWon ? 1165 : 1015);
    }
    this._drawSkillGraph(Boolean(playerWon));
    this.elVictoryModal.classList.remove('hidden');
  }

  _drawSkillGraph(playerWon) {
    const canvas = document.getElementById('skill-graph-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#f4f9fc';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#d7e6f0';
    ctx.lineWidth = 1;
    for (let y = 26; y < h; y += 34) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const proY = h * 0.56;
    ctx.strokeStyle = '#8aa4b8';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, proY);
    ctx.lineTo(w, proY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#536f85';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('PRO 1000', 8, proY - 6);

    const pts = playerWon ? [0.76, 0.67, 0.57, 0.44, 0.22] : [0.76, 0.67, 0.57, 0.52, 0.56];
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((v, idx) => {
      const x = 24 + (idx / (pts.length - 1)) * (w - 48);
      const y = h * v;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const endX = w - 24;
    const endY = h * pts[pts.length - 1];
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(endX, endY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  configureRackBubbles(racksToWin = 2) {
    [this.elGamesPlayer, this.elGamesOpponent].forEach((container) => {
      if (!container) return;
      container.querySelectorAll('.game-bubble').forEach((bubble, idx) => {
        bubble.classList.toggle('hidden', idx >= Math.max(1, racksToWin));
      });
    });
  }

  _renderBallTray(container, ballIds, remainingSet, showEight = false, eightRemaining = true) {
    if (!container) return;
    const list = showEight ? [...ballIds, 8] : ballIds;
    const key = list.map((id) => `${id}:${id === 8 ? (eightRemaining ? 1 : 0) : remainingSet.has(id) ? 1 : 0}`).join(',');
    if (container.dataset.trayKey === key) return;
    container.dataset.trayKey = key;

    container.innerHTML = '';
    for (const id of list) {
      const alive = id === 8 ? eightRemaining : remainingSet.has(id);
      const isStripe = id >= 9;
      const chip = document.createElement('span');
      chip.className = `pool-ball-dot${isStripe ? ' is-stripe' : ''}${id === 8 ? ' is-eight' : ''}${alive ? '' : ' is-pocketed'}`;
      chip.style.setProperty('--ball-color', BALL_HEX[id] || '#181c22');
      chip.textContent = String(id);
      chip.title = `Ball ${id}`;
      container.appendChild(chip);
    }
  }

  updatePoolScoreboard({
    playerRacks = 0,
    opponentRacks = 0,
    racksToWin = 2,
    currentTurn = 'player',
    tableGroup = { player: null, opponent: null },
    remainingSolids = [1, 2, 3, 4, 5, 6, 7],
    remainingStripes = [9, 10, 11, 12, 13, 14, 15],
    eightRemaining = true,
    phase = 'AIMING',
    isBreakShot = false,
    opponentName = 'Club AI',
  } = {}) {
    this._currentPhase = phase;
    this._isBreakShot = isBreakShot;

    if (this.elScorePlayer) this.elScorePlayer.textContent = String(playerRacks);
    if (this.elScoreOpponent) this.elScoreOpponent.textContent = String(opponentRacks);

    this.configureRackBubbles(racksToWin);
    this.elGamesPlayer?.querySelectorAll('.game-bubble').forEach((el, idx) => {
      el.classList.toggle('won', idx < playerRacks);
    });
    this.elGamesOpponent?.querySelectorAll('.game-bubble').forEach((el, idx) => {
      el.classList.toggle('won', idx < opponentRacks);
    });

    if (this.elOpponentNameLabel) {
      this.elOpponentNameLabel.textContent = opponentName;
    }

    const playerActive = currentTurn === 'player';
    this.elPlayerTurnBox?.classList.toggle('active-turn', playerActive);
    this.elOpponentTurnBox?.classList.toggle('active-turn', !playerActive);

    if (this.elTurnStatus) {
      if (phase === 'BALL_IN_HAND') {
        this.elTurnStatus.textContent = playerActive ? 'BALL IN HAND' : `${opponentName.toUpperCase()} PLACING`;
      } else if (isBreakShot && phase !== 'SIMULATING') {
        this.elTurnStatus.textContent = playerActive ? 'YOUR BREAK' : `${opponentName.toUpperCase()} BREAK`;
      } else if (phase === 'SIMULATING') {
        this.elTurnStatus.textContent = 'SHOT IN PLAY';
      } else {
        this.elTurnStatus.textContent = playerActive ? 'YOUR TURN' : `${opponentName.toUpperCase()} TURN`;
      }
    }

    const solidsSet = new Set(remainingSolids);
    const stripesSet = new Set(remainingStripes);
    const pGrp = tableGroup?.player || null;
    const oGrp = tableGroup?.opponent || null;

    if (this.elPlayerGroupLabel) {
      if (!pGrp) this.elPlayerGroupLabel.textContent = 'OPEN';
      else if (pGrp === 'solids') this.elPlayerGroupLabel.textContent = remainingSolids.length ? 'SOLIDS' : '8-BALL';
      else this.elPlayerGroupLabel.textContent = remainingStripes.length ? 'STRIPES' : '8-BALL';
    }
    if (this.elOpponentGroupLabel) {
      if (!oGrp) this.elOpponentGroupLabel.textContent = 'OPEN';
      else if (oGrp === 'solids') this.elOpponentGroupLabel.textContent = remainingSolids.length ? 'SOLIDS' : '8-BALL';
      else this.elOpponentGroupLabel.textContent = remainingStripes.length ? 'STRIPES' : '8-BALL';
    }

    if (pGrp === 'stripes') {
      this._renderBallTray(this.elPlayerBallTray, [9, 10, 11, 12, 13, 14, 15], stripesSet, remainingStripes.length === 0, eightRemaining);
      this._renderBallTray(this.elOpponentBallTray, [1, 2, 3, 4, 5, 6, 7], solidsSet, remainingSolids.length === 0, eightRemaining);
    } else {
      this._renderBallTray(this.elPlayerBallTray, [1, 2, 3, 4, 5, 6, 7], solidsSet, pGrp === 'solids' && remainingSolids.length === 0, eightRemaining);
      this._renderBallTray(this.elOpponentBallTray, [9, 10, 11, 12, 13, 14, 15], stripesSet, oGrp === 'stripes' && remainingStripes.length === 0, eightRemaining);
    }

    if (this.elQuickShootBtn) {
      if (phase === 'BALL_IN_HAND') {
        this.elQuickShootBtn.textContent = 'Place Ball';
        this.elQuickShootBtn.classList.add('is-place-mode');
      } else {
        this.elQuickShootBtn.textContent = isBreakShot ? 'Break 🎱' : 'Strike 🎱';
        this.elQuickShootBtn.classList.remove('is-place-mode');
      }
      this.elQuickShootBtn.disabled = phase === 'SIMULATING' || phase === 'SHOOTING' || !playerActive;
    }
  }

  setSpinIndicator(sx = 0, sy = 0) {
    this._spinX = Math.max(-1, Math.min(1, sx));
    this._spinY = Math.max(-1, Math.min(1, sy));

    if (this.elSpinDot) {
      const px = 50 + this._spinX * 36;
      const py = 50 - this._spinY * 36;
      this.elSpinDot.style.left = `${px.toFixed(1)}%`;
      this.elSpinDot.style.top = `${py.toFixed(1)}%`;
    }

    if (this.elSpinReadout) {
      if (Math.hypot(this._spinX, this._spinY) < 0.16) {
        this.elSpinReadout.textContent = 'CENTER';
      } else {
        const v = this._spinY > 0.24 ? 'TOP' : this._spinY < -0.24 ? 'DRAW' : '';
        const h = this._spinX > 0.24 ? 'R' : this._spinX < -0.24 ? 'L' : '';
        this.elSpinReadout.textContent = [v, h].filter(Boolean).join('·') || 'SPIN';
      }
    }
  }

  updatePowerGauge({ power = 0, label = 'CUE STROKE', readout = 'READY' } = {}) {
    const clamped = Math.max(0, Math.min(1, power));
    this._currentPower = clamped;
    const pct = `${(clamped * 100).toFixed(1)}%`;

    if (this.elPowerFill) {
      this.elPowerFill.style.width = pct;
    }
    if (this.elPowerThumb) {
      this.elPowerThumb.style.left = pct;
    }
    if (this.elGaugeModeTitle) {
      this.elGaugeModeTitle.textContent = label;
    }
    if (this.elGaugeSpeedReadout) {
      this.elGaugeSpeedReadout.textContent = readout;
    }
  }

  showCenterBanner(text, { style = 'style-gold', subText = '', durationMs = 1500, persistent = false } = {}) {
    if (!this.elBannerLayer || !this.elBannerText) return;
    if (this.bannerTimer) {
      clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.elBannerText.textContent = text;
    this.elBannerText.className = `center-banner-text ${style}`;
    if (this.elBannerSub) {
      if (subText) {
        this.elBannerSub.textContent = subText;
        this.elBannerSub.classList.remove('hidden');
      } else {
        this.elBannerSub.classList.add('hidden');
      }
    }
    this.elBannerLayer.classList.remove('hidden');
    if (!persistent && durationMs > 0) {
      this.bannerTimer = setTimeout(() => this.hideCenterBanner(), durationMs);
    }
  }

  hideCenterBanner() {
    if (this.bannerTimer) {
      clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.elBannerLayer?.classList.add('hidden');
  }

  setReplayMode(active) {
    document.body.classList.toggle('replay-mode', Boolean(active));
    this.elReplayBadge?.classList.toggle('hidden', !active);
  }

  updateAudioStatus({ playing, trackName }) {
    this.elAudioDot?.classList.toggle('music-on', Boolean(playing));
    if (this.elAudioLabel) {
      this.elAudioLabel.textContent = playing ? `Lyria: ${trackName || 'Sunny Rally'}` : 'Lyria: Muted';
    }
  }

  updateCameraLabel(label) {
    if (this.elCameraLabel) this.elCameraLabel.textContent = label || 'Auto';
  }

  updateMotionStatus({ webcamActive = false, phoneConnected = false, p1Phone = false, p2Phone = false } = {}) {
    this.elWebcamPip?.classList.toggle('hidden', !webcamActive);
    this.elWebcamDot?.classList.toggle('active', Boolean(webcamActive));
    const anyPhone = Boolean(phoneConnected || p1Phone || p2Phone);
    this.elPhoneDot?.classList.toggle('active', anyPhone);
    if (this.elPhoneLabel) {
      if (p1Phone && p2Phone) this.elPhoneLabel.textContent = 'P1 & P2 Cues';
      else if (anyPhone) this.elPhoneLabel.textContent = 'Cue Connected';
      else this.elPhoneLabel.textContent = 'Pocket Cue';
    }
  }

  updateMultiplayerRoomInfo(status = {}) {
    const merged = { ...(this._lastRoomStatus || {}), ...status };
    this._lastRoomStatus = merged;

    if (merged.roomId) {
      const r = String(merged.roomId).trim();
      this.currentRoomId = !r || r.toLowerCase() === 'default' ? 'default' : r.toUpperCase();
    }
    if (merged.role) {
      this.playerRole = String(merged.role).toLowerCase() === 'p2' ? 'p2' : 'p1';
    }
    if (merged.tunnelUrl) {
      this.currentTunnelUrl = String(merged.tunnelUrl).replace(/\/+$/, '');
    }

    const isP2 = this.playerRole === 'p2';
    document.getElementById('mp-card-p1')?.classList.toggle('hidden', isP2);
    document.getElementById('mp-card-p2')?.classList.toggle('hidden', !isP2);

    const badge = document.getElementById('companion-room-badge');
    if (badge) {
      badge.textContent = this.currentRoomId === 'default'
        ? 'PAIRING…'
        : `ROOM #${this.currentRoomId} • ${isP2 ? 'PLAYER 2' : 'PLAYER 1'}`;
    }

    const encodedRoom = encodeURIComponent(this.currentRoomId);
    const base = (this.currentTunnelUrl || window.location.origin).replace(/\/+$/, '');
    const link1 = document.getElementById('companion-link');
    if (link1) link1.href = `${base}/companion.html?room=${encodedRoom}&role=p1`;
    const link2 = document.getElementById('companion-link-p2');
    if (link2) link2.href = `${base}/companion.html?room=${encodedRoom}&role=p2`;

    const qr1 = document.getElementById('companion-qr');
    if (qr1 && this.currentRoomId !== 'default') {
      const src1 = `/api/qr.svg?room=${encodedRoom}&role=p1`;
      if (qr1.dataset.lastSrc !== src1) {
        qr1.src = src1;
        qr1.dataset.lastSrc = src1;
      }
    }
    const qr2 = document.getElementById('companion-qr-p2');
    if (qr2 && this.currentRoomId !== 'default') {
      const src2 = `/api/qr.svg?room=${encodedRoom}&role=p2`;
      if (qr2.dataset.lastSrc !== src2) {
        qr2.src = src2;
        qr2.dataset.lastSrc = src2;
      }
    }

    const activeStatus = document.getElementById('mp-active-status');
    if (activeStatus) {
      const connected = isP2 ? Boolean(merged.p2Phone) : Boolean(merged.p1Phone);
      activeStatus.textContent = connected ? 'Connected ✓' : 'Scan QR';
      activeStatus.classList.toggle('online', connected);
    }

    this.updateOpponentPresence(merged);
  }

  updateOpponentPresence(status = {}) {
    const isMp = Boolean(status.isMultiplayer || this.selectedDifficulty === '1v1');
    if (!isMp) {
      this.elOpponentPresencePill?.classList.add('hidden');
      this._lastOtherReady = false;
      return;
    }

    const host = status.hostName?.trim() || 'Player 1';
    const guest = status.guestName?.trim() || 'Player 2';
    const isP2 = this.playerRole === 'p2';
    let ready = false;
    let text = '';

    if (isP2) {
      ready = Boolean(status.p2Phone || status.p1Phone || status.p1Online);
      text = status.p2Phone
        ? `Cue Ready • ${host} Joined`
        : status.p1Phone || status.p1Online
        ? `${host} Ready • Scan QR for Pocket Cue`
        : `Waiting for ${host}…`;
    } else {
      ready = Boolean(status.p2Phone || status.p2Online);
      text = status.p2Phone && status.p2Online
        ? `${guest} Connected • Ready to Break!`
        : status.p2Phone
        ? `${guest}'s Cue Ready • Ready to Break!`
        : status.p2Online
        ? `${guest} Joined • Ready to Break!`
        : `Waiting for ${guest}…`;
    }

    if (this.elOpponentPresencePill) {
      this.elOpponentPresencePill.classList.remove('hidden');
      this.elOpponentPresencePill.classList.toggle('ready', ready);
    }
    if (this.elOpponentPresenceText) {
      this.elOpponentPresenceText.textContent = text;
    }

    const setupOpp = document.getElementById('setup-opponent-label');
    if (setupOpp && this.selectedDifficulty === '1v1' && !isP2) {
      setupOpp.textContent = ready ? `${guest} Ready` : guest;
    }
    this._lastOtherReady = ready;
  }
}

/* PULSE — tap-the-zone ring game. Zero deps, single canvas. */
'use strict';

/* ---------- pure core (node-testable) ---------- */
const TAU = Math.PI * 2;

function norm(a) { return ((a % TAU) + TAU) % TAU; }

/* smallest signed difference a-b in (-PI, PI] */
function angDiff(a, b) {
  let d = norm(a - b);
  if (d > Math.PI) d -= TAU;
  return d;
}

/* distance traveled from `from` to `to` moving in direction dir (+1/-1), in [0, TAU) */
function travelDist(from, to, dir) { return norm(dir * (to - from)); }

/* deterministic PRNG for daily/challenge seeds */
function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* tap outcome: perfect | hit | near | miss */
function classifyTap(dotAngle, zoneCenter, half, nearMargin) {
  const off = Math.abs(angDiff(dotAngle, zoneCenter));
  if (off <= half * 0.35) return 'perfect';
  if (off <= half) return 'hit';
  if (off <= half + nearMargin) return 'near';
  return 'miss';
}

/* dot passed the zone exit edge: distance-to-edge wraps small -> huge */
function passedZone(prevD, newD) {
  return prevD < 0.35 && newD > TAU - 1.2;
}

function levelForHits(hits) { return Math.floor(hits / 8) + 1; }
function multiplierFor(combo) { return Math.min(9, 1 + Math.floor(combo / 4)); }
function pointsFor(level, mult, perfect) {
  return (10 + (level - 1) * 5) * mult * (perfect ? 2 : 1);
}
function zoneHalfWidth(level) {
  return Math.max(0.13, 0.42 - (level - 1) * 0.028);
}
function speedFor(hits, level) {
  const extra = level >= 6 ? (level - 5) * 0.15 : 0;
  return Math.min(4.8, 1.6 + hits * 0.036 + extra);
}
function nearMarginFor(half) { return Math.max(0.09, half * 0.45); }

/* meta progression: player level from lifetime XP */
function playerLevel(xp) { return Math.floor(Math.sqrt(Math.max(0, xp) / 400)) + 1; }
function xpForLevel(n) { return (n - 1) * (n - 1) * 400; }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TAU, norm, angDiff, travelDist, mulberry32, hashSeed, classifyTap,
    passedZone, levelForHits, multiplierFor, pointsFor, zoneHalfWidth,
    speedFor, nearMarginFor, playerLevel, xpForLevel,
  };
}

/* ---------- browser game ---------- */
if (typeof document !== 'undefined') (function () {

  const MECHANICS = {
    2: ['REVERSE', 'Direction flips on every hit'],
    3: ['SHRINK', 'Zones shrink — tap fast'],
    4: ['DECOYS', 'Never tap inside red zones'],
    5: ['DRIFT', 'Zones move — lead your tap'],
    6: ['VELOCITY', 'Maximum speed. Good luck'],
  };

  const THEMES = [
    { id: 'neon',      name: 'Neon',      lvl: 1, bg: '#0b0e1a', panel: '#151a2e', ring: '#262c4a', zone: '#3ddc97', dot: '#ffffff', accent: '#ff5d8f' },
    { id: 'sunset',    name: 'Sunset',    lvl: 2, bg: '#1a0e14', panel: '#2a1620', ring: '#4a2635', zone: '#ffb347', dot: '#fff5e6', accent: '#ff5e5b' },
    { id: 'ocean',     name: 'Ocean',     lvl: 3, bg: '#071620', panel: '#0e2433', ring: '#14384a', zone: '#4dd0e1', dot: '#e6fbff', accent: '#ffd166' },
    { id: 'synthwave', name: 'Synthwave', lvl: 5, bg: '#16081f', panel: '#241233', ring: '#3a1d5c', zone: '#00f0ff', dot: '#ffffff', accent: '#ff2bd6' },
    { id: 'mono',      name: 'Mono',      lvl: 7, bg: '#0a0a0a', panel: '#161616', ring: '#333333', zone: '#eeeeee', dot: '#ffffff', accent: '#999999' },
  ];

  const ACHIEVEMENTS = [
    { id: 'first_run',    ico: '🎮', nm: 'First Pulse',   ds: 'Finish your first run' },
    { id: 'combo_10',     ico: '🔥', nm: 'Hot Streak',    ds: 'Reach a 10 combo' },
    { id: 'combo_25',     ico: '⚡', nm: 'Unstoppable',   ds: 'Reach a 25 combo' },
    { id: 'perfect_5',    ico: '🎯', nm: 'Sharpshooter',  ds: '5 perfect taps in one run' },
    { id: 'level_5',      ico: '🌊', nm: 'Deep Cuts',     ds: 'Reach level 5 in a run' },
    { id: 'score_1k',     ico: '💎', nm: 'Four Digits',   ds: 'Score 1,000 in one run' },
    { id: 'daily_played', ico: '📅', nm: 'Daily Devotee', ds: 'Play a daily challenge' },
    { id: 'shared',       ico: '📣', nm: 'Show Off',      ds: 'Challenge a friend' },
  ];

  /* ---- persistence ---- */
  const P = (function load() {
    try { return Object.assign({ best: 0, xp: 0, ach: {}, theme: 'neon', muted: false, daily: {} }, JSON.parse(localStorage.getItem('pulse') || '{}')); }
    catch (e) { return { best: 0, xp: 0, ach: {}, theme: 'neon', muted: false, daily: {} }; }
  })();
  function save() { try { localStorage.setItem('pulse', JSON.stringify(P)); } catch (e) {} }

  /* ---- URL challenge params ---- */
  const qp = new URLSearchParams(location.search);
  const challengeSeed = qp.has('c') ? (parseInt(qp.get('c'), 10) >>> 0) : null;
  const challengeScore = qp.has('s') ? Math.max(0, parseInt(qp.get('s'), 10) || 0) : null;

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---- audio (synth, no assets) ---- */
  const FX = {
    ctx: null,
    init() {
      if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(f, dur, type, vol, slide) {
      if (!this.ctx || P.muted) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + dur);
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    },
    hit(combo) { this.tone(380 * Math.pow(1.045, Math.min(combo, 28)), 0.12, 'triangle', 0.14); },
    perfect(combo) {
      const f = 520 * Math.pow(1.045, Math.min(combo, 28));
      this.tone(f, 0.1, 'triangle', 0.13); setTimeout(() => this.tone(f * 1.5, 0.14, 'triangle', 0.12), 60);
    },
    near() { this.tone(220, 0.1, 'sine', 0.1); },
    miss() { this.tone(160, 0.28, 'sawtooth', 0.14, -110); },
    levelup() { [440, 554, 659, 880].forEach((f, i) => setTimeout(() => this.tone(f, 0.14, 'triangle', 0.11), i * 70)); },
    over() { [330, 262, 196].forEach((f, i) => setTimeout(() => this.tone(f, 0.3, 'sawtooth', 0.1, -40), i * 160)); },
    click() { this.tone(600, 0.05, 'square', 0.05); },
  };
  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

  /* ---- dom ---- */
  const $ = (id) => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const ui = {
    hud: $('hud'), hearts: $('hearts'), score: $('score'), combo: $('combo'),
    levelpill: $('levelpill'), target: $('target'),
    menu: $('menu'), over: $('over'), ach: $('ach'),
    banner: $('banner'),
  };

  /* ---- theme ---- */
  let theme = THEMES.find(t => t.id === P.theme) || THEMES[0];
  function applyTheme(t) {
    theme = t; P.theme = t.id; save();
    const r = document.documentElement.style;
    r.setProperty('--bg', t.bg); r.setProperty('--panel', t.panel);
    r.setProperty('--ring', t.ring); r.setProperty('--zone', t.zone);
    r.setProperty('--dot', t.dot); r.setProperty('--accent', t.accent);
    document.querySelector('meta[name=theme-color]').content = t.bg;
    renderThemes();
  }

  /* ---- state ---- */
  let S = null;          // run state
  let mode = 'menu';     // menu | playing | over
  let demo = true;       // attract mode behind menu
  let W = 0, H = 0, DPR = 1, CX = 0, CY = 0, R = 100;

  function newRun(seed) {
    const rng = seed != null ? mulberry32(seed) : Math.random;
    const s = {
      rng, seed: seed != null ? seed : null,
      daily: false,
      dot: -Math.PI / 2, dir: 1,
      speed: speedFor(0, 1),
      zone: null, decoy: null, prevDEnd: Infinity,
      hits: 0, level: 1, combo: 0, bestCombo: 0, perfects: 0,
      score: 0, hearts: 3,
      shake: 0, flash: 0, t: 0,
      particles: [], floats: [], trail: [],
      over: false,
    };
    spawnZone(s);
    return s;
  }

  function spawnZone(s) {
    const half = zoneHalfWidth(s.level);
    const gap = 1.0 + s.rng() * 1.7;
    const center = norm(s.dot + s.dir * (gap + half));
    s.zone = {
      center, half, spawnHalf: half, born: s.t,
      drift: s.level >= 5 ? (s.rng() < 0.5 ? -1 : 1) * (0.22 + s.rng() * 0.14) : 0,
    };
    s.decoy = null;
    if (s.level >= 4 && s.rng() < 0.6) {
      const dGap = gap * (0.35 + s.rng() * 0.3);
      s.decoy = { center: norm(s.dot + s.dir * dGap), half: half * 0.9 };
    }
    s.prevDEnd = Infinity;
  }

  function exitEdge(s) {
    const margin = nearMarginFor(s.zone.half) + 0.08;
    return norm(s.zone.center + s.dir * (s.zone.half + margin));
  }

  /* ---- run events ---- */
  function onHit(s, kind) {
    const perfect = kind === 'perfect';
    s.combo++; s.hits++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    if (perfect) s.perfects++;
    const mult = multiplierFor(s.combo);
    const pts = pointsFor(s.level, mult, perfect);
    s.score += pts;
    if (!demo) { perfect ? FX.perfect(s.combo) : FX.hit(s.combo); buzz(12); }
    burst(s, dotXY(s), perfect ? 26 : 14, perfect ? theme.accent : theme.zone);
    floatText(s, (perfect ? 'PERFECT +' : '+') + pts, perfect ? theme.accent : theme.zone, perfect ? 22 : 17);

    const newLevel = levelForHits(s.hits);
    if (newLevel > s.level) {
      s.level = newLevel;
      s.hearts = Math.min(3, s.hearts + 1);
      if (!demo) {
        FX.levelup(); buzz([20, 40, 20]);
        const m = MECHANICS[Math.min(newLevel, 6)];
        showBanner('LEVEL ' + newLevel, newLevel <= 6 && MECHANICS[newLevel] ? MECHANICS[newLevel][1] : (m ? m[1] : ''));
        if (newLevel >= 5) unlock('level_5');
      }
    }
    if (s.level >= 2) s.dir *= -1;
    s.speed = speedFor(s.hits, s.level);
    spawnZone(s);
    if (!demo) {
      if (s.combo >= 10) unlock('combo_10');
      if (s.combo >= 25) unlock('combo_25');
      if (s.perfects >= 5) unlock('perfect_5');
      if (s.score >= 1000) unlock('score_1k');
      syncHud(s);
    }
  }

  function onNear(s) {
    s.combo = 0;
    if (!demo) { FX.near(); buzz(8); syncHud(s); }
    floatText(s, 'SO CLOSE!', theme.accent, 16);
  }

  function onMiss(s, respawn) {
    s.combo = 0; s.hearts--; s.shake = 14; s.flash = 0.55;
    if (!demo) { FX.miss(); buzz(60); }
    floatText(s, 'MISS', '#ff4d5e', 20);
    if (respawn) spawnZone(s);
    if (!demo) syncHud(s);
    if (s.hearts <= 0) endRun(s);
  }

  function endRun(s) {
    s.over = true;
    if (demo) { S = newRun(null); return; }
    mode = 'over';
    FX.over(); buzz([60, 60, 120]);
    P.xp += s.score;
    const wasBest = s.score > P.best;
    if (wasBest) P.best = s.score;
    if (s.daily) {
      const k = todayKey();
      if (!P.daily[k] || s.score > P.daily[k]) P.daily[k] = s.score;
    }
    unlock('first_run');
    save();

    $('over-score').textContent = fmt(s.score);
    $('over-best').textContent = wasBest ? '★ NEW BEST!' : 'Best ' + fmt(P.best);
    $('st-level').textContent = s.level;
    $('st-combo').textContent = s.bestCombo;
    $('st-perfect').textContent = s.perfects;
    const cr = $('challenge-result');
    if (challengeScore != null && s.seed === challengeSeed && !s.daily) {
      const won = s.score > challengeScore;
      cr.textContent = won ? '🏆 Challenge beaten! (' + fmt(challengeScore) + ')' : 'Challenge: short by ' + fmt(challengeScore - s.score + 1);
      cr.className = won ? 'win' : 'lose';
    } else { cr.textContent = ''; cr.className = ''; }
    setTimeout(() => { ui.over.classList.remove('hidden'); ui.hud.classList.add('hidden'); }, 450);
  }

  /* ---- tap ---- */
  function tap(s) {
    if (!s || s.over) return;
    const z = s.zone;
    if (s.decoy && Math.abs(angDiff(s.dot, s.decoy.center)) <= s.decoy.half) {
      burst(s, dotXY(s), 12, '#ff4d5e');
      onMiss(s, true);
      return;
    }
    const kind = classifyTap(s.dot, z.center, z.half, nearMarginFor(z.half));
    if (kind === 'perfect' || kind === 'hit') onHit(s, kind);
    else if (kind === 'near') onNear(s);
    else onMiss(s, false);
  }

  /* ---- update ---- */
  function update(s, dt) {
    if (s.over) return;
    s.t += dt;
    s.dot = norm(s.dot + s.dir * s.speed * dt);
    s.trail.push({ a: s.dot, life: 0.22 });
    if (s.trail.length > 26) s.trail.shift();
    for (const tr of s.trail) tr.life -= dt;

    const z = s.zone;
    if (s.level >= 3) z.half = Math.max(0.09, z.spawnHalf - 0.06 * (s.t - z.born));
    if (z.drift) z.center = norm(z.center + z.drift * dt);

    // demo autopilot: tap near zone center, never dies
    if (demo) {
      if (Math.abs(angDiff(s.dot, z.center)) < z.half * 0.3) tap(s);
      s.hearts = 3;
      if (s.t - z.born > 12) spawnZone(s); // safety, drifted away
    }

    const dEnd = travelDist(s.dot, exitEdge(s), s.dir);
    if (passedZone(s.prevDEnd, dEnd)) onMiss(s, true);
    else s.prevDEnd = dEnd;

    s.shake = Math.max(0, s.shake - dt * 46);
    s.flash = Math.max(0, s.flash - dt * 2.2);
    for (const p of s.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97; p.life -= dt;
    }
    s.particles = s.particles.filter(p => p.life > 0);
    for (const f of s.floats) { f.y -= 42 * dt; f.life -= dt; }
    s.floats = s.floats.filter(f => f.life > 0);
  }

  /* ---- fx helpers ---- */
  function dotXY(s) {
    return { x: CX + Math.cos(s.dot) * R, y: CY + Math.sin(s.dot) * R };
  }
  function burst(s, at, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = 70 + Math.random() * 220;
      s.particles.push({ x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.35, color, r: 1.5 + Math.random() * 2.5 });
    }
  }
  function floatText(s, txt, color, size) {
    const p = dotXY(s);
    s.floats.push({ x: p.x, y: p.y - 18, txt, color, size, life: 0.9 });
  }

  /* ---- render ---- */
  function arc(cx, cy, r, from, to, width, color, glow) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, to);
    ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.shadowColor = glow ? color : 'transparent';
    ctx.shadowBlur = glow ? 18 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function render(s) {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (s && s.shake > 0) ctx.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);

    // ring
    arc(CX, CY, R, 0, TAU, Math.max(4, R * 0.045), theme.ring, false);

    if (s) {
      const z = s.zone;
      // decoy
      if (s.decoy) arc(CX, CY, R, s.decoy.center - s.decoy.half, s.decoy.center + s.decoy.half, Math.max(7, R * 0.075), '#ff4d5e', true);
      // zone (perfect core brighter)
      arc(CX, CY, R, z.center - z.half, z.center + z.half, Math.max(7, R * 0.075), theme.zone, true);
      arc(CX, CY, R, z.center - z.half * 0.35, z.center + z.half * 0.35, Math.max(9, R * 0.09), '#ffffff', false);

      // trail
      for (let i = 0; i < s.trail.length; i++) {
        const tr = s.trail[i];
        if (tr.life <= 0) continue;
        const x = CX + Math.cos(tr.a) * R, y = CY + Math.sin(tr.a) * R;
        ctx.globalAlpha = Math.max(0, tr.life / 0.22) * 0.35;
        ctx.beginPath(); ctx.arc(x, y, R * 0.028 * (i / s.trail.length + 0.3), 0, TAU);
        ctx.fillStyle = theme.dot; ctx.fill();
      }
      ctx.globalAlpha = 1;

      // dot
      const d = dotXY(s);
      ctx.beginPath(); ctx.arc(d.x, d.y, Math.max(6, R * 0.055), 0, TAU);
      ctx.fillStyle = theme.dot;
      ctx.shadowColor = theme.dot; ctx.shadowBlur = 16;
      ctx.fill(); ctx.shadowBlur = 0;

      // particles
      for (const p of s.particles) {
        ctx.globalAlpha = Math.max(0, p.life / 0.75);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fillStyle = p.color; ctx.fill();
      }
      ctx.globalAlpha = 1;

      // floating text
      for (const f of s.floats) {
        ctx.globalAlpha = Math.max(0, Math.min(1, f.life / 0.5));
        ctx.font = '800 ' + f.size + 'px -apple-system,Segoe UI,Roboto,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = f.color;
        ctx.fillText(f.txt, f.x, f.y);
      }
      ctx.globalAlpha = 1;

      // multiplier in center during play
      if (mode === 'playing') {
        const mult = multiplierFor(s.combo);
        if (mult > 1) {
          ctx.font = '800 ' + Math.round(R * 0.28) + 'px -apple-system,Segoe UI,Roboto,sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = theme.accent; ctx.globalAlpha = 0.9;
          ctx.fillText('×' + mult, CX, CY);
          ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
        }
      }
    }
    ctx.restore();

    if (s && s.flash > 0) {
      ctx.fillStyle = 'rgba(255,60,80,' + (s.flash * 0.28) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---- hud / ui ---- */
  function fmt(n) { return n.toLocaleString('en-US'); }
  function syncHud(s) {
    ui.score.textContent = fmt(s.score);
    ui.hearts.textContent = '❤️'.repeat(Math.max(0, s.hearts)) + '🖤'.repeat(3 - Math.max(0, s.hearts));
    ui.levelpill.textContent = 'LVL ' + s.level;
    const mult = multiplierFor(s.combo);
    ui.combo.textContent = s.combo >= 2 ? s.combo + ' COMBO · ×' + mult : '';
  }

  let bannerTimer = 0;
  function showBanner(big, sub) {
    ui.banner.querySelector('.big').textContent = big;
    ui.banner.querySelector('.sub').textContent = sub || '';
    ui.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => ui.banner.classList.remove('show'), 1600);
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function unlock(id) {
    if (P.ach[id]) return;
    P.ach[id] = Date.now(); save();
    const a = ACHIEVEMENTS.find(x => x.id === id);
    if (a) { toast(a.ico + ' ' + a.nm + ' unlocked!'); FX.levelup(); }
  }

  /* ---- menus ---- */
  function renderMenu() {
    $('menu-best').textContent = fmt(P.best);
    $('menu-daily-best').textContent = P.daily[todayKey()] != null ? fmt(P.daily[todayKey()]) : '–';
    const lvl = playerLevel(P.xp);
    const cur = xpForLevel(lvl), next = xpForLevel(lvl + 1);
    $('xplvl').textContent = 'Player LVL ' + lvl;
    $('xpnext').textContent = fmt(P.xp - cur) + ' / ' + fmt(next - cur) + ' XP';
    $('xpfill').style.width = Math.min(100, ((P.xp - cur) / (next - cur)) * 100) + '%';
    const note = $('challenge-note');
    if (challengeScore != null) note.innerHTML = '⚔️ Challenge received: beat <b>' + fmt(challengeScore) + '</b>!';
    else note.textContent = '';
    renderThemes();
  }

  function renderThemes() {
    const wrap = $('themes');
    wrap.innerHTML = '';
    const plvl = playerLevel(P.xp);
    for (const t of THEMES) {
      const b = document.createElement('button');
      const locked = plvl < t.lvl;
      b.className = 'swatch' + (t.id === theme.id ? ' active' : '') + (locked ? ' locked' : '');
      b.style.background = 'linear-gradient(135deg,' + t.zone + ' 50%,' + t.accent + ' 50%)';
      b.title = t.name + (locked ? ' — unlocks at player LVL ' + t.lvl : '');
      b.onclick = (e) => {
        e.stopPropagation(); FX.init(); FX.click();
        if (locked) { toast('🔒 ' + t.name + ' unlocks at player LVL ' + t.lvl); return; }
        applyTheme(t);
      };
      wrap.appendChild(b);
    }
  }

  function renderAch() {
    const list = $('ach-list');
    list.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const el = document.createElement('div');
      el.className = 'ach-item' + (P.ach[a.id] ? '' : ' locked');
      el.innerHTML = '<div class="ico">' + a.ico + '</div><div><div class="nm">' + a.nm + '</div><div class="ds">' + a.ds + '</div></div>';
      list.appendChild(el);
    }
  }

  /* ---- start / flow ---- */
  function startGame(opts) {
    opts = opts || {};
    FX.init(); FX.click();
    let seed = null;
    if (opts.daily) { seed = hashSeed('pulse-' + todayKey()); unlock('daily_played'); }
    else if (challengeSeed != null) seed = challengeSeed;
    S = newRun(seed);
    S.daily = !!opts.daily;
    demo = false; mode = 'playing';
    ui.menu.classList.add('hidden'); ui.over.classList.add('hidden'); ui.ach.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    const tgt = ui.target;
    if (opts.daily) { tgt.textContent = '📅 Daily ' + todayKey() + (P.daily[todayKey()] ? ' · best ' + fmt(P.daily[todayKey()]) : ''); tgt.classList.remove('hidden'); }
    else if (challengeScore != null) { tgt.textContent = '⚔️ Beat ' + fmt(challengeScore); tgt.classList.remove('hidden'); }
    else if (P.best > 0) { tgt.textContent = 'Best ' + fmt(P.best); tgt.classList.remove('hidden'); }
    else tgt.classList.add('hidden');
    syncHud(S);
    showBanner('GO!', 'Tap when the dot is in the zone');
  }

  function toMenu() {
    demo = true; mode = 'menu';
    S = newRun(null);
    ui.over.classList.add('hidden'); ui.ach.classList.add('hidden'); ui.hud.classList.add('hidden');
    ui.menu.classList.remove('hidden');
    renderMenu();
  }

  /* ---- share ---- */
  function challengeUrl(score) {
    const base = location.href.split('?')[0];
    const seed = S && S.seed != null ? S.seed : hashSeed('pulse-run-' + score + '-' + Date.now());
    return base + '?c=' + seed + '&s=' + score;
  }

  function makeCard(score) {
    const c = document.createElement('canvas');
    c.width = 1000; c.height = 1000;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 1000, 1000);
    grad.addColorStop(0, theme.bg); grad.addColorStop(1, theme.panel);
    g.fillStyle = grad; g.fillRect(0, 0, 1000, 1000);
    // decorative ring + zone
    g.strokeStyle = theme.ring; g.lineWidth = 26;
    g.beginPath(); g.arc(500, 430, 260, 0, TAU); g.stroke();
    g.strokeStyle = theme.zone; g.lineWidth = 40; g.lineCap = 'round';
    g.shadowColor = theme.zone; g.shadowBlur = 40;
    g.beginPath(); g.arc(500, 430, 260, -1.1, -0.4); g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = theme.dot;
    g.beginPath(); g.arc(500 + Math.cos(-0.75) * 260, 430 + Math.sin(-0.75) * 260, 26, 0, TAU); g.fill();
    const font = (w, s2) => '800 ' + s2 + 'px -apple-system,Segoe UI,Roboto,sans-serif';
    g.textAlign = 'center';
    g.fillStyle = theme.text || '#ffffff';
    g.font = font(800, 72); g.letterSpacing = '14px';
    g.fillText('P U L S E', 500, 160);
    g.letterSpacing = '0px';
    g.font = font(800, 160);
    g.fillStyle = theme.zone;
    g.fillText(fmt(score), 500, 500);
    g.font = font(600, 40); g.fillStyle = '#aab';
    g.fillText('SCORE', 500, 560);
    g.font = font(700, 44); g.fillStyle = '#ffffff';
    g.fillText('Think you can beat me?', 500, 800);
    g.font = font(600, 34); g.fillStyle = theme.accent;
    g.fillText('Play the same run — link in post', 500, 860);
    return c;
  }

  async function share() {
    const score = S ? S.score : 0;
    const url = challengeUrl(score);
    const text = '⚡ I scored ' + fmt(score) + ' in PULSE. Same run, your move:';
    try {
      const blob = await new Promise(res => makeCard(score).toBlob(res, 'image/png'));
      const file = blob ? new File([blob], 'pulse-score.png', { type: 'image/png' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: text + ' ' + url });
      } else if (navigator.share) {
        await navigator.share({ text, url });
      } else {
        await navigator.clipboard.writeText(text + ' ' + url);
        toast('Challenge link copied!');
      }
      unlock('shared');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      try { await navigator.clipboard.writeText(text + ' ' + url); toast('Challenge link copied!'); unlock('shared'); }
      catch (e2) { toast('Could not share'); }
    }
  }

  function saveCard() {
    const a = document.createElement('a');
    a.download = 'pulse-score.png';
    a.href = makeCard(S ? S.score : 0).toDataURL('image/png');
    a.click();
    toast('Card saved!');
  }

  /* ---- input ---- */
  function handleTap() {
    if (mode === 'playing') { FX.init(); tap(S); }
  }
  window.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    handleTap();
  }, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (mode === 'playing') handleTap();
      else if (mode === 'menu' && !ui.ach.classList.contains('hidden')) return;
      else if (mode === 'menu') startGame();
      else if (mode === 'over') startGame({ daily: S && S.daily });
    }
    if (e.code === 'KeyR' && mode === 'over') startGame({ daily: S && S.daily });
  });
  document.addEventListener('contextmenu', e => e.preventDefault());

  $('btn-play').onclick = () => startGame();
  $('btn-daily').onclick = () => startGame({ daily: true });
  $('btn-again').onclick = () => startGame({ daily: S && S.daily });
  $('btn-menu').onclick = () => { FX.click(); toMenu(); };
  $('btn-share').onclick = share;
  $('btn-card').onclick = saveCard;
  $('btn-ach').onclick = () => { FX.init(); FX.click(); renderAch(); ui.ach.classList.remove('hidden'); };
  $('btn-ach-close').onclick = () => ui.ach.classList.add('hidden');
  const muteBtn = $('mute');
  function syncMute() { muteBtn.textContent = P.muted ? '🔇' : '🔊'; }
  muteBtn.onclick = () => { P.muted = !P.muted; save(); syncMute(); FX.init(); FX.click(); };
  syncMute();

  /* ---- canvas sizing / loop ---- */
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    CX = W / 2; CY = H * 0.52;
    R = Math.min(W, H) * 0.34;
  }
  window.addEventListener('resize', resize);
  resize();

  let last = 0, hidden = false;
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = 0; });
  function frame(ts) {
    requestAnimationFrame(frame);
    if (hidden) return;
    if (!last) { last = ts; return; }
    const dt = Math.min(0.05, (ts - last) / 1000);
    last = ts;
    if (S && (mode === 'playing' || demo)) update(S, dt);
    render(S);
  }

  toMenu();
  requestAnimationFrame(frame);

  /* debug/test hook */
  window.__pulse = {
    state: () => S, mode: () => mode,
    tap: () => tap(S), start: startGame, menu: toMenu,
    pause: (v) => { hidden = v; last = 0; },
    step: (dt) => { if (S && (mode === 'playing' || demo)) update(S, dt); },
    render: () => render(S),
    card: () => makeCard(S ? S.score : 0).toDataURL('image/png'),
    url: () => challengeUrl(S ? S.score : 0),
  };
})();

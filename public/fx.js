/* DEADLANDS / SURVIVAL — SFX & VFX 보강 모듈
 * client.js 뒤에 로드된다. client.js 는 수정하지 않는다.
 * 사운드는 전부 WebAudio 합성이라 별도 음원 파일이 필요 없다 (Render 무료 플랜에 부담 없음).
 *
 * SFX : 마스터 버스(컴프레서+리버브), 좌우 패닝, 거리 감쇠/먹먹함, 좀비 신음, 발소리, 장전/줍기,
 *       폭발 후 이명, 심장박동, 출혈/허기/갈증/감염 사운드, 소모품 사용음, 바람 앰비언트, N 키로 음소거
 * VFX : 저체력 비네트+채도 감소, 피격 방향 표시, 화면 피 튀김, 총구/폭발 섬광, 회복/부스트 효과,
 *       감염 시 녹색 기운, 먼지 입자, 월드 피/불꽃 파티클
 */
(() => {
'use strict';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const FX = { vol: 0.85, mute: false };
try { FX.mute = localStorage.getItem('fxMute') === '1'; } catch (e) {}

/* ================= 오디오 버스 ================= */
let bus = null, curPan = 0, curWet = 0.1, curNear = 1;

function getBus(a) {
  if (bus && bus.ctx === a) return bus;
  const comp = a.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
  const duck = a.createBiquadFilter(); duck.type = 'lowpass'; duck.frequency.value = 22000;
  const master = a.createGain(); master.gain.value = FX.mute ? 0 : FX.vol;
  comp.connect(duck); duck.connect(master); master.connect(a.destination);
  const rev = a.createConvolver();
  const len = Math.floor(a.sampleRate * 1.4), ir = a.createBuffer(2, len, a.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
  rev.buffer = ir;
  const revOut = a.createGain(); revOut.gain.value = 0.8; rev.connect(revOut); revOut.connect(comp);
  bus = { ctx: a, comp, duck, master, rev };
  return bus;
}
function route(g, a) {
  const b = getBus(a);
  let d = b.comp;
  if (curPan && a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = curPan; p.connect(b.comp); d = p; }
  g.connect(d);
  if (curWet > 0) { const w = a.createGain(); w.gain.value = curWet; g.connect(w); w.connect(b.rev); }
}

// client.js 의 tone/noise 를 버스 경유 버전으로 교체 (시그니처 호환)
window.tone = function (freq, dur, type = 'square', vol = 0.08, slideTo = null) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); route(g, a); o.start(t); o.stop(t + dur + 0.02);
};
window.noise = function (dur, vol = 0.15, cutoff = 2500, ftype = 'lowpass', q = 0.7) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = ftype; f.Q.value = q;
  f.frequency.value = cutoff * (0.3 + 0.7 * curNear); // 멀수록 먹먹하게
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); route(g, a); src.start();
};
const tn = (...a) => window.tone(...a), nz = (...a) => window.noise(...a);

function spatial(x, y, meP) {
  if (x == null || !meP) { curPan = 0; curNear = 1; return; }
  const dx = x - meP.x, dy = y - meP.y, d = Math.hypot(dx, dy) || 1, ra = meP.a + Math.PI / 2;
  curPan = clamp((dx * Math.cos(ra) + dy * Math.sin(ra)) / d * Math.min(1, d / 90), -0.85, 0.85);
  curNear = clamp(1 - d / 1100, 0, 1);
}
function later(ms, fn) { // 패닝/거리 상태를 유지한 채 지연 재생
  const p = curPan, w = curWet, n = curNear;
  setTimeout(() => { const sp = curPan, sw = curWet, sn = curNear; curPan = p; curWet = w; curNear = n; try { fn(); } finally { curPan = sp; curWet = sw; curNear = sn; } }, ms);
}

/* ================= 합성 사운드 ================= */
function groan(kind, vol, dying) {
  const a = ac(); if (!a || vol <= 0.003) return;
  const t = a.currentTime, brute = kind === 'brute', run = kind === 'runner';
  const base = (brute ? rnd(52, 66) : run ? rnd(120, 150) : rnd(80, 105)) * (dying ? 0.85 : 1);
  const dur = (brute ? rnd(1.0, 1.5) : run ? rnd(0.35, 0.6) : rnd(0.7, 1.2)) * (dying ? 0.8 : 1);
  const o = a.createOscillator(), o2 = a.createOscillator(), lfo = a.createOscillator(), lg = a.createGain(), mix = a.createGain();
  o.type = 'sawtooth'; o2.type = 'square';
  o.frequency.setValueAtTime(base * 1.25, t); o.frequency.exponentialRampToValueAtTime(base * (dying ? 0.5 : 0.72), t + dur);
  o2.frequency.setValueAtTime(base * 1.27, t); o2.frequency.exponentialRampToValueAtTime(base * (dying ? 0.48 : 0.7), t + dur);
  lfo.frequency.value = rnd(5, 9); lg.gain.value = base * 0.06; lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
  f.frequency.setValueAtTime(brute ? 320 : 520, t); f.frequency.linearRampToValueAtTime(brute ? 200 : 900, t + dur * 0.5); f.frequency.linearRampToValueAtTime(brute ? 150 : 400, t + dur);
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  mix.gain.value = 0.5; o.connect(f); o2.connect(mix); mix.connect(f); f.connect(g); route(g, a);
  for (const n of [o, o2, lfo]) { n.start(t); n.stop(t + dur + 0.05); }
  nz(dur * 0.8, vol * 0.35, run ? 2600 : 1500, 'bandpass', 1.2); // 거친 숨소리
}
const meat = (v) => { nz(0.08, 0.17 * v, 700); tn(110, 0.09, 'sine', 0.15 * v, 55); };
const claw = (v) => { nz(0.1, 0.15 * v, 2600); tn(200, 0.12, 'sawtooth', 0.05 * v, 90); };
const heartbeat = (vol) => { tn(62, 0.14, 'sine', vol, 38); setTimeout(() => tn(54, 0.16, 'sine', vol * 0.75, 34), 170); };

function tinnitus(strength) {
  const a = ac(); if (!a || strength < 0.1) return;
  const b = getBus(a), t = a.currentTime, rec = 1.2 + strength * 2.0;
  b.duck.frequency.cancelScheduledValues(t); b.duck.frequency.setValueAtTime(500, t);
  b.duck.frequency.exponentialRampToValueAtTime(22000, t + rec);
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'sine'; o.frequency.value = 7200;
  g.gain.setValueAtTime(0.05 * strength, t); g.gain.exponentialRampToValueAtTime(0.0001, t + rec + 0.2);
  o.connect(g); g.connect(b.comp); o.start(t); o.stop(t + rec + 0.3);
}

let wind = null;
function startWind(a) {
  if (wind) return;
  const b = getBus(a), len = a.sampleRate * 4, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  const src = a.createBufferSource(); src.buffer = buf; src.loop = true;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
  const g = a.createGain(); g.gain.value = 0.04;
  const l1 = a.createOscillator(), lg1 = a.createGain(); l1.frequency.value = 0.07; lg1.gain.value = 0.025; l1.connect(lg1); lg1.connect(g.gain);
  const l2 = a.createOscillator(), lg2 = a.createGain(); l2.frequency.value = 0.11; lg2.gain.value = 160; l2.connect(lg2); lg2.connect(bp.frequency);
  src.connect(bp); bp.connect(g); g.connect(b.comp);
  src.start(); l1.start(); l2.start();
  wind = { g };
}

/* ================= SFX 객체 교체/보강 ================= */
SFX.reload = function (v) {
  tn(1400, 0.03, 'square', 0.05 * v, 700); nz(0.05, 0.07 * v, 3000);
  later(380, () => { nz(0.07, 0.10 * v, 1500); tn(220, 0.06, 'square', 0.06 * v, 140); });
  later(620, () => { tn(900, 0.025, 'square', 0.06 * v, 500); nz(0.05, 0.09 * v, 4200); });
};
SFX.pick = function (v) { nz(0.09, 0.10 * v, 2400); tn(780, 0.05, 'triangle', 0.05 * v, 1100); };
SFX.hurt = function () {
  tn(130, 0.2, 'sawtooth', 0.13, 55); nz(0.12, 0.18, 900); tn(190, 0.16, 'triangle', 0.07, 120);
};

/* ================= 상태 ================= */
const zInfo = new Map(), zVo = new Map(), steps = new Map();
const prevMe = { hunger: null, thirst: null, bleed: null, inf: null, alive: true, grounded: true, hp: 100 };
let lastHitEvt = 0, gCd = 0, hbT = 0, breathT = 0, dripT = 0, growlT = 0, coughT = 0, howlT = 0;

/* VFX 상태 */
let hbPulse = 0, muzzle = 0, flashO = 0, healPulse = 0, boostFx = 0, toast = '', toastT = 0, lastFilter = -1, filterT = 0;
const dmgInd = [], splats = [], dust = [];

/* ================= 월드 파티클 (impactFX 재사용) ================= */
function spray(x, y, n, cols, spd, up, life) {
  if (typeof impactFX === 'undefined' || impactFX.length > 240) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = rnd(0.3, 1) * spd;
    impactFX.push({ x, y: rnd(22, 40), z: y, vx: Math.cos(a) * s, vy: rnd(0.3, 1) * up, vz: Math.sin(a) * s, life: rnd(life * 0.5, life), col: cols[(Math.random() * cols.length) | 0] });
  }
}
const BLOOD = ['#8a0f12', '#b3161a', '#5e0a0c'];
const GORE = ['#8a0f12', '#b3161a', '#3a4a2a', '#4d5c33'];
const SPARK = ['#ffb347', '#ff6a1a', '#ffd27a', '#5a5a5a'];

/* ================= 이벤트 후킹 ================= */
const baseHandle = handleEvents;
window.handleEvents = function (evs) {
  const meP = players.find((p) => p.id === myId);
  for (const e of evs) {
    spatial(e.x, e.y, meP);
    curWet = e.k === 'boom' ? 0.4 : e.k === 'shot' ? 0.2 : 0.07;
    try { baseHandle([e]); } catch (err) { console.error(err); }
    try { extra(e, meP); } catch (err) { console.error(err); }
  }
  curPan = 0; curNear = 1; curWet = 0.1;
};

function extra(e, meP) {
  const v = curNear, mine = e.id === myId;
  switch (e.k) {
    case 'shot':
      if (mine && !e.quiet) muzzle = 0.07;
      break;
    case 'hit': onHit(e, meP); break;
    case 'boom':
      nz(0.9, 0.12 * v, 300); tn(40, 0.9, 'sine', 0.2 * v, 22);
      spray(e.x, e.y, 40, SPARK, 200, 260, 0.9);
      flashO = Math.max(flashO, 0.65 * Math.pow(v, 1.2));
      if (v > 0.55) tinnitus((v - 0.5) * 2);
      break;
    case 'flash':
      if (v > 0.5 || (typeof me !== 'undefined' && me.bl > 0)) tinnitus(0.9);
      break;
    case 'fire': spray(e.x, e.y, 14, SPARK, 70, 140, 0.7); break;
    case 'pick': {
      if (!mine && v < 0.2) break;
      const t = String(e.t || '');
      if (t.startsWith('ammo')) { tn(2400, 0.03, 'square', 0.04 * v); later(70, () => tn(3000, 0.03, 'square', 0.035 * v)); }
      else if (t.startsWith('bag')) nz(0.25, 0.14 * v, 1200);
      else if (t === 'gun') { tn(600, 0.04, 'square', 0.06 * v, 300); nz(0.04, 0.08 * v, 5000); }
      else if (t === 'food' || t === 'water') tn(150, 0.07, 'sine', 0.09 * v, 90);
      break;
    }
    case 'heal':
      if (mine) healPulse = 0.7;
      if (typeof impactFX !== 'undefined' && impactFX.length < 240) for (let i = 0; i < 10; i++) impactFX.push({ x: e.x + rnd(-8, 8), y: 10, z: e.y + rnd(-8, 8), vx: 0, vy: rnd(60, 120), vz: 0, life: 0.5, col: '#7dff9a' });
      break;
    case 'boost': if (mine) boostFx = 1; break;
  }
}

function onHit(e, meP) {
  lastHitEvt = performance.now();
  const z = zInfo.get(e.target), v = curNear, targetMe = e.target === myId;
  spray(e.x, e.y, e.kill ? 26 : 9, z && e.kill ? GORE : BLOOD, e.kill ? 120 : 80, e.kill ? 110 : 70, e.kill ? 0.6 : 0.4);
  if (!targetMe) meat(v * (e.kill ? 1.3 : 1));
  if (z) {
    if (e.kill) groan(z.kind, 0.1 + 0.2 * v, true);
    else if (Math.random() < 0.3) groan(z.kind, 0.06 + 0.12 * v, false);
  }
  if (targetMe) {
    const by = players.find((p) => p.id === e.by);
    hurtFX(by ? by.x : null, by ? by.y : null, !!(by && by.zombie), meP);
  }
}

function hurtFX(ax, ay, isClaw, meP) {
  hbPulse = 1;
  if (ax != null && meP) dmgInd.push({ ang: Math.atan2(ay - meP.y, ax - meP.x), life: 1.4, max: 1.4 });
  if (dmgInd.length > 6) dmgInd.shift();
  const n = 2 + ((Math.random() * 3) | 0), W = innerWidth, H = innerHeight;
  for (let i = 0; i < n; i++) {
    const blobs = []; for (let j = 0; j < 5; j++) blobs.push({ dx: rnd(-1, 1), dy: rnd(-1, 1), r: rnd(0.3, 0.9) });
    splats.push({ x: W * (0.1 + 0.8 * Math.random()), y: H * (0.1 + 0.8 * Math.random()), r: rnd(22, 60), life: 3, max: 3, blobs, drip: rnd(30, 120) });
  }
  if (splats.length > 14) splats.splice(0, splats.length - 14);
  if (isClaw) { const sp = curPan, sn = curNear; curPan = 0; curNear = 1; claw(1); curPan = sp; curNear = sn; }
}

/* ================= 프레임 루프 ================= */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const meP = players.find((p) => p.id === myId);
  try { audioStep(meP, dt, now); } catch (err) { console.error(err); }
  try { drawOverlay(meP, dt, now); } catch (err) { console.error(err); }
}

function stepSnd(p, meP) {
  const mine = p.id === myId;
  if (!mine) { spatial(p.x, p.y, meP); if (curNear < 0.2) return; } else { curPan = 0; curNear = 1; }
  curWet = 0.05;
  const st = p.stance || 'stand';
  let vol = mine ? (st === 'prone' ? 0.012 : st === 'crouch' ? 0.03 : 0.085) : (st === 'prone' ? 0.01 : st === 'crouch' ? 0.03 : 0.085) * curNear;
  if (p.zombie) {
    vol = (p.zombie === 'brute' ? 0.13 : 0.07) * curNear;
    nz(0.12, vol, 400); // 발을 끄는 소리
  }
  nz(0.06, vol * 2.2, rnd(500, 900)); tn(rnd(60, 85), 0.07, 'sine', vol * 1.4, 40);
  curWet = 0.1;
}

function nearestZombie(meP, r) {
  let best = null, bd = r;
  for (const p of players) if (p.zombie && p.alive !== false) { const d = Math.hypot(p.x - meP.x, p.y - meP.y); if (d < bd) { bd = d; best = p; } }
  return best;
}

function audioStep(meP, dt, now) {
  if (typeof actx === 'undefined' || !actx || actx.state !== 'running' || !meP) return;
  const a = actx, alive = meP.alive !== false;
  startWind(a);
  wind.g.gain.setTargetAtTime(alive ? 0.04 : 0.012, a.currentTime, 0.5);

  for (const p of players) if (p.zombie) zInfo.set(p.id, { kind: p.zombie, x: p.x, y: p.y, t: now });
  for (const [id, z] of zInfo) if (now - z.t > 3000) { zInfo.delete(id); zVo.delete(id); }

  // 발소리
  const seen = new Set();
  for (const p of players) {
    if (p.alive === false) continue;
    seen.add(p.id);
    let s = steps.get(p.id);
    if (!s) { steps.set(p.id, { x: p.x, y: p.y, d: 0 }); continue; }
    const dist = Math.hypot(p.x - s.x, p.y - s.y); s.x = p.x; s.y = p.y;
    if (dist > 120 || p.grounded === false) continue;
    s.d += dist;
    const stride = p.zombie ? 46 : p.stance === 'crouch' ? 44 : p.stance === 'prone' ? 36 : 62;
    if (s.d >= stride) { s.d = 0; if (Math.hypot(p.x - meP.x, p.y - meP.y) < 650) stepSnd(p, meP); }
  }
  for (const id of steps.keys()) if (!seen.has(id)) steps.delete(id);
  if (alive && meP.grounded && !prevMe.grounded) { curPan = 0; curNear = 1; nz(0.08, 0.12, 500); tn(70, 0.1, 'sine', 0.12, 40); }
  prevMe.grounded = meP.grounded !== false;

  // 좀비 신음
  let anyZ = false;
  for (const p of players) {
    if (!p.zombie || p.alive === false) continue;
    anyZ = true;
    const d = Math.hypot(p.x - meP.x, p.y - meP.y);
    if (d > 1000) continue;
    let vo = zVo.get(p.id); if (!vo) { vo = { next: now + rnd(500, 4000) }; zVo.set(p.id, vo); }
    if (now > vo.next && now > gCd) {
      spatial(p.x, p.y, meP); curWet = 0.15;
      groan(p.zombie, clamp(1 - d / 1000, 0.05, 1) * 0.2, false);
      curWet = 0.1;
      vo.next = now + rnd(2500, 6500) * (d < 350 ? 0.45 : 1); gCd = now + 180;
    }
  }
  // 멀리서 들리는 울부짖음
  if (anyZ && alive && now > howlT) {
    howlT = now + rnd(25000, 60000);
    curPan = rnd(-0.8, 0.8); curNear = 0.1; curWet = 0.6; groan('brute', 0.06, false); curPan = 0; curNear = 1; curWet = 0.1;
  }

  curPan = 0; curNear = 1;
  const m = typeof me !== 'undefined' ? me : null;
  if (!alive) {
    if (prevMe.alive) { tn(880, 1.4, 'sine', 0.05); tn(60, 0.6, 'sine', 0.2, 30); }
    prevMe.alive = false; prevMe.hunger = null; return;
  }
  prevMe.alive = true;

  // 피격(이벤트 없이 HP만 깎인 경우: 좀비 근접 공격 등)
  if (prevMe.hp - meP.hp >= 3 && now - lastHitEvt > 200) {
    const z = nearestZombie(meP, 130);
    if (z) { SFX.hurt(); damageFlash = Math.max(damageFlash, 0.35); hurtFX(z.x, z.y, true, meP); }
  }
  prevMe.hp = meP.hp;

  // 생존 수치 기반 사운드
  const hp = clamp(meP.hp, 0, 100);
  if (hp <= 40) {
    const sev = (40 - hp) / 40;
    if (now > hbT) { hbPulse = Math.max(hbPulse, 0.7); heartbeat(0.14 + 0.12 * sev); hbT = now + (1100 - 550 * sev); }
    if (hp <= 25 && now > breathT) { nz(0.7, 0.06 + 0.04 * sev, 1400, 'bandpass', 0.8); breathT = now + 2200; }
  }
  if (m) {
    if (m.bleed > 0 && now > dripT) { tn(rnd(800, 1000), 0.05, 'sine', 0.05, 350); dripT = now + 1400 / Math.max(0.5, m.bleed); }
    if (m.hunger <= 15 && now > growlT) { tn(70, 0.5, 'sawtooth', 0.05, 45); nz(0.4, 0.04, 300); growlT = now + 25000; }
    if ((m.thirst <= 15 || m.infection >= 40) && now > coughT) { for (let i = 0; i < 2; i++) later(i * 160, () => nz(0.1, 0.12, 1800, 'bandpass', 1)); coughT = now + rnd(20000, 40000); }
    if (typeof m.hunger === 'number') {
      if (prevMe.hunger != null) {
        if (m.hunger - prevMe.hunger >= 5) { for (let i = 0; i < 3; i++) later(i * 200, () => nz(0.08, 0.1, 1400)); later(700, () => tn(120, 0.12, 'sine', 0.1, 70)); }
        if (m.thirst - prevMe.thirst >= 5) { for (let i = 0; i < 3; i++) later(i * 180, () => tn(260, 0.14, 'sine', 0.08, 110)); }
        if (prevMe.bleed - m.bleed >= 0.5) { nz(0.3, 0.12, 5000, 'highpass'); later(280, () => tn(500, 0.05, 'square', 0.04)); }
        if (prevMe.inf - m.infection >= 20) { for (let i = 0; i < 3; i++) later(i * 90, () => nz(0.04, 0.08, 6000, 'highpass')); later(400, () => tn(120, 0.12, 'sine', 0.1, 70)); }
      }
      prevMe.hunger = m.hunger; prevMe.thirst = m.thirst; prevMe.bleed = m.bleed; prevMe.inf = m.infection;
    }
  }
}

/* ================= 오버레이 캔버스 (VFX) ================= */
const cv = document.createElement('canvas');
cv.id = 'fxc';
cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:3;pointer-events:none';
document.body.appendChild(cv);
const c = cv.getContext('2d');
function resize() { cv.width = innerWidth; cv.height = innerHeight; }
addEventListener('resize', resize); resize();
for (let i = 0; i < 36; i++) dust.push({ x: Math.random(), y: Math.random(), vx: rnd(-0.01, 0.015), vy: rnd(-0.006, 0.006), r: rnd(0.6, 1.8), a: rnd(0.05, 0.16), ph: Math.random() * 6.28 });

function drawOverlay(meP, dt, now) {
  const W = cv.width, H = cv.height, R = Math.hypot(W, H) / 2;
  c.clearRect(0, 0, W, H);
  if (!meP) return;
  const alive = meP.alive !== false, hp = clamp(meP.hp, 0, 100), m = typeof me !== 'undefined' ? me : {};
  const sev = alive ? clamp((45 - hp) / 45, 0, 1) : 1;
  hbPulse = Math.max(0, hbPulse - dt * 3.5); muzzle = Math.max(0, muzzle - dt * 1.2); flashO = Math.max(0, flashO - dt * 1.6);
  healPulse = Math.max(0, healPulse - dt * 1.4); boostFx = Math.max(0, boostFx - dt * 0.35); toastT = Math.max(0, toastT - dt);

  // 비네트: 기본 분위기 + 저체력 + 심장박동
  const va = 0.2 + sev * 0.45 + hbPulse * 0.25 * sev;
  let gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, R * 1.05);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(${Math.round(90 * sev)},0,0,${Math.min(0.9, va)})`);
  c.fillStyle = gr; c.fillRect(0, 0, W, H);

  if (alive && m.bleed > 0) { // 출혈: 가장자리 붉은 맥동
    const pa = 0.05 + 0.04 * Math.sin(now / 420) * Math.min(1, m.bleed);
    gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, R);
    gr.addColorStop(0, 'rgba(150,0,0,0)'); gr.addColorStop(1, `rgba(150,10,10,${pa * 3})`);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
  }
  if (alive && m.infection > 50) { // 감염: 녹색 기운
    c.fillStyle = `rgba(60,120,40,${(m.infection - 50) / 50 * 0.14 * (0.6 + 0.4 * Math.sin(now / 700))})`;
    c.fillRect(0, 0, W, H);
  }

  // 먼지 입자
  if (alive) {
    c.fillStyle = '#dcd6c4';
    for (const d of dust) {
      d.x += d.vx * dt; d.y += (d.vy + Math.sin(now / 1500 + d.ph) * 0.004) * dt;
      if (d.x < -0.02) d.x = 1.02; else if (d.x > 1.02) d.x = -0.02; if (d.y < -0.02) d.y = 1.02; else if (d.y > 1.02) d.y = -0.02;
      c.globalAlpha = d.a; c.beginPath(); c.arc(d.x * W, d.y * H, d.r, 0, 6.283); c.fill();
    }
    c.globalAlpha = 1;
  }

  // 피격 방향 표시
  for (let i = dmgInd.length - 1; i >= 0; i--) {
    const d = dmgInd[i]; d.life -= dt; if (d.life <= 0) { dmgInd.splice(i, 1); continue; }
    const phi = (d.ang - meP.a) - Math.PI / 2, al = clamp(d.life / d.max * 1.3, 0, 1);
    c.save(); c.lineCap = 'round'; c.strokeStyle = `rgba(225,25,30,${al * 0.85})`; c.shadowColor = '#e11'; c.shadowBlur = 18; c.lineWidth = 14;
    c.beginPath(); c.arc(W / 2, H / 2, Math.min(W, H) * 0.38, phi - 0.32, phi + 0.32); c.stroke(); c.restore();
  }

  // 화면 피
  for (let i = splats.length - 1; i >= 0; i--) {
    const s = splats[i]; s.life -= dt; if (s.life <= 0) { splats.splice(i, 1); continue; }
    const al = Math.min(1, s.life / s.max * 1.6), age = s.max - s.life;
    c.fillStyle = `rgba(110,6,10,${al * 0.85})`;
    for (const b of s.blobs) { c.beginPath(); c.arc(s.x + b.dx * s.r * 0.7, s.y + b.dy * s.r * 0.7, s.r * b.r, 0, 6.283); c.fill(); }
    c.fillStyle = `rgba(150,10,14,${al * 0.7})`; c.beginPath(); c.arc(s.x, s.y, s.r * 0.45, 0, 6.283); c.fill();
    c.fillStyle = `rgba(110,6,10,${al * 0.8})`; c.fillRect(s.x - 2, s.y, 4, Math.min(s.drip, age * 30));
  }

  // 섬광: 총구 / 폭발
  if (muzzle > 0) { c.fillStyle = `rgba(255,220,150,${muzzle * 0.7})`; c.fillRect(0, 0, W, H); }
  if (flashO > 0) { c.fillStyle = `rgba(255,190,110,${flashO * 0.6})`; c.fillRect(0, 0, W, H); }

  // 회복 / 부스트
  if (healPulse > 0) {
    gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, R);
    gr.addColorStop(0, 'rgba(60,220,120,0)'); gr.addColorStop(1, `rgba(60,220,120,${healPulse * 0.4})`);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
  }
  if (boostFx > 0 || (alive && m.bst > 0)) { // 속도선
    const al = Math.max(boostFx, m.bst > 0 ? 0.5 : 0) * 0.14;
    c.strokeStyle = `rgba(255,235,170,${al})`; c.lineWidth = 1.5; c.beginPath();
    for (let i = 0; i < 26; i++) { const an = Math.random() * 6.283, r1 = R * rnd(0.5, 0.65), r2 = R * rnd(0.8, 1); c.moveTo(W / 2 + Math.cos(an) * r1, H / 2 + Math.sin(an) * r1); c.lineTo(W / 2 + Math.cos(an) * r2, H / 2 + Math.sin(an) * r2); }
    c.stroke();
  }

  // 사망 시 더 짙은 붉은 기운
  if (!alive) { c.fillStyle = 'rgba(80,0,0,0.35)'; c.fillRect(0, 0, W, H); }

  // 음소거 안내
  if (toastT > 0) { c.fillStyle = `rgba(255,255,255,${Math.min(1, toastT)})`; c.font = 'bold 15px system-ui'; c.textAlign = 'center'; c.fillText(toast, W / 2, H - 120); }

  // 저체력: 3D 화면 채도 감소 (200ms 간격으로만 갱신)
  if (now - filterT > 200) {
    filterT = now;
    const sat = alive ? 1 - sev * 0.65 : 0.15, g3 = document.getElementById('fps3d');
    if (g3 && Math.abs(sat - lastFilter) > 0.03) { lastFilter = sat; g3.style.filter = sat < 0.98 ? `saturate(${sat.toFixed(2)}) contrast(${(1 + sev * 0.1).toFixed(2)})` : ''; }
  }
}

/* ================= 입력 ================= */
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyN' || e.repeat) return;
  if (typeof typing !== 'undefined' && typing) return;
  if (e.target && e.target.tagName === 'INPUT') return;
  FX.mute = !FX.mute;
  if (bus) bus.master.gain.setTargetAtTime(FX.mute ? 0 : FX.vol, bus.ctx.currentTime, 0.03);
  try { localStorage.setItem('fxMute', FX.mute ? '1' : '0'); } catch (err) {}
  toast = FX.mute ? '소리 꺼짐 (N)' : '소리 켜짐 (N)'; toastT = 1.6;
});

requestAnimationFrame(frame);
})();

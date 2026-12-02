const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);

let ws, myId = null;
let world = { W: 4800, H: 3200, walls: [], playerR: 16 };
let weapons = {}, order = [], slotsN = 4, attachments={}, compatibility={};
let players = [], bullets = [], items = [], mines = [], gren = [], smokes = [], fires = [], covers=[], devices=[], tactical={};
let coverTypes={}, desiredStance="stand";const casings=[],impactFX=[];
// 서버가 보내주는 내 인벤토리 정보: inv 항목 = 0(빈칸) | [무기, 탄약] | 'medkit' | 'drink' | 'mine' | 'grenade' | 'smoke'
let me = { sel: 0, inv: [0, 0, 0, 0], rl: 0, rd: 0, use: null, bst: 0 };
const prev = new Map(); // id -> {x,y}  (보간용)
let lastStateAt = 0, itemsReceivedAt = 0;

const input = { mx: 0, my: 0, shoot: false, angle: 0, slot: 0, reload: false, use: false, pick: false, drop: false };
const keyState = { up: false, down: false, left: false, right: false };
const mouse = { x: 0, y: 0 };
input.pitch=0; input.ads=false;

let touchMode = false, mapOpen=false;
const VIEW_W = 1280, VIEW_H = 720; // 기기와 상관없이 비슷한 시야를 갖도록 배율 고정
let scale = 1;

const ITEM_NAME = { medkit: '구급상자', drink: '에너지드링크', mine: '지뢰', grenade: '수류탄', smoke: '연막탄', molotov: '화염병', flash: '섬광탄', dynamite: '다이너마이트', sandbag:'모래주머니',woodwall:'나무벽' };
const ITEM_HINT = {
  medkit: 'HP +60', drink: '이동속도 ↑', mine: '발밑에 설치', grenade: '조준 방향으로 투척', smoke: '조준 방향으로 투척', molotov: '불바다 6초', flash: '시야를 하얗게', dynamite: '대폭발', sandbag:'낮은 엄폐물 설치',woodwall:'높은 엄폐물 설치',
};
const KICK = { pistol: 3, revolver: 6, smg: 2, rifle: 3, shotgun: 7, dmr: 5, sniper: 9, lmg: 3, rocket: 10, bat: 4, crossbow: 5, boomerang: 2, uzi: 2, ak47: 4, deagle: 6, sawedoff: 9, autoshotgun: 6, minigun: 3, antimat: 12, railgun: 11, glauncher: 8, taser: 2, knives: 2 };

/* 이펙트 상태 */
const particles = [];
const flashes = [];      // 총구 화염
const rings = [];        // 폭발 링
const arcs = [];         // 방망이 스윙
let shake = 0;
let damageFlash = 0;
let hitMarker = 0;
let killMarker = 0;

function resize() {
  canvas.width = innerWidth; canvas.height = innerHeight;
  scale = Math.max(canvas.width / VIEW_W, canvas.height / VIEW_H);
  updateRotate();
}
function updateRotate() {
  $('rotate').style.display = (touchMode && innerHeight > innerWidth) ? 'flex' : 'none';
}
addEventListener('resize', resize);

/* ---------------- 입력 방식(마우스/터치) 자동 전환 ---------------- */
function setTouchMode(on) {
  if (touchMode === on) return;
  touchMode = on;
  document.body.classList.toggle('touch', on);
  stick.move = null; stick.aim = null; input.shoot = false;
  lastBoardKey = '';
  updateRotate();
}
addEventListener('pointerdown', (e) => setTouchMode(e.pointerType === 'touch'), true);
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') setTouchMode(false); }, true);

/* ---------------- 사운드 (WebAudio 합성, 파일 불필요) ---------------- */
let actx = null;
function ac() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'square', vol = 0.08, slideTo = null) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g).connect(a.destination);
  o.start(); o.stop(a.currentTime + dur);
}
function noise(dur, vol = 0.15, cutoff = 2500) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination); src.start();
}
function volAt(x, y) {
  const p = players.find((q) => q.id === myId);
  if (!p) return 1;
  return Math.max(0, 1 - Math.hypot(p.x - x, p.y - y) / 1100);
}
const SND = { uzi: 'smg', ak47: 'rifle', deagle: 'revolver', sawedoff: 'shotgun', autoshotgun: 'shotgun', minigun: 'lmg', antimat: 'sniper', glauncher: 'rocket', knives: 'boomerang', shuriken: 'boomerang' };
const SFX = {
  shot(w, v) {
    if(v<=0.001)return;
    if (['toaster','pizza','rubberduck','soap'].includes(w)) {tone(420,0.16,'triangle',0.10*v,140);noise(0.05,0.07*v,1000);return;}
    if (w==='watergun') {noise(0.07,0.12*v,1300);tone(520,0.05,'sine',0.035*v,240);return;}
    if (['remote','pulse','nova','needle'].includes(w)) {tone(w==='nova'?300:1200,0.18,'sawtooth',0.09*v,w==='nova'?80:300);return;}

    if (w === 'slipper' || w === 'rock' || w === 'banana') { tone(520, 0.14, 'triangle', 0.13 * v, 140); noise(0.035, 0.06 * v, 1400); return; }
    if (w === 'amongus') { tone(320, 0.14, 'square', 0.07 * v, 500); tone(640, 0.22, 'triangle', 0.08 * v, 180); return; }
    if (w === 'ohio') { tone(180, 0.2, 'sawtooth', 0.08 * v, 850); return; }
    if (w === 'cola') { noise(0.065, 0.13 * v, 1800); return; }
    if (['plasma', 'burstlaser', 'frost', 'ricochet'].includes(w)) { tone(1100, 0.17, 'triangle', 0.10 * v, 230); return; }
    w = SND[w] || w;
    switch (w) {
      case 'railgun': tone(1800, 0.25, 'sawtooth', 0.12 * v, 200); noise(0.1, 0.1 * v, 6000); break;
      case 'taser': tone(1200, 0.2, 'square', 0.07 * v, 300); break;
      case 'flame': noise(0.1, 0.16 * v, 1600); break;
      case 'shotgun': noise(0.22, 0.30 * v, 1800); tone(110, 0.15, 'sawtooth', 0.10 * v, 50); break;
      case 'smg': noise(0.06, 0.14 * v, 3500); tone(260, 0.05, 'square', 0.04 * v, 120); break;
      case 'rifle': noise(0.08, 0.20 * v, 2800); tone(170, 0.08, 'sawtooth', 0.07 * v, 80); break;
      case 'lmg': noise(0.09, 0.24 * v, 2200); tone(120, 0.09, 'sawtooth', 0.09 * v, 60); break;
      case 'revolver': noise(0.14, 0.30 * v, 2200); tone(140, 0.12, 'square', 0.09 * v, 60); break;
      case 'dmr': noise(0.16, 0.28 * v, 2400); tone(150, 0.14, 'sawtooth', 0.09 * v, 50); break;
      case 'sniper': noise(0.32, 0.34 * v, 1500); tone(90, 0.3, 'sawtooth', 0.14 * v, 35); break;
      case 'rocket': noise(0.4, 0.22 * v, 900); tone(80, 0.35, 'sawtooth', 0.10 * v, 200); break;
      case 'crossbow': tone(420, 0.12, 'triangle', 0.10 * v, 140); noise(0.05, 0.08 * v, 4000); break;
      case 'boomerang': tone(500, 0.18, 'triangle', 0.07 * v, 300); break;
      default: noise(0.09, 0.20 * v, 3000); tone(200, 0.08, 'square', 0.07 * v, 90);
    }
  },
  boom(v) { noise(0.7, 0.55 * v, 700); tone(55, 0.5, 'sawtooth', 0.18 * v, 28); },
  hit(v) { tone(620, 0.06, 'square', 0.07 * v, 380); },
  kill(v) { tone(440, 0.22, 'sawtooth', 0.09 * v, 120); noise(0.15, 0.12 * v, 1200); },
  wall(v) { noise(0.04, 0.05 * v, 5000); },
  reload(v) { tone(900, 0.04, 'square', 0.05 * v); setTimeout(() => tone(600, 0.05, 'square', 0.05 * v), 160); },
  pick(v) { tone(660, 0.08, 'triangle', 0.09 * v); setTimeout(() => tone(990, 0.1, 'triangle', 0.09 * v), 80); },
  heal(v) { tone(520, 0.1, 'triangle', 0.09 * v); setTimeout(() => tone(780, 0.12, 'triangle', 0.09 * v), 90); setTimeout(() => tone(1040, 0.16, 'triangle', 0.09 * v), 190); },
  drink(v) { noise(0.25, 0.10 * v, 6000); tone(300, 0.25, 'sawtooth', 0.05 * v, 900); },
  swing(v) { noise(0.12, 0.16 * v, 1400); tone(240, 0.1, 'triangle', 0.08 * v, 90); },
  plant(v) { tone(300, 0.06, 'square', 0.07 * v); setTimeout(() => tone(300, 0.06, 'square', 0.07 * v), 120); },
  throw(v) { noise(0.1, 0.1 * v, 2000); },
  hiss(v) { noise(0.9, 0.16 * v, 7000); },
  flash(v) { tone(2400, 0.4, 'sine', 0.09 * v, 500); },
  hurt() { tone(140, 0.18, 'sawtooth', 0.12, 60); },
  dingMe() { tone(1100, 0.07, 'triangle', 0.09, 1500); },
};

/* ---------------- 파티클 ---------------- */
function burst(x, y, n, color, speed, life) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.4), max: life, color });
  }
}

function handleEvents(evs) {
  for (const e of evs) {
    const v = volAt(e.x != null ? e.x : 0, e.y != null ? e.y : 0);
    if(e.k==='devicefire'){tone(160,.07,'triangle',.06*v,90);impactFX.push({x:e.tx,y:e.tz,z:e.ty,vx:(e.tx-e.x)*8,vy:(e.tz-e.z)*8,vz:(e.ty-e.y)*8,life:.07,col:'#9bbfc5'});}
    if(e.k==='intercept'){noise(.12,.13*v,1800);burst(e.x,e.y,8,'#8fb8cd',90,.22);}
    if(e.k==='build'||e.k==='breakcover'){noise(.22,.13*v,e.k==='build'?900:2400);tone(120,.1,'triangle',.04*v,55);if(e.k==='breakcover')burst(e.x,e.y,18,e.kind==='woodwall'?'#ac8154':'#b8aa80',130,.5);}
    if(e.k==='wall'){for(let j=0;j<6;j++)impactFX.push({x:e.x,y:e.z??20,z:e.y,vx:(Math.random()-.5)*110,vy:20+Math.random()*65,vz:(Math.random()-.5)*110,life:.17+Math.random()*.15,col:e.material==='woodwall'?'#c9a478':e.material==='sandbag'?'#d2c6a1':'#f5d8a0'});}
    if(e.k==='shot'&&isCartridge(e.w)&&casings.length<100){const a=e.a||0,side=a+Math.PI/2;casings.push({x:e.x+Math.cos(a)*12+Math.cos(side)*8,y:(e.z??37)-4,z:e.y+Math.sin(a)*12+Math.sin(side)*8,vx:Math.cos(side)*65+Math.cos(a)*8,vy:70+Math.random()*25,vz:Math.sin(side)*65+Math.sin(a)*8,spin:Math.random()*6,life:1.4});}
    if (e.k === 'shot') {
      if(e.quiet){noise(.055,.075*v,1350);tone(130,.055,"triangle",.035*v,75);}else SFX.shot(e.w, v);
      const wi = weapons[e.w];
      if (e.id!==myId && wi && wi.style) burst(e.x + Math.cos(e.a) * 24, e.y + Math.sin(e.a) * 24, 4, wi.col, 90, 0.25);
      if(e.id!==myId&&!e.quiet)flashes.push({ x: e.x + Math.cos(e.a) * 24, y: e.y + Math.sin(e.a) * 24, life: 0.06 });
      if (e.id === myId) { shake = Math.max(shake, KICK[e.w] || 3); recoil=Math.min(1.4,recoil*.45+(KICK[e.w]||3)/6*(e.recoil||1)); }
    } else if (e.k === 'hit') {
      burst(e.x, e.y, e.kill ? 22 : 8, e.kill ? '#f85149' : '#ff7b72', e.kill ? 220 : 130, e.kill ? 0.6 : 0.35);
      if (e.kill) SFX.kill(v); else SFX.hit(v);
      if (e.by === myId && e.target !== myId) { hitMarker = 0.18; if (e.kill) killMarker = 0.5; SFX.dingMe(); }
      if (e.target === myId) { damageFlash = 0.45; shake = Math.max(shake, 6); SFX.hurt(); }
    } else if (e.k === 'boom') {
      rings.push({ x: e.x, y: e.y, r: e.r, life: 0.45, max: 0.45, color: weapons[e.w]?.style ? weapons[e.w].col : null });
      if (e.w === 'amongus') burst(e.x, e.y, 28, '#f43f5e', 280, 0.75);
      burst(e.x, e.y, 40, '#ff9f43', 340, 0.7);
      burst(e.x, e.y, 16, '#f85149', 200, 0.6);
      SFX.boom(v);
      shake = Math.max(shake, 14 * v);
    } else if (e.k === 'wall') {
      burst(e.x, e.y, 3, '#8b949e', 90, 0.2);
      SFX.wall(v * 0.6);
    } else if (e.k === 'reload') {
      SFX.reload(v);
    } else if (e.k === 'pick') {
      burst(e.x, e.y, 12, itemColor(e.t, e.w), 140, 0.45);
      SFX.pick(e.id === myId ? 1 : v);
    } else if (e.k === 'swing') {
      const wi = weapons[e.w];
      arcs.push({ x: e.x, y: e.y, a: e.a, r: e.r || 50, w: e.arc || 1, life: 0.16, max: 0.16, color: wi && wi.style ? wi.col : null });
      if (e.w === 'bonk' || e.w === 'hammer') { tone(260, 0.19, 'triangle', 0.16 * v, 65); }
      else if (e.w === 'chicken') { tone(950, 0.12, 'sawtooth', 0.075 * v, 350); }
      else if (e.w === 'keyboard') { noise(0.09, 0.14 * v, 3700); }
      else if (e.w === 'fish') { noise(0.13, 0.15 * v, 900); }
      else SFX.swing(e.id === myId ? 1 : v);
      if (e.id === myId) {shake = Math.max(shake, 3); swingAnim=1;meleeStart=performance.now();meleeDuration=(e.duration||.45)*1000;meleeImpact=(e.delay||.15)*1000;meleeKey=e.w;}
    } else if (e.k === 'flash') {
      SFX.flash(v);
      burst(e.x, e.y, 14, '#ffffff', 260, 0.35);
    } else if (e.k === 'fire') {
      burst(e.x, e.y, 24, '#ff9f43', 200, 0.6);
      SFX.boom(v * 0.35);
    } else if (e.k === 'plant') {
      burst(e.x, e.y, 6, '#ff7b72', 60, 0.3);
      SFX.plant(v);
    } else if (e.k === 'throw') {
      SFX.throw(v);
    } else if (e.k === 'smoke') {
      SFX.hiss(v);
    } else if (e.k === 'heal') {
      burst(e.x, e.y, 18, '#3fb950', 150, 0.6);
      SFX.heal(e.id === myId ? 1 : v);
    } else if (e.k === 'boost') {
      burst(e.x, e.y, 18, '#e3b341', 170, 0.6);
      SFX.drink(e.id === myId ? 1 : v);
    }
  }
}

/* ---------------- 접속 ---------------- */
async function boot() {
  let user, providers;
  try {
    const r = await fetch('/api/me');
    ({ user, providers } = await r.json());
  } catch (err) {
    showMsg('게임 서버에 연결할 수 없습니다.\n정적 사이트(GitHub Pages 등)로 열었거나 Node 서버가 실행 중이 아닙니다.');
    $('msg').style.whiteSpace = 'pre-line';
    return;
  }
  if (!user) {
    $('login').style.display = 'flex';
    $('b-github').style.display = providers.github ? 'block' : 'none';
    $('b-google').style.display = providers.google ? 'block' : 'none';
    $('b-guest').style.display = providers.guest ? 'block' : 'none';
    if (!providers.github && !providers.google && !providers.guest) $('none').style.display = 'block';
    return;
  }
  $('who').querySelector('span').textContent = user.name;
  askNickname(user.name);
}

function askNickname(defaultName) {
  let saved = '';
  try { saved = localStorage.getItem('nick') || ''; } catch (e) {}
  const box = $('nick'), inp = $('nickinput');
  box.style.display = 'flex';
  inp.value = saved || defaultName || '';
  if (!touchMode) { inp.focus(); inp.select(); }
  const go = () => {
    const name = inp.value.replace(/[<>]/g, '').trim().slice(0, 12) || defaultName || 'Player';
    try { localStorage.setItem('nick', name); } catch (e) {}
    box.style.display = 'none';
    $('who').querySelector('span').textContent = name;
    ac(); // 사용자 클릭 시점에 오디오 활성화
    connect(name);
  };
  $('nickbtn').onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

function showMsg(t) { const m = $('msg'); if (t) { m.textContent = t; m.style.display = 'flex'; } else m.style.display = 'none'; }

function connect(name) {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?name=${encodeURIComponent(name)}`);
  showMsg('서버에 연결하는 중... (10초 이상 걸리면 잠시 후 새로고침)');
  ws.onopen = () => showMsg('연결됨, 게임 데이터를 기다리는 중...');
  ws.onerror = () => showMsg('연결 오류가 발생했습니다. 새로고침 해주세요.');
  ws.onclose = (e) => showMsg(`연결이 끊어졌습니다 (코드 ${e.code}). 새로고침 해주세요.`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'init') {
      showMsg('');
      myId = m.id;
      world = { W: m.W, H: m.H, walls: m.walls, playerR: m.playerR, eye:m.eye||37,zones:m.zones||[],trees:m.trees||[],buildings:m.buildings||[] };coverTypes=m.coverTypes||{};tactical=m.tactical||{};for(const [k,d] of Object.entries(tactical)){ITEM_NAME[k]=d.name;ITEM_HINT[k]=d.hint;}
      weapons = m.weapons || {}; attachments=m.attachments||{};compatibility=m.compatible||{}; order = m.order || order; slotsN = m.slots || 4;
    } else if (m.t === 'state') {
      for (const p of players) prev.set(p.id, { x: p.x, y: p.y,z:p.z||0,eye:p.eye??37 });
      players = m.players; bullets = m.bullets; covers=m.covers||[];devices=m.devices||[];const own=players.find(p=>p.id===myId);if(own&&!own.alive)desiredStance="stand";
      if (m.items) { items = m.items; itemsReceivedAt = performance.now(); } // 만료 시간은 서버 기준
      mines = m.mines || []; gren = m.gr || []; smokes = m.sm || []; fires = m.fr || [];
      lastStateAt = performance.now();
      if (m.ev) handleEvents(m.ev);
      renderBoard();
    } else if (m.t === 'me') {
      me = m; if(input.slot >= (me.capacity||4)) input.slot=0;
    } else if (m.t === 'feed') addFeed(m.msg);
    else if (m.t === 'chat') addChat(m.name, m.msg);
    else if (m.t === 'kicked') { ws.onclose = null; showMsg('다른 곳에서 접속하여 연결이 종료되었습니다.'); }
  };
}

function addFeed(msg) {
  const d = document.createElement('div'); d.textContent = msg; $('feed').appendChild(d);
  setTimeout(() => d.remove(), 6000);
  const lim = touchMode ? 3 : 6;
  while ($('feed').children.length > lim) $('feed').firstChild.remove();
}

let lastBoardKey = '';
function renderBoard() {
  const top = players.filter(p=>!p.zombie).sort((a, b) => b.score - a.score).slice(0, touchMode ? 4 : 8);
  const key = touchMode + JSON.stringify(top.map((p) => [p.id === myId, p.name, p.score, p.deaths]));
  if (key === lastBoardKey) return;
  lastBoardKey = key;
  const b = $('board'); b.innerHTML = '<h4>SURVIVORS (K / D)</h4>';
  for (const p of top) {
    const row = document.createElement('div');
    row.style.fontWeight = p.id === myId ? '700' : '400';
    const n = document.createElement('span'); n.textContent = p.name;
    const s = document.createElement('span'); s.textContent = `${p.score} / ${p.deaths}`;
    row.append(n, s); b.appendChild(row);
  }
}

/* ---------------- 인벤토리 헬퍼 ---------------- */
function heldEntry() { return me.inv[input.slot] || null; }
function heldAttachments(){return Array.isArray(heldEntry())?(heldEntry()[2]||{}):{};}
function heldIsGun() { return Array.isArray(heldEntry()); }
function heldIsConsumable() { return typeof heldEntry() === 'string'; }
function invFull() { return me.inv.slice(0,me.capacity||4).every((e) => !!e); }
function lootRemaining(it, now = performance.now()) {
  return Number.isFinite(it[5]) ? Math.max(0, it[5] - (now - itemsReceivedAt) / 1000) : Infinity;
}
function nearestGround() {
  const p = players.find((q) => q.id === myId);
  if (!p || !p.alive || (p.z||0)>45) return null;
  let best = null, bd = 100, fallback=null, fd=100;
  for (const it of items) {
    if (lootRemaining(it) <= 0 || (it[6] || 0) > (performance.now() - itemsReceivedAt) / 1000) continue;
    const d = Math.hypot(it[2] - p.x, it[3] - p.y);
    if (d < 100 && ![...world.walls,...covers].some(w => {
      const dx = it[2] - p.x, dy = it[3] - p.y;
      let lo = 0, hi = 1;
      for (const [origin, delta, min, max] of [[p.x, dx, w.x, w.x + w.w], [p.y, dy, w.y, w.y + w.h]]) {
        if (Math.abs(delta) < 1e-9) { if (origin < min || origin > max) return false; continue; }
        const a = (min - origin) / delta, b = (max - origin) / delta;
        lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
        if (lo > hi) return false;
      }
      return true;
    })) { if((it[1]==='bag6'&&(me.capacity||4)>=6)||(it[1]==='bag8'&&(me.capacity||4)>=8))continue; const a=attachments[it[4]],can=it[1]!=='attachment'||((compatibility[heldKey()]||[]).includes(it[4])&&heldAttachments()[a?.slot]!==it[4]);if(can&&d<bd){bd=d;best=it;}else if(!can&&d<fd){fd=d;fallback=it;} }
  }
  return best||fallback;
}
function tapSlot(i) {
  if (i === input.slot && heldIsConsumable()) input.use = true; // 이미 선택한 소모품 칸을 다시 누르면 사용
  else input.slot = i;
}

function slotRects() {
  const n=me.capacity||4, gap=5,w=Math.min(touchMode?84:104,Math.floor((canvas.width-28-(n-1)*gap)/n)),h=touchMode?54:46;
  const total = n * w + (n - 1) * gap;
  const x0 = canvas.width / 2 - total / 2, y = canvas.height - 12 - h;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y, w, h }));
}
function hitSlot(x, y) {
  const rs = slotRects();
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y - 6 && y <= r.y + r.h + 6) return i;
  }
  return -1;
}

/* ---------------- 키보드 / 마우스 ---------------- */
const keys = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const chatInput = $('chatinput');
let typing = false;

function addChat(name, msg) {
  const log = $('chatlog');
  const d = document.createElement('div');
  const b = document.createElement('b'); b.textContent = name + ': ';
  const t = document.createElement('span'); t.textContent = msg;
  d.append(b, t); log.appendChild(d);
  while (log.children.length > 8) log.firstChild.remove();
  setTimeout(() => d.classList.add('old'), 12000);
  setTimeout(() => d.remove(), 12600);
}

function releaseInputs() {
  keyState.up = keyState.down = keyState.left = keyState.right = false;
  input.shoot = false; ads=false;
}
function openChat() {
  typing = true;
  if(document.pointerLockElement===canvas)document.exitPointerLock();
  releaseInputs();
  chatInput.style.display = 'block'; $('chathint').style.display = 'none';
  chatInput.value = ''; chatInput.focus();
}
function closeChat(send) {
  const text = chatInput.value.trim();
  typing = false;
  if (send && text && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'chat', msg: text }));
  chatInput.style.display = 'none'; $('chathint').style.display = 'block';
  chatInput.blur();
}
chatInput.addEventListener('blur', () => { if (typing && touchMode) closeChat(true); });
$('chatbtn').onclick = () => { if (!myId) return; if (typing) closeChat(true); else openChat(); };
$('fsbtn').onclick = () => {
  const el = document.documentElement;
  try {
    const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    Promise.resolve(p).then(() => { try { screen.orientation.lock('landscape'); } catch (e) {} }).catch(() => {});
  } catch (e) {}
};

addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT' && e.target !== chatInput) return; // 닉네임 입력 중
  ac();
  if (typing) {
    if (e.key === 'Enter') { closeChat(true); e.preventDefault(); }
    else if (e.key === 'Escape') { closeChat(false); e.preventDefault(); }
    return;
  }
  if (e.key === 'Enter' && myId) { openChat(); e.preventDefault(); return; }
  if (!myId || (!touchMode && document.pointerLockElement!==canvas)) return;
  if (e.code.startsWith('Digit')) {
    const i = parseInt(e.code.slice(5), 10) - 1;
    if (i >= 0 && i < (me.capacity||4)) input.slot = i;
    return;
  }
  if (!e.repeat) {
    if(e.code==='Space'){if(desiredStance==='prone')desiredStance='stand';else{desiredStance='stand';input.jump=true;}e.preventDefault();return;}
    if(e.code==='ControlLeft'||e.code==='ControlRight'){desiredStance=desiredStance==='crouch'?'stand':'crouch';e.preventDefault();return;}
    if(e.code==='KeyV'){desiredStance=desiredStance==='prone'?'stand':'prone';e.preventDefault();return;}
    if(e.code==='KeyM'){mapOpen=!mapOpen;return;}
    if (e.code === 'KeyR') { input.reload = true; return; }
    if (e.code === 'KeyE') { input.pick = true; return; }
    if (e.code === 'KeyQ') { input.drop = true; return; }
    if (['KeyZ','KeyX','KeyC'].includes(e.code)) { input.detach={KeyZ:'optic',KeyX:'grip',KeyC:'muzzle'}[e.code]; return; }
    if (e.code === 'KeyF') { input.use = true; return; }
  }
  if (keys[e.code]) { keyState[keys[e.code]] = true; e.preventDefault(); }
});
addEventListener('keyup', (e) => { if (keys[e.code]) keyState[keys[e.code]] = false; });
document.addEventListener('mousemove',e=>{if(document.pointerLockElement!==canvas||typing)return;const sens=aimSensitivity();yaw+=e.movementX*sens;pitch=clampF(pitch-e.movementY*sens,-1.48,1.48);lookSwayX=clampF(lookSwayX+e.movementX*.018,-2,2);lookSwayY=clampF(lookSwayY-e.movementY*.018,-2,2);yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));});
canvas.addEventListener('mousedown', e=>{ac();if(!myId||typing||touchMode)return;if(document.pointerLockElement!==canvas){if(e.button===0){try{const q=canvas.requestPointerLock();if(q?.catch)q.catch(()=>{});}catch(err){console.warn(err);}}return;}if(e.button===2){ads=true;e.preventDefault();return;}if(e.button===0){if(heldIsGun())input.shoot=true;else if(heldIsConsumable())input.use=true;}});
addEventListener('mouseup',e=>{if(e.button===0)input.shoot=false;if(e.button===2)ads=false;});
document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement!==canvas)releaseInputs();});
canvas.addEventListener('wheel', (e) => {
  if (!myId || typing || (!touchMode&&document.pointerLockElement!==canvas)) return;
  input.slot = (input.slot + (e.deltaY > 0 ? 1 : -1) + (me.capacity||4)) % (me.capacity||4);
}, { passive: true });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('blur', () => { releaseInputs(); stick.move = null; stick.aim = null; });

/* ---------------- 터치 조작 ---------------- */
const STICK_R = 58;
const stick = { move: null, aim: null }; // { id, ox, oy, x, y }
const btnFlash = {};

function touchButtons() {
  const W = canvas.width, H = canvas.height, x = W - 44;
  const list = [{id:'jump',x:W-110,y:H*.46,r:23,label:'점프'},{id:'stance',x:W-110,y:H*.62,r:23,label:desiredStance==='stand'?'웅크리기':desiredStance==='crouch'?'엎드리기':'일어서기'}];
  if (heldIsGun()) list.push({id:'ads',x:W-110,y:H*.30,r:25,label:ads?'정조준 해제':'정조준'});
  if (heldIsGun()) list.push({ id: 'reload', x, y: H * 0.42, r: 27, label: '장전' });
  else if (heldIsConsumable()) list.push({ id: 'use', x, y: H * 0.42, r: 27, label: '사용' });
  if (nearestGround()) list.push({ id: 'pick', x, y: H * 0.58, r: 27, label: '줍기' });
  if (heldEntry()) list.push({ id: 'drop', x, y: H * 0.74, r: 22, label: '버리기' });
  return list;
}
function hitBtn(x, y) {
  for (const b of touchButtons()) if (Math.hypot(x - b.x, y - b.y) <= b.r + 8) return b.id;
  return null;
}
function pressBtn(id) {
  if(id==='jump'){desiredStance='stand';input.jump=true;}else if(id==='stance')desiredStance=desiredStance==='stand'?'crouch':desiredStance==='crouch'?'prone':'stand';else if(id==='ads')ads=!ads;
  else if (id === 'reload') input.reload = true;
  else if (id === 'use') input.use = true;
  else if (id === 'pick') input.pick = true;
  else if (id === 'drop') input.drop = true;
  btnFlash[id] = performance.now();
}
function stickVec(s) {
  const dx = (s.x - s.ox) / STICK_R, dy = (s.y - s.oy) / STICK_R;
  return { dx, dy, len: Math.hypot(dx, dy) };
}

canvas.addEventListener('touchstart', (e) => {
  e.preventDefault(); ac();
  for (const t of e.changedTouches) {
    const x = t.clientX, y = t.clientY;
    const si = hitSlot(x, y);
    if (si >= 0) { tapSlot(si); continue; }
    const b = hitBtn(x, y);
    if (b) { pressBtn(b); continue; }
    if (x < canvas.width * 0.5) { if (!stick.move) stick.move = { id: t.identifier, ox: x, oy: y, x, y }; }
    else if (!stick.aim) stick.aim = { id: t.identifier, ox: x, oy: y, x, y };
  }
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    for (const s of [stick.move, stick.aim]) {
      if (s && s.id === t.identifier) { s.x = t.clientX; s.y = t.clientY; }
    }
  }
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (stick.move && stick.move.id === t.identifier) stick.move = null;
    if (stick.aim && stick.aim.id === t.identifier) { stick.aim = null; input.shoot = false; }
  }
}
canvas.addEventListener('touchend', (e) => { e.preventDefault(); endTouch(e); }, { passive: false });
canvas.addEventListener('touchcancel', (e) => { e.preventDefault(); endTouch(e); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

/* ---------------- 서버로 입력 전송 (30Hz) ---------------- */
setInterval(() => {
  if (!ws || ws.readyState !== 1) return;
  let mx = 0, my = 0;
  if (stick.move && !typing) {
    const v = stickVec(stick.move);
    if (v.len > 0.15) { const k = Math.min(1, v.len) / v.len; mx = v.dx * k; my = v.dy * k; }
  } else if (!typing) {
    mx = (keyState.right ? 1 : 0) - (keyState.left ? 1 : 0);
    my = (keyState.down ? 1 : 0) - (keyState.up ? 1 : 0);
    if (mx && my) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
  }
  if (touchMode) {
    if (stick.aim) {
      const v = stickVec(stick.aim);
      if(v.len>0.12){yaw+=clampF(v.dx,-1,1)*.065/aimZoom;pitch=clampF(pitch-clampF(v.dy,-1,1)*.045/aimZoom,-1.48,1.48);}
      input.shoot = v.len > 0.45 && heldIsGun();
    } else input.shoot = false;
  }
  if(!touchMode&&document.pointerLockElement!==canvas){mx=0;my=0;input.shoot=false;ads=false;}
  const forward=-my,right=mx;input.mx=Math.cos(yaw)*forward-Math.sin(yaw)*right;input.my=Math.sin(yaw)*forward+Math.cos(yaw)*right;
  input.angle=yaw;input.pitch=pitch;input.ads=aiming();input.stance=desiredStance;
  ws.send(JSON.stringify({ t: 'input', ...input }));
  input.reload = input.use = input.pick = input.drop = false; input.detach=null;input.jump=false; // 한 번만 전송
}, 1000 / 30);

/* ---------------- 그리기 도우미 ---------------- */
// 무기 본체를 (0,0) 중심, +x 방향으로 그림 (아이콘과 손에 든 모습이 공유)
// Geometric prop silhouettes, shared by ground, inventory, held items and projectiles.
function drawProp(shape, color, length) {
  ctx.save(); const s = length / 44; ctx.scale(s,s);
  const rect = (x,y,w,h,col=color) => {ctx.fillStyle=col;ctx.fillRect(x,y,w,h);};
  const poly = (pts,col=color) => {ctx.fillStyle=col;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();};
  const oval = (x,y,rx,ry,col=color) => {ctx.fillStyle=col;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();};
  const line = (pts,w,col=color) => {ctx.strokeStyle=col;ctx.lineWidth=w;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();};
  const dark='#26313c', steel='#aebbc8', wood='#805c39';
  switch(shape) {
    case 'bonk': rect(-22,-2.5,40,5,wood); rect(5,-12,17,24); rect(8,-12,3,24,'#e7b53e'); rect(19,-12,3,24,dark); break;
    case 'slipper': oval(0,0,22,9); line([[-7,-8],[3,0],[-7,8]],4,dark); rect(16,-4,3,8,'#f4b5cc'); break;
    case 'chicken': oval(-4,0,13,7); line([[4,0],[12,-4],[17,-6]],7); oval(17,-7,5,4); poly([[21,-9],[27,-6],[21,-4]],'#f28c28'); rect(17,-10,2,2,dark); line([[-13,5],[-19,10]],3,'#f28c28'); break;
    case 'banana': line([[-21,-6],[-12,4],[0,8],[13,4],[20,-8]],8,'#b48a21'); line([[-20,-8],[-11,2],[0,5],[12,2],[19,-9]],6); rect(18,-12,4,5,wood); break;
    case 'amongus': rect(-15,-10,11,19,'#a22a41'); oval(0,-2,16,12); rect(-11,5,9,9); rect(5,5,9,9); oval(9,-5,12,6,'#b9edff'); oval(11,-7,6,2,'#fff'); break;
    case 'ohio': rect(-22,-8,34,16,dark); rect(8,-11,10,22); poly([[18,-13],[22,-8],[22,8],[18,13]],'#d5f78b'); rect(-15,8,7,8,steel); rect(-13,-3,23,6); break;
    case 'rock': poly([[-21,-3],[-12,-13],[5,-11],[19,-4],[21,7],[4,13],[-15,9]],'#91959b'); poly([[-12,-13],[5,-11],[12,2],[-5,5]],'#c1c4c7'); break;
    case 'cola': rect(-16,-10,23,20,'#d63545'); rect(-16,-11,23,4,steel); rect(7,-5,11,10,dark); rect(17,-3,5,6,steel); rect(-12,-2,13,5,'#f5f5f5'); rect(-7,10,7,7,dark); break;
    case 'keyboard': rect(-22,-11,44,22,dark); for(let i=0;i<8;i++)for(let j=0;j<3;j++)rect(-19+i*5,-8+j*5,3.7,3.4,j===2?color:'#c3cbd6'); rect(-6,7,18,2.5,color); break;
    case 'fish': oval(0,0,16,9); poly([[-12,0],[-23,-11],[-23,11]]); poly([[-5,-7],[2,-13],[9,-7]],'#6d9db1'); oval(11,-2,2.5,2.5,'#fff'); oval(12,-2,1,1,dark); line([[-4,-5],[-1,0],[-4,5]],1.5,'#e0f2fe'); break;
    case 'chair': line([[-20,-11],[-6,0],[18,0],[22,12]],4,steel); line([[-6,0],[-17,12]],4,steel); rect(-22,-14,8,21,color); rect(-7,-4,25,7,color); break;
    case 'sign': rect(-22,-2.5,30,5,steel); poly([[5,-12],[16,-12],[23,-5],[23,5],[16,12],[5,12],[-2,5],[-2,-5]],'#f0f0f0'); poly([[6,-10],[15,-10],[21,-4],[21,4],[15,10],[6,10],[0,4],[0,-4]]); rect(4,-1.5,13,3,'#fff'); break;
    case 'spoon': rect(-22,-2,28,4,steel); oval(12,0,11,7); oval(12,0,7,4,'#a7b7cc'); break;
    case 'broom': case 'brush': rect(-22,-2,34,4,wood); rect(5,-6,5,12,steel); rect(10,-10,12,20); for(let i=-8;i<=8;i+=4)line([[11,i],[23,i]],1.5,wood); break;
    case 'noodle': line([[-21,0],[-10,-2],[4,2],[21,0]],10); line([[-18,-3],[4,-1],[18,-3]],2,'#ffd6e7'); break;
    case 'guitar': oval(-9,0,14,12); oval(-1,0,9,9); rect(0,-3,18,6,wood); rect(17,-6,7,12,steel); rect(-15,-5,6,10,dark); line([[-14,0],[22,0]],1.5,'#f5f5f5'); break;
    case 'brick': rect(-20,-11,40,22); rect(-19,-10,38,4,'#d9866d'); for(let x=-12;x<=12;x+=12)rect(x-3,-2,6,4,'#72392e'); break;
    case 'cone': rect(-21,-13,7,26,dark); poly([[-14,-11],[22,-2],[22,2],[-14,11]]); poly([[-5,-8],[2,-6],[2,6],[-5,8]],'#fff'); break;
    case 'spear': rect(-23,-2,36,4,steel); poly([[8,-7],[25,0],[8,7]]); break;
    case 'axe': rect(-22,-2.5,38,5,wood); poly([[7,-14],[21,-10],[22,10],[7,14],[11,0]],color); line([[21,-10],[22,10]],2,'#eff6ff'); break;
    case 'toaster': rect(-19,-12,38,24,steel); rect(-14,-8,28,5,dark); rect(-14,3,28,5,dark); rect(19,-5,4,10,'#e5a967'); rect(-11,12,7,5,dark); break;
    case 'watergun': rect(-21,-7,30,14); oval(-10,-9,10,7,'#f0d33c'); rect(9,-4,13,8,'#e2f5ff'); rect(-9,7,7,9,'#2464aa'); break;
    case 'pizza': poly([[-20,-13],[-20,13],[22,0]],'#e0a34a'); poly([[-15,-10],[-15,10],[18,0]],'#f6dd77'); for(const [x,y] of [[-9,-5],[-9,5],[1,0]])oval(x,y,3,3,'#b94a32'); break;
    case 'duck': oval(-4,3,16,10); oval(9,-8,9,8); poly([[15,-9],[25,-5],[15,-2]],'#f18b2b'); oval(11,-10,1.8,1.8,dark); break;
    case 'soap': rect(-21,-10,42,20,'#8acdbd'); rect(-17,-8,34,14,color); line([[-13,-4],[13,-4]],2,'#e0fff6'); break;
    case 'remote': rect(-22,-9,44,18,dark); rect(14,-9,8,18,color); for(let i=0;i<5;i++)for(let j=0;j<2;j++)rect(-17+i*6,-5+j*6,4,4,steel); break;
    default: rect(-21,-6,42,12,dark); rect(-15,-3,31,6,color); rect(14,-8,8,16,steel); break;
  }
  ctx.restore();
}
function drawGunBody(w, wi) {
  const L = wi.len, Wd = wi.wid, h = L / 2;
  ctx.lineCap = 'round';
  if (wi.style === 'meme' || wi.shape === 'spear' || wi.shape === 'axe') {
    drawProp(wi.shape || w, wi.col, L);
    return;
  }
  if (wi.style === 'energy') {
    ctx.fillStyle = '#303647'; ctx.fillRect(-h, -Wd / 2 - 1, L, Wd + 2);
    ctx.fillStyle = wi.col; ctx.fillRect(-h + 5, -2, L - 7, 4);
    ctx.fillRect(h - 5, -Wd / 2 - 2, 5, Wd + 4);
    if (w === 'nova' || w === 'plasma') { ctx.fillStyle='#8492a6'; ctx.fillRect(-h+5,-Wd/2-4,12,Wd+8); ctx.fillStyle=wi.col; ctx.fillRect(h-11,-Wd/2-4,3,Wd+8); }
    else if (w === 'needle' || w === 'burstlaser') { ctx.fillStyle=wi.col; for(const o of [-5,5])ctx.fillRect(h-12,o-1,L/4,2); }
    else {ctx.fillStyle='#68768c';ctx.fillRect(-h+5,Wd/2,8,9);}
    return;
  }
  if (w === 'scythe' || w === 'hammer') {
    ctx.fillStyle = '#545a70'; ctx.fillRect(-h, -2.5, L, 5);
    ctx.fillStyle = wi.col;
    if (w === 'hammer') ctx.fillRect(h - 15, -11, 16, 22);
    else { ctx.beginPath(); ctx.moveTo(h - 3, -2); ctx.quadraticCurveTo(h + 9, -18, h - 15, -22); ctx.quadraticCurveTo(h - 1, -13, h - 5, 1); ctx.fill(); }
    return;
  }
  switch (w) {
    case 'bat':
      ctx.fillStyle = wi.col;
      ctx.beginPath(); ctx.moveTo(-h, -2); ctx.lineTo(h, -Wd / 2); ctx.lineTo(h, Wd / 2); ctx.lineTo(-h, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6e4b2a'; ctx.fillRect(-h - 2, -2.5, 6, 5); break;
    case 'crossbow':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h, -2, L, 4);
      ctx.strokeStyle = wi.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(h - 6, 0, 10, -1.2, 1.2); ctx.stroke(); break;
    case 'boomerang':
      ctx.strokeStyle = wi.col; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(0, 4); ctx.lineTo(10, -6); ctx.stroke(); break;
    case 'shuriken':
      ctx.fillStyle = wi.col; ctx.beginPath();
      for(let i=0;i<8;i++){const a=i*Math.PI/4,r=i%2?3.5:11;const x=Math.cos(a)*r,y=Math.sin(a)*r;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fill();
      ctx.fillStyle='#26313c';ctx.fillRect(-1.5,-1.5,3,3);break;
    case 'knives':
      ctx.fillStyle='#53606d';ctx.fillRect(-10,-2.5,7,5);
      ctx.fillStyle=wi.col;ctx.beginPath();ctx.moveTo(-3,-4);ctx.lineTo(12,0);ctx.lineTo(-3,4);ctx.closePath();ctx.fill();break;
    case 'knife':
      ctx.fillStyle = '#6e4b2a'; ctx.fillRect(-h, -2.5, 9, 5);
      ctx.fillStyle = '#d0d7de'; ctx.beginPath(); ctx.moveTo(-h + 9, -4); ctx.lineTo(h, 0); ctx.lineTo(-h + 9, 4); ctx.closePath(); ctx.fill(); break;
    case 'katana':
      ctx.fillStyle = '#21262d'; ctx.fillRect(-h, -2.5, 11, 5);
      ctx.fillStyle = '#e3b341'; ctx.fillRect(-h + 11, -5, 3, 10);
      ctx.fillStyle = '#e6edf3'; ctx.fillRect(-h + 14, -1.5, L - 14, 3); break;
    case 'pan':
      ctx.fillStyle = '#484f58'; ctx.fillRect(-h, -2.5, L * 0.55, 5);
      ctx.fillStyle = '#6e7681'; ctx.beginPath(); ctx.arc(h - 9, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#30363d'; ctx.beginPath(); ctx.arc(h - 9, 0, 6.5, 0, Math.PI * 2); ctx.fill(); break;
    case 'chainsaw':
      ctx.fillStyle = wi.col; ctx.fillRect(-h, -Wd / 2, 14, Wd);
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h + 14, -3, L - 14, 6);
      ctx.strokeStyle = '#21262d'; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(-h + 14, -3); ctx.lineTo(h, -3); ctx.moveTo(-h + 14, 3); ctx.lineTo(h, 3); ctx.stroke(); ctx.setLineDash([]); break;
    case 'flame':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h + 6, -2.5, L - 6, 5);
      ctx.fillStyle = '#da3633'; ctx.fillRect(-h, -Wd / 2 - 1, 12, Wd + 2);
      ctx.fillStyle = wi.col; ctx.beginPath(); ctx.arc(h + 1, 0, 3.5, 0, Math.PI * 2); ctx.fill(); break;
    case 'minigun':
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h, -Wd / 2, 12, Wd);
      ctx.fillStyle = '#8b949e';
      for (const o of [-4, 0, 4]) ctx.fillRect(-h + 12, o - 1.2, L - 12, 2.4);
      ctx.fillStyle = wi.col; ctx.fillRect(h - 4, -5.5, 4, 11); break;
    case 'glauncher':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h, -Wd / 2, L, Wd);
      ctx.fillStyle = wi.col; ctx.fillRect(h - 9, -Wd / 2 - 1, 9, Wd + 2); break;
    case 'railgun':
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h, -Wd / 2, L, Wd);
      ctx.fillStyle = wi.col; ctx.fillRect(-h + 6, -1.5, L - 8, 3); ctx.fillRect(h - 5, -Wd / 2 - 1, 5, Wd + 2); break;
    default:
      const short = ['pistol','revolver','deagle','taser','uzi'].includes(w);
      ctx.fillStyle = '#a5afbd'; ctx.fillRect(-h + (short?0:5), -Wd / 2, L * (short?0.83:0.65), Wd);
      ctx.fillStyle = '#596574'; ctx.fillRect(h- L*0.35,-2,L*0.35,4);
      ctx.fillStyle = wi.col; ctx.fillRect(h-5,-Wd/2,5,Wd);
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h + (short?2:9), Wd / 2, 6, Wd * 0.9 + 2);
      if (!short) { ctx.fillStyle='#627184';ctx.fillRect(-h,-Wd/2-1,7,Wd+2); }
      if (['rifle','ak47','smg','lmg'].includes(w)) {ctx.fillStyle='#3c4653';ctx.fillRect(-1,Wd/2,6,8);}
      if (['sniper','dmr','antimat'].includes(w)) {ctx.fillStyle='#c9d1d9';ctx.fillRect(-4,-Wd/2-5,12,3);}
      if (['shotgun','sawedoff','autoshotgun'].includes(w)) {ctx.fillStyle=wi.col;ctx.fillRect(0,2,h,3);}

  }
}

// 현재 좌표계의 원점(0,0)을 중심으로 아이템 아이콘을 그림
function drawIcon(kind, w, s) {
  ctx.save(); ctx.scale(s, s);
  if(tactical[kind]){const d=tactical[kind];ctx.fillStyle=d.color;ctx.strokeStyle='#b9c4c8';ctx.lineWidth=1.4;if(d.shape==='injector'){ctx.fillRect(-8,-3,14,6);ctx.fillRect(-12,-1,4,2);ctx.fillRect(6,-.5,7,1);}else if(d.shape==='bottle'||d.shape==='roll'){ctx.fillRect(-6,-8,12,16);ctx.fillStyle='#cdd4d5';ctx.fillRect(-4,-11,8,3);}else if(d.shape==='vest'){ctx.beginPath();ctx.moveTo(-10,-9);ctx.lineTo(-4,-9);ctx.lineTo(0,-4);ctx.lineTo(4,-9);ctx.lineTo(10,-9);ctx.lineTo(10,10);ctx.lineTo(-10,10);ctx.closePath();ctx.fill();}else if(d.shape==='pad'||d.shape==='trap'){ctx.fillRect(-11,-6,22,12);ctx.strokeRect(-8,-3,16,6);}else{ctx.fillRect(-11,-8,22,16);ctx.strokeRect(-9,-6,18,12);}ctx.restore();return;}
  if (kind === 'gun') {
    drawGunBody(w, weapons[w] || { len: 24, wid: 6, col: '#ffd33d' });
  } else if (kind === 'sandbag') {
    ctx.fillStyle='#b4a178';for(let j=0;j<2;j++)for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse(-9+i*9,-4+j*8,5,3.8,0,0,Math.PI*2);ctx.fill();}
  } else if (kind === 'woodwall') {ctx.fillStyle='#98704c';for(let i=0;i<4;i++)ctx.fillRect(-12+i*6,-9,5,18);ctx.fillStyle='#61452f';ctx.fillRect(-13,-5,26,3);ctx.fillRect(-13,4,26,3);
  } else if (kind === 'medkit') {
    ctx.fillStyle = '#f0f6fc'; ctx.fillRect(-10, -8, 20, 16);
    ctx.fillStyle = '#f85149'; ctx.fillRect(-2.5, -6, 5, 12); ctx.fillRect(-6, -2.5, 12, 5);
  } else if (kind === 'mine') {
    ctx.fillStyle = '#484f58'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f85149'; ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6e7681'; ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); ctx.stroke(); }
  } else if (kind === 'grenade') {
    ctx.fillStyle = '#3d6b35'; ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b949e'; ctx.fillRect(-3, -9, 6, 4);
    ctx.strokeStyle = '#c9d1d9'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(5, -8, 3.5, 0, Math.PI * 2); ctx.stroke();
  } else if (kind === 'smoke') {
    ctx.fillStyle = '#6e7681'; ctx.fillRect(-5, -6, 10, 14);
    ctx.fillStyle = '#c9d1d9'; ctx.fillRect(-5, -9, 10, 4);
    ctx.fillStyle = 'rgba(201,209,217,.7)';
    ctx.beginPath(); ctx.arc(-2, -13, 3.5, 0, Math.PI * 2); ctx.arc(3, -15, 3, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'molotov') {
    ctx.fillStyle = '#3d6b35'; ctx.fillRect(-5, -4, 10, 13);
    ctx.fillStyle = '#56d364'; ctx.fillRect(-2.5, -9, 5, 6);
    ctx.fillStyle = '#ff9f43'; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(-4, -10); ctx.lineTo(4, -10); ctx.closePath(); ctx.fill();
  } else if (kind === 'flash') {
    ctx.fillStyle = '#6e7681'; ctx.fillRect(-5, -8, 10, 16);
    ctx.fillStyle = '#f0f6fc'; ctx.fillRect(-5, -8, 10, 4);
    ctx.fillStyle = '#e3b341'; ctx.fillRect(-5, 0, 10, 3);
  } else if (kind === 'dynamite') {
    ctx.fillStyle = '#da3633';
    for (const o of [-6, 0, 6]) ctx.fillRect(o - 2.5, -9, 5, 18);
    ctx.fillStyle = '#e3b341'; ctx.fillRect(-8, -2, 16, 3);
  } else { // drink
    ctx.fillStyle = '#d29922'; ctx.fillRect(-5, -9, 10, 18);
    ctx.fillStyle = '#3d2e00'; ctx.fillRect(-5, -9, 10, 3);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(1.5, -5); ctx.lineTo(-3, 1); ctx.lineTo(0, 1); ctx.lineTo(-1.5, 6); ctx.lineTo(3, -1); ctx.lineTo(0, -1); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function itemColor(kind, w) {
  if(tactical[kind])return tactical[kind].color;
  if (kind === 'attachment') return '#a7d2ce';
  if (kind === 'medkit') return '#3fb950';
  if (kind === 'drink') return '#e3b341';
  if (kind === 'mine') return '#ff7b72';
  if (kind === 'grenade') return '#56d364';
  if (kind === 'smoke') return '#a5b1c2';
  if (kind === 'molotov') return '#ff9f43';
  if (kind === 'flash') return '#f0f6fc';
  if (kind === 'dynamite') return '#da3633';
  return (weapons[w] && weapons[w].col) || '#58a6ff';
}
function outlinedText(text, x, y) {
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#e6edf3'; ctx.fillText(text, x, y);
}

/* ---------------- 렌더 ---------------- */
let lastFrame = performance.now();

/* FPS renderer: native WebGL, no CDN or additional dependencies. */
let yaw=0, pitch=0, ads=false, recoil=0, swingAnim=0, adsBlend=0;
let meleeStart=-1e9,meleeDuration=450,meleeImpact=150,meleeKey=null;
let aimZoom=1, aimKey=null, equipBlend=1, scopeAlpha=0, viewMove=0, lookSwayX=0, lookSwayY=0;
const HIP_FOV=75, BASE_F=1/Math.tan(HIP_FOV*Math.PI/360);
const OPTICS={sniper:[6,'scope'],antimat:[8,'scope'],dmr:[4,'scope'],railgun:[4,'scope'],crossbow:[2.5,'scope'],rifle:[1.65,'iron'],ak47:[1.65,'iron'],smg:[1.35,'iron'],uzi:[1.3,'iron'],pistol:[1.25,'iron'],revolver:[1.35,'iron'],deagle:[1.45,'iron'],shotgun:[1.35,'iron'],sawedoff:[1.2,'iron'],autoshotgun:[1.4,'iron'],lmg:[1.55,'iron'],minigun:[1.15,'hip'],rocket:[1.6,'iron'],glauncher:[1.5,'iron'],flame:[1.15,'hip'],taser:[1.25,'iron'],pulse:[1.8,'dot'],plasma:[1.65,'dot'],burstlaser:[1.6,'dot'],frost:[1.5,'dot'],ricochet:[1.4,'dot'],nova:[1.55,'dot'],needle:[1.6,'dot']};
function heldKey(){const k=heldEntry();return Array.isArray(k)?k[0]:k;}
function optic(k=heldKey()){if(!k||!Array.isArray(heldEntry())||weapons[k]?.melee||k==='bat')return [1,'none'];const a=attachments[heldAttachments().optic];return a?[a.zoom,a.mode]:(OPTICS[k]||[1.2,'hip']);}
function aiming(){return ads&&heldIsGun()&&optic()[0]>1&&!me.rl&&!me.use;}
function aimSensitivity(){return .00235/Math.max(1,aimZoom);}
function smoothTo(a,b,dt,speed){return b+(a-b)*Math.exp(-dt*speed);}

let fpsReady=false, lastMap=null, camPos=null, lastAlive=false, walkTime=0;
const clampF=(v,l,h)=>Math.max(l,Math.min(h,v));
const gfx=document.createElement('canvas'); gfx.id='fps3d'; canvas.before(gfx);
const gl=gfx.getContext('webgl',{alpha:false,antialias:true, powerPreference:'high-performance'});
const sky=[.58,.64,.65];
let prog, staticBuf, dynBuf, staticCount=0, loc={};
function makeShader(type,src){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;}
function initGL(){
 if(!gl) return false;
 prog=gl.createProgram();
 gl.attachShader(prog,makeShader(gl.VERTEX_SHADER,`attribute vec3 pos;attribute vec3 color;uniform vec3 eye,rightV,upV,forwardV;uniform float f,aspect,farV;varying vec3 col;varying float depthV;void main(){vec3 d=pos-eye;float z=dot(d,forwardV);gl_Position=vec4(dot(d,rightV)*f/aspect,dot(d,upV)*f,z*(farV+1.0)/(farV-1.0)-2.0*farV/(farV-1.0),z);col=color;depthV=z;}`));
 gl.attachShader(prog,makeShader(gl.FRAGMENT_SHADER,`precision mediump float;varying vec3 col;varying float depthV;uniform float fogOn;void main(){float fog=clamp((depthV-550.0)/2400.0,0.0,0.88)*fogOn;gl_FragColor=vec4(mix(col,vec3(0.58,0.64,0.65),fog),1.0);}`));
 gl.linkProgram(prog); if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));gl.useProgram(prog);
 for(const n of ['eye','rightV','upV','forwardV','f','aspect','farV','fogOn'])loc[n]=gl.getUniformLocation(prog,n);
 loc.pos=gl.getAttribLocation(prog,'pos');loc.color=gl.getAttribLocation(prog,'color');
 staticBuf=gl.createBuffer();dynBuf=gl.createBuffer();gl.enable(gl.DEPTH_TEST);gl.clearColor(...sky,1);return true;
}
try{fpsReady=initGL();}catch(e){console.error(e);}
// Software 3D fallback for devices with WebGL disabled.
const soft=!gl?gfx.getContext('2d'):null; if(soft)fpsReady=true;
let softMap=[],softCam=null,softQueue=[];
function softDraw(data,queue){
 const {eye,right,up,forward,f,fog}=softCam, W=gfx.width,H=gfx.height,half=H*f/2;
 const cv=(x,y,z)=>{const a=x-eye[0],b=y-eye[1],c=z-eye[2];return [a*right[0]+b*right[1]+c*right[2],a*up[0]+b*up[1]+c*up[2],a*forward[0]+b*forward[1]+c*forward[2]];};
 for(let i=0;i<data.length;i+=18){let poly=[cv(data[i],data[i+1],data[i+2]),cv(data[i+6],data[i+7],data[i+8]),cv(data[i+12],data[i+13],data[i+14])];if(poly.every(v=>v[2]<1)||poly.every(v=>v[2]>4000))continue;let q=[];for(let j=0;j<poly.length;j++){const a=poly[j],b=poly[(j+1)%poly.length];if(a[2]>=1)q.push(a);if((a[2]>=1)!=(b[2]>=1)){const t=(1-a[2])/(b[2]-a[2]);q.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,1]);}}if(q.length<3)continue;const z=q.reduce((n,v)=>n+v[2],0)/q.length,pts=q.map(v=>[W/2+v[0]*half/v[2],H/2-v[1]*half/v[2]]);if(pts.every(v=>v[0]<0)||pts.every(v=>v[0]>W)||pts.every(v=>v[1]<0)||pts.every(v=>v[1]>H))continue;const amount=clampF((z-550)/2400,0,.88)*fog,c=sky.map((v,j)=>Math.round(255*(data[i+3+j]*(1-amount)+v*amount)));queue.push({z,pts,c:`rgb(${c.join(',')})`});}
}
function softFlush(queue){queue.sort((a,b)=>b.z-a.z);for(const t of queue){soft.fillStyle=t.c;soft.beginPath();t.pts.forEach((p,i)=>i?soft.lineTo(...p):soft.moveTo(...p));soft.closePath();soft.fill();}queue.length=0;}

const colCache=new Map();
function rgb(c){if(Array.isArray(c))return c;if(!colCache.has(c)){const n=parseInt(String(c||'#888888').replace('#',''),16);colCache.set(c,[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255]);}return colCache.get(c);}
function tri(out,a,b,c,color,light=1){const r=rgb(color);for(const v of [a,b,c])out.push(...v,r[0]*light,r[1]*light,r[2]*light);}
function quad(o,a,b,c,d,col,l=1){tri(o,a,b,c,col,l);tri(o,a,c,d,col,l);}
function box3(o,x,y,z,w,h,d,col,rot=0){const co=Math.cos(rot),si=Math.sin(rot),v=[];for(const yy of [-1,1])for(const zz of [-1,1])for(const xx of [-1,1]){const X=xx*w/2,Z=zz*d/2;v.push([x+X*co-Z*si,y+yy*h/2,z+X*si+Z*co]);}for(const [a,b,c,e,l] of [[0,1,3,2,.48],[4,6,7,5,1],[0,4,5,1,.78],[2,3,7,6,.63],[0,2,6,4,.69],[1,5,7,3,.87]])quad(o,v[a],v[b],v[c],v[e],col,l);}
function orb(o,x,y,z,rx,ry,rz,col,rot=0,steps=8,bands=4){const co=Math.cos(rot),si=Math.sin(rot);const v=(a,b)=>{const X=Math.cos(a)*Math.sin(b)*rx,Z=Math.sin(a)*Math.sin(b)*rz;return[x+X*co-Z*si,y+Math.cos(b)*ry,z+X*si+Z*co];};for(let i=0;i<steps;i++)for(let j=0;j<bands;j++){const a=i*2*Math.PI/steps,b=(i+1)*2*Math.PI/steps,c=j*Math.PI/bands,d=(j+1)*Math.PI/bands;quad(o,v(a,c),v(b,c),v(b,d),v(a,d),col,.62+.35*Math.sin((a+b)/2)*.4+.32*(1-j/bands));}}
function cylinder(o,x,y,z,r1,r2,h,col,n=8){for(let i=0;i<n;i++){const a=2*Math.PI*i/n,b=2*Math.PI*(i+1)/n;const p=[x+Math.cos(a)*r1,y-h/2,z+Math.sin(a)*r1],q=[x+Math.cos(b)*r1,y-h/2,z+Math.sin(b)*r1],r=[x+Math.cos(b)*r2,y+h/2,z+Math.sin(b)*r2],s=[x+Math.cos(a)*r2,y+h/2,z+Math.sin(a)*r2];quad(o,p,q,r,s,col,.7+.25*Math.cos(a));tri(o,[x,y+h/2,z],s,r,col,1);tri(o,[x,y-h/2,z],q,p,col,.5);}}
function limb(o,a,b,r0,r1,c){const d=b.map((v,i)=>v-a[i]),len=Math.hypot(...d)||1,n=d.map(v=>v/len),u0=[n[2],0,-n[0]],ul=Math.hypot(...u0),u=ul>.001?u0.map(v=>v/ul):[1,0,0],v=[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]];const pt=(p,r,t)=>p.map((x,i)=>x+r*(u[i]*Math.cos(t)+v[i]*Math.sin(t)));for(let i=0;i<8;i++){const t=i*Math.PI/4,q=(i+1)*Math.PI/4;quad(o,pt(a,r0,t),pt(a,r0,q),pt(b,r1,q),pt(b,r1,t),c,.68+.28*Math.sin(t));tri(o,b,pt(b,r1,t),pt(b,r1,q),c,.8);}}
const modelCache=new Map(),modelBottom=new Map();
function modelFor(k,bare=false){
 const cacheKey=bare?k+":bare":k;if(modelCache.has(cacheKey))return modelCache.get(cacheKey);
 const o=[],wi=weapons[k]||{},c=wi.col||'#b7c5ce',dark='#26303c',metal='#7f929e',wood='#87613d';
 const b=(x,y,z,w,h,d,color=c,r=0)=>box3(o,x,y,z,w,h,d,color,r), e=(x,y,z,w,h,d,color=c,r=0)=>orb(o,x,y,z,w,h,d,color,r), cy=(x,y,z,a,bb,h,color=c,n=8)=>cylinder(o,x,y,z,a,bb,h,color,n);
 const shape=wi.shape||k, L=Math.min(55,wi.len||30);
 if(k==='bag6'||k==='bag8'){b(0,0,0,18,22,11,k==='bag8'?'#59694a':'#797b51');b(0,-3,7,15,11,4,'#424b38');for(const x of [-5,5])b(x,0,-7,2,20,3,'#343b30');b(0,10,2,17,3,12,'#7c8360');modelCache.set(cacheKey,o);modelBottom.set(k,-11);return o;}
 if(k.startsWith('ammo_')){const col=tactical[k]?.color||'#b8a66c';b(0,0,0,17,8,11,col);b(0,4,0,17,1,11,'#bcb6a0');for(const x of [-5,0,5]){cy(x,5,0,1.1,.8,4,'#c3a36a');}modelCache.set(cacheKey,o);modelBottom.set(k,-4);return o;}
 if(tactical[k]){const d=tactical[k],col=d.color;
 switch(d.shape){
 case 'thruster':b(0,0,0,17,11,18,dark);for(const x of [-6,6]){limb(o,[x,0,-11],[x,0,10],4,4,col);limb(o,[x,0,-14],[x,0,-10],3,4,metal);}b(0,5.7,2,7,1,8,col);break;
 case 'battery':b(0,0,0,12,10,18,col);for(const x of [-3,3])b(x,0,10,3,4,2,metal);b(0,5.2,0,8,.4,12,dark);for(let i=-1;i<=1;i++)b(i*2.6,5.5,0,1.6,.4,7,'#b2dfda');break;
 case 'glove':b(0,0,-4,10,5,10,col);for(let i=0;i<4;i++)b(-3.6+i*2.4,0,3,2,3,7-i*.4,col);b(-6,0,-1,3,3,5,col,-.5);b(0,2.8,-5,9,.8,5,dark);break;
 case 'goggles':for(const x of [-5.2,5.2]){b(x,0,0,10,7,4,dark);b(x,0,2.2,8,5,.6,col);}b(0,0,0,3,2,2,metal);b(0,0,-5,22,2,1,dark);break;
 case 'crate':b(0,0,0,22,16,20,col);for(const x of [-8,8])b(x,0,0,2,17,21,metal);b(0,8.5,0,22,1,20,dark);b(0,0,10.5,5,4,1,metal);break;
 case 'extinguisher':cy(0,0,0,5.5,5.5,17,col,12);cy(0,9,0,2.5,2.5,3,metal);b(0,11,0,7,2,3,dark);limb(o,[3,10,0],[6,4,0],1,1,dark);limb(o,[6,4,0],[7,-3,0],1,1.2,dark);b(0,0,5.4,7,8,.5,'#e0dfd5');break;
 case 'coil':cy(0,-5,0,10,10,4,dark,12);cy(0,0,0,4,4,9,metal);for(let i=0;i<4;i++)cy(0,-2+i*2.8,0,7,7,1.7,col,12);e(0,6,0,4,4,4,col);break;
 case 'antenna':b(0,0,0,16,8,14,dark);b(0,4.2,0,12,1,10,col);for(const x of [-5,5]){limb(o,[x,4,0],[x,13,0],.9,.5,metal);e(x,13,0,1.3,1.3,1.3,col);}break;
 case 'robot':b(0,0,0,16,9,17,col);for(const x of [-9,9])b(x,-1,0,4,6,18,dark);b(0,6,0,8,3,8,metal);limb(o,[0,7,0],[0,13,4],1.8,1.8,dark);b(0,13,5,7,3,3,metal);break;
 case 'dummy':{b(0,-8,0,12,3,10,dark);b(0,1,0,8,15,5,col);e(0,12,0,4.5,5,4.5,col);for(const x of [-5,5])b(x,1,1,3,12,4,col);b(0,4,4,13,2,3,dark);break;}
 case 'portal':cy(0,-2,0,12,12,4,dark,12);cy(0,.5,0,9,9,1,col,12);for(let i=0;i<8;i++){const a=i*Math.PI/4;b(Math.cos(a)*10,2,Math.sin(a)*10,2,2,2,metal);}break;
 case 'turret':cy(0,-4,0,9,9,4,dark);b(0,0,0,7,8,7,col);b(0,5,0,13,7,12,dark);limb(o,[0,5,4],[0,5,15],2,1.5,metal);b(0,9,0,6,2,5,col);break;
 case 'roll':limb(o,[-8,0,0],[8,0,0],6,6,col);limb(o,[-8.2,0,0],[-8,0,0],2,2,'#716b60');break;
 case 'injector':limb(o,[0,0,-7],[0,0,7],2.8,2.8,col);limb(o,[0,0,7],[0,0,14],.5,.1,'#b6c1c5');b(0,0,-9,7,5,2,dark);break;
 case 'bottle':cy(0,0,0,5,5,12,col);cy(0,7,0,4,4,3,metal);b(0,0,5,8,6,.4,'#dbe0dc');break;
 case 'plate':b(0,0,0,18,3,23,col);b(0,1.6,0,14,.5,19,'#56616a');break;
 case 'vest':b(0,0,0,20,6,22,col);for(const x of [-7,7])b(x,0,14,5,3,8,col);for(const x of [-5,5])b(x,3.4,1,7,1.2,12,dark);break;
 case 'case':case 'station':b(0,0,0,22,12,17,col);b(0,7,0,12,2,4,dark);b(0,2,8.7,14,4,1,'#c2d1d0');break;
 case 'tool':limb(o,[0,0,-11],[0,0,7],2.4,3.2,col);b(0,0,9,13,4,5,metal);break;
 case 'sensor':b(0,0,0,12,7,16,col);b(0,3.7,1,8,.5,10,dark);b(0,3.9,2,5,.5,6,'#8ed3c8');limb(o,[4,0,-7],[4,11,-7],.8,.6,metal);break;
 case 'pad':case 'trap':b(0,0,0,24,3,24,dark);b(0,1.8,0,20,1,20,col);for(const x of [-7,7])b(x,2.5,0,2,1,14,metal);break;
 case 'block':b(0,0,0,24,12,12,col);b(0,-4,0,26,4,18,'#747b79');break;
 }
 modelCache.set(cacheKey,o);let bottom=Infinity;for(let i=1;i<o.length;i+=6)bottom=Math.min(bottom,o[i]);modelBottom.set(k,Number.isFinite(bottom)?bottom:0);return o;}
 switch(shape){
 case 'dot':case 'holo':b(0,0,0,8,2,10,dark);for(const side of [-1,1])b(side*3.5,3,0,1.5,6,5,metal);b(0,6,0,8,1.2,5,dark);b(0,3,1,5,4,.3,'#3f6468');break;
 case 'scope2':case 'scope4':case 'scope6':case 'scope8':{const len=shape==='scope2'?15:shape==='scope4'?20:shape==='scope6'?24:28;limb(o,[0,0,-len/2],[0,0,len/2],3.6,3.6,dark);limb(o,[0,0,len/2-4],[0,0,len/2],4.6,4.6,metal);limb(o,[0,0,-len/2],[0,0,-len/2+3],4.4,4.4,metal);b(0,4,0,4,3,4,dark);b(0,-4,0,5,2,8,dark);break;}
 case 'vertical':b(0,0,0,6,3,9,metal);b(0,-6,0,5,12,6,dark);for(let j=0;j<4;j++)b(0,-3-j*2,3.2,5,.8,.6,metal);break;
 case 'angled':b(0,0,0,6,3,12,metal);limb(o,[0,-1,5],[0,-8,-4],2.8,2.8,dark);b(0,-7,-4,5,3,5,dark);break;
 case 'comp':case 'suppressor':{const len=shape==='comp'?7:19;limb(o,[0,0,-len/2],[0,0,len/2],shape==='comp'?3:4,shape==='comp'?3:4,dark);if(shape==='comp')for(const side of [-1,1])for(let z=-2;z<=2;z+=2)b(side*3,0,z,.5,1.3,1.2,'#839098');break;}
 case 'sandbag':for(let i=-1;i<=1;i++){e(i*8,0,0,5.2,4.2,7,'#b5a57e');b(i*8,3.5,0,.4,.6,11,'#8f805e');}break;
 case 'woodwall':for(let i=-2;i<=2;i++)b(i*4,0,0,3.8,13,4,i%2?'#98744d':'#b0885a');b(0,3,2.5,22,2,2,'#694b32');b(0,-3,2.5,22,2,2,'#694b32');break;
 case 'medkit':b(0,0,0,23,12,18,'#e7eeee');b(0,6.3,0,4,1,13,'#e74b51');b(0,6.3,0,13,1,4,'#e74b51');break;
 case 'drink':case 'cola':case 'smoke':case 'flash':cy(0,0,0,6,6,21,shape==='drink'?'#e7b837':shape==='cola'?'#b8293c':metal);cy(0,10,0,5,5,1,'#cbd5db');b(0,1,6,8,6,1,'#f5f6f3');break;
 case 'mine':cy(0,0,0,11,9,5,dark);cy(0,3,0,3,3,1,'#d85043');break;
 case 'grenade':e(0,0,0,7,9,7,'#517147');b(0,9,0,6,4,5,metal);break;
 case 'molotov':cy(0,-2,0,6,5,14,'#466d41');cy(0,7,0,2.5,2.5,7,'#63834e');b(0,13,0,4,7,3,'#c2aa83');break;
 case 'dynamite':for(let x=-6;x<=6;x+=6)cy(x,0,0,3,3,21,'#c83c3c');b(0,0,0,20,4,7,'#39352d');break;
 case 'bonk':case 'hammer':b(0,0,0,5,6,L,wood);b(0,0,L*.36,25,18,15,c);b(0,0,L*.36,27,13,10,dark);break;
 case 'bat':case 'broom':case 'brush':case 'noodle':b(0,0,0,4,4,L,shape==='noodle'?c:wood);e(0,0,L*.27,shape==='broom'?9:5,shape==='brush'?7:5,L*.22,c);break;
 case 'knife':case 'knives':case 'katana':case 'spear':b(0,0,-L*.28,5,5,L*.33,dark);b(0,0,-L*.08,10,3,3,metal);b(0,0,L*.22,shape==='spear'?4:7,2,L*.56,c);tri(o,[-4,0,L*.48],[4,0,L*.48],[0,0,L*.65],c);break;
 case 'scythe':case 'axe':b(0,0,0,4,5,L,wood);b(7,0,L*.3,18,3,12,c);if(shape==='scythe'){b(15,0,L*.44,14,3,8,c,-.35);b(22,0,L*.34,11,3,5,c,-1);}break;
 case 'pan':b(0,0,-12,5,4,22,dark);cy(0,0,7,12,13,4,metal,12);cy(0,2.5,7,10,10,1,dark,12);break;
 case 'chainsaw':b(0,0,-9,14,13,21,c);b(0,0,12,9,6,30,metal);for(let j=-1;j<7;j++)for(const x of [-5,5])b(x,0,j*4,3,4,2,dark);break;
 case 'chair':b(0,0,-7,23,3,16,c);b(0,8,5,23,17,3,metal);for(const x of [-9,9]){b(x,-8,-5,3,17,3,dark);b(x,-8,5,3,17,3,dark);}break;
 case 'sign':b(0,0,-9,4,4,35,metal);cy(0,0,12,13,13,3,c,8);b(0,2,12,16,1,3,'#eeeeee');break;
 case 'spoon':b(0,0,-7,4,3,29,metal);e(0,0,11,8,2,12,c);break;
 case 'guitar':e(0,0,-8,13,4,15,c);b(0,0,13,5,4,27,wood);b(0,0,27,9,4,6,metal);break;
 case 'brick':b(0,0,0,21,11,28,c);for(let i=-8;i<=8;i+=8)b(i,6,0,2,1,13,dark);break;
 case 'cone':cy(0,0,0,12,2,25,c);b(0,-13,0,27,3,27,dark);cy(0,2,0,6,5,3,'#f0e4cb');break;
 case 'chicken':case 'duck':case 'rubberduck':e(0,0,-5,9,8,14,c);e(0,8,6,6,7,6,c);b(0,7,12,8,3,5,'#ef8d2e');for(const x of [-4,4])e(x,10,9,1.5,1.5,1.5,dark);break;
 case 'banana':for(let i=0;i<6;i++){const a=i*.45-1.1;e(Math.cos(a)*10-7,0,Math.sin(a)*14,5,5,7,c);}break;
 case 'fish':e(0,0,0,8,6,15,c);b(0,0,-15,15,2,7,c);e(5,2,9,2,2,2,dark);break;
 case 'slipper':e(0,0,0,9,2.5,17,c);b(0,4,3,16,7,7,'#9f466e');break;
 case 'rock':e(0,0,0,13,10,12,c,0);break;
 case 'keyboard':case 'remote':b(0,0,0,shape==='remote'?10:29,4,shape==='remote'?27:18,dark);for(let z=-6;z<=6;z+=4)for(let x=shape==='remote'?-3:-12;x<= (shape==='remote'?3:12);x+=4)b(x,3,z,3,2,3,c);break;
 case 'toaster':b(0,0,0,23,17,30,metal);for(const x of [-6,6])b(x,9,0,4,1,22,dark);b(12,0,0,3,5,4,c);break;
 case 'pizza':{const a=[0,1,18],bb=[-13,1,-12],cc=[13,1,-12];tri(o,a,bb,cc,'#f0bb58');tri(o,[0,-2,18],[13,-2,-12],[-13,-2,-12],'#ad753c');quad(o,bb,cc,[13,-2,-12],[-13,-2,-12],'#bd7c3a');for(const [x,z] of [[-5,-6],[5,-6],[0,4]])cy(x,2,z,3,3,1,'#b74b36');break;}
 case 'soap':e(0,0,0,10,5,15,c);break;
 case 'amongus':e(0,0,0,10,14,9,c);b(-5,-12,0,7,8,9,c);b(5,-12,0,7,8,9,c);e(0,4,7,8,5,4,'#a7d9ea');break;
 case 'crossbow':b(0,0,0,5,5,33,wood);b(0,0,11,32,3,5,metal);b(-13,0,6,3,2,15,dark,-.4);b(13,0,6,3,2,15,dark,.4);break;
 case 'boomerang':b(-5,0,0,6,3,25,c,.65);b(5,0,0,6,3,25,c,-.65);break;
 case 'shuriken':for(let i=0;i<4;i++)b(0,0,0,4,2,24,c,i*Math.PI/4);break;
 default:{
 const short=['pistol','revolver','deagle','taser','uzi','watergun'].includes(k),energy=wi.style==='energy'||k==='railgun',heavy=['rocket','glauncher','nova','flame','minigun'].includes(k),long=['sniper','antimat','dmr','railgun'].includes(k),shot=['shotgun','sawedoff','autoshotgun'].includes(k);
 const body=short?19:Math.max(25,L*.7),w=heavy?12:short?6:7,finish=energy?'#344957':k==='ak47'?'#444747':'#333b43',accent=energy?c:'#78838a',barrelZ=L*.48;
 const tube=(x,y,z,r,h,color)=>{const temp=[];cylinder(temp,0,0,0,r,r,h,color,12);for(let i=0;i<temp.length;i+=6)o.push(x+temp[i],y-temp[i+2],z+temp[i+1],temp[i+3],temp[i+4],temp[i+5]);};
 b(0,0,-2,w,7,body,finish);b(0,3,-2,w-.7,3,body*.96,'#56616a');b(0,-3,-2,w+.4,2,body*.94,'#202830');
 if(short){b(0,-6,-body*.3,5.6,10,7,'#273039');b(0,3,-1,w,4,body,'#636c72');for(let j=0;j<5;j++)for(const side of [-1,1])b(side*(w/2+.1),3,-7+j*1.3,.25,3,.5,'#242b32');if(k==='revolver')tube(0,0,1,4.5,7,'#7b868b');}
 else{b(0,-6,-body*.2,5.5,10,7,'#242d34');b(0,-8,2,6,12,8,k==='ak47'?'#6e777b':'#343e46');for(let j=0;j<3;j++)b(0,-4-j*3,6.1,5,.8,.7,'#697178');b(0,0,-body*.68,5,4,body*.32,k==='ak47'?wood:finish);b(0,-.8,-body*.84,8,9,4,'#252d33');b(0,0,body*.29,w+1,7,body*.43,k==='ak47'?wood:'#3f4a51');for(let j=0;j<5;j++)for(const side of [-1,1])b(side*(w/2+.6),1,body*.12+j*2.4,.45,2,1,'#1b2228');}
 tube(0,2,barrelZ,heavy?4:shot?2.8:1.65,L*.36,metal);tube(0,2,L*.65,heavy?5:long?2.8:2.2,4,'#242b30');
 if(k==='sawedoff')tube(3,2,L*.45,2.5,L*.34,metal);
 if(k==='minigun')for(let i=0;i<6;i++){let a=i*2*Math.PI/6;tube(Math.cos(a)*4,2+Math.sin(a)*4,17,1.3,26,metal);}
 if(energy){for(const side of [-1,1])b(side*(w/2+.2),1,1,.5,2,body*.65,c);b(0,4,3,w-1,.6,body*.38,c);}
 if(bare){b(0,5,-2,5,1.6,Math.min(15,L*.35),'#252d33');}
 else if(long||k==='crossbow'){b(0,5,-2,5,3,12,'#242c32');tube(0,9,-2,3.6,20,'#222a30');tube(0,9,7,4.8,5,'#303a41');tube(0,9,-12,4.4,4,'#242c32');b(0,13,-2,5,3,5,'#3a444b');b(0,9,-14,5.5,5.5,.5,'#497487');}
 else if(['pulse','plasma','burstlaser','frost','ricochet','nova','needle'].includes(k)){b(0,6,-5,7,3,6,'#202b33');for(const side of [-1,1])b(side*3,9,-5,1.2,5,4,'#303c43');b(0,11.5,-5,7,1,4,'#303c43');}
 else{for(const side of [-1,1])b(side*2.2,6,-body*.29,1.2,3,3,'#252e33');b(0,6.1,L*.31,1.1,3,2,'#20282e');b(0,7.6,L*.31,.8,.5,1.4,'#d6dbe0');}
 break;}

 }
 modelCache.set(cacheKey,o);let bottom=Infinity;for(let i=1;i<o.length;i+=6)bottom=Math.min(bottom,o[i]);modelBottom.set(k,Number.isFinite(bottom)?bottom:0);return o;
}
function instance(o,k,x,y,z,r=0,s=1,tilt=0,at={}){let v=modelFor(k,!!at.optic);if(Object.keys(at).length){v=v.slice();const L=Math.min(55,weapons[k]?.len||30);for(const [slot,a] of Object.entries(at)){if(!attachments[a])continue;const geo=modelFor(a);let dy=0,dz=0;if(slot==='optic'){dy=9;dz=-3;}if(slot==='grip'){dy=-5;dz=L*.25;}if(slot==='muzzle'){dy=2;dz=L*.65+(a==='suppressor'?10:4);}for(let i=0;i<geo.length;i+=6)v.push(geo[i],geo[i+1]+dy,geo[i+2]+dz,geo[i+3],geo[i+4],geo[i+5]);}}const c=Math.cos(r),sn=Math.sin(r),ct=Math.cos(tilt),st=Math.sin(tilt);for(let i=0;i<v.length;i+=6){const X=v[i]*s,Y=v[i+1]*s,Z=v[i+2]*s;const yy=Y*ct-Z*st,zz=Y*st+Z*ct;o.push(x+X*c-zz*sn,y+yy,z+X*sn+zz*c,v[i+3],v[i+4],v[i+5]);}}
// Projectile meshes are tapered and direction-aligned; no flying rectangular blocks.
const cartridgeKeys=new Set(['pistol','revolver','smg','rifle','shotgun','dmr','sniper','lmg','uzi','ak47','deagle','sawedoff','autoshotgun','minigun','antimat']);
function isCartridge(k){return cartridgeKeys.has(k);}
function projectile(o,b,now,eye){const k=b[2],vx=b[4]||0,vz=b[5]||0,vy=b[6]||0,speed=Math.hypot(vx,vy,vz)||1,age=clampF((now-lastStateAt)/1000,0,.033),x=b[0]-vx*(.033-age),y=(b[3]??37)-vy*(.033-age),z=b[1]-vz*(.033-age),n=[vx/speed,vy/speed,vz/speed],pt=d=>[x+n[0]*d,y+n[1]*d,z+n[2]*d];
 if(eye&&Math.hypot(x-eye[0],y-eye[1],z-eye[2])<45)return;
 const r=Math.atan2(vz,vx)-Math.PI/2,tilt=-Math.atan2(vy,Math.hypot(vx,vz));
 if(isCartridge(k)){const heavy=k==='sniper'||k==='antimat',shot=k==='shotgun'||k==='sawedoff'||k==='autoshotgun',radius=shot?.32:heavy?.48:.36,len=shot?1.3:heavy?3.6:2.5;limb(o,pt(-len*.5),pt(len*.15),radius,radius,'#b89163');limb(o,pt(len*.15),pt(len*.6),radius,.04,'#dfba87');if(!shot)limb(o,pt(-Math.min(23,speed*.012)),pt(-len*.5),.025,.31,'#eec888');return;}
 if(k==='rocket'||k==='glauncher'||k==='nova'){const length=k==='glauncher'?8:18,rad=k==='glauncher'?2.3:3.1;limb(o,pt(-length*.48),pt(length*.2),rad*.82,rad,k==='nova'?'#875db1':'#687650');limb(o,pt(length*.2),pt(length*.58),rad,.08,'#5d6461');limb(o,pt(-length*.5),pt(-length*.43),rad,rad,'#c8a96e');if(k!=='glauncher'){for(let j=0;j<4;j++){const a=j*Math.PI/2;const u=[-Math.sin(r),0,Math.cos(r)],v=[0,1,0],q=pt(-length*.35);const tip=[q[0]+(u[0]*Math.cos(a)+v[0]*Math.sin(a))*5,q[1]+Math.sin(a)*5,q[2]+u[2]*Math.cos(a)*5];tri(o,pt(-length*.48),tip,pt(-length*.12),'#717d72');}limb(o,pt(-length*.55),pt(-length*1.1),1.9,.03,'#edbb64');}return;}
 if(k==='crossbow'){limb(o,pt(-9),pt(6),.42,.42,'#8d6a46');limb(o,pt(6),pt(9),1.15,.03,'#bcc6cc');for(let j=0;j<3;j++){const a=j*2.094;tri(o,pt(-9),[x-n[0]*7+Math.cos(a)*2,y-n[1]*7+Math.sin(a)*2,z-n[2]*7],pt(-3),'#d6d8c9');}return;}
 if(k==='ball'){orb(o,x,y,z,3.3,3.3,3.3,'#e6e0cc',0,10,5);return;}
 if(['slipper','banana','rock','pizza','rubberduck','soap','shuriken','knives','boomerang','amongus'].includes(k)){instance(o,k,x,y,z,r,.36,tilt+((k==='shuriken'||k==='boomerang')?now*.018:0));return;}
 if(k==='toaster'){box3(o,x,y,z,5,1.4,7,'#d5b173',r);box3(o,x,y+.7,z,4,.2,6,'#e6ca93',r);return;}
 const c=weapons[k]?.col||'#9fe0e8';if(['flame','watergun','cola'].includes(k)){orb(o,x,y,z,k==='flame'?3:1.6,k==='flame'?3:1.6,k==='flame'?3:1.6,c,0,8,4);return;}limb(o,pt(-Math.min(20,speed*.013)),pt(0),.04,.72,c);limb(o,pt(0),pt(3),.72,.03,c);limb(o,pt(-4),pt(2),.26,.05,'#e9f4ef');}
function coverModel(o,c){const longX=c.w>c.h,x=c.x+c.w/2,z=c.y+c.h/2,rot=longX?0:Math.PI/2,len=Math.max(c.w,c.h),depth=Math.min(c.w,c.h),h=c.height;
 const pos=(a,b)=>longX?[x+a,z+b]:[x-b,z+a];const b=(a,y,d,w,hh,dd,color)=>{const q=pos(a,d);box3(o,q[0],y,q[1],w,hh,dd,color,rot);};
 if(c.kind==='sandbag'){const n=4,step=len/n;for(let row=0;row<3;row++)for(let i=0;i<n;i++){const a=-len/2+step*(i+.5),q=pos(a,0),color=(i+row)%2?'#a99a73':'#b8aa80';orb(o,q[0],(row+.5)*h/3,q[1],step*.56,h*.181,depth*.52,color,rot,12,6);b(a,(row+1)*h/3-.8,0,.6,.55,depth*.85,'#817455');}}
 else if(c.kind==='cratewall'||c.kind==='hesco'){b(0,h/2,0,len,h,depth,c.kind==='hesco'?'#b19d77':'#a08258');for(let i=-2;i<=2;i++)b(i*len/5,h/2,depth*.51,1.8,h,1,'#626d67');for(const y of [2,h-2])b(0,y,0,len,3,depth+.6,'#777d72');}
 else if(['steelwall','roadblock','riotwall','tallbarrier'].includes(c.kind)){const steel=c.kind!=='roadblock',color=steel?'#778b96':'#a1a298';b(0,h/2,0,len,h,depth,color);b(0,3,0,len,6,depth+3,'#5a6264');for(const a of [-len*.4,0,len*.4])b(a,h/2,depth*.51,steel?4:2,h*.86,1,steel?'#53626e':'#80827c');b(0,h-2,0,len,4,depth+.2,'#b2b9b8');}
 else{const n=8,step=len/n;for(let i=0;i<n;i++){const a=-len/2+step*(i+.5);b(a,h/2,0,step-.4,h,depth*.43,i%2?'#946b45':'#ae8558');for(let j=0;j<2;j++)b(a+(j-.5)*step*.45,h*.55,depth*.23,.35,h*.7,.2,'#80603e');}for(const side of [-1,1]){for(const a of [-len*.44,len*.44])b(a,h/2,side*depth*.28,5,h,depth*.35,'#62482f');for(const y of [h*.24,h*.76])b(0,y,side*depth*.28,len,5,depth*.3,'#735034');}}
}
function coverPreview(p){const d=coverTypes[heldKey()];if(!d||!p?.grounded)return null;const x=p.x+Math.cos(yaw)*78,z=p.y+Math.sin(yaw)*78,v=Math.abs(Math.cos(yaw))>=Math.abs(Math.sin(yaw)),w=v?d.depth:d.length,h=v?d.length:d.depth,c={x:x-w/2,y:z-h/2,w,h,height:d.height};const bad=c.x<41||c.y<41||c.x+w>world.W-41||c.y+h>world.H-41||[...world.walls,...covers].some(q=>c.x-3<q.x+q.w&&c.x+w+3>q.x&&c.y-3<q.y+q.h&&c.y+h+3>q.y)||players.some(q=>q.alive&&Math.hypot(q.x-clampF(q.x,c.x,c.x+w),q.y-clampF(q.y,c.y,c.y+h))<19);return{...c,bad};}
function previewMesh(o,c){const x=c.x+c.w/2,z=c.y+c.h/2,h=c.height,col=c.bad?'#bc6255':'#82c5a0';for(const y of [.6,h]){for(const dx of [-1,1])box3(o,x+dx*c.w/2,y,z,1.1,1.1,c.h,col);for(const dz of [-1,1])box3(o,x,y,z+dz*c.h/2,c.w,1.1,1.1,col);}for(const dx of [-1,1])for(const dz of [-1,1])box3(o,x+dx*c.w/2,h/2,z+dz*c.h/2,1,h,1,col);}
function buildMap(){const o=[];box3(o,world.W/2,-6,world.H/2,world.W,12,world.H,'#657555');
 const roads=[[2400,1600,world.W-70,130],[2400,1600,130,world.H-70]];for(const [x,z,w,d] of roads){box3(o,x,.35,z,w,.6,d,'#515451');for(let k=0;k<(w>d?w:d);k+=90){if(w>d)box3(o,x-w/2+k,.75,z,42,.15,3,'#b2ad85');else box3(o,x,.75,z-d/2+k,3,.15,42,'#b2ad85');}}
 for(const b of world.buildings||[]){box3(o,b.x+b.w/2,.5,b.y+b.h/2,b.w,1,b.h,b.type==='industrial'?'#73746b':'#8e8675');for(let x=b.x+25;x<b.x+b.w-10;x+=45)box3(o,x,1.05,b.y+b.h/2,1,.1,b.h,'#777266');}
 for(const w of world.walls){if(w.tree)continue;const h=w.height||105,c=w.outer?'#49594b':w.color||'#8a8372';box3(o,w.x+w.w/2,h/2,w.y+w.h/2,w.w,h,w.h,c);box3(o,w.x+w.w/2,h-.8,w.y+w.h/2,w.w+.2,1.6,w.h+.2,'#b4ab97');if(!w.outer)box3(o,w.x+w.w/2,5,w.y+w.h/2,w.w+.3,10,w.h+.3,'#5e5b4e');}
 for(const t of world.trees||[]){box3(o,t.x,32.5,t.y,16,65,16,'#6d5138');box3(o,t.x,t.height*.75,t.y,65,42,65,'#435b36');box3(o,t.x,t.height,t.y,43,32,43,'#526b3f');}
 if(soft)softMap=o;else{gl.bindBuffer(gl.ARRAY_BUFFER,staticBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(o),gl.STATIC_DRAW);}staticCount=o.length/6;lastMap=world;modelCache.clear();modelBottom.clear();}
function uniforms(eye,right,up,forward,f,fog){if(soft){softCam={eye,right,up,forward,f,fog};return;}gl.uniform3fv(loc.eye,eye);gl.uniform3fv(loc.rightV,right);gl.uniform3fv(loc.upV,up);gl.uniform3fv(loc.forwardV,forward);gl.uniform1f(loc.f,f);gl.uniform1f(loc.aspect,gfx.width/gfx.height);gl.uniform1f(loc.farV,4000);gl.uniform1f(loc.fogOn,fog);}
function renderBuf(buf,count,data){if(soft){if(!data){const horizon=clampF(gfx.height/2+Math.tan(pitch)*gfx.height*softCam.f/2,0,gfx.height);soft.fillStyle="#626b65";soft.fillRect(0,horizon,gfx.width,gfx.height-horizon);softDraw(softMap.slice(216),softQueue);}else{softDraw(data,softQueue);softFlush(softQueue);}return;}gl.bindBuffer(gl.ARRAY_BUFFER,buf);if(data)gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(loc.pos);gl.enableVertexAttribArray(loc.color);gl.vertexAttribPointer(loc.pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(loc.color,3,gl.FLOAT,false,24,12);gl.drawArrays(gl.TRIANGLES,0,count);}
function playerModel(o,p){
 if(p.zombie){const x=p.rx,z=p.ry,r=p.a-Math.PI/2,c=Math.cos(r),sn=Math.sin(r),k=p.zombie==='brute'?1.12:1;const B=(X,Y,Z,w,h,d,col)=>box3(o,x+(X*c-Z*sn)*k,Y*k,z+(X*sn+Z*c)*k,w*k,h*k,d*k,col,r);const stride=Math.sin(performance.now()/135+p.id)*4;B(0,27,0,19,19,10,p.zombie==='runner'?'#805b4e':'#536253');B(0,42,0,13,13,13,'#8c9b70');B(-3,44,6.6,3,2,1,'#422d25');B(3,44,6.6,3,2,1,'#422d25');B(0,39,6.7,5,2,1,'#393b28');for(const side of [-1,1]){B(side*5,10,side*stride,7,19,7,'#4d4942');B(side*12,29,8+side*stride*.4,6,7,23,'#87936d');}return;}
 const start=o.length;
 const x=p.rx,z=p.ry,r=p.a-Math.PI/2,co=Math.cos(r),si=Math.sin(r),base=p.id%2?'#4d5d68':'#60634d',cloth='#3b4546',armor='#303b41';
 const P=(X,Y,Z)=>[x+X*co-Z*si,Y,z+X*si+Z*co],b=(X,Y,Z,w,h,d,c)=>box3(o,...P(X,Y,Z),w,h,d,c,r),e=(X,Y,Z,w,h,d,c)=>orb(o,...P(X,Y,Z),w,h,d,c,r,10,5),l=(a,b,r0,r1,c)=>limb(o,P(...a),P(...b),r0,r1,c);
 const motion=Math.hypot(p.x-(prev.get(p.id)?.x??p.x),p.y-(prev.get(p.id)?.y??p.y)),stride=Math.sin(performance.now()/100+p.id)*Math.min(6,motion);
 for(const side of [-1,1]){const offset=side*stride;l([side*5,21,0],[side*5,11,offset*.5],4.7,3.8,cloth);l([side*5,11,offset*.5],[side*5,3,offset],3.8,3.1,cloth);b(side*5,2,offset+1.5,7,4,10,'#252d31');}
 e(0,28,0,11,11,7,base);b(0,28,4,18,13,5,armor);for(const side of [-1,1]){b(side*5,27,7,7,8,2,'#63706c');b(side*6,34,4,3,8,5,armor);}
 e(0,41,0,7,8,6,'#b3997d');e(0,44,-.8,8.5,6,7.8,'#343d42');b(0,42,5.5,12,3,2,'#252f34');b(0,38,5,10,3,3,'#414b46');
 const a=p.pitch||0,dy=Math.sin(a)*12; l([-10,34,0],[-9,29,7],4.2,3.5,base);l([-9,29,7],[-3,33+dy,15],3.4,2.5,cloth);l([10,34,0],[9,30,6],4.2,3.5,base);l([9,30,6],[3,32+dy*.6,10],3.4,2.5,cloth);
 if(p.h){const swing=p.sw>0&&(weapons[p.h]?.melee||p.h==='bat');const w=swing?Math.sin(p.sw*10):0;instance(o,p.h,...P(w*11,34+dy+w*5,15+w*5),r+w*1.1,.58,-a+w*.8,p.at||{});}
 // Apply the same pose height as the authoritative hit volume. Prone rotates the body forward.
 for(let i=start;i<o.length;i+=6){const y=o[i+1],dx=o[i]-x,dz=o[i+2]-z;if(p.stance==='prone'){const lx=dx*co+dz*si,lz=-dx*si+dz*co,zz=(y-25)*.90;o[i]=x+lx*co-zz*si;o[i+2]=z+lx*si+zz*co;o[i+1]=Math.max(2,Math.min(25,13+lz*.38+(y>35?5:0)))+(p.rz||0);}else{o[i+1]=(p.stance==='crouch'?(y<21?y*.42:8.82+(y-21)*.72):y)+(p.rz||0);}}
}
function projectPoint(x,y,z,eye,right,up,forward,f){const d=[x-eye[0],y-eye[1],z-eye[2]],dot=v=>d[0]*v[0]+d[1]*v[1]+d[2]*v[2],q=dot(forward);if(q<5)return null;return[canvas.width/2+dot(right)*f/q*canvas.height/2,canvas.height/2-dot(up)*f/q*canvas.height/2,q];}
function drawFPS(meP,dt,now){if(!fpsReady)return;if(lastMap!==world)buildMap();const dpr=soft?Math.min(.85,devicePixelRatio||1):Math.min(1.5,devicePixelRatio||1),ww=Math.max(1,Math.floor(innerWidth*dpr)),hh=Math.max(1,Math.floor(innerHeight*dpr));if(gfx.width!==ww||gfx.height!==hh){gfx.width=ww;gfx.height=hh;}if(soft){soft.fillStyle="#94b0c4";soft.fillRect(0,0,ww,hh);softQueue=[];}else{gl.viewport(0,0,ww,hh);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);}
 if(!meP)return;
 if(!camPos||!lastAlive||Math.hypot(camPos[0]-meP.rx,camPos[2]-meP.ry)>150)camPos=[meP.rx,meP.reye??37,meP.ry];else{const a=1-Math.exp(-dt*35);camPos[0]+=(meP.rx-camPos[0])*a;camPos[2]+=(meP.ry-camPos[2])*a;camPos[1]=smoothTo(camPos[1],meP.reye??37,dt,meP.grounded?20:35);}lastAlive=meP.alive;
 const moving=Math.hypot(input.mx,input.my),key=heldKey(),opt=optic(key),isAim=meP.alive&&aiming();
 const aimSignature=key+'|'+(heldAttachments().optic||'');if(aimKey!==aimSignature){aimKey=aimSignature;equipBlend=0;scopeAlpha=0;}
 equipBlend=smoothTo(equipBlend,1,dt,13);viewMove=smoothTo(viewMove, moving*(meP.stance==='prone'?.21:meP.stance==='crouch'?.6:1)*(meP.grounded?1:.08),dt,12);lookSwayX=smoothTo(lookSwayX,0,dt,10);lookSwayY=smoothTo(lookSwayY,0,dt,10);
 adsBlend=smoothTo(adsBlend,Number(isAim),dt,(opt[1]==='scope'?13:18)*(attachments[heldAttachments().grip]?.adsSpeed||1));aimZoom=smoothTo(aimZoom,isAim?opt[0]:1,dt,15);scopeAlpha=smoothTo(scopeAlpha,isAim&&opt[1]==='scope'?1:0,dt,18);
 walkTime+=dt*viewMove*9;const e=[camPos[0],camPos[1],camPos[2]],cp=Math.cos(pitch),sp=Math.sin(pitch),cy=Math.cos(yaw),sy=Math.sin(yaw),forward=[cy*cp,sp,sy*cp],right=[-sy,0,cy],up=[-cy*sp,cp,-sy*sp];
 const f=BASE_F*aimZoom;uniforms(e,right,up,forward,f,1);renderBuf(staticBuf,staticCount);
 const o=[],visible=(x,z)=>{const dx=x-e[0],dz=z-e[2];return Math.hypot(dx,dz)<(opt[1]==='scope'&&adsBlend>.1?3600:1700)&&dx*cy+dz*sy>-100;};
 for(const it of items){const x=it[2],z=it[3],left=lootRemaining(it,now);if(!visible(x,z)||left<=0||(left<8&&Math.floor(now/140)%2))continue;const key=it[1]==='gun'||it[1]==='attachment'?it[4]:it[1];modelFor(key);const size=it[1]==='attachment'?1.05:.72;instance(o,key,x,1-(modelBottom.get(key)||0)*size+(it[7]?.grip?6:0),z,it[0]*2.39,size,0,it[7]||{});}
 for(const p of players)if(p.id!==myId&&p.alive&&visible(p.rx,p.ry))playerModel(o,p);
 for(const c of covers)if(visible(c.x+c.w/2,c.y+c.h/2))coverModel(o,c);
 for(const d of devices)if(visible(d.x,d.y)){if(d.kind==='decoy'){playerModel(o,{id:-d.id,x:d.x,y:d.y,rx:d.x,ry:d.y,a:d.a||0,stance:'stand',h:'rifle',pitch:0,sw:0,rz:0,at:{}});continue;}modelFor(d.kind);const size=['medstation','supplystation','jumppad','slowtrap','shocktrap','armorstation','cleanstation','speedpad','portal'].includes(d.kind)?1.5:1.1;instance(o,d.kind,d.x,1-(modelBottom.get(d.kind)||0)*size,d.y,(d.a||0)-Math.PI/2,size);}
 const preview=coverPreview(meP);if(preview)previewMesh(o,preview);
 for(const b of bullets)if(visible(b[0],b[1]))projectile(o,b,now,e);
 for(const c of casings)if(visible(c.x,c.z)&&Math.hypot(c.x-e[0],c.y-e[1],c.z-e[2])>25){const a=[c.x-Math.cos(c.spin)*1.2,c.y-Math.sin(c.spin)*1.2,c.z-.4],b=[c.x+Math.cos(c.spin)*1.2,c.y+Math.sin(c.spin)*1.2,c.z+.4];limb(o,a,b,.51,.48,'#c6a25e');limb(o,a,[a[0]+(b[0]-a[0])*.18,a[1]+(b[1]-a[1])*.18,a[2]+(b[2]-a[2])*.18],.56,.56,'#a4844b');}
 for(const q of impactFX)if(visible(q.x,q.z))limb(o,[q.x-q.vx*.012,q.y-q.vy*.012,q.z-q.vz*.012],[q.x,q.y,q.z],.03,.4,q.col);
 for(const m of mines)if(visible(m[0],m[1]))instance(o,'mine',m[0],3,m[1]);for(const g of gren)if(visible(g[0],g[1]))instance(o,g[2],g[0],5,g[1],now/400,.6);
 for(const s of smokes)if(visible(s[0],s[1])){for(let i=0;i<9;i++){const a=i*2.399;orb(o,s[0]+Math.cos(a)*s[2]*.6,20+13*(i%3),s[1]+Math.sin(a)*s[2]*.6,s[2]*.45,30,s[2]*.45,'#929b9b');}}
 for(const fire of fires)if(visible(fire[0],fire[1])){for(let i=0;i<14;i++){const a=i*2.399,r=fire[2]*Math.sqrt(i/14);cylinder(o,fire[0]+Math.cos(a)*r,7,fire[1]+Math.sin(a)*r,8,1,14+Math.sin(now/75+i)*6,i%2?'#e78d2d':'#efba48',5);}}
 for(const p of particles.slice(-160))if(visible(p.x,p.y))box3(o,p.x,8+p.life*40,p.y,2.8,2.8,2.8,p.color);
 for(const q of rings)if(visible(q.x,q.y))orb(o,q.x,8,q.y,Math.max(1,q.r*(1-q.life/q.max)),12+q.life*20,Math.max(1,q.r*(1-q.life/q.max)),'#e9a049',0,10,4);
 renderBuf(dynBuf,o.length/6,o);
 // A separate depth pass keeps the first-person model out of world walls.
 if(meP.alive&&scopeAlpha<.82){
  if(!soft)gl.clear(gl.DEPTH_BUFFER_BIT);
  uniforms([0,0,0],[1,0,0],[0,1,0],[0,0,1],1/Math.tan(67*Math.PI/360),0);
  const v=[],wi=weapons[key],isMelee=wi?.melee||key==='bat',gun=Array.isArray(heldEntry())&&!isMelee,s=gun?.69:.67;
  const reload=me.rl>0?Math.sin(Math.PI*clampF(me.rl/(me.rd||1),0,1)):0,blend=gun?adsBlend:0,free=1-blend;
  const bobX=Math.sin(walkTime*.5)*viewMove*.65*free,bobY=Math.cos(walkTime)*viewMove*.6*free;
  const equip=(1-equipBlend)*13;
  const sightY=heldAttachments().optic?(opt[1]==='dot'?12:9):opt[1]==='dot'?9:opt[1]==='scope'?9:7.65;
  let x=13*free+bobX+lookSwayX*.45*free,y=-14*free-sightY*s*blend+bobY+lookSwayY*.35*free-reload*12-equip-scopeAlpha*16,z=35+blend*2-recoil*(1.2+free*1.8);
  let tilt=-recoil*.035*free+reload*.5,rot=reload*.25+lookSwayX*.018*free;
  if(isMelee){
    // These poses are keyed to the server's wind-up and impact, not a gun recoil animation.
    const idle=[17,-15,30,-.45,-.28], thrust=['knife','spear'].includes(key), heavy=['bonk','hammer','axe','chair','stop_sign','brick','trafficcone','spoon'].includes(key), saw=key==='chainsaw';
    const wind=thrust?[21,-14,19,-.22,-.08]:heavy?[22,3,20,-.85,-1.3]:[27,-5,23,-1.5,-.42];
    const impact=thrust?[1,-8,55,0,.04]:heavy?[1,-6,48,.12,.55]:[-11,-8,48,.8,.05];
    const follow=thrust?[5,-11,43,.12,.15]:heavy?[-6,-19,43,.5,1.05]:[-27,-14,30,1.8,.46];
    const elapsed=now-meleeStart, active=meleeKey===key&&elapsed>=0&&elapsed<meleeDuration;
    let pose=idle;
    if(saw&&active){pose=[8+Math.sin(now*.09)*1.2,-11+Math.sin(now*.13),43,0,.04];}
    else if(active){const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*clampF(t,0,1));const prep=meleeImpact*.60,hit=Math.max(prep+1,meleeImpact),end=hit+(meleeDuration-hit)*.36;
      if(elapsed<prep)pose=mix(idle,wind,elapsed/prep);else if(elapsed<hit)pose=mix(wind,impact,((elapsed-prep)/(hit-prep))**.65);else if(elapsed<end)pose=mix(impact,follow,(elapsed-hit)/Math.max(1,end-hit));else pose=mix(follow,idle,(elapsed-end)/Math.max(1,meleeDuration-end));}
    [x,y,z,rot,tilt]=pose;y+=bobY-equip;x+=bobX;
  }
  // Sleeved forearms and gloves connect the grip and support hand to the bottom of the view.
  const arm=(a,b)=>{limb(v,a,b,5.3,4.1,'#424b43');const t=a.map((q,i)=>q+(b[i]-q)*.74);limb(v,t,b,4.2,3.6,'#252c2d');};
  if(key){const local=(X,Y,Z)=>{const yy=Y*Math.cos(tilt)-Z*Math.sin(tilt),zz=Y*Math.sin(tilt)+Z*Math.cos(tilt);return[x+s*(X*Math.cos(rot)-zz*Math.sin(rot)),y+s*yy,z+s*(X*Math.sin(rot)+zz*Math.cos(rot))];};
    const handR=local(2,-3,isMelee?-12:-6),handL=local(0,heldAttachments().grip?-11:-4,gun?Math.min(55,wi?.len||30)*.25:isMelee?-3:0),two=gun||['katana','scythe','hammer','bonk','axe','spear','chainsaw','bat','guitar','chair','stop_sign'].includes(key);
    arm([17,-23,8],handR);if(two)arm([-18,-24,10],handL);else if(isMelee){arm([-15,-24,8],[-12,-17,22]);orb(v,-12,-17,22,3.4,3.5,4,'#343a39');}
    orb(v,...handR,3.4,3.8,4.5,'#343a39');if(two)orb(v,...handL,3.2,3,4.3,'#343a39');instance(v,key,x,y,z,rot,s,tilt,gun?heldAttachments():{});}
  else{arm([-15,-24,7],[-12,-13,25]);arm([15,-24,7],[12,-13,25]);orb(v,-12,-12,25,4.5,4.5,5,'#343a39');orb(v,12,-12,25,4.5,4.5,5,'#343a39');}

  renderBuf(dynBuf,v.length/6,v);
 }

 // Enemy names are not rendered through walls. The HUD stays screen-space.
}
function aimCrosshair(){
 const x=canvas.width/2,y=canvas.height/2,opt=optic(),alpha=scopeAlpha,wi=weapons[heldKey()];ctx.save();
 if(alpha>.015){
  const r=Math.min(canvas.width,canvas.height)*.43;
  ctx.globalAlpha=alpha;ctx.fillStyle='#080b0e';ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,Math.PI*2,true);ctx.fill('evenodd');
  const shade=ctx.createRadialGradient(x,y,r*.72,x,y,r);shade.addColorStop(0,'rgba(0,0,0,0)');shade.addColorStop(.9,'rgba(0,0,0,.13)');shade.addColorStop(1,'rgba(0,0,0,.85)');ctx.fillStyle=shade;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#39424a';ctx.lineWidth=7;ctx.beginPath();ctx.arc(x,y,r+4,0,Math.PI*2);ctx.stroke();ctx.strokeStyle='#11171b';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,r-2,0,Math.PI*2);ctx.stroke();
  ctx.strokeStyle='#15191b';ctx.lineWidth=1.35;ctx.beginPath();ctx.moveTo(x-r*.96,y);ctx.lineTo(x+r*.96,y);ctx.moveTo(x,y-r*.96);ctx.lineTo(x,y+r*.96);ctx.stroke();
  ctx.lineWidth=3;ctx.beginPath();for(const d of [-1,1]){ctx.moveTo(x+d*r*.92,y);ctx.lineTo(x+d*r*.38,y);ctx.moveTo(x,y+d*r*.92);ctx.lineTo(x,y+d*r*.38);}ctx.stroke();
  ctx.lineWidth=1;ctx.beginPath();for(let i=1;i<=5;i++){const a=i*r*.055,t=i%2?3:6;for(const d of [-1,1]){ctx.moveTo(x+d*a,y-t);ctx.lineTo(x+d*a,y+t);ctx.moveTo(x-t,y+d*a);ctx.lineTo(x+t,y+d*a);}}ctx.stroke();
  ctx.fillStyle='#bd302c';ctx.beginPath();ctx.arc(x,y,1.5,0,Math.PI*2);ctx.fill();ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillStyle='#c4cbd0';ctx.fillText(`${opt[0]}x`,x-r-28,y+r*.7);
 }
 ctx.globalAlpha=1-alpha;
 if(opt[1]==='dot'&&adsBlend>.65){ctx.fillStyle='#fa5049';ctx.beginPath();ctx.arc(x,y,2,0,Math.PI*2);ctx.fill();}
 else if(opt[1]==='iron'&&adsBlend>.75){/* Front post is aligned to the center of the camera. */ctx.fillStyle='#d9e1dc';ctx.fillRect(x-.65,y-.65,1.3,1.3);}
 else if(wi?.melee||heldKey()==='bat'){ctx.fillStyle='#e8eee9';ctx.fillRect(x-1,y-1,2,2);}
 else{const gap=5+(wi?.spread||.015)*95*Object.values(heldAttachments()).reduce((f,a)=>f*(attachments[a]?.spread||1),1)*(1-adsBlend*.58)+viewMove*2+recoil*3;ctx.lineWidth=3;ctx.strokeStyle='#000a';ctx.beginPath();for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ctx.moveTo(x+dx*gap,y+dy*gap);ctx.lineTo(x+dx*(gap+6),y+dy*(gap+6));}ctx.stroke();ctx.lineWidth=1.4;ctx.strokeStyle='#e8eee9';ctx.stroke();ctx.fillStyle='#e8eee9';ctx.fillRect(x-.7,y-.7,1.4,1.4);}
 ctx.globalAlpha=1;if(hitMarker>0){ctx.strokeStyle=killMarker>0?'#e85d54':'#fff';ctx.lineWidth=2;ctx.beginPath();for(const a of [-1,1])for(const b of [-1,1]){ctx.moveTo(x+a*6,y+b*6);ctx.lineTo(x+a*12,y+b*12);}ctx.stroke();}ctx.restore();
}

function draw(){
 requestAnimationFrame(draw);const now=performance.now(),dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;
 const k=Math.min(1,(now-lastStateAt)/33);for(const p of players){const o=prev.get(p.id);p.rx=o?o.x+(p.x-o.x)*k:p.x;p.ry=o?o.y+(p.y-o.y)*k:p.y;p.rz=o?(o.z||0)+((p.z||0)-(o.z||0))*k:p.z||0;p.reye=o?(o.eye??37)+((p.eye??37)-(o.eye??37))*k:p.eye??37;}
 const meP=players.find(p=>p.id===myId);recoil=Math.max(0,recoil-dt*7);swingAnim=Math.max(0,swingAnim-dt*3);damageFlash=Math.max(0,damageFlash-dt);hitMarker=Math.max(0,hitMarker-dt);killMarker=Math.max(0,killMarker-dt);
 for(let i=particles.length-1;i>=0;i--){const p=particles[i];p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;if(p.life<=0)particles.splice(i,1);}for(const arr of [flashes,rings,arcs])for(let i=arr.length-1;i>=0;i--){arr[i].life-=dt;if(arr[i].life<=0)arr.splice(i,1);}
 for(const arr of [casings,impactFX])for(let i=arr.length-1;i>=0;i--){const q=arr[i];q.life-=dt;if(q.life<=0){arr.splice(i,1);continue;}q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt;q.vy-=250*dt;if(q.spin!==undefined){q.spin+=dt*12;if(q.y<.6){q.y=.6;q.vy=Math.max(0,-q.vy*.25);q.vx*=.7;q.vz*=.7;}}else if(q.y<0)arr.splice(i,1);}
 drawFPS(meP,dt,now);ctx.clearRect(0,0,canvas.width,canvas.height);if(!fpsReady){ctx.fillStyle='#111820';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#fff';ctx.font='18px system-ui';ctx.textAlign='center';ctx.fillText('WebGL을 사용할 수 없습니다. 브라우저 하드웨어 가속을 확인하세요.',canvas.width/2,canvas.height/2);return;}
 if(meP){if(meP.alive){aimCrosshair();if(damageFlash>0){ctx.fillStyle=`rgba(200,20,25,${damageFlash*.4})`;ctx.fillRect(0,0,canvas.width,canvas.height);}drawHud(meP);if(mapOpen)drawWorldMap(meP);if(meP.st){ctx.fillStyle='#ffe17c';ctx.font='bold 18px system-ui';ctx.textAlign='center';ctx.fillText('기절',canvas.width/2,100);}}else{ctx.fillStyle='#0009';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='bold 26px system-ui';ctx.fillText(`사망 - ${meP.rt.toFixed(1)}초 후 부활`,canvas.width/2,canvas.height/2);}
 if(!touchMode&&document.pointerLockElement!==canvas&&!typing&&meP.alive){ctx.fillStyle='#0008';ctx.fillRect(canvas.width/2-180,canvas.height/2-68,360,46);ctx.fillStyle='#fff';ctx.font='bold 16px system-ui';ctx.textAlign='center';ctx.fillText('화면 클릭: 마우스 잠금 / 게임 시작',canvas.width/2,canvas.height/2-40);}if(touchMode)drawTouchUI();if(me.bl>0){ctx.fillStyle=`rgba(255,255,255,${Math.min(1,me.bl*.9)})`;ctx.fillRect(0,0,canvas.width,canvas.height);}}
}
function drawWorldMap(p){const w=Math.min(canvas.width*.80,760),h=w*world.H/world.W,x=(canvas.width-w)/2,y=(canvas.height-h)/2;ctx.save();ctx.fillStyle='#111b13ed';ctx.fillRect(x-15,y-36,w+30,h+64);ctx.fillStyle='#59694c';ctx.fillRect(x,y,w,h);const sx=w/world.W,sy=h/world.H;ctx.fillStyle='#8e8c79';ctx.fillRect(x,y+1600*sy-65*sy,w,130*sy);ctx.fillRect(x+2400*sx-65*sx,y,130*sx,h);for(const b of world.buildings||[]){ctx.fillStyle='#ae9e87';ctx.fillRect(x+b.x*sx,y+b.y*sy,b.w*sx,b.h*sy);}for(const t of world.trees||[]){ctx.fillStyle='#34462b';ctx.fillRect(x+t.x*sx-1,y+t.y*sy-1,3,3);}ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.fillStyle='#e7e2cf';for(const z of world.zones||[]){ctx.fillText(z.name,x+z.x*sx,y+z.y*sy);}ctx.translate(x+p.x*sx,y+p.y*sy);ctx.rotate(yaw);ctx.fillStyle='#e7d467';ctx.beginPath();ctx.moveTo(9,0);ctx.lineTo(-6,-5);ctx.lineTo(-6,5);ctx.closePath();ctx.fill();ctx.restore();ctx.save();ctx.textAlign='center';ctx.fillStyle='#e7e2cf';ctx.font='bold 16px system-ui';ctx.fillText('DEADLANDS — 지역 지도 / M 닫기',canvas.width/2,y-12);ctx.restore();}
function drawHud(meP) {
  if (!meP) return;
  const rs = slotRects();
  const cx = canvas.width / 2, sy = rs[0].y;
  const held = heldEntry();
  const barW = touchMode ? 200 : 240;
  const hy = sy - 22;
  ctx.textAlign = 'center';

  // Stance controls and placement feedback (server remains authoritative).
  ctx.textAlign='left';ctx.font='12px system-ui';ctx.fillStyle='#e0e6ea';ctx.strokeStyle='#111820';ctx.lineWidth=3;
  const stanceText=({stand:'서기',crouch:'웅크리기',prone:'엎드리기'})[meP.stance]||'서기';const controls=touchMode?stanceText:`${stanceText}  |  Space 점프 · Ctrl 웅크리기 · V 엎드리기 · M 지도`;ctx.strokeText(controls,12,canvas.height-38);ctx.fillText(controls,12,canvas.height-38);ctx.textAlign='center';
  const preview=coverPreview(meP);if(coverTypes[heldKey()]){ctx.font='bold 14px system-ui';ctx.fillStyle=preview&&!preview.bad?'#a6e1b8':'#f2a39b';const msg=!preview?'지면에서 설치하세요':preview.bad?'설치할 수 없는 위치':'F / 클릭 : 엄폐물 설치';ctx.strokeText(msg,cx,hy-76);ctx.fillText(msg,cx,hy-76);}
  // Tactical status and directional scan: own server-provided results only.
  ctx.save();ctx.textAlign='left';ctx.font='13px system-ui';ctx.strokeStyle='#111820';ctx.lineWidth=3;ctx.fillStyle='#b9d5e1';
  const effects=Object.entries(me.fx||{}).map(([k,v])=>`${ITEM_NAME[k]|| ({slowed:'감속',rooted:'접착',jammed:'탐지 방해'}[k]||k)} ${Math.ceil(v)}초`);
  const status=`방어력 ${me.armor||0}/45  |  가방 ${me.inv.filter(Boolean).length}/${me.capacity||4}`;ctx.strokeText(status,12,canvas.height-60);ctx.fillText(status,12,canvas.height-60);
  for(let i=0;i<effects.length;i++){const yy=canvas.height-80-i*17;ctx.strokeText(effects[i],12,yy);ctx.fillText(effects[i],12,yy);}
  if(me.scan?.length){const rx=canvas.width-85,ry=canvas.height-100,r=49;ctx.fillStyle='#121c24dd';ctx.beginPath();ctx.arc(rx,ry,r,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#78adb8';ctx.lineWidth=1;ctx.stroke();ctx.strokeStyle='#4d6e7a';ctx.beginPath();ctx.moveTo(rx-r,ry);ctx.lineTo(rx+r,ry);ctx.moveTo(rx,ry-r);ctx.lineTo(rx,ry+r);ctx.stroke();ctx.fillStyle='#c9f4ef';ctx.fillRect(rx-2,ry-2,4,4);for(const [x,y] of me.scan){const dx=x-meP.x,dy=y-meP.y,side=-Math.sin(yaw)*dx+Math.cos(yaw)*dy,forward=Math.cos(yaw)*dx+Math.sin(yaw)*dy,scale=Math.min(r-5,Math.hypot(dx,dy)*.15)/(Math.hypot(dx,dy)||1);ctx.fillStyle='#f17c6d';ctx.fillRect(rx+side*scale-2,ry-forward*scale-2,4,4);}ctx.fillStyle='#b9d5e1';ctx.textAlign='center';ctx.fillText('탐지',rx,ry-r-6);}
  ctx.restore();
  // Survival vitals and district label.
  ctx.save();ctx.textAlign='left';ctx.font='bold 15px system-ui';ctx.fillStyle='#e5dfc9';ctx.strokeStyle='#1b211d';ctx.lineWidth=4;ctx.strokeText(me.zone||'황무지',16,100);ctx.fillText(me.zone||'황무지',16,100);
  for(const [i,label,v,col] of [[0,'허기',me.hunger??100,'#b49a62'],[1,'갈증',me.thirst??100,'#7bafc5'],[2,'감염',me.infection||0,'#adbb72']]){const y=117+i*23;ctx.fillStyle='#15201cdd';ctx.fillRect(16,y,138,18);ctx.fillStyle=col;ctx.fillRect(17,y+1,136*Math.max(0,Math.min(100,v))/100,16);ctx.fillStyle='#fff';ctx.font='bold 11px system-ui';ctx.strokeText(label+' '+Math.round(v),22,y+13);ctx.fillText(label+' '+Math.round(v),22,y+13);}
  if(me.bleed>0){ctx.fillStyle='#ff9990';ctx.fillText('출혈 중 — 붕대 또는 구급상자 사용',16,200);}ctx.restore();
  // 체력바
  ctx.fillStyle = '#000a'; ctx.fillRect(cx - barW / 2, hy, barW, 12);
  ctx.fillStyle = meP.hp > 50 ? '#3fb950' : meP.hp > 25 ? '#d29922' : '#f85149';
  ctx.fillRect(cx - barW / 2, hy, barW * Math.max(0, meP.hp) / 100, 12);
  ctx.fillStyle = '#fff'; ctx.font = '11px system-ui';
  ctx.fillText(`HP ${Math.max(0, meP.hp)}`, cx, hy + 10);
  if (me.bst > 0) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#e3b341'; ctx.font = '13px system-ui';
    ctx.fillText(`BOOST ${Math.ceil(me.bst)}s`, cx + barW / 2 + 8, hy + 11);
    ctx.textAlign = 'center';
  }

  // 들고 있는 것 상태 줄
  let line = '', col = '#e6edf3', frac = -1;
  if (me.use) { line = `${ITEM_NAME[held]||'아이템'} 사용 중...`; col = '#3fb950'; frac = 1 - me.use.l / me.use.d; }
  else if (Array.isArray(held)) {
    const wi = weapons[held[0]] || { name: held[0], mag: 0 };
    const unit = held[0] === 'bat' ? '공' : '';
    if (me.rl > 0) { line = `${wi.name} 재장전 중...`; col = '#d29922'; frac = 1 - me.rl / (me.rd || 1); }
    else if (wi.melee) { line = `${wi.name}   근접`; }
    else { line = `${wi.name}   ${held[1]} / ${wi.mag}${unit}  | 예비탄 ${me.ammo?.[me.ammoType]||0}`; col = held[1] === 0 && held[0] !== 'bat' ? '#f85149' : '#e6edf3'; }
  } else if (typeof held === 'string' && ITEM_NAME[held]) {
    line = `${ITEM_NAME[held]} — ${ITEM_HINT[held]} (${touchMode ? '사용 버튼' : '클릭/F'})`;
  } else { line = '맨손 — 무기를 선택하거나 파밍하세요'; col = '#8b949e'; }
  ctx.font = 'bold 17px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
  ctx.strokeText(line, cx, hy - 10); ctx.fillStyle = col; ctx.fillText(line, cx, hy - 10);
  if (frac >= 0) {
    ctx.fillStyle = '#000a'; ctx.fillRect(cx - 70, hy - 6, 140, 3);
    ctx.fillStyle = col; ctx.fillRect(cx - 70, hy - 6, 140 * Math.max(0, Math.min(1, frac)), 3);
  }

  // 줍기 힌트 (인벤토리가 가득 찼을 때)
  const g = nearestGround();
  if (g) {
    const nm = g[1] === 'gun' ? ((weapons[g[4]] && weapons[g[4]].name) || g[4]) : g[1]==='attachment'?(attachments[g[4]]?.name||g[4]):ITEM_NAME[g[1]];
    ctx.font = '14px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const key = touchMode ? '줍기 버튼' : '[E]';
    const t = g[1]==='attachment' ? ((compatibility[heldKey()]||[]).includes(g[4]) ? (heldAttachments()[attachments[g[4]]?.slot]===g[4]?`${nm} 이미 장착됨`:`${key} ${nm} 장착`) : `${nm} — 호환되는 총을 먼저 선택`) : g[1].startsWith('ammo_')?`${key} ${nm} +${g[8]||0}`:g[1].startsWith('bag')?`${key} ${nm} 장착`:invFull() ? `${nm} — 가방 가득 참 (Q 버리기)` : `${key} ${nm} 줍기`;
    ctx.strokeText(t, cx, hy - 36); ctx.fillStyle = '#58a6ff'; ctx.fillText(t, cx, hy - 36);
  }

  // The installed parts stay with their individual gun, not with the player.
  if(Array.isArray(held)&&(compatibility[held[0]]||[]).length){const a=held[2]||{};ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillStyle='#d4e1e6';ctx.strokeStyle='#101519';ctx.lineWidth=3;const str=['optic','grip','muzzle'].map((k,i)=>`${touchMode?'':(['Z','X','C'][i]+' ')}${attachments[a[k]]?.name||['기본 조준기','그립 없음','총구 부착물 없음'][i]}`).join('  /  ');ctx.strokeText(str,cx,hy-56);ctx.fillText(str,cx,hy-56);}
  // 인벤토리 슬롯
  rs.forEach((r, i) => {
    const active = i === input.slot, e = me.inv[i];
    ctx.fillStyle = active ? 'rgba(47,129,247,.35)' : 'rgba(22,27,34,.82)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = active ? '#2f81f7' : '#30363d'; ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#8b949e'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), r.x + 6, r.y + 13);
    ctx.textAlign = 'center';
    if (e) {
      const isGun = Array.isArray(e);
      ctx.save(); ctx.translate(r.x + r.w - 22, r.y + 16); drawIcon(isGun ? 'gun' : e, isGun ? e[0] : '', 0.7); ctx.restore();
      ctx.fillStyle = active ? '#fff' : '#c9d1d9'; ctx.font = (touchMode ? 12 : 13) + 'px system-ui';
      ctx.fillText(isGun ? ((weapons[e[0]] && weapons[e[0]].name) || e[0]) : ITEM_NAME[e], r.x + r.w / 2, r.y + r.h * (isGun ? 0.62 : 0.72));
      if (isGun && !(weapons[e[0]] && weapons[e[0]].melee)) {
        ctx.fillStyle = e[1] === 0 && e[0] !== 'bat' ? '#f85149' : '#8b949e'; ctx.font = '10px system-ui';
        ctx.fillText(`${e[1]}/${(weapons[e[0]] && weapons[e[0]].mag) || ''}`, r.x + r.w / 2, r.y + r.h - 5);
      }
    } else {
      ctx.fillStyle = '#484f58'; ctx.font = '12px system-ui';
      ctx.fillText('비어있음', r.x + r.w / 2, r.y + r.h * 0.66);
    }
  });
}

function drawTouchUI() {
  const W = canvas.width, H = canvas.height;
  // 스틱 (잡고 있지 않을 때는 위치 안내용으로 흐리게 표시)
  const drawStick = (s, hx, hy) => {
    const ox = s ? s.ox : hx, oy = s ? s.oy : hy;
    ctx.fillStyle = s ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.04)';
    ctx.strokeStyle = s ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.14)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    let kx = ox, ky = oy;
    if (s) { const v = stickVec(s), k = Math.min(1, v.len) / (v.len || 1); kx = ox + v.dx * STICK_R * k; ky = oy + v.dy * STICK_R * k; }
    ctx.fillStyle = s ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.12)';
    ctx.beginPath(); ctx.arc(kx, ky, 26, 0, Math.PI * 2); ctx.fill();
  };
  drawStick(stick.move, 110, H - 130);
  drawStick(stick.aim, W - 140, H - 130);
  ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
  if (!stick.move) ctx.fillText('이동', 110, H - 130 + STICK_R + 14);
  if (!stick.aim) ctx.fillText('조준 + 발사', W - 140, H - 130 + STICK_R + 14);

  // 버튼
  for (const b of touchButtons()) {
    const pressed = performance.now() - (btnFlash[b.id] || -1e9) < 150;
    ctx.fillStyle = pressed ? 'rgba(47,129,247,.7)' : 'rgba(22,27,34,.7)';
    ctx.strokeStyle = b.id === 'pick' ? '#58a6ff' : 'rgba(255,255,255,.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x, b.y + 4);
  }
}

$('rotate').textContent = '가로 화면으로 돌려주세요';
setTouchMode(matchMedia('(pointer: coarse)').matches);
resize();
requestAnimationFrame(draw);

$('logout').onclick = async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); };
boot();

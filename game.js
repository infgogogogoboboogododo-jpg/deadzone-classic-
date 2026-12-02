'use strict';
/* 서버 권위 게임 시뮬레이션. 네트워크 코드는 server.js 에 있고, 여기엔 규칙만 있다. */

const W = 4800, H = 3200, PR = 16, TICK = 30, DT = 1 / TICK, SLOTS = 8;

const EYE = 37, PLAYER_HEIGHT = 48;
const wallHeight = w => w.height ?? (w.outer ? 160 : (w.w >= 40 && w.h >= 40 ? 52 : 105));
const STANCES = { stand:{eye:37,height:48,speed:1}, crouch:{eye:23,height:30,speed:.60}, prone:{eye:17,height:25,speed:.21} };
const COVER = { sandbag:{name:'모래주머니',length:76,depth:24,height:28,hp:210}, woodwall:{name:'나무벽',length:88,depth:14,height:82,hp:145}, steelwall:{name:'철제 방벽',length:82,depth:18,height:66,hp:290}, roadblock:{name:'콘크리트 방호벽',length:96,depth:30,height:36,hp:340} };
const stanceOf=p=>STANCES[p.stance]||STANCES.stand;
const feet=p=>p.z||0, eyeOf=p=>feet(p)+stanceOf(p).eye, topOf=p=>feet(p)+stanceOf(p).height;
const circleRect=(x,y,w,r)=>Math.hypot(x-clamp(x,w.x,w.x+w.w),y-clamp(y,w.y,w.y+w.h))<r;
const overlap=(a,b,pad=0)=>a.x-pad<b.x+b.w&&a.x+a.w+pad>b.x&&a.y-pad<b.y+b.h&&a.y+a.h+pad>b.y;
const MAX_COVER=80, COVER_LIFE=180, JUMP_SPEED=225, GRAVITY=470;

const LOOT_LIFETIME = 600, DROP_LIFETIME = 240;
const BORDER = 36, PICK_RANGE = 100, INITIAL_LOOT = 260, MAX_LOOT = 340;

const ZONES=[{name:'해안 마을',type:'town',x:750,y:760},{name:'폐쇄 군사기지',type:'military',x:3750,y:760},{name:'폐공장',type:'industrial',x:3650,y:2400},{name:'산림 캠프',type:'forest',x:800,y:2400},{name:'중앙 상업지구',type:'town',x:2350,y:1550}];
const WALLS=[{x:0,y:0,w:W,h:BORDER,outer:true},{x:0,y:H-BORDER,w:W,h:BORDER,outer:true},{x:0,y:BORDER,w:BORDER,h:H-2*BORDER,outer:true},{x:W-BORDER,y:BORDER,w:BORDER,h:H-2*BORDER,outer:true}];
const BUILDINGS=[], LOOT_POINTS=[], TREES=[];
function house(x,y,w,h,type){const ht=type==='industrial'?105:72,t=12,col=type==='military'?'#777e70':type==='industrial'?'#80786b':'#a59883';BUILDINGS.push({x,y,w,h,type,color:col});
 for(const r of [[x,y,w,t],[x,y,t,h],[x+w-t,y,t,h],[x,y+h-t,w/2-34,t],[x+w/2+34,y+h-t,w/2-34,t]])WALLS.push({x:r[0],y:r[1],w:r[2],h:r[3],height:ht,color:col});
 for(const dx of [.25,.5,.75])for(const dy of [.28,.7])LOOT_POINTS.push({x:x+w*dx,y:y+h*dy,type});}
for(const z of ZONES){const n=z.type==='forest'?3:6;for(let i=0;i<n;i++){const w=z.type==='industrial'?300:220,h=z.type==='industrial'?200:160;house(z.x-440+(i%3)*340,z.y-240+Math.floor(i/3)*330,w,h,z.type);}}
let seed=381;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
for(let i=0;i<125;i++){const x=100+rand()*(W-200),y=100+rand()*(H-200);if(ZONES.some(z=>Math.hypot(x-z.x,y-z.y)<650)||Math.abs(x-2400)<105||Math.abs(y-1600)<105||TREES.some(t=>Math.hypot(x-t.x,y-t.y)<65))continue;TREES.push({x,y,height:65+rand()*35});WALLS.push({x:x-8,y:y-8,w:16,h:16,height:65,tree:true});}
const SURVIVAL={food:{name:'통조림',hint:'허기 +35',color:'#a17f50',shape:'bottle',time:1.5},water:{name:'생수',hint:'갈증 +40',color:'#7299aa',shape:'bottle',time:1.3},antibiotic:{name:'항생제',hint:'감염 감소',color:'#d4d8ce',shape:'bottle',time:2},bag6:{name:'소형 배낭',hint:'6칸 확장',color:'#797b51',shape:'crate'},bag8:{name:'대형 배낭',hint:'8칸 확장',color:'#59694a',shape:'crate'},ammo_light:{name:'경량 탄약',hint:'예비탄 +24',color:'#b8a66c',shape:'crate'},ammo_rifle:{name:'소총 탄약',hint:'예비탄 +30',color:'#8d9d74',shape:'crate'},ammo_shell:{name:'산탄',hint:'예비탄 +10',color:'#9e5651',shape:'crate'},ammo_heavy:{name:'특수 탄약',hint:'예비탄 +6',color:'#768ca0',shape:'crate'}};
const AMMO_PACK={light:24,rifle:30,shell:10,heavy:6};
function ammoType(k){return ['pistol','revolver','deagle','smg','uzi','taser'].includes(k)?'light':['rifle','ak47','dmr','lmg','minigun','pulse','cola','watergun','flame'].includes(k)?'rifle':['shotgun','sawedoff','autoshotgun'].includes(k)?'shell':'heavy';}
const COMMON_GUNS=['pistol','revolver','smg','rifle','shotgun','uzi','ak47','knife','bat','pan','axe','broom','brick','chair'];
const MILITARY_GUNS=['rifle','ak47','dmr','sniper','lmg','deagle','shotgun','autoshotgun','antimat','rocket','glauncher','crossbow'];
const SUPPLIES=['food','food','water','water','bandage','medkit','antibiotic','armorplate','bag6','bag8','sandbag','woodwall','repairkit','smoke','grenade','drink'];
const AMMO_KEYS=Object.keys(AMMO_PACK); const choose=a=>a[Math.floor(Math.random()*a.length)];
/* kind: 없으면 일반 탄, rocket / bat / bolt / boomerang 은 특수 */
const WEAPONS = {
  pistol:    { name: '권총',      mag: 12, rate: 0.28, rl: 1.1, dmg: 18, spd: 950,  spread: 0.03,  life: 0.8,  col: '#ffd33d', len: 22, wid: 6 },
  revolver:  { name: '리볼버',    mag: 6,  rate: 0.62, rl: 2.0, dmg: 46, spd: 1050, spread: 0.015, life: 0.9,  col: '#f0883e', len: 26, wid: 7 },
  smg:       { name: '기관단총',  mag: 30, rate: 0.07, rl: 1.5, dmg: 10, spd: 900,  spread: 0.1,   life: 0.6,  col: '#d2a8ff', len: 26, wid: 6 },
  rifle:     { name: '돌격소총',  mag: 30, rate: 0.11, rl: 1.9, dmg: 19, spd: 1100, spread: 0.04,  life: 0.9,  col: '#58a6ff', len: 38, wid: 7 },
  shotgun:   { name: '샷건',      mag: 6,  rate: 0.85, rl: 2.2, dmg: 11, spd: 850,  spread: 0.2,   life: 0.35, col: '#ff7b72', len: 36, wid: 9, pel: 8 },
  dmr:       { name: 'DMR',       mag: 10, rate: 0.42, rl: 2.2, dmg: 38, spd: 1500, spread: 0.01,  life: 1.1,  col: '#79c0ff', len: 44, wid: 7 },
  sniper:    { name: '저격총',    mag: 5,  rate: 1.3,  rl: 2.8, dmg: 90, spd: 2400, spread: 0,     life: 1.2,  col: '#7ee787', len: 54, wid: 6 },
  lmg:       { name: '경기관총',  mag: 80, rate: 0.085, rl: 3.8, dmg: 16, spd: 1000, spread: 0.1,  life: 0.8,  col: '#e3b341', len: 44, wid: 9 },
  rocket:    { name: 'RPG-7',     mag: 1,  rate: 1.2,  rl: 3.2, dmg: 110, spd: 650, spread: 0,     life: 2.2,  col: '#ff9f43', len: 50, wid: 10, kind: 'rocket', radius: 150 },
  bat:       { name: '야구방망이', mag: 8,  rate: 0.55, rl: 1.6, dmg: 30, spd: 1000, spread: 0.02,  life: 1.4,  col: '#d4a373', len: 36, wid: 8, kind: 'bat', range: 70, arc: 1.0, mdmg: 22, kb: 460 },
  crossbow:  { name: '석궁',      mag: 1,  rate: 0.5,  rl: 1.3, dmg: 58, spd: 1300, spread: 0,     life: 1.0,  col: '#c9d1d9', len: 30, wid: 8, kind: 'bolt' },
  boomerang: { name: '부메랑',    mag: 3,  rate: 0.45, rl: 1.8, dmg: 24, spd: 720,  spread: 0,     life: 4,    col: '#3fb950', len: 18, wid: 8, kind: 'boomerang' },
  // --- 총기 ---
  uzi:         { name: '마이크로 SMG', mag: 25, rate: 0.05, rl: 1.3, dmg: 7,  spd: 900,  spread: 0.15, life: 0.45, col: '#c297ff', len: 20, wid: 6 },
  ak47:        { name: 'AK-47',        mag: 30, rate: 0.1,  rl: 2.0, dmg: 24, spd: 1050, spread: 0.07, life: 0.9,  col: '#d29922', len: 40, wid: 7 },
  deagle:      { name: '데저트이글',   mag: 7,  rate: 0.55, rl: 1.9, dmg: 58, spd: 1100, spread: 0.02, life: 0.9,  col: '#f2cc60', len: 26, wid: 8 },
  sawedoff:    { name: '쌍열 샷건',    mag: 2,  rate: 0.35, rl: 2.0, dmg: 12, spd: 800,  spread: 0.32, life: 0.25, col: '#ffa198', len: 30, wid: 9, pel: 12 },
  autoshotgun: { name: '자동 샷건',    mag: 12, rate: 0.32, rl: 2.8, dmg: 9,  spd: 850,  spread: 0.22, life: 0.32, col: '#ff8182', len: 38, wid: 9, pel: 6 },
  minigun:     { name: '미니건',       mag: 200, rate: 0.04, rl: 5.0, dmg: 9, spd: 1000, spread: 0.16, life: 0.7,  col: '#ffdf5d', len: 46, wid: 12, slow: 0.55 },
  antimat:     { name: '대물저격총',   mag: 3,  rate: 2.0,  rl: 3.5, dmg: 125, spd: 2600, spread: 0,   life: 1.2,  col: '#56d364', len: 60, wid: 8, pierce: true },
  railgun:     { name: '레일건',       mag: 4,  rate: 1.7,  rl: 3.0, dmg: 55, spd: 5200, spread: 0,    life: 0.5,  col: '#39c5cf', len: 48, wid: 9, pierce: true, thru: true },
  glauncher:   { name: '유탄발사기',   mag: 4,  rate: 0.8,  rl: 2.6, dmg: 75, spd: 520,  spread: 0.02, life: 1.1,  col: '#7ee787', len: 34, wid: 11, kind: 'rocket', radius: 115 },
  flame:       { name: '화염방사기',   mag: 120, rate: 0.05, rl: 3.5, dmg: 3, spd: 430,  spread: 0.13, life: 0.28, col: '#ff9f43', len: 34, wid: 10, pierce: true, quiet: true, rr: 8 },
  taser:       { name: '스턴건',       mag: 4,  rate: 1.0,  rl: 2.0, dmg: 6,  spd: 900,  spread: 0,    life: 0.45, col: '#e3f542', len: 20, wid: 8, stun: 1.6 },
  shuriken:    { name: '표창',         mag: 9,  rate: 0.45, rl: 1.5, dmg: 14, spd: 1100, spread: 0,    life: 0.6,  col: '#c9d1d9', len: 14, wid: 8, pel: 3, fan: 0.2 },
  knives:      { name: '투척 단검',    mag: 5,  rate: 0.35, rl: 1.8, dmg: 40, spd: 1300, spread: 0.01, life: 0.7,  col: '#adbac7', len: 16, wid: 5 },
  // --- 근접 (탄약 무한) ---
  knife:       { name: '단검',         mag: 1, rate: 0.3,  rl: 1, col: '#d0d7de', len: 24, wid: 5,  kind: 'melee', range: 56, arc: 0.9, mdmg: 30, kb: 120 },
  katana:      { name: '카타나',       mag: 1, rate: 0.65, rl: 1, col: '#e6edf3', len: 52, wid: 4,  kind: 'melee', range: 84, arc: 1.5, mdmg: 55, kb: 200 },
  pan:         { name: '프라이팬',     mag: 1, rate: 0.7,  rl: 1, col: '#8b949e', len: 32, wid: 6,  kind: 'melee', range: 64, arc: 1.3, mdmg: 26, kb: 720, stun: 0.6 },
  chainsaw:    { name: '전기톱',       mag: 1, rate: 0.09, rl: 1, col: '#e3b341', len: 36, wid: 10, kind: 'melee', range: 60, arc: 1.0, mdmg: 7,  kb: 60, fast: true },
  // --- 추가 무기 / 밈 무기 ---
  plasma: { name: '플라즈마 캐논', mag: 8, rate: 0.48, rl: 2.1, dmg: 36, spd: 780, spread: 0.02, life: 1.2, col: '#c084fc', len: 42, wid: 10, rr: 8, pierce: true, style: 'energy' },
  burstlaser: { name: '프리즘 레이저', mag: 12, rate: 0.38, rl: 2.0, dmg: 17, spd: 1900, spread: 0, life: 0.75, col: '#67e8f9', len: 38, wid: 8, pel: 3, fan: 0.12, style: 'energy' },
  frost: { name: '냉동 블래스터', mag: 10, rate: 0.5, rl: 2.2, dmg: 18, spd: 900, spread: 0.02, life: 0.85, col: '#93c5fd', len: 38, wid: 10, rr: 6, stun: 0.5, style: 'energy' },
  hammer: { name: '중력 해머', mag: 1, rate: 1.0, rl: 1, col: '#a78bfa', len: 48, wid: 18, kind: 'melee', range: 95, arc: 1.5, mdmg: 48, kb: 900, style: 'melee' },
  scythe: { name: '사신의 낫', mag: 1, rate: 0.82, rl: 1, col: '#e879f9', len: 52, wid: 12, kind: 'melee', range: 106, arc: 1.8, mdmg: 58, kb: 280, style: 'melee' },
  ricochet: { name: '리코셰 블래스터', mag: 10, rate: 0.35, rl: 1.8, dmg: 25, spd: 1050, spread: 0.03, life: 2.0, col: '#34d399', len: 36, wid: 8, kind: 'ball', rr: 5, bounceLimit: 4, style: 'energy' },
  bonk: { name: 'BONK 망치', mag: 1, rate: 0.85, rl: 1, col: '#fbbf24', len: 42, wid: 16, kind: 'melee', range: 84, arc: 1.4, mdmg: 35, kb: 1100, stun: 0.45, style: 'meme' },
  slipper: { name: '엄마의 슬리퍼', mag: 6, rate: 0.55, rl: 1.6, dmg: 35, spd: 1050, spread: 0.02, life: 1, col: '#f472b6', len: 28, wid: 12, rr: 6, stun: 0.35, kb: 220, style: 'meme' },
  chicken: { name: '고무 닭', mag: 1, rate: 0.42, rl: 1, col: '#fde047', len: 36, wid: 12, kind: 'melee', range: 75, arc: 1.2, mdmg: 20, kb: 320, style: 'meme' },
  banana: { name: '바나나 캐논', mag: 8, rate: 0.36, rl: 1.6, dmg: 19, spd: 850, spread: 0.04, life: 1.7, col: '#facc15', len: 34, wid: 10, kind: 'ball', rr: 6, bounceLimit: 3, kb: 170, style: 'meme' },
  amongus: { name: 'SUS 발사기', mag: 2, rate: 1.1, rl: 2.5, dmg: 68, spd: 490, spread: 0, life: 1.6, col: '#f43f5e', len: 38, wid: 12, kind: 'rocket', radius: 110, style: 'meme' },
  ohio: { name: 'OHIO 블래스터', mag: 9, rate: 0.5, rl: 2.0, dmg: 15, spd: 750, spread: 0, life: 0.85, col: '#a3e635', len: 36, wid: 10, pel: 5, fan: 0.18, style: 'meme' },
  rock: { name: '돌멩이', mag: 4, rate: 0.75, rl: 1.9, dmg: 46, spd: 680, spread: 0.02, life: 1.2, col: '#a8a29e', len: 26, wid: 14, rr: 9, kb: 480, style: 'meme' },
  cola: { name: '콜라 분사기', mag: 80, rate: 0.07, rl: 2.4, dmg: 5, spd: 560, spread: 0.15, life: 0.45, col: '#fb7185', len: 34, wid: 12, rr: 6, quiet: true, style: 'meme' },
  keyboard: { name: '분노의 키보드', mag: 1, rate: 0.55, rl: 1, col: '#60a5fa', len: 38, wid: 16, kind: 'melee', range: 78, arc: 1.3, mdmg: 32, kb: 540, style: 'meme' },
  fish: { name: '생선 싸대기', mag: 1, rate: 0.48, rl: 1, col: '#38bdf8', len: 38, wid: 13, kind: 'melee', range: 80, arc: 1.4, mdmg: 27, kb: 600, style: 'meme' },
  chair: {"name": "접이식 의자","mag": 1,"rate": 0.75,"rl": 1,"col": "#b6bdc7","len": 44,"wid": 18,"kind": "melee","range": 88,"arc": 1.4,"mdmg": 42,"kb": 580,"shape": "chair","style": "meme"},
  stop_sign: {"name": "정지 표지판","mag": 1,"rate": 0.85,"rl": 1,"col": "#ef4444","len": 52,"wid": 20,"kind": "melee","range": 92,"arc": 1.4,"mdmg": 46,"kb": 650,"shape": "sign","style": "meme","stun": 0.3},
  spoon: {"name": "거대 숟가락","mag": 1,"rate": 0.42,"rl": 1,"col": "#dbeafe","len": 42,"wid": 12,"kind": "melee","range": 75,"arc": 1.2,"mdmg": 22,"kb": 220,"shape": "spoon","style": "meme"},
  broom: {"name": "빗자루","mag": 1,"rate": 0.58,"rl": 1,"col": "#d6a45d","len": 54,"wid": 15,"kind": "melee","range": 97,"arc": 1.15,"mdmg": 29,"kb": 420,"shape": "broom","style": "meme"},
  toiletbrush: {"name": "변기 솔","mag": 1,"rate": 0.35,"rl": 1,"col": "#e2e8f0","len": 42,"wid": 12,"kind": "melee","range": 72,"arc": 1.2,"mdmg": 18,"kb": 180,"shape": "brush","style": "meme"},
  poolnoodle: {"name": "수영장 막대","mag": 1,"rate": 0.55,"rl": 1,"col": "#ff80b5","len": 56,"wid": 12,"kind": "melee","range": 101,"arc": 1.55,"mdmg": 17,"kb": 950,"shape": "noodle","style": "meme"},
  guitar: {"name": "일렉 기타","mag": 1,"rate": 0.72,"rl": 1,"col": "#e879f9","len": 49,"wid": 20,"kind": "melee","range": 88,"arc": 1.5,"mdmg": 38,"kb": 510,"shape": "guitar","style": "meme"},
  brick: {"name": "벽돌","mag": 1,"rate": 0.56,"rl": 1,"col": "#b65d4a","len": 27,"wid": 16,"kind": "melee","range": 61,"arc": 1.05,"mdmg": 35,"kb": 260,"shape": "brick","style": "meme"},
  trafficcone: {"name": "라바콘","mag": 1,"rate": 0.62,"rl": 1,"col": "#fb923c","len": 39,"wid": 19,"kind": "melee","range": 76,"arc": 1.4,"mdmg": 33,"kb": 560,"shape": "cone","style": "meme"},
  spear: {"name": "전기 창","mag": 1,"rate": 0.7,"rl": 1,"col": "#67e8f9","len": 67,"wid": 9,"kind": "melee","range": 125,"arc": 0.7,"mdmg": 46,"kb": 220,"shape": "spear","style": "melee","stun": 0.25},
  axe: {"name": "전투 도끼","mag": 1,"rate": 0.82,"rl": 1,"col": "#b8c5d5","len": 46,"wid": 17,"kind": "melee","range": 92,"arc": 1.25,"mdmg": 61,"kb": 420,"shape": "axe","style": "melee"},
  toaster: {"name": "토스터 발사기","mag": 6,"rate": 0.48,"rl": 1.7,"dmg": 28,"spd": 790,"spread": 0.04,"life": 1.1,"col": "#cbd5e1","len": 36,"wid": 16,"shape": "toaster","style": "meme","kind": "ball","bounceLimit": 2,"rr": 6},
  watergun: {"name": "물총","mag": 50,"rate": 0.085,"rl": 1.7,"dmg": 6,"spd": 680,"spread": 0.13,"life": 0.6,"col": "#38bdf8","len": 32,"wid": 12,"shape": "watergun","style": "meme","quiet": true,"rr": 5,"kb": 50},
  pizza: {"name": "피자 투척기","mag": 8,"rate": 0.48,"rl": 1.7,"dmg": 32,"spd": 870,"spread": 0.025,"life": 1.2,"col": "#fbbf24","len": 30,"wid": 17,"shape": "pizza","style": "meme","rr": 7,"pierce": true},
  rubberduck: {"name": "고무 오리","mag": 6,"rate": 0.56,"rl": 1.8,"dmg": 29,"spd": 690,"spread": 0.04,"life": 1.8,"col": "#fde047","len": 29,"wid": 17,"shape": "duck","style": "meme","kind": "ball","bounceLimit": 4,"rr": 7,"kb": 210},
  soap: {"name": "비누 발사기","mag": 10,"rate": 0.35,"rl": 1.5,"dmg": 16,"spd": 810,"spread": 0.025,"life": 1.8,"col": "#a7f3d0","len": 28,"wid": 13,"shape": "soap","style": "meme","kind": "ball","bounceLimit": 5,"rr": 5,"kb": 250},
  remote: {"name": "리모컨 블래스터","mag": 6,"rate": 0.7,"rl": 1.8,"dmg": 14,"spd": 1200,"spread": 0,"life": 0.8,"col": "#b4b4d9","len": 25,"wid": 10,"shape": "remote","style": "meme","stun": 0.75},
  pulse: {"name": "펄스 라이플","mag": 24,"rate": 0.14,"rl": 2.0,"dmg": 16,"spd": 1350,"spread": 0.025,"life": 0.9,"col": "#22d3ee","len": 45,"wid": 9,"shape": "pulse","style": "energy"},
  nova: {"name": "노바 캐논","mag": 3,"rate": 1.2,"rl": 2.8,"dmg": 82,"spd": 600,"spread": 0,"life": 1.6,"col": "#f0abfc","len": 49,"wid": 15,"shape": "nova","style": "energy","kind": "rocket","radius": 140},
  needle: {"name": "니들 블래스터","mag": 18,"rate": 0.24,"rl": 1.7,"dmg": 12,"spd": 1600,"spread": 0,"life": 0.75,"col": "#a3e635","len": 38,"wid": 8,"shape": "needle","style": "energy","pel": 3,"fan": 0.09,"pierce": true},
};
// Game-only weapon upgrades, stored per inventory entry, never trusted from clients.
const ATTACHMENTS = {
  dot: {name:'레드 도트',slot:'optic',zoom:1.4,mode:'dot',weight:5},
  holo: {name:'홀로그램 조준기',slot:'optic',zoom:1.75,mode:'dot',weight:5},
  scope2: {name:'2배 조준경',slot:'optic',zoom:2,mode:'scope',weight:4},
  scope4: {name:'4배 조준경',slot:'optic',zoom:4,mode:'scope',weight:4},
  scope6: {name:'6배 조준경',slot:'optic',zoom:6,mode:'scope',weight:3},
  scope8: {name:'8배 조준경',slot:'optic',zoom:8,mode:'scope',weight:2},
  vertical: {name:'수직 그립',slot:'grip',spread:.78,recoil:.68,weight:5},
  angled: {name:'앵글 그립',slot:'grip',spread:.84,recoil:.82,adsSpeed:1.4,weight:5},
  comp: {name:'보정기',slot:'muzzle',spread:.82,recoil:.78,weight:4},
  suppressor: {name:'소음기',slot:'muzzle',quiet:true,weight:4},
};
const RAIL_GUNS = new Set(['pistol','revolver','deagle','smg','uzi','rifle','ak47','shotgun','sawedoff','autoshotgun','dmr','sniper','antimat','lmg','railgun','pulse','plasma','burstlaser','frost','ricochet','needle','crossbow']);
const SHORT_GUNS = new Set(['pistol','revolver','deagle','crossbow']);
function compatible(k,a){const d=ATTACHMENTS[a];return !!d&&RAIL_GUNS.has(k)&&(d.slot==='optic'||(!SHORT_GUNS.has(k)&&(!WEAPONS[k].style||WEAPONS[k].style==='energy'||WEAPONS[k].style==='gun')));}
function cleanAttachments(k,at){const out={};for(const slot of ['optic','grip','muzzle']){const a=at?.[slot];if(compatible(k,a)&&ATTACHMENTS[a].slot===slot)out[slot]=a;}return out;}
function attachmentStats(e){const at=cleanAttachments(e?.[0],e?.[2]);let spread=1,recoil=1,quiet=false;for(const a of Object.values(at)){const d=ATTACHMENTS[a];spread*=d.spread||1;recoil*=d.recoil||1;quiet ||= !!d.quiet;}return {spread,recoil,quiet};}
const TACTICAL = {
 bandage:{name:'붕대',hint:'HP 25 회복',time:1.1,shape:'roll',color:'#ddd6c7',weight:8},
 trauma:{name:'응급 치료팩',hint:'HP 40 회복 및 상태이상 해제',time:2,shape:'case',color:'#c55757',weight:4},
 armorplate:{name:'방탄판',hint:'방어력 25 충전',time:1.3,shape:'plate',color:'#727e8b',weight:6},
 heavyarmor:{name:'방탄 조끼',hint:'방어력 45까지 충전',time:2.4,shape:'vest',color:'#6b7762',weight:3},
 sprintstim:{name:'가속 주사기',hint:'8초 동안 이동속도 25% 증가',time:.7,shape:'injector',color:'#49a8a2',weight:5},
 focus:{name:'집중 주사기',hint:'12초 동안 탄퍼짐 20% 감소',time:1,shape:'injector',color:'#74a6d7',weight:5},
 blastvest:{name:'폭발 방호복',hint:'18초 동안 폭발 피해 30% 감소',time:1.8,shape:'vest',color:'#b68b55',weight:4},
 painkiller:{name:'진통제',hint:'12초 동안 기절 및 섬광 시간 절반',time:.8,shape:'bottle',color:'#b58bbf',weight:5},
 jumpstim:{name:'도약 주사기',hint:'12초 동안 점프력 25% 증가',time:.8,shape:'injector',color:'#a5bf6e',weight:4},
 quickloader:{name:'장전 보조팩',hint:'15초 동안 재장전 시간 35% 감소',time:1,shape:'case',color:'#698c9c',weight:5},
 repairkit:{name:'수리 공구',hint:'정면의 가까운 엄폐물 내구도 120 회복',time:1.2,shape:'tool',color:'#c28e54',weight:4},
 scanner:{name:'휴대용 탐지기',hint:'8초 동안 주변 260 범위 적 탐지',time:.9,shape:'sensor',color:'#568eab',weight:3},
 regen:{name:'재생 팩',hint:'10초 동안 초당 HP 3 회복',time:1.1,shape:'bottle',color:'#6ba77f',weight:5},
 medstation:{name:'치료 장치',hint:'설치 후 25초 동안 주변 플레이어 치료',shape:'station',color:'#68a982',weight:4},
 supplystation:{name:'보급 장치',hint:'설치 후 25초 동안 주변 총기 탄창 보충',shape:'station',color:'#77899c',weight:3},
 jumppad:{name:'도약 발판',hint:'설치 후 35초 동안 밟으면 높이 점프',shape:'pad',color:'#5c9cb6',weight:4},
 slowtrap:{name:'감속 매트',hint:'밟은 적을 4초간 감속',shape:'pad',color:'#9b79b2',weight:4},
 shocktrap:{name:'충격 트랩',hint:'밟은 적에게 12 피해 및 짧은 기절',shape:'trap',color:'#c0a05b',weight:3},
 smokeemitter:{name:'연막 발생기',hint:'설치 후 14초간 연막 생성',shape:'sensor',color:'#86959b',weight:4},
 beacon:{name:'감지 비콘',hint:'20초 동안 주변 적 위치를 설치자에게 표시',shape:'sensor',color:'#72b7c0',weight:3},
 steelwall:{name:'철제 방벽',hint:'내구도 290의 높은 방벽 설치',shape:'plate',color:'#80919e',weight:5},
 roadblock:{name:'콘크리트 방호벽',hint:'내구도 340의 낮은 방벽 설치',shape:'block',color:'#9a9a8c',weight:5},
};
Object.assign(TACTICAL,{"dashpack":{"name":"대시 팩","hint":"정면 최대 100 거리 돌진 및 1.5초 가속, 벽에서 정지","shape":"thruster","color":"#639fbd","time":0.35,"weight":3},"blink":{"name":"위상 이동기","hint":"정면 최대 200 거리 이동, 벽 통과 불가","shape":"sensor","color":"#aa86c7","time":0.8,"weight":2},"emergency":{"name":"응급 주사기","hint":"HP 18 즉시 회복 (0.4초 사용)","shape":"injector","color":"#e19383","time":0.4,"weight":4},"armorcell":{"name":"방어막 배터리","hint":"방어력 15 충전","shape":"battery","color":"#62b9d0","time":0.65,"weight":4},"cleanser":{"name":"정화 캡슐","hint":"기절, 섬광, 감속, 방해 효과 해제","shape":"bottle","color":"#d0e6e2","time":0.45,"weight":4},"fireproof":{"name":"내열 코팅","hint":"15초간 화염 피해 65% 감소","shape":"case","color":"#bb7654","time":0.9,"weight":3},"insulator":{"name":"절연 장갑","hint":"15초간 기절 시간 65% 감소","shape":"glove","color":"#c6a35a","time":0.8,"weight":3},"goggles":{"name":"차광 고글","hint":"15초간 섬광 지속시간 70% 감소","shape":"goggles","color":"#789da9","time":0.8,"weight":3},"stabilizer":{"name":"안정화 팩","hint":"10초간 공중 탄퍼짐 감소","shape":"case","color":"#8c9cbf","time":0.8,"weight":3},"adrenaline":{"name":"아드레날린","hint":"6초간 이동속도 18% 증가, 감속 완화","shape":"injector","color":"#dc8d4c","time":0.6,"weight":3},"powerglove":{"name":"강화 장갑","hint":"10초간 근접 피해 20% 증가","shape":"glove","color":"#a98064","time":0.8,"weight":3},"guardcell":{"name":"충격 흡수기","hint":"8초 내 다음 공격 1회 피해 35% 감소 (최대 20)","shape":"battery","color":"#6d9bd1","time":0.8,"weight":2},"magbox":{"name":"탄창 상자","hint":"소지한 모든 총기의 탄창 보충","shape":"case","color":"#878e65","time":1.4,"weight":4},"lootcrate":{"name":"보급 상자","hint":"주변에 무기 1개와 아이템 2개 생성","shape":"crate","color":"#ba9a68","time":1.5,"weight":2},"minesweeper":{"name":"지뢰 제거기","hint":"시야 내 150 거리의 지뢰 제거","shape":"tool","color":"#8dba8b","time":0.9,"weight":3},"extinguisher":{"name":"소화기","hint":"시야 내 160 거리의 화염과 연막 제거","shape":"extinguisher","color":"#bf5954","time":0.8,"weight":3},"armorstation":{"name":"방어력 충전기","hint":"20초간 근처 플레이어 방어력 5씩 충전","shape":"station","color":"#689abc","weight":3},"cleanstation":{"name":"정화 장치","hint":"22초간 근처 플레이어 상태이상 해제","shape":"station","color":"#b1c4bb","weight":3},"focusstation":{"name":"정밀 사격 장치","hint":"20초간 근처 플레이어 집중 효과 부여","shape":"sensor","color":"#789fc5","weight":3},"speedpad":{"name":"가속 발판","hint":"밟으면 전방으로 밀어내고 2초간 가속","shape":"pad","color":"#8bbd6c","weight":4},"repulsor":{"name":"반발 장치","hint":"근처 적을 밀어냄 (대상별 3초 간격)","shape":"coil","color":"#88a6cf","weight":3},"gravitywell":{"name":"중력 장치","hint":"근처 적을 끌어당김 (대상별 2초 간격)","shape":"coil","color":"#a48ac9","weight":2},"snare":{"name":"접착 트랩","hint":"밟은 적을 1.2초간 크게 감속","shape":"trap","color":"#a1a76d","weight":4},"alarm":{"name":"경보 센서","hint":"적 접근 시 설치자의 레이더에 4초간 표시","shape":"sensor","color":"#ce9160","weight":4},"jammer":{"name":"전파 방해기","hint":"근처 적의 탐지 효과를 일시 차단","shape":"antenna","color":"#8e87b1","weight":3},"firestation":{"name":"소화 장치","hint":"20초간 주변 화염 제거","shape":"extinguisher","color":"#d18169","weight":3},"mineclear":{"name":"지뢰 차단기","hint":"20초간 주변 적 지뢰 제거","shape":"antenna","color":"#98b597","weight":3},"repairdrone":{"name":"자동 수리 장치","hint":"20초간 주변 자기 엄폐물 수리","shape":"robot","color":"#a1a4a0","weight":3},"decoy":{"name":"가짜 병사","hint":"25초간 가짜 병사 설치, 적의 사격 유도","shape":"dummy","color":"#788673","weight":4},"portal":{"name":"쌍방향 이동기","hint":"두 개 설치 시 밟아서 이동 (4초 간격)","shape":"portal","color":"#67a9bb","weight":2},"interceptor":{"name":"투사체 차단기","hint":"근처 적 폭발탄 2회 차단 후 소멸","shape":"antenna","color":"#a6b3cc","weight":2},"turret":{"name":"경량 자동 포탑","hint":"근처 시야 내 적을 1초마다 6 피해 공격","shape":"turret","color":"#8c9c84","weight":2},"cratewall":{"name":"보급 상자 방벽","hint":"낮은 상자 엄폐물 (내구도 180)","shape":"crate","color":"#9f885d","weight":4},"riotwall":{"name":"이동식 방패벽","hint":"좁은 금속 엄폐물 (내구도 160)","shape":"plate","color":"#758c99","weight":4},"hesco":{"name":"토사 방벽","hint":"두꺼운 낮은 엄폐물 (내구도 260)","shape":"block","color":"#b09c75","weight":3},"tallbarrier":{"name":"강화 패널","hint":"높은 엄폐물 (내구도 220)","shape":"plate","color":"#929da0","weight":3}});
Object.assign(COVER,{"cratewall":{"name":"보급 상자 방벽","length":66,"depth":34,"height":32,"hp":180},"riotwall":{"name":"이동식 방패벽","length":48,"depth":14,"height":65,"hp":160},"hesco":{"name":"토사 방벽","length":74,"depth":38,"height":30,"hp":260},"tallbarrier":{"name":"강화 패널","length":72,"depth":16,"height":92,"hp":220}});
Object.assign(TACTICAL,SURVIVAL);
const DEVICES={medstation:{life:25,r:75},supplystation:{life:25,r:65},jumppad:{life:35,r:23},slowtrap:{life:40,r:23},shocktrap:{life:40,r:23},smokeemitter:{life:14,r:90},beacon:{life:20,r:240}};
Object.assign(DEVICES,{"armorstation":{"life":20,"r":65},"cleanstation":{"life":22,"r":60},"focusstation":{"life":20,"r":70},"speedpad":{"life":30,"r":25},"repulsor":{"life":20,"r":95},"gravitywell":{"life":18,"r":110},"snare":{"life":35,"r":23},"alarm":{"life":35,"r":150},"jammer":{"life":22,"r":115},"firestation":{"life":20,"r":105},"mineclear":{"life":20,"r":95},"repairdrone":{"life":20,"r":120},"decoy":{"life":25,"r":0},"portal":{"life":40,"r":23},"interceptor":{"life":25,"r":85},"turret":{"life":18,"r":145}});
const ITEM_KINDS = ['medkit', 'drink', 'mine', 'grenade', 'smoke', 'molotov', 'flash', 'dynamite', 'sandbag', 'woodwall', ...Object.keys(TACTICAL)];
const FUSE = { smoke: 1.0, grenade: 2.2, dynamite: 3.0, flash: 1.2, molotov: 1.3 };
const WNAME = { grenade: '수류탄', mine: '지뢰', ball: '야구공', molotov: '화염병', dynamite: '다이너마이트' };
for (const k in WEAPONS) WNAME[k] = WEAPONS[k].name;

const LOOT = [
  ['pistol', 9], ['revolver', 6], ['smg', 8], ['rifle', 8], ['shotgun', 7], ['dmr', 4], ['sniper', 3], ['lmg', 3],
  ['rocket', 4], ['bat', 6], ['crossbow', 5], ['boomerang', 4],
  ['uzi', 6], ['ak47', 6], ['deagle', 4], ['sawedoff', 5], ['autoshotgun', 3], ['minigun', 3], ['antimat', 4], ['railgun', 3],
  ['glauncher', 4], ['flame', 4], ['taser', 4], ['shuriken', 5], ['knives', 5],
  ['knife', 6], ['katana', 3], ['pan', 5], ['chainsaw', 4],
  ['plasma', 4], ['burstlaser', 4], ['frost', 5], ['hammer', 4], ['scythe', 4], ['ricochet', 5],
  ['bonk', 5], ['slipper', 6], ['chicken', 6], ['banana', 6], ['amongus', 4], ['ohio', 5], ['rock', 5], ['cola', 6], ['keyboard', 5], ['fish', 5],
  ['chair', 5], ['stop_sign', 5], ['spoon', 5], ['broom', 5], ['toiletbrush', 5], ['poolnoodle', 5], ['guitar', 5], ['brick', 5], ['trafficcone', 5], ['spear', 3], ['axe', 3], ['toaster', 5], ['watergun', 5], ['pizza', 5], ['rubberduck', 5], ['soap', 5], ['remote', 5], ['pulse', 5], ['nova', 3], ['needle', 5],
  ['medkit', 9], ['drink', 7], ['mine', 6], ['grenade', 8], ['smoke', 4], ['molotov', 6], ['flash', 5], ['dynamite', 3], ['sandbag', 13], ['woodwall', 11],
];
for(const [k,a] of Object.entries(ATTACHMENTS))LOOT.push([k,a.weight]);
for(const [k,a] of Object.entries(TACTICAL)){LOOT.push([k,a.weight]);WNAME[k]=a.name;}
const LOOT_POOLS=[LOOT.filter(([k])=>WEAPONS[k]),LOOT.filter(([k])=>ATTACHMENTS[k]),LOOT.filter(([k])=>!WEAPONS[k]&&!ATTACHMENTS[k])];
const LOOT_TOTAL = LOOT.reduce((s, e) => s + e[1], 0);
const USE_TIME = { medkit: 2.5, drink: 1.5, ...Object.fromEntries(Object.entries(TACTICAL).filter(([,d])=>d.time).map(([k,d])=>[k,d.time])) };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const wrapAng = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

/* 선분(x0,y0→x1,y1) 과 사각형(pad 만큼 확장) 의 충돌. {t, nx, ny} 또는 null */
function segRect(x0, y0, x1, y1, r, pad = 0) {
  const rx = r.x - pad, ry = r.y - pad, rw = r.w + pad * 2, rh = r.h + pad * 2;
  const dx = x1 - x0, dy = y1 - y0;
  let tmin = 0, tmax = 1, nx = 0, ny = 0;
  if (Math.abs(dx) < 1e-9) { if (x0 < rx || x0 > rx + rw) return null; }
  else {
    let t1 = (rx - x0) / dx, t2 = (rx + rw - x0) / dx, n = -1;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; n = 1; }
    if (t1 > tmin) { tmin = t1; nx = n; ny = 0; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (Math.abs(dy) < 1e-9) { if (y0 < ry || y0 > ry + rh) return null; }
  else {
    let t1 = (ry - y0) / dy, t2 = (ry + rh - y0) / dy, n = -1;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; n = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = n; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { t: tmin, end: tmax, nx, ny };
}

function heightInterval(z0,dz,lo,hi) {
  if(Math.abs(dz)<1e-9) return z0>=lo && z0<=hi ? [0,1] : null;
  const a=(lo-z0)/dz,b=(hi-z0)/dz,enter=Math.max(0,Math.min(a,b)),exit=Math.min(1,Math.max(a,b));
  return enter<=exit ? [enter,exit] : null;
}
function pushOut(p, walls = WALLS) {
  p.x = clamp(p.x, BORDER + PR, W - BORDER - PR);
  p.y = clamp(p.y, BORDER + PR, H - BORDER - PR);
  for (let it = 0; it < 3; it++) {
    for (const w of walls) {
      if (!w.outer && feet(p) >= wallHeight(w)-.01) continue;
      const cx = clamp(p.x, w.x, w.x + w.w), cy = clamp(p.y, w.y, w.y + w.h);
      const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= PR * PR) continue;
      if (d2 > 1e-6) { const d = Math.sqrt(d2), push = PR - d; p.x += dx / d * push; p.y += dy / d * push; }
      else {
        const l = p.x - w.x, r = w.x + w.w - p.x, t = p.y - w.y, b = w.y + w.h - p.y, m = Math.min(l, r, t, b);
        if (m === l) p.x = w.x - PR; else if (m === r) p.x = w.x + w.w + PR; else if (m === t) p.y = w.y - PR; else p.y = w.y + PR;
      }
    }
  }
  p.x = clamp(p.x, BORDER + PR, W - BORDER - PR); p.y = clamp(p.y, BORDER + PR, H - BORDER - PR);
}

function publicWeapons() {
  const o = {};
  for (const k in WEAPONS) { const w = WEAPONS[k]; o[k] = { name: w.name, mag: w.mag, col: w.col, len: w.len, wid: w.wid, spread: w.spread || 0, melee: w.kind === 'melee', rate:w.rate, shape: w.shape, style: w.style }; }
  o.ball = { name: '야구공', mag: 0, col: '#f0f6fc', len: 0, wid: 0 };
  return o;
}

class Game {
  constructor() {
    this.t = 0; this.tickN = 0; this.nextId = 1; this.nextItemId = 1; this.itemsVer = 1;
    this.players = new Map();
    this.bullets = []; this.items = []; this.mines = []; this.gren = []; this.smokes = []; this.fires = [];
    this.ev = []; this.feedQ = []; this.covers=[]; this.nextCoverId=1; this.devices=[];this.nextDeviceId=1;
    for (let i = 0; i < INITIAL_LOOT; i++) this.spawnLoot();
    // 최초 아이템 만료 시점을 분산해 맵이 동시에 비지 않게 한다.
    for (const it of this.items) it.expiresAt = rnd(300, LOOT_LIFETIME);
    this.noises=[];
  }

  get walls(){return [...WALLS,...this.covers];}
  worldInfo() {
    return { W, H, zones:ZONES, buildings:BUILDINGS, trees:TREES, walls: WALLS.map(w=>({...w,height:wallHeight(w)})), playerR: PR, eye: EYE, playerHeight: PLAYER_HEIGHT, coverTypes:COVER, tactical:TACTICAL, weapons: publicWeapons(), order: Object.keys(WEAPONS), slots: SLOTS, attachments: ATTACHMENTS, compatible: Object.fromEntries(Object.keys(WEAPONS).map(k=>[k,Object.keys(ATTACHMENTS).filter(a=>compatible(k,a))])) };
  }
  feed(msg) { this.feedQ.push(msg); }
  takeFeed() { const f = this.feedQ; this.feedQ = []; return f; }

  /* ---------- 플레이어 ---------- */
  addPlayer(name) {
    const p = {
      id: this.nextId++, name, x: 0, y: 0, a: 0, hp: 100, alive: true, score: 0, deaths: 0,
      inv: Array(SLOTS).fill(0), capacity:4, ammo:{light:0,rifle:0,shell:0,heavy:0}, hunger:100, thirst:100, bleed:0, infection:0, sel: 0, rl: 0, rd: 0, use: null, bst: 0, cd: 0, kvx: 0, kvy: 0,
      respawnAt: 0, prot: 2, dirty: true, stun: 0, blind: 0, z:0, vz:0, stance:"stand", grounded:true, armor:0, fx:{}, stanceLock:0,
      in: { mx: 0, my: 0, shoot: false, angle: 0, slot: 0, reload: false, use: false, pick: false, drop: false },
    };
    this.place(p);
    this.players.set(p.id, p);
    this.feed(`${name} 입장`);
    return p;
  }
  removePlayer(p) {
    if (!this.players.has(p.id)) return;
    // Disconnect retains inventory; the server saves it before removal.
    this.players.delete(p.id);this.devices=this.devices.filter(d=>d.owner!==p.id);
    this.mines = this.mines.filter((m) => m.owner !== p.id);
    this.feed(`${p.name} 퇴장`);
  }
  place(p) {
    let best=null;for(let n=0;n<100;n++){const x=rnd(100, W-100),y=rnd(H-420,H-100);if(this.isFree(x,y,30)&&![...this.players.values()].some(q=>q.alive&&Math.hypot(q.x-x,q.y-y)<180)){best=[x,y];break;}}
    if(!best)best=[W/2,H-150];p.x=best[0];p.y=best[1];p.z=0;p.vz=0;p.stance='stand';p.grounded=true;
    p.inv[0]=['knife',1,{}];p.inv[1]='water';p.inv[2]='bandage';
  }
  isFree(x, y, m) {
    if (x < BORDER + m || x > W - BORDER - m || y < BORDER + m || y > H - BORDER - m) return false;
    for (const w of this.walls) {
      const cx = clamp(x, w.x, w.x + w.w), cy = clamp(y, w.y, w.y + w.h);
      if (Math.hypot(x - cx, y - cy) < m) return false;
    }
    return true;
  }
  respawn(p) {
    p.hp = 100; p.alive = true; p.inv = Array(SLOTS).fill(0); p.capacity=4;p.ammo={light:0,rifle:0,shell:0,heavy:0};p.hunger=100;p.thirst=100;p.bleed=0;p.infection=0; p.rl = 0; p.use = null; p.bst = 0;
    p.kvx = p.kvy = 0; p.prot = 2; p.cd = 0.3; p.dirty = true; p.stun = 0; p.blind = 0; p.swing=null;p.armor=0;p.fx={};p.stanceLock=0;p.in.stance="stand";p.sel=0;p.in.slot=0;
    this.place(p);
  }
  setInput(p, m) {
    const i = p.in;
    let mx = num(m.mx), my = num(m.my); const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    i.mx = mx; i.my = my; i.shoot = !!m.shoot; i.angle = Math.atan2(Math.sin(num(m.angle, i.angle)), Math.cos(num(m.angle, i.angle)));
    i.pitch = clamp(num(m.pitch), -1.48, 1.48); i.ads = !!m.ads;
    if(Object.hasOwn(STANCES,m.stance))i.stance=m.stance; if(m.jump)i.jump=true;
    i.slot = clamp(num(m.slot) | 0, 0, (p.capacity||4) - 1);
    if (m.reload) i.reload = true;
    if (m.use) i.use = true;
    if (m.pick) i.pick = true;
    if (m.drop) i.drop = true;
    if (['optic','grip','muzzle'].includes(m.detach)) i.detach=m.detach;
  }
  heldKey(p) {
    const e = p.inv[p.sel];
    return Array.isArray(e) ? e[0] : (typeof e === 'string' ? e : '');
  }
  meMsg(p) {
    p.dirty = false;
    return {
      t: 'me', capacity:p.capacity, ammo:p.ammo, ammoType:ammoType(this.heldKey(p)), hunger:r1(p.hunger), thirst:r1(p.thirst), bleed:r1(p.bleed), infection:r1(p.infection), zone:ZONES.reduce((b,z)=>Math.hypot(p.x-z.x,p.y-z.y)<Math.hypot(p.x-b.x,p.y-b.y)?z:b).name, inv: p.inv.map((e) => (Array.isArray(e) ? [e[0], e[1], cleanAttachments(e[0],e[2])] : e)),
      rl: r2(p.rl), rd: r2(p.rd), use: p.use ? { l: r2(p.use.l), d: p.use.d } : null, bst: r1(p.bst), bl: r1(Math.max(0, p.blind)), armor:Math.ceil(p.armor||0), fx:Object.fromEntries(Object.entries(p.fx||{}).filter(([,end])=>end>this.t).map(([k,end])=>[k,r1(end-this.t)])), scan:this.scanTargets(p),
    };
  }

  /* ---------- 아이템 ---------- */
  addItem(kind, x, y, w = '', ammo = 0, cd = 0, lifetime = LOOT_LIFETIME, attachments = {}) {
    this.items.push({ id: this.nextItemId++, kind, x, y, w, ammo, attachments: cleanAttachments(w,attachments), cd: this.t + cd, expiresAt: this.t + lifetime });
    this.itemsVer++;
  }
  dropEntry(e, x, y, cd = 1.2) {
    x = clamp(x, BORDER + 15, W - BORDER - 15); y = clamp(y, BORDER + 15, H - BORDER - 15);
    if (!this.isFree(x, y, 12)) {
      let found = false;
      for (let r = 16; r <= 120 && !found; r += 12) for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, xx = x + r * Math.cos(a), yy = y + r * Math.sin(a);
        if (this.isFree(xx, yy, 12)) { x = xx; y = yy; found = true; break; }
      }
      if (!found) return;
    }
    if (Array.isArray(e)) this.addItem('gun', x, y, e[0], e[1], cd, DROP_LIFETIME,e[2]); else this.addItem(e, x, y, '', 0, cd, DROP_LIFETIME);
  }
  spawnLoot() {
    for(let n=0;n<20;n++){const pt=choose(LOOT_POINTS),x=pt.x+rnd(-22,22),y=pt.y+rnd(-22,22);if(!this.isFree(x,y,12)||this.items.some(i=>Math.hypot(i.x-x,i.y-y)<15))continue;const roll=Math.random();
      if(roll<.29){const pool=pt.type==='military'?MILITARY_GUNS:COMMON_GUNS;const key=Math.random()<.045?choose(Object.keys(WEAPONS)):choose(pool);this.addItem('gun',x,y,key,WEAPONS[key].kind==='melee'?1:Math.ceil(WEAPONS[key].mag*rnd(.15,.65)));}
      else if(roll<.57){const k=choose(AMMO_KEYS);this.addItem('ammo_'+k,x,y,'',AMMO_PACK[k]);}
      else if(roll<.66)this.addItem('attachment',x,y,choose(Object.keys(ATTACHMENTS)));
      else this.addItem(choose(SUPPLIES),x,y);
      return;
    }
  }
  freeSlot(p) {if(!p.inv[p.sel]&&p.sel<p.capacity)return p.sel;return p.inv.slice(0,p.capacity).findIndex(e=>!e);}
  takeItem(p, idx, slot) {
    const it = this.items.splice(idx, 1)[0];
    this.itemsVer++;
    p.inv[slot] = it.kind === 'gun' ? [it.w, it.ammo, cleanAttachments(it.w,it.attachments)] : it.kind;
    p.dirty = true;
    if (slot === p.sel) { p.rl = 0; p.use = null; }
    this.ev.push({ k: 'pick', id: p.id, x: it.x, y: it.y, t: it.kind, w: it.w });
  }
  manualPick(p) {
    let bi = -1, bd = PICK_RANGE;
    this.items.forEach((it, k) => {
      if (this.t < it.cd || feet(p)>45) return;
      if((it.kind==='bag6'&&p.capacity>=6)||(it.kind==='bag8'&&p.capacity>=8)||(it.kind.startsWith('ammo_')&&p.ammo[it.kind.slice(5)]>=240))return; 
      if(it.kind==='attachment'){const e=p.inv[p.sel],a=ATTACHMENTS[it.w];if(!Array.isArray(e)||!compatible(e[0],it.w)||e[2]?.[a.slot]===it.w)return;}
      const d = Math.hypot(it.x - p.x, it.y - p.y);
      if (d < bd && !this.walls.some(w => segRect(p.x, p.y, it.x, it.y, w, 0))) { bd = d; bi = k; }
    });
    if (bi < 0) return;
    const it=this.items[bi];
    if(it.kind.startsWith('ammo_')){const k=it.kind.slice(5);if(!AMMO_KEYS.includes(k))return;const amt=it.ammo||AMMO_PACK[k],n=Math.min(240-p.ammo[k],amt);if(n<=0)return;p.ammo[k]+=n;if(n===amt)this.items.splice(bi,1);else it.ammo-=n;this.itemsVer++;p.dirty=true;return;}
    if(it.kind==='bag6'||it.kind==='bag8'){const cap=it.kind==='bag8'?8:6;if(cap<=p.capacity)return;p.capacity=cap;this.items.splice(bi,1);this.itemsVer++;p.dirty=true;return;}
    if(it.kind==='attachment'){
      const e=p.inv[p.sel],a=ATTACHMENTS[it.w];
      if(!Array.isArray(e)||!compatible(e[0],it.w))return;
      e[2]=cleanAttachments(e[0],e[2]);const old=e[2][a.slot];
      if(old===it.w)return;
      this.items.splice(bi,1);this.itemsVer++;
      e[2][a.slot]=it.w;p.dirty=true;
      if(old)this.addItem('attachment',p.x,p.y,old,0,1.5,DROP_LIFETIME);
      this.ev.push({k:'pick',id:p.id,x:it.x,y:it.y,t:it.kind,w:it.w});return;
    }
    const slot = this.freeSlot(p);
    if (slot >= 0) { this.takeItem(p, bi, slot); return; }
    return; // Full backpack: require manual Q drop.
  }
  detach(p,slot){const e=p.inv[p.sel];if(!Array.isArray(e))return;const at=cleanAttachments(e[0],e[2]),a=at[slot];if(!a)return;delete at[slot];e[2]=at;p.dirty=true;this.addItem('attachment',p.x,p.y,a,0,1.5,DROP_LIFETIME);}
  dropHeld(p) {
    const e = p.inv[p.sel];
    if (!e) return;
    p.inv[p.sel] = 0; p.rl = 0; p.use = null; p.dirty = true;
    this.dropEntry(e, p.x + Math.cos(p.a) * 24, p.y + Math.sin(p.a) * 24, 1.5);
  }

  /* ---------- 사용 / 장전 ---------- */
  startReload(p) {
    const e = p.inv[p.sel];
    if (!Array.isArray(e) || p.rl > 0 || p.use) return;
    const wi = WEAPONS[e[0]];
    if (wi.kind==='melee'||e[1] >= wi.mag || !p.ammo[ammoType(e[0])]) return;
    p.rl = p.rd = wi.rl * (this.active(p,"quickloader")?.65:1); p.dirty = true;
    this.ev.push({ k: 'reload', x: p.x, y: p.y });
  }
  startUse(p) {
    const e = p.inv[p.sel];
    if (typeof e !== 'string' || p.use || (p.stun>0&&e!=='cleanser')) return;
    if (USE_TIME[e]) {
      if (['medkit','bandage'].includes(e) && p.hp >= 100 && !p.bleed) return;
      if(['armorplate','heavyarmor'].includes(e)&&p.armor>=45)return;
      if(e==='repairkit'&&!this.repairTarget(p))return;
      p.use = { l: USE_TIME[e], d: USE_TIME[e], k: e, slot: p.sel }; p.dirty = true;
      return;
    }
    if(COVER[e]){if(this.placeCover(p,e)){p.inv[p.sel]=0;p.dirty=true;}return;}
    if(DEVICES[e]){if(this.placeDevice(p,e)){p.inv[p.sel]=0;p.dirty=true;}return;}
    if(e!=='mine'&&!Object.hasOwn(FUSE,e))return;
    p.inv[p.sel] = 0; p.dirty = true;
    if (e === 'mine') this.plantMine(p);
    else this.throwGren(p, e);
  }
  placeCover(p,kind){
    const d=COVER[kind]; if(!d||!p.grounded||p.stun>0||this.covers.length>=MAX_COVER||this.covers.filter(w=>w.owner===p.id).length>=8)return false;
    const a=p.a,x=p.x+Math.cos(a)*78,y=p.y+Math.sin(a)*78;
    const vertical=Math.abs(Math.cos(a))>=Math.abs(Math.sin(a));
    const w=vertical?d.depth:d.length,h=vertical?d.length:d.depth;
    const c={id:this.nextCoverId,kind,x:x-w/2,y:y-h/2,w,h,height:d.height,hp:d.hp,maxHp:d.hp,owner:p.id,expiresAt:this.t+COVER_LIFE};
    if(c.x<BORDER+5||c.y<BORDER+5||c.x+c.w>W-BORDER-5||c.y+c.h>H-BORDER-5||this.walls.some(b=>overlap(c,b,3))||[...this.players.values()].some(q=>q.alive&&circleRect(q.x,q.y,c,PR+3)))return false;
    if(this.blocked(p.x,p.y,x,y,eyeOf(p),d.height/2))return false;
    this.nextCoverId++;this.covers.push(c);this.ev.push({k:'build',x,y,kind,id:p.id});return true;
  }
  damageCover(c,amt){if(!c||!c.kind||!this.covers.includes(c))return;c.hp-=Math.max(0,amt);if(c.hp<=0){this.covers=this.covers.filter(w=>w!==c);this.ev.push({k:'breakcover',x:c.x+c.w/2,y:c.y+c.h/2,z:c.height/2,kind:c.kind});}}
  active(p,k){return (p.fx?.[k]||0)>this.t;}
  buff(p,k,d){p.fx[k]=Math.max(p.fx[k]||0,this.t+d);p.dirty=true;}
  repairTarget(p){let best=null,bd=115;for(const c of this.covers){const x=c.x+c.w/2,y=c.y+c.h/2,dist=Math.hypot(x-p.x,y-p.y);if(c.hp>=c.maxHp||dist>=bd||Math.abs(wrapAng(Math.atan2(y-p.y,x-p.x)-p.a))>1)continue;const target=segRect(p.x,p.y,x,y,c);if(!target||this.walls.some(w=>w!==c&&((segRect(p.x,p.y,x,y,w)?.t??Infinity)<target.t)))continue;best=c;bd=dist;}return best;}
  scanTargets(p){if(!p.alive||this.active(p,'jammed'))return [];const sources=[];if(this.active(p,'scanner'))sources.push([p.x,p.y,260]);for(const d of this.devices)if(d.owner===p.id&&(d.kind==='beacon'||(d.kind==='alarm'&&d.alert>this.t)))sources.push([d.x,d.y,d.r]);return [...this.players.values()].filter(q=>q.alive&&q!==p&&sources.some(([x,y,r])=>Math.hypot(q.x-x,q.y-y)<r)).map(q=>[r1(q.x),r1(q.y)]);}
  placeDevice(p,kind){const def=DEVICES[kind];if(!def||!p.grounded||feet(p)>1||(kind==='portal'&&this.devices.filter(d=>d.owner===p.id&&d.kind==='portal'&&d.expiresAt>this.t).length>=2)||this.devices.length>=60||this.devices.filter(d=>d.owner===p.id).length>=5)return false;const x=p.x+Math.cos(p.a)*48,y=p.y+Math.sin(p.a)*48;if(!this.isFree(x,y,15)||this.blocked(p.x,p.y,x,y,10,10)||this.devices.some(d=>Math.hypot(d.x-x,d.y-y)<35))return false;this.devices.push({id:this.nextDeviceId++,kind,x,y,owner:p.id,r:def.r,a:p.a,hp:kind==='turret'?55:35,charges:2,expiresAt:this.t+def.life,next:this.t+.8,used:new Map()});if(kind==='smokeemitter')this.smokes.push({x,y,t:0,life:def.life});this.ev.push({k:'build',kind,x,y,id:p.id});return true;}
  updateDevices(){for(const d of this.devices){if(d.expiresAt<=this.t||d.next>this.t)continue;d.next=this.t+.15;this.deviceWorld(d);if(d.expiresAt<=this.t)continue;for(const q of this.players.values()){if(!q.alive||(q.prot>0&&['slowtrap','shocktrap','snare','repulsor','gravitywell','jammer','turret'].includes(d.kind))||feet(q)>12||Math.hypot(q.x-d.x,q.y-d.y)>d.r||this.blocked(d.x,d.y,q.x,q.y,8,feet(q)+10))continue;if((d.used.get(q.id)||0)>this.t)continue;if(this.extraDevice(d,q)){if(d.expiresAt<=this.t)break;continue;}switch(d.kind){case 'medstation':if(q.hp<100){q.hp=Math.min(100,q.hp+5);d.used.set(q.id,this.t+1);q.dirty=true;}break;case 'supplystation':{const e=q.inv[q.sel];if(Array.isArray(e)&&!WEAPONS[e[0]].kind?.includes('melee')&&e[1]<WEAPONS[e[0]].mag){const k=ammoType(e[0]),n=Math.min(WEAPONS[e[0]].mag-e[1],q.ammo?.[k]||0);e[1]+=n;if(q.ammo)q.ammo[k]-=n;q.rl=0;q.dirty=true;d.used.set(q.id,this.t+5);}break;}case 'jumppad':if(q.grounded&&q.stance!=='prone'){q.vz=310;q.grounded=false;d.used.set(q.id,this.t+2);}break;case 'slowtrap':if(q.id!==d.owner){this.buff(q,'slowed',4);d.expiresAt=this.t;}break;case 'shocktrap':if(q.id!==d.owner){q.stun=Math.max(q.stun,this.active(q,'insulator')?.245:this.active(q,'painkiller')?.35:.7);this.damage(q,12,d.owner,d.kind,q.x,q.y);d.expiresAt=this.t;}break;}if(d.expiresAt<=this.t)break;}}this.devices=this.devices.filter(d=>d.expiresAt>this.t);}
  extraDevice(d,q){const enemy=q.id!==d.owner,mark=(sec)=>d.used.set(q.id,this.t+sec),dx=q.x-d.x,dy=q.y-d.y,l=Math.hypot(dx,dy)||1;
    switch(d.kind){
    case 'armorstation':if(q.armor<45){q.armor=Math.min(45,q.armor+5);q.dirty=true;mark(2);}break;
    case 'cleanstation':this.cleanse(q);mark(3);break;
    case 'focusstation':this.buff(q,'focus',3);mark(2);break;
    case 'speedpad':if(q.grounded&&q.stance!=='prone'){q.kvx+=Math.cos(d.a)*380;q.kvy+=Math.sin(d.a)*380;this.buff(q,'sprintstim',2);mark(3);}break;
    case 'repulsor':if(enemy){q.kvx+=dx/l*370;q.kvy+=dy/l*370;mark(3);}break;
    case 'gravitywell':if(enemy){q.kvx-=dx/l*220;q.kvy-=dy/l*220;mark(2);}break;
    case 'snare':if(enemy){this.buff(q,'rooted',1.2);d.expiresAt=this.t;}break;
    case 'alarm':if(enemy){d.alert=this.t+4;mark(1);}break;
    case 'jammer':if(enemy){this.buff(q,'jammed',2);mark(1);}break;
    case 'portal':{const other=this.devices.find(o=>o!==d&&o.kind==='portal'&&o.owner===d.owner&&o.expiresAt>this.t);if(other&&q.grounded){const x=other.x+Math.cos(other.a)*30,y=other.y+Math.sin(other.a)*30;if(this.isFree(x,y,PR+2)&&![...this.players.values()].some(p=>p!==q&&p.alive&&Math.hypot(p.x-x,p.y-y)<PR*2)){q.x=x;q.y=y;q.kvx=q.kvy=0;mark(4);other.used.set(q.id,this.t+4);}}break;}
    case 'turret':if(enemy&&d.fireAt<=this.t&&!this.blocked(d.x,d.y,q.x,q.y,18,feet(q)+stanceOf(q).height*.5)){d.a=Math.atan2(dy,dx);this.ev.push({k:'devicefire',x:d.x,y:d.y,tx:q.x,ty:q.y,z:18,tz:feet(q)+stanceOf(q).height*.5});this.damage(q,6,d.owner,d.kind,q.x,q.y);d.fireAt=this.t+1;mark(1);}break;
    default:return false;
    }return true;
  }
  deviceWorld(d){const near=o=>Math.hypot(o.x-d.x,o.y-d.y)<d.r&&!this.blocked(d.x,d.y,o.x,o.y,8,5);
    if(d.kind==='firestation')this.fires=this.fires.filter(f=>!near(f));
    if(d.kind==='mineclear')this.mines=this.mines.filter(m=>m.owner===d.owner||!near(m));
    if(d.kind==='repairdrone'&&(d.workAt||0)<=this.t){for(const c of this.covers)if(c.owner===d.owner&&Math.hypot(c.x+c.w/2-d.x,c.y+c.h/2-d.y)<d.r&&!this.walls.some(w=>w!==c&&segRect(d.x,d.y,c.x+c.w/2,c.y+c.h/2,w)))c.hp=Math.min(c.maxHp,c.hp+8);d.workAt=this.t+1;}
    
    if(d.kind==='turret'&&d.fireAt==null)d.fireAt=this.t;
  }
  finishUse(p) {
    const u = p.use; p.use = null;
    if (!u || p.inv[u.slot] !== u.k) return;
    if(u.k==='food')p.hunger=Math.min(100,p.hunger+35);
    else if(u.k==='water')p.thirst=Math.min(100,p.thirst+40);
    else if(u.k==='antibiotic')p.infection=Math.max(0,p.infection-65);
    else if (u.k === 'medkit') { p.hp = Math.min(100, p.hp + 60); this.ev.push({ k: 'heal', id: p.id, x: p.x, y: p.y }); }
    else if (u.k === 'drink') { p.bst = 15; this.ev.push({ k: 'boost', id: p.id, x: p.x, y: p.y }); }
    else if(u.k==='bandage')p.hp=Math.min(100,p.hp+25);
    else if(u.k==='trauma'){p.hp=Math.min(100,p.hp+40);p.stun=p.blind=0;delete p.fx.slowed;}
    else if(u.k==='armorplate')p.armor=Math.min(45,p.armor+25);
    else if(u.k==='heavyarmor')p.armor=45;
    else if(u.k==='repairkit'){const c=this.repairTarget(p);if(!c){p.dirty=true;return;}c.hp=Math.min(c.maxHp,c.hp+120);}
    else if(this.useExtra(p,u.k)===false){p.dirty=true;return;}
    else if(TACTICAL[u.k]){const duration={sprintstim:8,focus:12,blastvest:18,painkiller:12,jumpstim:12,quickloader:15,scanner:8,regen:10}[u.k];if(duration)this.buff(p,u.k,duration);}
    if(['medkit','bandage','trauma'].includes(u.k))p.bleed=0; p.inv[u.slot] = 0; p.dirty = true;
  }
  cleanse(p){p.stun=0;p.blind=0;for(const k of ['slowed','rooted','jammed'])delete p.fx[k];p.dirty=true;}
  moveForward(p,max){if(!p.grounded||p.z>1)return false;let dist=0;for(let d=5;d<=max;d+=5){const x=p.x+Math.cos(p.a)*d,y=p.y+Math.sin(p.a)*d;if(!this.isFree(x,y,PR+2)||[...this.players.values()].some(q=>q!==p&&q.alive&&Math.hypot(q.x-x,q.y-y)<PR*2))break;dist=d;}if(dist<15)return false;p.x+=Math.cos(p.a)*dist;p.y+=Math.sin(p.a)*dist;p.kvx=p.kvy=0;return true;}
  useExtra(p,k){const near=(o,r)=>Math.hypot(o.x-p.x,o.y-p.y)<r&&!this.blocked(p.x,p.y,o.x,o.y,eyeOf(p),5);
    switch(k){
    case 'dashpack':if(!this.moveForward(p,100))return false;this.buff(p,'sprintstim',1.5);break;
    case 'blink':return this.moveForward(p,200);
    case 'emergency':if(p.hp>=100)return false;p.hp=Math.min(100,p.hp+18);break;
    case 'armorcell':if(p.armor>=45)return false;p.armor=Math.min(45,p.armor+15);break;
    case 'cleanser':this.cleanse(p);break;
    case 'fireproof':case 'insulator':case 'goggles':this.buff(p,k,15);break;
    case 'stabilizer':case 'powerglove':this.buff(p,k,10);break;
    case 'adrenaline':this.buff(p,k,6);break;
    case 'guardcell':this.buff(p,k,8);break;
    case 'magbox':{let used=false;for(const e of p.inv)if(Array.isArray(e)&&e[1]<WEAPONS[e[0]].mag){const k=ammoType(e[0]),n=Math.min(WEAPONS[e[0]].mag-e[1],p.ammo[k]);e[1]+=n;p.ammo[k]-=n;used||=n>0;}if(!used)return false;p.rl=0;break;}
    case 'lootcrate':{if(this.items.length>MAX_LOOT-3)return false;let count=0;const keys=['rifle','smg','shotgun','dmr'];for(let n=0;n<3;n++){for(let j=0;j<20;j++){const a=rnd(0,Math.PI*2),r=rnd(25,65),x=p.x+Math.cos(a)*r,y=p.y+Math.sin(a)*r;if(!this.isFree(x,y,12)||this.blocked(p.x,p.y,x,y,8,8))continue;const w=keys[Math.floor(Math.random()*keys.length)];if(n===0)this.addItem('gun',x,y,w,WEAPONS[w].mag);else this.addItem(n===1?'bandage':'armorplate',x,y);count++;break;}if(n===0&&!count)return false;}if(!count)return false;break;}
    case 'minesweeper':{const before=this.mines.length;this.mines=this.mines.filter(m=>!near(m,150));if(before===this.mines.length)return false;break;}
    case 'extinguisher':{const before=this.fires.length+this.smokes.length;this.fires=this.fires.filter(f=>!near(f,160));this.smokes=this.smokes.filter(f=>!near(f,160));if(before===this.fires.length+this.smokes.length)return false;break;}
    default:return undefined;
    }return true;
  }
  plantMine(p) {
    const mine = this.mines.filter((m) => m.owner === p.id);
    if (mine.length >= 5) this.mines.splice(this.mines.indexOf(mine[0]), 1);
    this.mines.push({ x: p.x, y: p.y, owner: p.id, arm: 1.5, safe: 5 });
    this.ev.push({ k: 'plant', x: p.x, y: p.y });
  }
  throwGren(p, kind) {
    const sp = 520, c = Math.cos(p.a), s = Math.sin(p.a);
    this.gren.push({ kind, x: p.x, y: p.y, vx: c * sp, vy: s * sp, fuse: FUSE[kind] || 2.2, owner: p.id });
    this.ev.push({ k: 'throw', x: p.x, y: p.y });
  }

  /* ---------- 공격 ---------- */
  fire(p, key, wi) {
    const stats=attachmentStats(p.inv[p.sel]);this.noises=this.noises.filter(n=>n.id!==p.id);this.noises.push({x:p.x,y:p.y,id:p.id,r:stats.quiet?210:750,end:this.t+4});
    const n = wi.pel || 1;
    for (let k = 0; k < n; k++) {
      const spread = wi.spread * (p.in.ads ? 0.42 : 1) * stats.spread * (p.grounded? (p.stance==='prone'?.88:p.stance==='crouch'?.82:1):(this.active(p,'stabilizer')?1.15:1.8)) * (this.active(p,'focus')?.8:1);
      const a = p.a + (Math.random() * 2 - 1) * spread;
      const pitch = clamp((p.pitch || 0) + (Math.random()*2-1)*spread, -1.45, 1.45);
      const b = {
        x: p.x, y: p.y,
        vx: Math.cos(a) * wi.spd * Math.cos(pitch), vy: Math.sin(a) * wi.spd * Math.cos(pitch), z: eyeOf(p), vz: Math.sin(pitch)*wi.spd,
        w: key, vis: key, owner: p.id, dmg: wi.dmg, life: wi.life, r: wi.rr || 3, kind: wi.kind || 'bullet', hit: new Set(), kb: wi.kb || 0, bounces: 0, bounceLimit: wi.bounceLimit || 2,
        pierce: !!wi.pierce, thru: !!wi.thru, stun: wi.stun || 0, quiet: !!wi.quiet,
      };
      if (wi.fan) { // 부채꼴 발사 (표창)
        const ang = p.a + (k - (n - 1) / 2) * wi.fan;
        b.vx = Math.cos(ang) * wi.spd * Math.cos(pitch); b.vy = Math.sin(ang) * wi.spd * Math.cos(pitch);
      }
      if (wi.kind === 'rocket') { b.radius = wi.radius; b.r = 5; }
      if (key === 'boomerang') { b.phase = 'out'; b.dist = 0; b.maxd = 430; b.spd = wi.spd; b.r = 9; }
      this.bullets.push(b);
    }
    this.ev.push({ k: 'shot', id: p.id, w: key, x: p.x, y: p.y, a: p.a, recoil:stats.recoil, quiet:stats.quiet, z:eyeOf(p), pitch:p.pitch||0 });
  }
  beginMelee(p,wi,key,entry){
    const duration=wi.rate, delay=wi.fast?.033:Math.max(.07,Math.min(.28,duration*.36));
    p.swing={entry,key,at:this.t+delay,end:this.t+duration,hit:false};p.cd=duration;
    this.ev.push({k:'swing',id:p.id,x:p.x,y:p.y,a:p.a,r:wi.range,arc:wi.arc,w:key,duration,delay});
  }
  melee(p, wi, key) {
    const range = wi.range || 70, arc = wi.arc || 1.0, md = wi.mdmg || 22, kb = wi.kb || 460;
    const hit = new Set();
    for (const q of [...this.players.values()]) {
      if (q === p || !q.alive || q.prot > 0) continue;
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      // Test the target capsule against a short attack cone at the actual strike height.
      const reach=Math.min(range, Math.max(40,(wi.len||30)*.8+28));
      if(d>reach+PR*.4)continue;
      const angle=Math.abs(wrapAng(Math.atan2(dy,dx)-p.a));
      const tolerance=Math.asin(Math.min(.95,PR/Math.max(PR,d)));
      if(angle>Math.min(.82,arc*.55)+tolerance*.55)continue;
      const z=eyeOf(p)+Math.tan(p.pitch||0)*Math.max(8,d-PR*.65);
      if(z<feet(q)-6||z>topOf(q)+8)continue;
      if (this.blocked(p.x, p.y, q.x, q.y,eyeOf(p),z)) continue;
      hit.add(q.id);
      q.kvx += dx / (d || 1) * kb; q.kvy += dy / (d || 1) * kb;
      if (wi.stun) q.stun = Math.max(q.stun, wi.stun*(this.active(q,"insulator")?.35:this.active(q,"painkiller")?.5:1));
      this.damage(q, md, p.id, key, q.x, q.y);
    }
    const ex=p.x+Math.cos(p.a)*range,ey=p.y+Math.sin(p.a)*range;
    let wall=null;for(const w of this.walls){const r=segRect(p.x,p.y,ex,ey,w);if(!r)continue;const z=eyeOf(p)+Math.tan(p.pitch||0)*range*r.t;if(z>=0&&z<=wallHeight(w)&&(!wall||r.t<wall.t))wall={w,t:r.t};}if(wall?.w.kind)this.damageCover(wall.w,md);
    return hit;
  }
  swing(p, held, wi) {
    const hit = this.melee(p, wi, 'bat');
    if (held[1] > 0) {
      held[1]--; p.dirty = true;
      const spread = wi.spread * (p.in.ads ? 0.42 : 1);
      const a = p.a + (Math.random() * 2 - 1) * spread;
      const pitch = clamp((p.pitch || 0) + (Math.random()*2-1)*spread, -1.45, 1.45);
      this.bullets.push({
        x: p.x, y: p.y, vx: Math.cos(a) * wi.spd * Math.cos(pitch), vy: Math.sin(a) * wi.spd * Math.cos(pitch), z: eyeOf(p), vz: Math.sin(pitch)*wi.spd,
        w: 'bat', vis: 'ball', owner: p.id, dmg: wi.dmg, life: wi.life, r: 5, kind: 'ball', hit, kb: 380, bounces: 0,
      });
    }
  }
  blocked(x0, y0, x1, y1, z0=0,z1=0) {
    for (const w of this.walls){const r=segRect(x0,y0,x1,y1,w),h=heightInterval(z0,z1-z0,0,wallHeight(w));if(r&&h&&Math.max(r.t,h[0])<=Math.min(r.end,h[1]))return true;}
    return false;
  }
  hitPlayer(b, p, hx, hy) {
    if (b.kb) { const l = Math.hypot(b.vx, b.vy) || 1; p.kvx += b.vx / l * b.kb; p.kvy += b.vy / l * b.kb; }
    if (b.stun) p.stun = Math.max(p.stun, b.stun*(this.active(p,'insulator')?.35:this.active(p,'painkiller')?.5:1));
    this.damage(p, b.dmg, b.owner, b.w, hx, hy, b.quiet);
  }
  damage(t, amt, by, w, x, y, quiet = false) {
    if (!t.alive || t.prot > 0 || amt <= 0) return false;
    if((WEAPONS[w]?.kind==='melee'||w==='bat')&&this.players.has(by)&&this.active(this.players.get(by),'powerglove'))amt*=1.2;
    if(this.active(t,'guardcell')){amt-=Math.min(20,amt*.35);delete t.fx.guardcell;t.dirty=true;}
    const absorbed=Math.min(t.armor||0,amt*.45);t.armor=Math.max(0,(t.armor||0)-absorbed);if(absorbed)t.dirty=true;
    t.hp -= amt-absorbed;
    if(!t.zombie&&amt-absorbed>=12&&Math.random()<.25)t.bleed=Math.min(3,t.bleed+.6);
    const killed = t.hp <= 0;
    if (killed || !quiet) this.ev.push({ k: 'hit', x, y, kill: killed, by, target: t.id });
    if (killed) this.kill(t, by, w);
    return killed;
  }
  kill(t, by, w) {
    if(t.zombie){t.hp=0;t.alive=false;this.players.delete(t.id);if(Math.random()<.4){const k=choose(['food','water','bandage','ammo_light']);this.addItem(k,t.x,t.y,'',k==='ammo_light'?24:0);}const k=this.players.get(by);if(k&&!k.zombie){k.zkills=(k.zkills||0)+1;k.dirty=true;}return;}
    for(const k of AMMO_KEYS)if(t.ammo[k])this.addItem('ammo_'+k,t.x+rnd(-20,20),t.y+rnd(-20,20),'',t.ammo[k],.8,DROP_LIFETIME);
    if(t.capacity>4)this.dropEntry(t.capacity===8?'bag8':'bag6',t.x,t.y,.8);
    t.hp = 0; t.alive = false; t.deaths++; t.respawnAt = this.t + 4; t.rl = 0; t.use = null; t.dirty = true;
    for (const e of t.inv) if (e) this.dropEntry(e, t.x + rnd(-30, 30), t.y + rnd(-30, 30), 0.8);
    t.inv = [0, 0, 0, 0]; t.swing=null;
    const killer = this.players.get(by);
    if (killer && killer !== t && !killer.zombie) { killer.score++; this.feed(`${killer.name} ▸ ${t.name}  [${WNAME[w] || w}]`); }
    else this.feed(`${t.name} 사망 [${WNAME[w] || w}]`);
  }
  explode(x, y, r, dmg, by, w, z=0) {
    // All explosive weapons use the same reduced blast falloff; no one-hit full-HP blasts.
    r *= .78; dmg = Math.min(70,dmg*.66);
    this.ev.push({ k: 'boom', x, y, r, w, z });
    for (const p of [...this.players.values()]) {
      if (!p.alive || p.prot > 0) continue;
      const d = Math.hypot(p.x - x, p.y - y, Math.max(0,z-topOf(p),feet(p)-z));
      if (d >= r || this.blocked(x, y, p.x, p.y,z,feet(p)+stanceOf(p).height*.5)) continue;
      const f = Math.max(0,1-d/r)**1.25, l = d || 1;
      p.kvx += (p.x - x) / l * 180 * f; p.kvy += (p.y - y) / l * 180 * f;
      this.damage(p, Math.round(dmg * f * (p.id === by ? 0.8 : 1) * (this.active(p,"blastvest")?.7:1)), by, w, p.x, p.y);
    }
    for(const c of [...this.covers]){const d=Math.hypot(c.x+c.w/2-x,c.y+c.h/2-y);if(d<r)this.damageCover(c,dmg*(1-d/r*.7));}
    for(const d of this.devices){const dist=Math.hypot(d.x-x,d.y-y);if(dist<r&&!this.blocked(x,y,d.x,d.y,z,8)){d.hp-=dmg*(1-dist/r);if(d.hp<=0)d.expiresAt=this.t;}}
    const chain = this.mines.filter((m) => Math.hypot(m.x - x, m.y - y) < r * 0.9);
    if (chain.length) {
      this.mines = this.mines.filter((m) => !chain.includes(m));
      // Nearby mines are destroyed instead of stacking multiple blast hits in one tick.
      for (const m of chain) this.ev.push({k:'wall',x:m.x,y:m.y,z:2,material:'stone'});
    }
  }

  /* ---------- 틱 ---------- */
  step() {
    this.t += DT; this.tickN++;
    this.covers=this.covers.filter(w=>this.t<w.expiresAt);
    const countBefore = this.items.length;
    this.items = this.items.filter(it => this.t < it.expiresAt);
    if (this.items.length !== countBefore) this.itemsVer++;
    this.noises=this.noises.filter(n=>n.end>this.t);const humans=[...this.players.values()].filter(p=>!p.zombie);
    if(this.tickN%60===0&&humans.length){const cap=Math.min(32,12+humans.length*4);if([...this.players.values()].filter(p=>p.zombie).length<cap)for(let i=0;i<3;i++){if([...this.players.values()].filter(p=>p.zombie).length>=cap)break;this.spawnZombie(humans);}}
    for (const p of [...this.players.values()]) {if(p.zombie)this.updateZombie(p,humans);else {if(p.alive){p.hunger=Math.max(0,p.hunger-DT*.12);p.thirst=Math.max(0,p.thirst-DT*(.20+.05*Math.hypot(p.in.mx,p.in.my)));if(p.infection>0)p.infection=Math.min(100,p.infection+DT*.09);const harm=(p.hunger===0?.8:0)+(p.thirst===0?1.1:0)+p.bleed+(p.infection>65?.55:0);if(harm)this.damage(p,harm*DT,0,'survival',p.x,p.y,true);}this.updatePlayer(p);}}
    this.updateBullets();
    this.updateGrenades();
    this.updateMines();
    this.updateDevices();
    for (const f of this.fires) {
      f.t += DT;
      for (const q of [...this.players.values()]) {
        if (q.alive && q.prot <= 0 && feet(q)<25 && Math.hypot(q.x - f.x, q.y - f.y) < f.r && !this.blocked(f.x,f.y,q.x,q.y,5,feet(q)+10)) this.damage(q, 12 * DT * (this.active(q,'fireproof')?.35:1), f.owner, 'molotov', q.x, q.y, true);
      }
    }
    this.fires = this.fires.filter((f) => f.t < f.life);
    for (const s of this.smokes) s.t += DT;
    this.smokes = this.smokes.filter((s) => s.t < s.life);
    if (this.tickN % 30 === 0) {
      const target = Math.min(MAX_LOOT, INITIAL_LOOT + humans.length * 4);
      for (let n = 0; n < 8 && this.items.length < target; n++) this.spawnLoot();
    }
  }

  spawnZombie(humans){for(let n=0;n<30;n++){const z=choose(ZONES),x=z.x+rnd(-540,540),y=z.y+rnd(-420,420);if(!this.isFree(x,y,20)||humans.some(p=>p.alive&&Math.hypot(p.x-x,p.y-y)<200))continue;const roll=Math.random(),type=roll<.19?'runner':roll<.30?'brute':'walker';const hp=type==='brute'?165:type==='runner'?55:85;const p={id:this.nextId++,name:'감염자',zombie:type,x,y,z:0,a:rnd(-Math.PI,Math.PI),pitch:0,hp,alive:true,score:0,deaths:0,inv:Array(SLOTS).fill(0),sel:0,prot:0,stun:0,blind:0,stance:'stand',grounded:true,armor:0,fx:{},kvx:0,kvy:0,cd:0,bst:0,roam:this.t+2};this.players.set(p.id,p);return p;}}
  updateZombie(p,humans){if(!p.alive||!humans.length)return;p.cd-=DT;p.stun=Math.max(0,p.stun-DT);let target=null,best=560;for(const q of humans){if(!q.alive||q.prot>0)continue;const d=Math.hypot(q.x-p.x,q.y-p.y);if(d<best&&(d<100||!this.blocked(p.x,p.y,q.x,q.y,28,eyeOf(q)))){best=d;target=q;}}
    let tx,ty;if(target){tx=target.x;ty=target.y;}else{const noise=this.noises.find(n=>Math.hypot(n.x-p.x,n.y-p.y)<n.r);if(noise){tx=noise.x;ty=noise.y;}else{if(p.roam<=this.t){p.a+=rnd(-1.8,1.8);p.roam=this.t+rnd(2,5);}tx=p.x+Math.cos(p.a)*70;ty=p.y+Math.sin(p.a)*70;}}
    const a=Math.atan2(ty-p.y,tx-p.x);p.a=a;const d=Math.hypot(tx-p.x,ty-p.y);if(target&&d<37&&feet(target)<28&&!this.blocked(p.x,p.y,target.x,target.y,25,20)){if(p.cd<=0&&p.stun<=0){p.cd=p.zombie==='runner'?.85:1.35;this.damage(target,p.zombie==='brute'?16:9,p.id,'zombie',target.x,target.y);if(target.alive){target.infection=Math.min(100,target.infection+(Math.random()<.35?8:0));if(Math.random()<.22)target.bleed=Math.min(3,target.bleed+.35);}}return;}
    const speed=(target||d>80?(p.zombie==='runner'?182:p.zombie==='brute'?78:112):43)*(p.stun>0?.2:1);const oldX=p.x,oldY=p.y;let moved=false;for(const da of [0,.65,-.65,1.25,-1.25,2.3]){const x=p.x+Math.cos(a+da)*speed*DT,y=p.y+Math.sin(a+da)*speed*DT;if(this.isFree(x,y,PR)){p.x=x;p.y=y;p.a=a+da;moved=true;break;}}if(!moved)p.a+=1; p.x+=p.kvx*DT;p.y+=p.kvy*DT;p.kvx*=.82;p.kvy*=.82;pushOut(p,this.walls);
  }
  updatePlayer(p) {
    const i = p.in;
    if (!p.alive) {
      if (this.t >= p.respawnAt) this.respawn(p);
      i.reload = i.use = i.pick = i.drop = i.jump = false; i.detach=null; i.stance="stand";
      return;
    }
    if (p.prot > 0) p.prot -= DT;
    if (p.stun > 0) p.stun -= DT;
    if (p.blind > 0) p.blind -= DT;
    p.a = i.angle; p.pitch = i.pitch || 0;
    for(const k of Object.keys(p.fx))if(p.fx[k]<=this.t)delete p.fx[k];
    if(this.active(p,'regen'))p.hp=Math.min(100,p.hp+3*DT);
    if(p.grounded&&i.stance&&STANCES[i.stance]&&p.stance!==i.stance&&this.t>=p.stanceLock){const slow=p.stance==='prone'||i.stance==='prone';p.stance=i.stance;p.stanceLock=this.t+(slow?.8:.25);p.cd=Math.max(p.cd,slow?.65:.2);}
    if(i.jump&&p.grounded&&p.stun<=0&&p.stance!=='prone'&&this.t>=p.stanceLock){p.stance='stand';i.stance='stand';p.vz=JUMP_SPEED*(this.active(p,'jumpstim')?1.25:1);p.grounded=false;}
    i.jump=false;
    if (i.slot !== p.sel) { p.sel = i.slot; p.rl = 0; p.use = null; p.cd = Math.max(p.cd, 0.2); p.dirty = true; }
    p.cd -= DT;
    if (i.detach) this.detach(p,i.detach);i.detach=null;
    if (i.drop) this.dropHeld(p);
    if (i.pick) this.manualPick(p);
    if (i.reload) this.startReload(p);
    if (i.use) this.startUse(p);
    i.reload = i.use = i.pick = i.drop = false;

    if(p.use&&p.stun>0&&p.use.k!=='cleanser'){p.use=null;p.dirty=true;}
    if (p.use) { p.use.l -= DT; if (p.use.l <= 0) this.finishUse(p); }
    if (p.rl > 0) {
      p.rl -= DT;
      if (p.rl <= 0) {
        p.rl = 0;
        const ge = p.inv[p.sel];
        if (Array.isArray(ge)) {const k=ammoType(ge[0]),n=Math.min(WEAPONS[ge[0]].mag-ge[1],p.ammo[k]||0);ge[1]+=n;p.ammo[k]-=n;}
        p.dirty = true;
      }
    }

    const held = p.inv[p.sel];
    if(p.swing){const s=p.swing;if(s.entry!==held||p.stun>0||p.rl>0||p.use){p.swing=null;}else{if(!s.hit&&this.t>=s.at){s.hit=true;const wi=WEAPONS[s.key];if(wi.kind==='bat')this.swing(p,held,wi);else this.melee(p,wi,s.key);}if(this.t>=s.end)p.swing=null;}}
    if (i.shoot && Array.isArray(held) && p.cd <= 0 && p.rl <= 0 && !p.use && p.stun <= 0) {
      const wi = WEAPONS[held[0]];
      if (wi.kind === 'bat'||wi.kind==='melee') { this.beginMelee(p,wi,held[0],held); }
      else if (held[1] > 0) {
        this.fire(p, held[0], wi); held[1]--; p.cd = wi.rate; p.dirty = true;
        if (held[1] === 0) this.startReload(p);
      } else this.startReload(p);
    }

    const hw = Array.isArray(held) ? WEAPONS[held[0]] : null;
    const sp = 230 * stanceOf(p).speed * (this.active(p,"sprintstim")&&p.bst<=0?1.25:1) * (this.active(p,'rooted')?.12:this.active(p,'slowed')?(this.active(p,'adrenaline')?.8:.55):1) * (this.active(p,'adrenaline')&&p.bst<=0&&!this.active(p,'sprintstim')?1.18:1) * (p.grounded?1:.83) * (p.bst > 0 ? 1.4 : 1) * (p.use ? 0.6 : 1) * (p.stun > 0 ? 0.2 : 1) * (hw && hw.slow && i.shoot ? hw.slow : 1) * (i.ads && hw && hw.kind !== "melee" ? 0.72 : 1);
    p.x += (i.mx * sp + p.kvx) * DT; p.y += (i.my * sp + p.kvy) * DT;
    const dec = Math.exp(-7 * DT); p.kvx *= dec; p.kvy *= dec;
    if (p.bst > 0) { p.bst = Math.max(0, p.bst - DT); if (p.bst === 0) p.dirty = true; }
    // Horizontal collisions respect the player's feet; low cover can be jumped onto.
    pushOut(p,this.walls);
    let support=0;for(const w of this.walls)if(!w.outer&&circleRect(p.x,p.y,w,PR*.65)&&wallHeight(w)<=feet(p)+.1)support=Math.max(support,wallHeight(w));
    if(p.grounded&&feet(p)>support+.1)p.grounded=false;
    if(!p.grounded){const oldZ=feet(p);p.vz-=GRAVITY*DT;let z=oldZ+p.vz*DT;let floor=0;
      if(p.vz<=0)for(const w of this.walls)if(!w.outer&&circleRect(p.x,p.y,w,PR*.65)&&oldZ>=wallHeight(w)-.1&&z<=wallHeight(w))floor=Math.max(floor,wallHeight(w));
      if(z<=floor&&p.vz<=0){p.z=floor;p.vz=0;p.grounded=true;}else p.z=Math.max(0,z);
    }


  }

  stepBullet(b) {
    b.life -= DT;
    if (b.life <= 0) {
      if (b.kind === 'rocket') this.explode(b.x, b.y, b.radius, b.dmg, b.owner, b.w, b.z ?? EYE);
      if (b.kind === 'boomerang') this.refund(b);
      return false;
    }
    if (b.kind === 'boomerang') {
      if (b.phase === 'out') { b.dist += Math.hypot(b.vx, b.vy) * DT; if (b.dist >= b.maxd) this.turnBoomerang(b); }
      if (b.phase === 'back') {
        const o = this.players.get(b.owner);
        if (!o || !o.alive) return false;
        const dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy) || 1;
        if (Math.hypot(d, (b.z ?? EYE)-eyeOf(o)) < 26) { this.refund(b); return false; }
        const dz = eyeOf(o)-(b.z ?? EYE), len=Math.hypot(dx,dy,dz)||1; b.vx=dx/len*b.spd*1.15; b.vy=dy/len*b.spd*1.15; b.vz=dz/len*b.spd*1.15;
      }
    }
    const x0 = b.x, y0 = b.y, x1 = x0 + b.vx * DT, y1 = y0 + b.vy * DT, dx = x1 - x0, dy = y1 - y0;
    const z0=b.z ?? EYE, dz=(b.vz || 0)*DT, z1=z0+dz;
    let best = z1 < 0 ? {t:clamp(-z0/(dz||-1),0,1),ground:true,nx:0,ny:0} : null;
    {
      for (const w of this.walls) {
        if (b.thru && !w.outer) continue;
        const r = segRect(x0, y0, x1, y1, w, b.r * 0.5);
        const h=heightInterval(z0,dz,-b.r,wallHeight(w)+b.r);
        if(r&&h){const t=Math.max(r.t,h[0]);if(t<=Math.min(r.end,h[1])&&(!best||t<best.t))best={t,nx:r.nx,ny:r.ny,top:t>r.t+1e-6,wall:w};}
      }
    }
    for(const d of this.devices){if(d.expiresAt<=this.t)continue;const r=d.kind==='decoy'?14:10, hit=segRect(x0,y0,x1,y1,{x:d.x-r,y:d.y-r,w:r*2,h:r*2},b.r*.5),height=heightInterval(z0,dz,0,d.kind==='decoy'?48:18);if(hit&&height){const t=Math.max(hit.t,height[0]);if(t<=Math.min(hit.end,height[1])&&(!best||t<best.t))best={t,device:d,nx:hit.nx,ny:hit.ny};}}
    if(b.kind==='rocket')for(const d of this.devices){if(d.kind!=='interceptor'||d.owner===b.owner||d.expiresAt<=this.t||d.charges<=0)continue;const len=dx*dx+dy*dy||1,at=clamp(((d.x-x0)*dx+(d.y-y0)*dy)/len,0,1),xx=x0+dx*at,yy=y0+dy*at,zz=z0+dz*at;if(at<(best?.t??Infinity)&&Math.hypot(xx-d.x,yy-d.y,Math.max(0,zz-15))<d.r&&!this.blocked(d.x,d.y,xx,yy,12,zz)){d.charges--;if(d.charges===0)d.expiresAt=this.t;this.ev.push({k:'intercept',x:xx,y:yy,z:zz});return false;}}
    const wallT = best ? best.t : Infinity;
    const l2 = dx * dx + dy * dy || 1e-9;
    for (const p of this.players.values()) {
      if (!p.alive || p.id === b.owner || p.prot > 0 || b.hit.has(p.id)) continue;
      const center=((p.x-x0)*dx+(p.y-y0)*dy)/l2, radius=(p.stance==='prone'?24:PR)+b.r;
      const perpendicular=(p.x-x0-dx*center)**2+(p.y-y0-dy*center)**2;
      if(perpendicular>radius*radius)continue;
      const span=Math.sqrt(Math.max(0,radius*radius-perpendicular)/l2),height=heightInterval(z0,dz,feet(p)-b.r,topOf(p)+b.r);
      if(!height)continue;const t=Math.max(0,center-span,height[0]);if(t>Math.min(1,center+span,height[1]))continue;
      if (b.pierce) { if (t < wallT) { b.hit.add(p.id); this.hitPlayer(b, p, x0 + dx * t, y0 + dy * t); } continue; }
      if (!best || t < best.t) best = { t, player: p };
    }
    if (!best) {
      b.x = x1; b.y = y1; b.z=z1;
      return !(x1 < -60 || x1 > W + 60 || y1 < -60 || y1 > H + 60);
    }
    const hx = x0 + dx * best.t, hy = y0 + dy * best.t; b.z=Math.max(0,z0+dz*best.t);
    if(best.device){const d=best.device;d.hp-=b.dmg;if(d.hp<=0)d.expiresAt=this.t;this.ev.push({k:'wall',x:hx,y:hy,z:b.z,material:'metal'});if(b.kind==='rocket')this.explode(hx,hy,b.radius,b.dmg,b.owner,b.w,b.z);return false;}
    if (best.player) {
      const p = best.player;
      if (b.kind === 'rocket') { this.explode(hx, hy, b.radius, b.dmg, b.owner, b.w, b.z ?? EYE); return false; }
      this.hitPlayer(b, p, hx, hy);
      if (b.kind === 'boomerang') { b.hit.add(p.id); b.x = x1; b.y = y1; b.z=z1; return true; }
      return false;
    }
    this.ev.push({ k: 'wall', x: hx, y: hy, z:b.z, material:best.wall?.kind||'stone' });
    if(best.wall?.kind&&b.kind!=='rocket')this.damageCover(best.wall,b.dmg);
    if (b.kind === 'rocket') { this.explode(hx, hy, b.radius, b.dmg, b.owner, b.w, b.z ?? EYE); return false; }
    if (b.kind === 'ball') {
      if (++b.bounces > (b.bounceLimit || 2)) return false;
      if (best.ground || best.top) { b.vz=Math.abs(b.vz || 0)*0.7; b.z+=1; } else if (best.nx) b.vx = -b.vx; else if (best.ny) b.vy = -b.vy; else { b.vx = -b.vx; b.vy = -b.vy; }
      b.x = hx + best.nx; b.y = hy + best.ny;
      return true;
    }
    if (b.kind === 'boomerang' && b.phase === 'out') {
      this.turnBoomerang(b); b.x = hx + best.nx; b.y = hy + best.ny;
      return true;
    }
    return false;
  }
  turnBoomerang(b) { b.phase = 'back'; b.hit.clear(); }
  refund(b) {
    const o = this.players.get(b.owner);
    if (!o) return;
    for (const e of o.inv) {
      if (Array.isArray(e) && e[0] === 'boomerang' && e[1] < WEAPONS.boomerang.mag) { e[1]++; o.dirty = true; break; }
    }
  }
  updateBullets() {
    const keep = [];
    for (const b of this.bullets) if (this.stepBullet(b)) keep.push(b);
    this.bullets = keep;
  }
  updateGrenades() {
    const keep = [];
    for (const g of this.gren) {
      g.fuse -= DT;
      if (g.fuse <= 0) {
        if (g.kind === 'grenade') this.explode(g.x, g.y, 130, 85, g.owner, 'grenade');
        else if (g.kind === 'dynamite') this.explode(g.x, g.y, 185, 125, g.owner, 'dynamite');
        else if (g.kind === 'smoke') { this.smokes.push({ x: g.x, y: g.y, t: 0, life: 11 }); this.ev.push({ k: 'smoke', x: g.x, y: g.y }); }
        else if (g.kind === 'molotov') { this.fires.push({ x: g.x, y: g.y, t: 0, life: 5, r: 60, owner: g.owner }); this.ev.push({ k: 'fire', x: g.x, y: g.y }); }
        else if (g.kind === 'flash') {
          this.ev.push({ k: 'flash', x: g.x, y: g.y });
          for (const q of this.players.values()) {
            const d = Math.hypot(q.x - g.x, q.y - g.y);
            if (q.alive && d < 260 && !this.blocked(g.x, g.y, q.x, q.y)) q.blind = Math.max(q.blind, 2.0 * (1 - d / 520) * (this.active(q,"goggles")?.3:this.active(q,"painkiller")?.5:1));
          }
        }
        continue;
      }
      const f = Math.exp(-2.4 * DT); g.vx *= f; g.vy *= f;
      const nx = g.x + g.vx * DT, ny = g.y + g.vy * DT;
      let hit = null;
      for (const w of this.walls) {
        const r = segRect(g.x, g.y, nx, ny, w, 5);
        if (r && (!hit || r.t < hit.t)) hit = r;
      }
      if (hit) {
        g.x += (nx - g.x) * hit.t + hit.nx; g.y += (ny - g.y) * hit.t + hit.ny;
        if (hit.nx) g.vx *= -0.5; else if (hit.ny) g.vy *= -0.5; else { g.vx *= -0.5; g.vy *= -0.5; }
      } else { g.x = clamp(nx, BORDER + 5, W - BORDER - 5); g.y = clamp(ny, BORDER + 5, H - BORDER - 5); }
      keep.push(g);
    }
    this.gren = keep;
  }
  updateMines() {
    const boom = [];
    for (const m of this.mines) {
      m.arm -= DT; m.safe -= DT;
      if (m.arm > 0) continue;
      for (const p of this.players.values()) {
        if (!p.alive || p.prot > 0 || (p.id === m.owner && m.safe > 0)) continue;
        if (feet(p)<12&&Math.hypot(p.x - m.x, p.y - m.y) < 26) { boom.push(m); break; }
      }
    }
    if (!boom.length) return;
    this.mines = this.mines.filter((m) => !boom.includes(m));
    const detonated=[];for (const m of boom){if(detonated.some(d=>Math.hypot(d.x-m.x,d.y-m.y)<90))continue;detonated.push(m);this.explode(m.x,m.y,115,90,m.owner,'mine');}
  }

  /* ---------- 스냅샷 ---------- */
  snapshot() {
    const players = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id, zombie:p.zombie||null, name: p.name, x: r1(p.x), y: r1(p.y), a: r2(p.a), pitch:r2(p.pitch || 0), z:r1(feet(p)), eye:r1(eyeOf(p)), stance:p.stance||'stand', grounded:!!p.grounded, hp: Math.max(0, Math.ceil(p.hp)), alive: p.alive, st: p.stun > 0 ? 1 : 0,
        rt: p.alive ? 0 : Math.max(0, r1(p.respawnAt - this.t)), score: p.score, deaths: p.deaths,
        h: p.alive ? this.heldKey(p) : '', at: cleanAttachments(this.heldKey(p),p.inv[p.sel]?.[2]), sw:p.swing? r2(Math.max(0,p.swing.end-this.t)):0, bst: p.bst > 0 ? 1 : 0, u: p.use ? 1 : 0,
      });
    }
    const out = {
      players,
      devices:this.devices.map(d=>({id:d.id,kind:d.kind,x:r1(d.x),y:r1(d.y),ttl:Math.ceil(d.expiresAt-this.t),a:r2(d.a||0),hp:Math.ceil(d.hp)})),
      covers:this.covers.map(c=>({id:c.id,kind:c.kind,x:r1(c.x),y:r1(c.y),w:c.w,h:c.h,height:c.height,hp:Math.ceil(c.hp),maxHp:c.maxHp,ttl:Math.ceil(c.expiresAt-this.t)})),
      bullets: this.bullets.map((b) => [r1(b.x), r1(b.y), b.vis, r1(b.z ?? EYE), r1(b.vx), r1(b.vy), r1(b.vz || 0)]),
      mines: this.mines.map((m) => [r1(m.x), r1(m.y), m.arm <= 0 ? 1 : 0]),
      gr: this.gren.map((g) => [r1(g.x), r1(g.y), g.kind]),
      sm: this.smokes.map((s) => [r1(s.x), r1(s.y), Math.round(140 * Math.min(1, s.t / 0.7)), r2(Math.min(1, (s.life - s.t) / 2.5))]),
      fr: this.fires.map((f) => [r1(f.x), r1(f.y), f.r, r2(Math.min(1, (f.life - f.t) / 1.5))]),
      ev: this.ev,
    };
    this.ev = [];
    return out;
  }
  itemsSnapshot() { return this.items.map((it) => [it.id, it.kind, r1(it.x), r1(it.y), it.w, r2(Math.max(0, it.expiresAt - this.t)), r2(Math.max(0, it.cd - this.t)),it.attachments,it.ammo]); }
}

module.exports = { ammoType, AMMO_PACK, Game, TICK, WALLS, WEAPONS, ITEM_KINDS, ATTACHMENTS, compatible, segRect };

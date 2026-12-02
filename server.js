'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, TICK } = require('./game');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 24;
const GH_ID = process.env.GITHUB_CLIENT_ID || '';
const GH_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GUEST_ON = process.env.DISABLE_GUEST !== '1';
// 설정하지 않으면 재시작할 때마다 로그인 쿠키가 무효가 된다. Render 환경변수에 꼭 넣을 것.
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const PUBLIC = path.join(__dirname, 'public');
const SAVE_DIR=process.env.SAVE_DIR||path.join(__dirname,'data');
fs.mkdirSync(SAVE_DIR,{recursive:true});
function savePath(id){return path.join(SAVE_DIR,crypto.createHash('sha256').update(id).digest('hex')+'.json');}
function savePlayer(id,p){try{const f=savePath(id);if(!p.alive){try{fs.unlinkSync(f);}catch(e){if(e.code!=='ENOENT')throw e;}return;}const state={x:p.x,y:p.y,hp:p.hp,hunger:p.hunger,thirst:p.thirst,bleed:p.bleed,infection:p.infection,armor:p.armor,capacity:p.capacity,inv:p.inv,ammo:p.ammo,score:p.score,deaths:p.deaths};fs.writeFileSync(f+'.tmp',JSON.stringify(state));fs.renameSync(f+'.tmp',f);}catch(e){console.error('save failed',e.message);}}
function restorePlayer(id,p){try{const d=JSON.parse(fs.readFileSync(savePath(id),'utf8'));if(!d||!Array.isArray(d.inv)||d.hp<=0)return;for(const k of ['hp','hunger','thirst','bleed','infection','armor','score','deaths'])if(Number.isFinite(d[k]))p[k]=d[k];if([4,6,8].includes(d.capacity))p.capacity=d.capacity;p.inv=Array.from({length:8},(_,i)=>i<p.capacity?(d.inv[i]||0):0);for(const k of Object.keys(p.ammo))if(Number.isFinite(d.ammo?.[k]))p.ammo[k]=Math.max(0,Math.min(240,d.ammo[k]));if(game.isFree(d.x,d.y,20)){p.x=d.x;p.y=d.y;}p.dirty=true;}catch(e){if(e.code!=='ENOENT')console.error('restore failed',e.message);}}


/* ---------------- 세션 쿠키 (HMAC 서명) ---------------- */
function sign(obj) {
  const b = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
}
function verify(tok) {
  if (!tok || typeof tok !== 'string') return null;
  const [b, s] = tok.split('.');
  if (!b || !s) return null;
  const good = crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
  const a = Buffer.from(s), c = Buffer.from(good);
  if (a.length !== c.length || !crypto.timingSafeEqual(a, c)) return null;
  try { return JSON.parse(Buffer.from(b, 'base64url').toString()); } catch (e) { return null; }
}
function cookies(req) {
  const o = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return o;
}
const getUser = (req) => verify(cookies(req).sid);
const isHttps = (req) => (req.headers['x-forwarded-proto'] || '').split(',')[0] === 'https';
function setCookie(res, req, name, val, maxAge) {
  const c = `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}
const baseUrl = (req) => process.env.BASE_URL || `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`;
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function redirect(res, to) { res.writeHead(302, { Location: to }); res.end(); }

/* ---------------- HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (p === '/api/me') {
      const u = getUser(req);
      return json(res, 200, { user: u ? { name: u.name } : null, providers: { github: !!(GH_ID && GH_SECRET), google: false, guest: GUEST_ON } });
    }
    if (p === '/auth/guest' && GUEST_ON) {
      const id = 'g_' + crypto.randomBytes(6).toString('hex');
      setCookie(res, req, 'sid', sign({ id, name: 'Guest' + (1000 + crypto.randomInt(9000)) }), 60 * 60 * 24 * 30);
      return redirect(res, '/');
    }
    if (p === '/auth/logout' && req.method === 'POST') {
      setCookie(res, req, 'sid', '', 0);
      return json(res, 200, { ok: true });
    }
    if (p === '/auth/github' && GH_ID) {
      const state = crypto.randomBytes(12).toString('hex');
      setCookie(res, req, 'oauth_state', state, 600);
      const q = new URLSearchParams({ client_id: GH_ID, redirect_uri: baseUrl(req) + '/auth/github/callback', state, scope: 'read:user' });
      return redirect(res, 'https://github.com/login/oauth/authorize?' + q);
    }
    if (p === '/auth/github/callback' && GH_ID && GH_SECRET) {
      const code = url.searchParams.get('code');
      if (!code || url.searchParams.get('state') !== cookies(req).oauth_state) { res.writeHead(400); return res.end('잘못된 요청'); }
      const tr = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: GH_ID, client_secret: GH_SECRET, code }),
      });
      const tok = (await tr.json()).access_token;
      if (!tok) { res.writeHead(401); return res.end('GitHub 로그인 실패'); }
      const ur = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + tok, 'User-Agent': 'topdown-br' } });
      const gu = await ur.json();
      if (!gu.id) { res.writeHead(401); return res.end('GitHub 사용자 정보를 가져오지 못했습니다'); }
      setCookie(res, req, 'sid', sign({ id: 'gh_' + gu.id, name: String(gu.login).slice(0, 20) }), 60 * 60 * 24 * 30);
      return redirect(res, '/');
    }

    // 정적 파일
    let rel = p === '/' ? '/index.html' : p;
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) { res.writeHead(500); res.end('server error'); }
  }
});

/* ---------------- WebSocket ---------------- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const game = new Game();
const clients = new Map();   // ws -> { player, itemsVer, msgs, lastChat }
const byUser = new Map();    // user.id -> ws

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const user = url.pathname === '/ws' ? getUser(req) : null;
  if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.user = user; ws.nick = url.searchParams.get('name') || user.name;
    wss.emit('connection', ws, req);
  });
});

const send = (ws, o) => { if (ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };

wss.on('connection', (ws) => {
  const old = byUser.get(ws.user.id);
  if (old) { const c=clients.get(old);if(c){savePlayer(ws.user.id,c.player);game.removePlayer(c.player);clients.delete(old);} send(old, { t: 'kicked' }); old.close(4000, 'kicked'); }
  if (clients.size >= MAX_PLAYERS && !old) { ws.close(1013, 'full'); return; }

  const name = String(ws.nick).replace(/[<>]/g, '').trim().slice(0, 12) || 'Player';
  const player = game.addPlayer(name);restorePlayer(ws.user.id,player);
  const c = { player, itemsVer: -1, msgs: 0, lastChat: 0 };
  clients.set(ws, c); byUser.set(ws.user.id, ws);
  send(ws, { t: 'init', id: player.id, ...game.worldInfo() });
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    if (++c.msgs > 90) return; // 초당 메시지 제한 (아래 interval 에서 리셋)
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'input') game.setInput(player, m);
    else if (m.t === 'chat') {
      const now = Date.now();
      const msg = String(m.msg || '').replace(/[<>]/g, '').trim().slice(0, 80);
      if (!msg || now - c.lastChat < 700) return;
      c.lastChat = now;
      const out = JSON.stringify({ t: 'chat', name: player.name, msg });
      for (const w of clients.keys()) send(w, out);
    }
  });
  ws.on('close', () => {
    if(clients.has(ws)){savePlayer(ws.user.id,player);clients.delete(ws);game.removePlayer(player);}
    if (byUser.get(ws.user.id) === ws) byUser.delete(ws.user.id);
  });
  ws.on('error', () => {});
});

/* ---------------- 게임 루프 ---------------- */
setInterval(()=>{for(const [ws,c] of clients)savePlayer(ws.user.id,c.player);},15000);
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{for(const [ws,c] of clients)savePlayer(ws.user.id,c.player);process.exit(0);});
setInterval(() => { for (const c of clients.values()) c.msgs = 0; }, 1000);
setInterval(() => {
  for (const ws of clients.keys()) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 25000);

setInterval(() => {
  game.step();
  for (const f of game.takeFeed()) { const s = JSON.stringify({ t: 'feed', msg: f }); for (const ws of clients.keys()) send(ws, s); }
  if (!clients.size) { game.ev = []; return; }
  const snap = game.snapshot();
  const base = JSON.stringify({ t: 'state', ...snap });
  let itemCache = null;
  for (const [ws, c] of clients) {
    if (ws.readyState !== 1 || ws.bufferedAmount > 1e6) continue;
    let s = base;
    if (c.itemsVer===-1 || game.tickN%15===0) {
      if(!itemCache)itemCache=game.itemsSnapshot();const p=c.player;
      s=JSON.stringify({t:'state',...snap,items:itemCache.filter(it=>Math.hypot(it[2]-p.x,it[3]-p.y)<1850)});c.itemsVer=game.itemsVer;
    }
    ws.send(s);
    if (c.player.dirty || game.tickN % 4 === 0) ws.send(JSON.stringify(game.meMsg(c.player)));
  }
}, 1000 / TICK);

server.listen(PORT, () => console.log(`listening on :${PORT} (guest=${GUEST_ON}, github=${!!(GH_ID && GH_SECRET)})`));

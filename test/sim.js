// 서버 없이 게임 로직만 무작위로 돌려서 예외/NaN 이 없는지 확인한다.
const { Game, WEAPONS } = require('../game');
const g = new Game();
const ps = [1, 2, 3, 4].map((i) => g.addPlayer('P' + i));
const kinds = [...Object.keys(WEAPONS), 'medkit', 'drink', 'mine', 'grenade', 'smoke', 'molotov', 'flash', 'dynamite'];
let kills = 0;
for (let t = 0; t < 30 * 240; t++) {
  for (const p of ps) {
    if (t % 45 === 0 && p.alive) {
      const k = kinds[Math.floor(Math.random() * kinds.length)];
      p.inv[Math.floor(Math.random() * 4)] = WEAPONS[k] ? [k, WEAPONS[k].mag] : k;
    }
    g.setInput(p, {
      mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1, angle: Math.random() * 6.28,
      shoot: Math.random() < 0.7, slot: Math.floor(Math.random() * 4),
      reload: Math.random() < 0.02, use: Math.random() < 0.05, pick: Math.random() < 0.03, drop: Math.random() < 0.005,
    });
  }
  g.step();
  const s = g.snapshot();
  kills += s.ev.filter((e) => e.k === 'hit' && e.kill).length;
  for (const p of s.players) if (![p.x, p.y, p.a, p.hp].every(Number.isFinite)) throw new Error('NaN player');
  for (const b of s.bullets) if (![b[0], b[1]].every(Number.isFinite)) throw new Error('NaN bullet');
  JSON.stringify(s); g.takeFeed(); g.itemsSnapshot(); for (const p of ps) g.meMsg(p);
}
console.log('OK  kills:', kills, ' items:', g.items.length, ' bullets:', g.bullets.length);

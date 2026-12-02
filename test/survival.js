'use strict';
const assert=require('node:assert/strict');const {Game,WEAPONS}=require('../game');
const g=new Game(),p=g.addPlayer('A');g.items=[];p.prot=0;p.inv[0]=['rifle',0,{}];p.sel=0;g.startReload(p);assert.equal(p.rl,0);p.ammo.rifle=8;g.startReload(p);assert.ok(p.rl>0);for(let i=0;i<100;i++)g.updatePlayer(p);assert.equal(p.inv[0][1],8);assert.equal(p.ammo.rifle,0);
g.addItem('ammo_rifle',p.x,p.y,'',30);g.manualPick(p);assert.equal(p.ammo.rifle,30);g.addItem('bag8',p.x,p.y);g.manualPick(p);assert.equal(p.capacity,8);
p.inv[0]='food';p.hunger=40;g.startUse(p);g.finishUse(p);assert.equal(p.hunger,75);p.inv[0]='water';p.thirst=20;g.startUse(p);g.finishUse(p);assert.equal(p.thirst,60);p.inv[0]='bandage';p.bleed=1;g.startUse(p);g.finishUse(p);assert.equal(p.bleed,0);p.inv[0]='antibiotic';p.infection=80;g.startUse(p);g.finishUse(p);assert.equal(p.infection,15);
const z=g.spawnZombie([p]);assert.ok(z?.zombie);z.x=p.x+30;z.y=p.y;z.cd=0;p.prot=0;const hp=p.hp;g.updateZombie(z,[p]);assert.ok(p.hp<hp);g.damage(z,1000,p.id,'rifle',z.x,z.y);assert.ok(!g.players.has(z.id));
p.inv[0]=['rifle',3,{}];p.ammo.rifle=12;g.kill(p,0,'zombie');assert.ok(g.items.some(it=>it.kind==='gun'&&it.w==='rifle'));assert.ok(g.items.some(it=>it.kind==='ammo_rifle'&&it.ammo===12));assert.ok(g.items.some(it=>it.kind==='bag8'));g.respawn(p);assert.equal(p.capacity,4);assert.equal(p.ammo.rifle,0);
for(let n=0;n<900;n++){g.step();for(const q of g.players.values())assert.ok(Number.isFinite(q.x+q.y+q.hp));if(n%30===0)JSON.stringify(g.snapshot());}
assert.ok(g.players.size>1);console.log('PASS: ammo, backpack, survival items, zombie attacks, death drops, 30s simulation.');

// 模拟核心的 Node 端断言。直接从 index.html 抽取 <script id="sim-core"> 求值，不复制代码。
// 用法: node tools/test-sim.js
const fs = require('fs'), path = require('path');
const load = require('./load-sim'), { make } = require('./solve');
const OD = load(), C = OD.C, D = OD.D2R, LV = OD.LEVELS;
let pass = 0, fail = 0;
function T(name, ok, info) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' :: ' + info : '')); }
function L(podId, deg, sp, aim, tick) { const a = deg * D, h = a + Math.PI + aim * D; return { podId, tick: tick || 0, angle: a, vx: sp * Math.cos(h), vy: sp * Math.sin(h) }; }
const demo = (M, n) => M.compilePlan(M.LEVELS[n - 1].demo, n);
const events = (H, type) => { const out = []; for (const s of H) for (const e of s.events) if (e.type === type) out.push(e); return out; };
let src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').match(/<script id="sim-core">([\s\S]*?)<\/script>/)[1];
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

// 1) 时间基准：20 TPS、一镜到底，没有切片
T('20 TPS, one continuous 30 s mission, no slice constants anywhere in the core', C.TPS === 20 && C.MAX_TICKS === 600 && Math.abs(C.MAX_TICKS * C.DT - 30) < 1e-9 && C.SLICE_TICKS === undefined && C.SLICES === undefined && !/SLICE/.test(code) && !/(^|[^.\w])slices?\b/im.test(code));   // Array.prototype.slice 不算
const M3 = OD.runMission(OD.buildWorld(3, 'A', {}), demo(OD, 3)), H3 = M3.history;
T('runMission is one unbroken run: ticks 0..end with no gap, stops GRID_TAIL after the grid falls', H3.every((s, i) => s.tick === i) && M3.outcome === 'GRID' && M3.endTick === M3.decidedTick + C.GRID_TAIL && H3.length === M3.endTick + 1, 'decided@' + M3.decidedTick + ' end@' + M3.endTick);
const chunked = [OD.buildWorld(3, 'A', {})]; for (const cut of [1, 37, 200, 201, 271, M3.endTick]) OD.extendSim(chunked, demo(OD, 3), cut);
T('pausing and resuming at arbitrary ticks changes nothing (so nothing can depend on a slice boundary)', OD.hashRange(chunked, 0, M3.endTick) === OD.hashRange(H3, 0, M3.endTick), OD.hashRange(H3, 0, M3.endTick));
const MF = OD.runMission(OD.buildWorld(3, 'A', {}), demo(OD, 3), true);
T('full-length preview run is the same run, only longer', MF.endTick >= M3.endTick && OD.hashRange(MF.history, 0, M3.endTick) === OD.hashRange(H3, 0, M3.endTick) && MF.outcome === 'GRID', 'end@' + MF.endTick);

// 2) 确定性与纯函数
const A1 = OD.runSim(OD.buildWorld(3, 'A', {}), demo(OD, 3), 600), A2 = OD.runSim(OD.buildWorld(3, 'A', {}), demo(OD, 3), 600);
T('same input twice -> identical 600-tick hash', OD.hashRange(A1, 0, 600) === OD.hashRange(A2, 0, 600), OD.hashRange(A1, 0, 600));
const s0 = A1[100], before = JSON.stringify(s0); OD.simulateTick(s0, demo(OD, 3));
T('simulateTick does not mutate its input', JSON.stringify(s0) === before);
T('sim core has no RNG, clock or DOM access', !/Math\.random|Date\.|performance\.|document\.|window\.|requestAnimationFrame|setTimeout/.test(code.replace(/typeof window[^;]*;/, '')));

// 3) 三关共用同一套物理：关卡只是拓扑数据
const KEYS = 'demo,edges,goal,grades,id,nodes,pods,quota,start,title';
T('levels are pure topology data: no per-level physics fields (level 5 only adds its deck pool)', LV.length === 5 && LV.every(l => Object.keys(l).filter(k => k !== 'decks').sort().join() === KEYS && l.nodes.every(n => Object.keys(n).sort().join() === 'deg,type')) && LV.filter(l => l.decks).map(l => l.id).join() === '5' && Object.isFrozen(LV[0].nodes[0]));
const lasers = [].concat(...[1, 2, 3].map(n => OD.buildWorld(n, 'A', {}).grid.nodes.filter(x => x.type === 'laser').map(x => x.laser.range + '/' + x.laser.dps)));
T('every tower in every level has the same range and damage', new Set(lasers).size === 1 && lasers.length === 7, lasers[0] + ' x' + lasers.length);
const arcs = [];
for (const n of [1, 2, 3]) for (const off of [6.5, 7.5]) {             // 同一个 EMP_ARC：偏 6.5° 瘫痪，偏 7.5° 落空，三关一致
  const sub = LV[n - 1].nodes[0].deg, M = load({ LASER_DPS: 0 });
  const r = M.runMission(M.buildWorld(n, 'B', {}), M.normalizeCommands({ launches: [L(2, sub + off, 0.45, 0, 0)], keyframes: [] }));
  arcs.push(r.outcome === 'GRID' ? 1 : 0);
}
T('EMP paralysis half-angle is the same 7 deg in all three levels (6.5 hits, 7.5 misses)', arcs.join('') === '101010' && Math.abs(C.EMP_ARC / D - 7) < 1e-9, arcs.join(''));

// 4) 示范解
const M1 = OD.runMission(OD.buildWorld(1, 'B', {}), demo(OD, 1)), M2 = OD.runMission(OD.buildWorld(2, 'B', {}), demo(OD, 2));
T('level 1 demo: a bare gravity-curved shot cuts the grid, no tower ever fires', M1.outcome === 'GRID' && LV[0].demo.keyframes.length === 0 && !M1.history.some(s => s.grid.nodes.some(n => n.laser && n.laser.firing)), 'gridDown@' + M1.decidedTick);
const ballHit = M2.history.some(s => s.grid.nodes.some(n => n.laser && n.laser.firing && n.laser.targetId >= 10));
const podHit = M2.history.some(s => s.grid.nodes.some(n => n.laser && n.laser.firing && n.laser.targetId === 2));
const hp2 = M2.history.map(s => s.bodies.find(q => q.id === 2)).filter(q => q && q.alive).pop().integrity;
T('level 2 demo: silent + side vent; a tower burns the heat ball, the pod is never hit', M2.outcome === 'GRID' && ballHit && !podHit && hp2 === 60 && events(M2.history, 'VENT').length === 1, 'gridDown@' + M2.decidedTick + ' hull ' + hp2 + '/60');
for (const sc of ['A', 'B']) {
  const R = OD.runMission(OD.buildWorld(3, sc, {}), demo(OD, 3)), gd = R.decidedTick, oh = events(R.history, 'OVERHEAT').filter(e => e.tick < gd);
  T('level 3 demo: L1 and L2 are both lured into overheating, then the grid is cut, scenario ' + sc,
    R.outcome === 'GRID' && oh.some(e => e.subject === 1) && oh.some(e => e.subject === 2) && !R.history[R.endTick].grid.nodes[4].revealed, 'gridDown@' + gd + ' overheats=' + oh.map(e => 'L' + e.subject + '@' + e.tick).join(','));
}

// 5) 电闸：主电网任意时刻最多 2 座激光塔接通
let maxOn = 0, anyTwo = false;
for (const s of A1) { let on = 0; for (const n of s.grid.nodes) if (n.type === 'laser' && n.laser.on) on++; if (on > maxOn) maxOn = on; if (on === 2) anyTwo = true; }
T('never more than 2 towers switched on (100 power / 40 per tower)', maxOn === 2 && anyTwo, 'max=' + maxOn);

// 6) 过热：连射 80 ticks（4 秒）熄火，60 ticks（3 秒）后恢复
const HO = OD.runSim(OD.buildWorld(3, 'B', {}), OD.normalizeCommands({ launches: [L(1, 70, 0.3, -25, 0)], keyframes: [{ podId: 1, tick: 60, action: 'FLARE' }] }), 400);
const ov = events(HO, 'OVERHEAT')[0];
if (!ov) T('overheat timing', false, 'no OVERHEAT event in fixture');
else {
  let run = 0; for (let t = ov.tick; t > 0 && HO[t].grid.nodes[ov.subject].laser.firing; t--) run++;
  let down = 0; for (let t = ov.tick; t < HO.length && HO[t].grid.nodes[ov.subject].laser.overheat > 0; t++) down++;
  const cooled = HO[ov.tick + 60].events.some(e => e.type === 'COOLED' && e.subject === ov.subject);
  T('tower overheats after 80 continuous firing ticks, recovers after 60', run === 80 && down === 60 && cooled, 'L' + ov.subject + ' fired=' + run + ' down=' + down);
}

// 7) 废热抛射：动量与质量守恒（关掉引力和激光后应精确成立）。VENT 把内部废热清零；母舱仍在憋气，同一 tick 的热学步会再累加一格
const Z = load({ GM: 0, LASER_DPS: 0 }), HZ = Z.runSim(Z.buildWorld(3, 'B', {}), demo(Z, 3), 203);
const pb = HZ[202].bodies.find(b => b.id === 2), pa = HZ[203].bodies.find(b => b.id === 2), ball = HZ[203].bodies.find(b => b.kind === 'heatball');
const dpx = pa.mass * pa.vx + ball.mass * ball.vx - pb.mass * pb.vx, dpy = pa.mass * pa.vy + ball.mass * ball.vy - pb.mass * pb.vy;
T('VENT conserves momentum and mass, resets inner heat', Math.abs(dpx) < 1e-12 && Math.abs(dpy) < 1e-12 && Math.abs(pa.mass + ball.mass - pb.mass) < 1e-12 && pb.innerHeat > 50 && pa.innerHeat === Z.C.SILENT_FILL,
  'dp=(' + dpx.toExponential(1) + ',' + dpy.toExponential(1) + ') recoil dv=' + Math.hypot(pa.vx - pb.vx, pa.vy - pb.vy).toFixed(3) + ' ballHeat=' + ball.heat.toFixed(1));

// 8) 引力：无动力滑行是弯曲弧线，且比能近似守恒
const HG = OD.runSim(OD.buildWorld(3, 'B', {}), OD.normalizeCommands({ launches: [L(1, 270, 0.3, 30, 0)], keyframes: [] }), 200);
const g1 = HG[1].bodies[0], g2 = HG[200].bodies[0];
const E = b => (b.vx * b.vx + b.vy * b.vy) / 2 - C.GM / b.radius, turn = Math.abs(OD.wrapPi(Math.atan2(g2.vy, g2.vx) - Math.atan2(g1.vy, g1.vx))) / D;
T('coasting path curves under gravity, specific energy drift < 1%', g2.alive && turn > 3 && Math.abs((E(g2) - E(g1)) / E(g1)) < 0.01, 'turn=' + turn.toFixed(1) + 'deg drift=' + (Math.abs((E(g2) - E(g1)) / E(g1)) * 100).toFixed(3) + '%');

// 9) AI 零作弊：把弹头真假标签对调，炮塔行为不变
const mid = JSON.parse(JSON.stringify(A1[120])), flip = JSON.parse(JSON.stringify(A1[120]));
for (const b of flip.bodies) { b.payload = b.payload === 'emp' ? 'none' : 'emp'; b.cls = 'x'; }
let x = mid, y = flip, same = true;
for (let i = 0; i < 40; i++) { x = OD.simulateTick(x, demo(OD, 3)); y = OD.simulateTick(y, demo(OD, 3)); if (JSON.stringify(x.grid.nodes) !== JSON.stringify(y.grid.nodes)) same = false; }
T('swapping warhead labels does not change any tower decision', same);
T('doctrine, sense and canSee never read payload / kind / cls', [OD.doctrine, OD.sense, OD.canSee, OD.signalOf].every(f => !/payload|\.kind|\.cls/.test(String(f))));

// 10) 感知危险圈 = 探测公式本身：圈内（且在地平线上）⇔ 被看见
let ringOk = true, ringN = 0;
const sn = OD.buildWorld(2, 'B', {}).grid.nodes[1];
for (const heat of [3, 10, 30, 100]) for (const lit of [false, true]) for (let r = 0.2; r < 6; r += 0.13) for (const da of [-60, -20, 0, 35, 80]) {
  const a = sn.angle + da * D, b = { x: sn.x + r * Math.cos(a), y: sn.y + r * Math.sin(a), heat, rcs: 10, lit };
  const above = (b.x - sn.x) * sn.x + (b.y - sn.y) * sn.y > 0, inRing = r <= OD.detectRadius(b);
  ringN++; if ((OD.canSee(sn, b, 0) > 0) !== (above && inRing)) ringOk = false;
}
T('danger ring: seen <=> inside detectRadius and above the horizon (' + ringN + ' samples)', ringOk,
  'ring: lit 30 heat ' + OD.detectRadius({ heat: 30, rcs: 10, lit: true }).toFixed(2) + 'R, shadow ' + OD.detectRadius({ heat: 30, rcs: 10, lit: false }).toFixed(2) + 'R, silent in shadow ' + OD.detectRadius({ heat: 3, rcs: 10, lit: false }).toFixed(2) + 'R');

// 11) 诚实预演：遮蔽后的世界不含罩内信息；闯入未知伪装罩之前预演与实战逐位相同
const mA = OD.maskWorld(OD.buildWorld(3, 'A', {})), mB = OD.maskWorld(OD.buildWorld(3, 'B', {}));
T('masked world carries no cloak content; scenarios A and B look identical to the planner', mA.grid.nodes[4].content === null && JSON.stringify(mA) === JSON.stringify(mB));
const blind = OD.normalizeCommands({ launches: [L(1, 205, 0.4, 0, 0), L(2, 180, 0.35, 12, 0)], keyframes: [] });
for (const sc of ['A', 'B']) {
  const pre = OD.runSim(OD.maskWorld(OD.buildWorld(3, sc, {})), blind, 300), real = OD.runSim(OD.buildWorld(3, sc, {}), blind, 300);
  const hz = events(pre, 'BLIND_ENTER')[0].tick; let diff = -1;
  for (let t = 0; t <= 300; t++) if (OD.observable(pre[t]) !== OD.observable(real[t])) { diff = t; break; }
  T('preview == real until the determinism horizon, scenario ' + sc, hz > 0 && diff === hz && OD.hashRange(pre, 0, hz - 1) === OD.hashRange(real, 0, hz - 1), 'horizon@' + hz + ' firstDiff@' + diff);
}
const PM = OD.runMission(OD.maskWorld(OD.buildWorld(3, 'A', {})), demo(OD, 3));
T('no blind entry -> preview and real are bit-identical for the whole mission', PM.endTick === M3.endTick && OD.hashRange(PM.history, 0, PM.endTick) === OD.hashRange(H3, 0, M3.endTick), OD.hashRange(H3, 0, M3.endTick));

// 12) BURN / 憋气爆表
const ZB = load({ GM: 0, LASER_DPS: 0 });
const HB = ZB.runSim(ZB.buildWorld(3, 'B', {}), ZB.normalizeCommands({ launches: [L(1, 270, 0.3, 0, 0)], keyframes: [{ podId: 1, tick: 20, action: 'BURN', arg: 90 * D }] }), 21);
const bb = HB[20].bodies[0], ba = HB[21].bodies[0], bdv = Math.hypot(ba.vx - bb.vx, ba.vy - bb.vy), along = (ba.vx - bb.vx) * bb.vx + (ba.vy - bb.vy) * bb.vy;
T('BURN: dv = impulse / mass, perpendicular to heading at +90 deg, exhaust heats the hull', Math.abs(bdv - C.BURN_IMPULSE / bb.mass) < 1e-12 && Math.abs(along) < 1e-12 && ba.heat > bb.heat + 50 && ba.burns === 0, 'dv=' + bdv.toFixed(3) + ' heat ' + bb.heat.toFixed(0) + ' -> ' + ba.heat.toFixed(0));
const HM = OD.runSim(OD.buildWorld(3, 'B', {}), OD.normalizeCommands({ launches: [L(2, 180, 0.2, 60, 0)], keyframes: [{ podId: 2, tick: 10, action: 'SILENT' }] }), 140);
const md = events(HM, 'MELTDOWN')[0], mb = md ? HM[md.tick].bodies[0] : null;
T('holding breath for 80 ticks forces a meltdown: exposed at 130 heat, hull damaged, silent locked', !!md && md.tick === 90 && mb.silent === false && mb.heat === C.MELTDOWN_HEAT && mb.integrity === 45 && mb.silentLock === C.MELTDOWN_LOCK && HM[89].bodies[0].heat < 4,
  md ? 'meltdown@' + md.tick + ' heat ' + HM[89].bodies[0].heat.toFixed(1) + ' -> ' + mb.heat : 'no MELTDOWN');

// 13) 动作珠注册表：Keyframe 只有 { podId, tick, action, arg }；未登记的动作被丢弃
const nk = OD.normalizeCommands({ launches: [], keyframes: [{ id: 7, podId: 2, tick: 5, action: 'VENT', arg: 1, slot: 'x' }, { podId: 2, tick: 5, action: 'WARP' }, { podId: 2, tick: 5, action: 'SILENT' }] }).keyframes;
T('keyframes are normalized to {podId,tick,action,arg}; unknown actions dropped; same-tick order fixed by the registry', nk.length === 2 && nk.every(k => Object.keys(k).join() === 'podId,tick,action,arg') && nk[0].action === 'SILENT' && Object.keys(OD.ACTIONS).join() === 'SILENT,FLARE,BURN,VENT,SPLIT' && Object.isFrozen(OD.ACTIONS));

// 14) 弹道落点：不改状态；无防御时与真实落点一致；与发射方位角无关（旋转对称）
const w1 = OD.buildWorld(1, 'B', {}), wb = JSON.stringify(w1), bl = OD.ballistic(w1, demo(OD, 1), 2), hit1 = events(M1.history, 'EMP_HIT')[0];
const rot = OD.ballistic(w1, OD.compilePlan({ launches: { 2: { deg: 150 + 77, speed: 0.3, aim: -15, tick: 0 } }, keyframes: [] }, 1), 2);
T('ballistic(): pure, equals the real impact when nothing shoots, and rotates 1:1 with the launch angle', JSON.stringify(w1) === wb && bl.type === 'GROUND' && bl.angle === hit1.cause.angle && bl.tick === hit1.tick && Math.abs(OD.wrapPi(rot.angle - bl.angle - 77 * D)) < 1e-9,
  'lands ' + (bl.angle / D).toFixed(2) + ' deg @' + bl.tick);

// 15) 解空间（粗网格，求解器与界面磁吸共用同一个 ballistic）
const cache = {}, S1 = make(OD, 1, cache), S2 = make(OD, 2, cache), S3 = make(OD, 3, cache);
const naked = [], silent = [], vent2 = [], solo3 = [];
for (let deg = 0; deg < 360; deg += 10) for (const sp of [0.2, 0.3, 0.45]) { naked.push({ deg, sp }); for (let s = 0; s <= 240; s += 20) silent.push({ deg, sp, S: s }); }
for (let deg = 150; deg <= 210; deg += 10) for (const side of [90, -90]) for (let V = 50; V <= 130; V += 10) vent2.push({ deg, sp: 0.45, S: V - 70, V, side });
for (let deg = 0; deg < 360; deg += 15) for (const sp of [0.3, 0.45]) { solo3.push({ deg, sp }); for (const s of [0, 40, 80]) { solo3.push({ deg, sp, S: s }); for (const side of [90, -90]) solo3.push({ deg, sp, S: s, V: s + 60, side }); } }
const n1 = S1.sweep(naked);
T('level 1: bare shots win from a wide arc of launch angles', n1.wins.length >= 40 && new Set(n1.wins.map(w => w.deg)).size >= 14, n1.wins.length + '/' + n1.n + ' wins from ' + new Set(n1.wins.map(w => w.deg)).size + ' launch angles');
const n2 = S2.sweep(naked), s2 = S2.sweep(silent), n2off = [-6, -3, 3, 6].map(off => S2.sweep(naked, { off }).wins.length);
T('level 2: no bare shot wins from ANY launch angle (incl. 210 deg), centred or off-centre', n2.wins.length === 0 && n2.n >= 50 && n2off.every(v => v === 0) && S2.sweep([0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45].map(sp => ({ deg: 210, sp }))).wins.length === 0, '0/' + n2.n + ' ; off-centre ' + n2off.join(','));
T('level 2: holding breath alone never wins either', s2.wins.length === 0 && s2.n >= 600, '0/' + s2.n);
const v2 = S2.sweep(vent2), win = {}; for (const w of v2.wins) (win[w.deg + '/' + w.side] = win[w.deg + '/' + w.side] || []).push(w.V);
const widest = Math.max(...Object.values(win).map(v => v.length));
T('level 2: silent + side vent wins with a wide timing window (>= 2 s of vent times for one launch)', v2.wins.length >= 40 && widest >= 5, v2.wins.length + '/' + v2.n + ' wins; widest window ' + widest + ' steps of 0.5 s');
const o3 = S3.sweep(solo3);
T('level 3: a lone assassin never survives (bare / silent / silent+vent)', o3.wins.length === 0 && o3.n >= 200, '0/' + o3.n);
let duoN = 0, duoW = 0;
for (const cfg of [{ deg: 180, sp: 0.45, S: 50, V: 110, side: 90 }, { deg: 170, sp: 0.45, S: 50, V: 110, side: 90 }, { deg: 190, sp: 0.45, S: 50, V: 126, side: 90 }, { deg: 180, sp: 0.45, S: 20, V: 80, side: 90 }])
  for (const sol of S3.solveAims(cfg, 105)) for (const dc of require('./solve').DECOYS) for (const dl of [0, 20, 40, 60, 80, 100]) { duoN++; if (S3.evalPlan(S3.plan(cfg, sol.aim, dl, dc)).win) duoW++; }
T('level 3: decoy + assassin has many distinct solutions', duoW >= 10, duoW + '/' + duoN + ' wins');

// 16) 搜刮与结算：纯函数；未知伪装罩花 1 发才揭晓；金库 2 发
const end3 = sc => OD.runMission(OD.buildWorld(3, sc, {}), demo(OD, 3));
const RA = end3('A'), RB = end3('B'), wA = RA.history[RA.endTick], wB = RB.history[RB.endTick], h0 = OD.harvestInit(3), h0s = JSON.stringify(h0);
const oA = OD.harvestOptions(wA, h0), hA = OD.harvestApply(wA, h0, 4), hB = OD.harvestApply(wB, h0, 4), hB2 = OD.harvestApply(wB, OD.harvestApply(wB, hB, 0), 4), hB3 = OD.harvestApply(wB, hB, 4);
T('harvest: the unrevealed cloak is "unknown" in both scenarios until one shot is spent on it', JSON.stringify(oA) === JSON.stringify(OD.harvestOptions(wB, h0)) && oA[4].kind === 'unknown' && oA[4].cost === 1 && JSON.stringify(h0) === h0s);
T('harvest: A = trap destroyed for +30; B = vault needs 2 more shots, unaffordable after also flattening the substation', hA.used === 1 && hA.destroyed[4] && hA.funds === 30 && hB.used === 1 && !hB.destroyed[4] && OD.harvestOptions(wB, hB)[4].cost === 2 && hB2.used === 2 && hB2.plugins === 0 && hB3.used === 3 && hB3.plugins === 1 && !hB3.subDown);
const st = OD.settle(3, RB.history, 'GRID', hB3), st2 = OD.settle(3, RB.history, 'GRID', OD.harvestApply(wB, h0, 0)), stF = OD.settle(2, OD.runMission(OD.buildWorld(2, 'B', {}), OD.compilePlan(LV[1].start, 2)).history, 'FAIL', null);
T('settle: looting the vault without flattening the substation is not a pass; failure grades F', !st.pass && st.plugins === 1 && st2.pass && st2.funds > 0 && stF.grade === 'F' && !stF.pass && LV.map(l => l.quota).join() === '2,3,3,3,3', 'vault-only score ' + st.score + ' / substation-only score ' + st2.score + ' grade ' + st2.grade);

require('./test-m2')(OD, T, load);
require('./test-m25')(OD, T); require('./test-m3')(OD, T);

console.log('DONE pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);

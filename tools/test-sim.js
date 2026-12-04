// 模拟核心的 Node 端断言。直接从 index.html 抽取 <script id="sim-core"> 求值，不复制代码。
// 用法: node tools/test-sim.js
const load = require('./load-sim');
const OD = load(), C = OD.C, D = OD.D2R;
let pass = 0, fail = 0;
function T(name, ok, info) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' :: ' + info : '')); }
function L(M, podId, deg, sp, aim, tick) { const a = deg * D, h = a + Math.PI + aim * D; return { podId, tick: tick || 0, angle: a, vx: sp * Math.cos(h), vy: sp * Math.sin(h) }; }
function demo(M) {
  return M.normalizeCommands({ launches: [L(M, 1, 70, 0.3, -25, 0), L(M, 2, 180, 0.45, 23.2, 92)],
    keyframes: [{ podId: 1, tick: 60, action: 'FLARE' }, { podId: 2, tick: 142, action: 'SILENT' }, { podId: 2, tick: 202, action: 'VENT', arg: 90 * D }] });
}
function events(H, type) { const out = []; for (const s of H) for (const e of s.events) if (e.type === type) out.push(e); return out; }

// 1) 时间基准
T('20 TPS, 200 ticks per 10 s slice', C.TPS === 20 && C.SLICE_TICKS === 200 && Math.abs(C.SLICE_TICKS * C.DT - 10) < 1e-12);

// 2) 确定性与纯函数
const A1 = OD.runSim(OD.buildWorld('A', {}), demo(OD), 600), A2 = OD.runSim(OD.buildWorld('A', {}), demo(OD), 600);
T('same input twice -> identical 600-tick hash', OD.hashRange(A1, 0, 600) === OD.hashRange(A2, 0, 600), OD.hashRange(A1, 0, 600));
const s0 = A1[100], before = JSON.stringify(s0); OD.simulateTick(s0, demo(OD));
T('simulateTick does not mutate its input', JSON.stringify(s0) === before);
let src = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8').match(/<script id="sim-core">([\s\S]*?)<\/script>/)[1];
src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
T('sim core has no RNG, clock or DOM access', !/Math\.random|Date\.|performance\.|document\.|requestAnimationFrame|setTimeout/.test(src));

// 3) 示范解：两座被诱骗的塔先后过热，随后在切片 2 切断电网；两个剧本都成立，且不靠探明伪装罩
for (const sc of ['A', 'B']) {
  const H = OD.runSim(OD.buildWorld(sc, {}), demo(OD), 400), last = H[400], gd = last.gridDownTick;
  const oh = events(H, 'OVERHEAT').filter(e => e.tick < gd);
  T('demo: L1 and L2 both overheat, then the grid is cut in slice 2, scenario ' + sc,
    gd > 200 && gd <= 400 && oh.some(e => e.subject === 1) && oh.some(e => e.subject === 2) && !last.grid.nodes[4].revealed,
    'gridDown@' + gd + ' overheats=' + oh.map(e => 'L' + e.subject + '@' + e.tick).join(','));
}

// 4) 电闸：主电网任意时刻最多 2 座激光塔接通
let maxOn = 0, anyTwo = false;
for (const s of A1) { let on = 0; for (const n of s.grid.nodes) if (n.type === 'laser' && n.laser.on) on++; if (on > maxOn) maxOn = on; if (on === 2) anyTwo = true; }
T('never more than 2 towers switched on (100 power / 40 per tower)', maxOn === 2 && anyTwo, 'max=' + maxOn);

// 5) 过热：连射 80 ticks（4 秒）熄火，60 ticks（3 秒）后恢复
const HO = OD.runSim(OD.buildWorld('B', {}), OD.normalizeCommands({ launches: [L(OD, 1, 70, 0.3, -25, 0)], keyframes: [{ podId: 1, tick: 60, action: 'FLARE' }] }), 400);
const ov = events(HO, 'OVERHEAT')[0];
if (!ov) T('overheat timing', false, 'no OVERHEAT event in fixture');
else {
  let run = 0; for (let t = ov.tick; t > 0 && HO[t].grid.nodes[ov.subject].laser.firing; t--) run++;
  let down = 0; for (let t = ov.tick; t < HO.length && HO[t].grid.nodes[ov.subject].laser.overheat > 0; t++) down++;
  const cooled = HO[ov.tick + 60].events.some(e => e.type === 'COOLED' && e.subject === ov.subject);
  T('tower overheats after 80 continuous firing ticks, recovers after 60', run === 80 && down === 60 && cooled, 'L' + ov.subject + ' fired=' + run + ' down=' + down);
}

// 6) 废热抛射：动量与质量守恒（关掉引力和激光后应精确成立）。
//    VENT 把内部废热清零；母舱仍在憋气，所以同一 tick 的热学步会再累加一格 SILENT_FILL。
const Z = load({ GM: 0, LASER_DPS: 0 }), HZ = Z.runSim(Z.buildWorld('B', {}), demo(Z), 203);
const pb = HZ[202].bodies.find(b => b.id === 2), pa = HZ[203].bodies.find(b => b.id === 2), ball = HZ[203].bodies.find(b => b.kind === 'heatball');
const dpx = pa.mass * pa.vx + ball.mass * ball.vx - pb.mass * pb.vx, dpy = pa.mass * pa.vy + ball.mass * ball.vy - pb.mass * pb.vy;
T('VENT conserves momentum and mass, resets inner heat', Math.abs(dpx) < 1e-12 && Math.abs(dpy) < 1e-12 && Math.abs(pa.mass + ball.mass - pb.mass) < 1e-12 && pb.innerHeat > 50 && pa.innerHeat === Z.C.SILENT_FILL,
  'dp=(' + dpx.toExponential(1) + ',' + dpy.toExponential(1) + ') innerHeat ' + pb.innerHeat + ' -> ' + pa.innerHeat + ' recoil dv=' + Math.hypot(pa.vx - pb.vx, pa.vy - pb.vy).toFixed(3) + ' ballHeat=' + ball.heat.toFixed(1));

// 7) 引力：无动力滑行是弯曲弧线，且比能近似守恒
const HG = OD.runSim(OD.buildWorld('B', {}), OD.normalizeCommands({ launches: [L(OD, 1, 270, 0.3, 30, 0)], keyframes: [] }), 200);
const g1 = HG[1].bodies[0], g2 = HG[200].bodies[0];
const E = b => (b.vx * b.vx + b.vy * b.vy) / 2 - C.GM / b.radius, turn = Math.abs(OD.wrapPi(Math.atan2(g2.vy, g2.vx) - Math.atan2(g1.vy, g1.vx))) / D;
T('coasting path curves under gravity, specific energy drift < 1%', g2.alive && turn > 3 && Math.abs((E(g2) - E(g1)) / E(g1)) < 0.01, 'turn=' + turn.toFixed(1) + 'deg drift=' + (Math.abs((E(g2) - E(g1)) / E(g1)) * 100).toFixed(3) + '%');

// 8) AI 零作弊：把弹头真假标签对调，炮塔行为不变
const mid = JSON.parse(JSON.stringify(A1[120])), flip = JSON.parse(JSON.stringify(A1[120]));
mid.grid.edges = flip.grid.edges = A1[120].grid.edges;
for (const b of flip.bodies) { b.payload = b.payload === 'emp' ? 'none' : 'emp'; b.cls = 'x'; }
let x = mid, y = flip, same = true;
for (let i = 0; i < 40; i++) { x = OD.simulateTick(x, demo(OD)); y = OD.simulateTick(y, demo(OD)); if (JSON.stringify(x.grid.nodes) !== JSON.stringify(y.grid.nodes)) same = false; }
T('swapping warhead labels does not change any tower decision', same);
T('doctrine and sense take contacts/bodies, never payload', !/payload|\.kind|\.cls/.test(String(OD.doctrine)) && !/payload|\.kind|\.cls/.test(String(OD.sense)));

// 9) 诚实预演：遮蔽后的世界不含罩内信息；两个剧本的预演逐位相同
const mA = OD.maskWorld(OD.buildWorld('A', {})), mB = OD.maskWorld(OD.buildWorld('B', {}));
T('masked world carries no cloak content', mA.grid.nodes[4].content === null && JSON.stringify(mA) === JSON.stringify(mB));
const blind = OD.normalizeCommands({ launches: [L(OD, 1, 205, 0.4, 0, 0), L(OD, 2, 180, 0.35, 12, 0)], keyframes: [] });
for (const sc of ['A', 'B']) {
  const pre = OD.runSim(OD.maskWorld(OD.buildWorld(sc, {})), blind, 300), real = OD.runSim(OD.buildWorld(sc, {}), blind, 300);
  const hz = events(pre, 'BLIND_ENTER')[0].tick; let diff = -1;
  for (let t = 0; t <= 300; t++) if (OD.observable(pre[t]) !== OD.observable(real[t])) { diff = t; break; }
  T('preview == real until the determinism horizon, scenario ' + sc, hz > 0 && diff === hz && OD.hashRange(pre, 0, hz - 1) === OD.hashRange(real, 0, hz - 1), 'horizon@' + hz + ' firstDiff@' + diff);
}
const pA = OD.runSim(OD.maskWorld(OD.buildWorld('A', {})), demo(OD), 200), rA = OD.runSim(OD.buildWorld('A', {}), demo(OD), 200);
T('no blind entry -> preview and real are bit-identical for the whole slice', OD.hashRange(pA, 0, 200) === OD.hashRange(rA, 0, 200), OD.hashRange(rA, 0, 200));

// 10) BURN：Δv = 冲量 / 质量，方向相对当前航向；喷口升温暴露
const ZB = load({ GM: 0, LASER_DPS: 0 });
const HB = ZB.runSim(ZB.buildWorld('B', {}), ZB.normalizeCommands({ launches: [L(ZB, 1, 270, 0.3, 0, 0)], keyframes: [{ podId: 1, tick: 20, action: 'BURN', arg: 90 * D }] }), 21);
const bb = HB[20].bodies[0], ba = HB[21].bodies[0], bdv = Math.hypot(ba.vx - bb.vx, ba.vy - bb.vy), along = (ba.vx - bb.vx) * bb.vx + (ba.vy - bb.vy) * bb.vy;
T('BURN: dv = impulse / mass, perpendicular to heading at +90 deg, exhaust heats the hull', Math.abs(bdv - C.BURN_IMPULSE / bb.mass) < 1e-12 && Math.abs(along) < 1e-12 && ba.heat > bb.heat + 50 && ba.burns === 0,
  'dv=' + bdv.toFixed(3) + ' heat ' + bb.heat.toFixed(0) + ' -> ' + ba.heat.toFixed(0));

// 11) 憋气爆表：静默 80 ticks（4 秒）后强制泄漏暴露、扣结构、锁定静默
const HM = OD.runSim(OD.buildWorld('B', {}), OD.normalizeCommands({ launches: [L(OD, 2, 180, 0.2, 60, 0)], keyframes: [{ podId: 2, tick: 10, action: 'SILENT' }] }), 140);
const md = events(HM, 'MELTDOWN')[0], mb = md ? HM[md.tick].bodies[0] : null;
T('holding breath for 80 ticks forces a meltdown: exposed at 130 heat, hull damaged, silent locked', !!md && md.tick === 90 && mb.silent === false && mb.heat === C.MELTDOWN_HEAT && mb.integrity === 45 && mb.silentLock === C.MELTDOWN_LOCK && HM[89].bodies[0].heat < 4,
  md ? 'meltdown@' + md.tick + ' heat ' + HM[89].bodies[0].heat.toFixed(1) + ' -> ' + mb.heat + ' hull=' + mb.integrity : 'no MELTDOWN');

console.log('DONE pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);

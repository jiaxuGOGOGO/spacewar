// M2.5 原型选秀（秒级，小样本）：node tools/proto-m25.js
// 候选：第 5 关地形 ① 公转小卫星 ② 策反主炮；第二件插件 P1 分导子母弹头 / P2 受激热电膜 / P3 动量交换索（对照：逆向棱镜）。
// 所有数字都来自 index.html 的同一个 simulateTick（经 proto-m25-core.js 在内存里打补丁），index.html 不改。
// 读数注意：样本是手挑的小网格（每格几十局），只用来证伪「有没有作用 / 有没有帮倒忙」，不是胜率估计。
const T0 = Date.now(), load = require('./proto-m25-core'), OD = load(), C = OD.C, D = OD.D2R, BASE = require('./load-sim')();
let RUNS = 0, LAP = Date.now();
const lap = () => { const t = ((Date.now() - LAP) / 1000).toFixed(1) + 's'; LAP = Date.now(); return t; };
const out = function () { console.log(Array.prototype.join.call(arguments, ' ')); };
const ratio = (a, b) => a + '/' + b + (b ? '（' + Math.round(100 * a / b) + '%）' : '');

/* ---------- 工具：与 simulateTick 逐位一致的纯轨迹（行星 + 卫星引力、VENT / BURN / SPLIT 冲量） ---------- */
function traj(O, L, imp, moon) {
  const C = O.C; let x = C.R_ORBIT * Math.cos(L.angle), y = C.R_ORBIT * Math.sin(L.angle), vx = L.vx, vy = L.vy, m = 10;
  const sp = Math.sqrt(vx * vx + vy * vy); if (sp > C.V_MAX) { vx *= C.V_MAX / sp; vy *= C.V_MAX / sp; }
  for (let T = L.tick + 1; T <= C.MAX_TICKS; T++) {
    for (const k of imp) if (k.tick === T - 1) {
      const hd = Math.atan2(vy, vx) + k.arg, ux = Math.cos(hd), uy = Math.sin(hd);
      if (k.type === 'BURN') { const dv = C.BURN_IMPULSE / m; vx += Math.cos(hd) * dv; vy += Math.sin(hd) * dv; }
      else if (k.type === 'SPLIT') { vx -= ux * C.MIRV_V * C.MIRV_MASS / m; vy -= uy * C.MIRV_V * C.MIRV_MASS / m; m -= C.MIRV_MASS; }
      else if (k.type === 'VENT') { vx -= ux * C.VENT_EJECT_V * C.BALL_MASS / m; vy -= uy * C.VENT_EJECT_V * C.BALL_MASS / m; m -= C.BALL_MASS; }
    }
    const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r); let ax = g * x, ay = g * y, M = null;
    if (moon) { M = O.moonPos(moon, T); const mx = x - M.x, my = y - M.y, m2 = mx * mx + my * my, mg = -moon.gm / (m2 * Math.sqrt(m2)); ax += mg * mx; ay += mg * my; }
    vx += ax * C.DT; vy += ay * C.DT; x += vx * C.DT; y += vy * C.DT;
    if (M && (x - M.x) * (x - M.x) + (y - M.y) * (y - M.y) <= M.size * M.size) return { type: 'MOON' };
    const rr = Math.sqrt(x * x + y * y);
    if (rr <= C.R_PLANET) return { type: 'GROUND', angle: Math.atan2(y, x), tick: T };
    if (rr > C.R_BOUNDS) return { type: 'ESCAPE' };
  }
  return { type: 'NONE' };
}
/** 让刺客舱落在 targetDeg 的瞄准角（2° 粗扫 + 线性插值；冲量与卫星都算进去） */
function solve(O, P, lv, targetDeg, moon) {
  const res = [], want = targetDeg * D; let prev = null;
  for (let aim = -70; aim <= 70; aim += 2) {
    const Q = JSON.parse(JSON.stringify(P)); Q.launches[2].aim = aim; const c = O.compilePlan(Q, lv), L = c.launches.find(l => l.podId === 2);
    const r = traj(O, L, c.keyframes.filter(k => k.podId === 2).map(k => ({ tick: k.tick, type: k.action, arg: k.arg })), moon);
    const e = r.type === 'GROUND' ? O.wrapPi(r.angle - want) : null;
    if (e !== null && prev && prev.e !== null && Math.abs(e) < 0.5 && Math.abs(prev.e) < 0.5 && e * prev.e <= 0 && e !== prev.e) res.push(prev.aim + 2 * prev.e / (prev.e - e));
    prev = { aim, e };
  }
  return res;
}
/** 早停对战：断网 / EMP 全失即停。hook(s) 每 tick 调一次 */
function fight(O, world, P, lv, hook) {
  const cmds = O.compilePlan(P, lv); let s = world; RUNS++;
  while (s.tick < O.C.MAX_TICKS && s.gridDownTick < 0 && (s.tick < 2 || O.empCapable(s, cmds))) { s = O.simulateTick(s, cmds); if (hook) hook(s); }
  return s.gridDownTick > 0;
}
const evs = (acc) => (s) => { for (const e of s.events) acc[e.type] = (acc[e.type] || 0) + 1; };

/* ---------- 0) 惰性校验 + 代码增量 ---------- */
let inert = 0;
for (const n of [1, 2, 3, 4]) for (const sc of n === 4 ? ['TSV', 'STV'] : ['A', 'B']) {
  const P = BASE.LEVELS[n - 1].demo, a = BASE.runMission(BASE.buildWorld(n, sc, {}), BASE.compilePlan(P, n)), b = OD.runMission(OD.buildWorld(n, sc, {}), OD.compilePlan(P, n));
  if (BASE.hashRange(a.history, 0, a.endTick) === OD.hashRange(b.history, 0, b.endTick)) inert++;
}
const cost = load.lineCost();
out('§0 补丁惰性：前四关示范局 8 局整场哈希与 index.html 相同 ' + inert + '/8 · 核心增量行数 ' + JSON.stringify(cost));

/* ---------- 1) 地形 ①：公转小卫星（遮挡 / 微引力 / 撞毁）。同一批计划，卫星「挡视线」开 vs 关 ---------- */
const LM = { id: 5, pods: [2], quota: 3, grades: [0, 0, 0, 0], nodes: [{ type: 'substation', deg: 180 }, { type: 'laser', deg: 155 }, { type: 'laser', deg: 205 }], edges: [[0, 1], [0, 2]] };
for (const [mr, sz] of [[1.5, 0.45], [2.6, 0.3]]) {
  const r = { n: 0, naked: 0, nakedN: 0, on: 0, off: 0, up: 0, down: 0, crash: 0 };
  for (let ph = 0; ph < 360; ph += 90) for (const deg of [165, 180, 195]) for (const kind of ['naked', 'sv']) {
    const kf = kind === 'naked' ? [] : [{ id: 1, podId: 2, tick: 50, action: 'SILENT', arg: 0 }].concat(kind === 'sv' ? [{ id: 2, podId: 2, tick: 115, action: 'VENT', arg: 90 * D }] : []);
    const moon = { r: mr, a0: ph * D, size: sz, gm: 0.004 }, P = { launches: { 2: { deg, speed: 0.45, aim: 0, tick: 0 } }, keyframes: kf };
    for (const aim of solve(OD, P, LM, 180, moon).slice(0, 1)) {
      P.launches[2].aim = aim; r.n++;
      const run = (m) => { const w = OD.buildWorld(LM, 'B', {}), e = {}; w.moon = m; const ok = fight(OD, w, P, LM, evs(e)); return { ok, hit: !!e.MOON_HIT }; };
      const a = run(moon), b = run(Object.assign({}, moon, { opaque: false }));
      if (kind === 'naked') { r.nakedN++; if (a.ok) r.naked++; }
      if (a.ok) r.on++; if (b.ok) r.off++; if (a.ok && !b.ok) r.up++; if (!a.ok && b.ok) r.down++; if (a.hit) r.crash++;
    }
  }
  out('§1 卫星 r=' + mr + 'R 半径 ' + sz + 'R × 4 个相位：解出的打法 ' + r.n + ' 局 · 裸射胜 ' + ratio(r.naked, r.nakedN) + ' · 挡视线开 胜 ' + r.on + ' / 关 胜 ' + r.off +
    '（遮挡救活 ' + r.up + '、害死 ' + r.down + '）· 撞卫星 ' + r.crash + ' [' + lap() + ']');
}

/* ---------- 2) 地形 ②：策反主炮 ---------- */
let horizon = 0, pairs = 0;                         // 球面上任意两点：B 在 A 的地平线之上 ⇔ (B−A)·A > 0；|A|=|B|=1 时恒 = cosθ − 1 ≤ 0
for (let a = 0; a < 360; a += 3) for (let b = 0; b < 360; b += 3) { if (a === b) continue; pairs++; const A = [Math.cos(a * D), Math.sin(a * D)], B = [Math.cos(b * D), Math.sin(b * D)]; if ((B[0] - A[0]) * A[0] + (B[1] - A[1]) * A[1] > 1e-12) horizon++; }
const LH = { id: 5, pods: [1, 2], quota: 3, grades: [0, 0, 0, 0], nodes: [{ type: 'substation', deg: 180 }, { type: 'laser', deg: 162 }, { type: 'laser', deg: 198 }, { type: 'laser', deg: 144 }, { type: 'laser', deg: 216 }, { type: 'gun', deg: 120 }], edges: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]] };
const hackRow = (through, blind) => {
  const H = load({ hack: true, C: Object.assign({ HACK_THROUGH: through }, blind ? { DETECT_THRESH: 1e9 } : {}) }), r = { n: 0, hack: 0, win: 0, core: 0 };
  for (let deg = 90; deg <= 150; deg += 15) for (const sp of [0.3, 0.45]) for (const dec of [null, { deg: 60, F: 30 }]) {
    const P = { launches: { 2: { deg, speed: sp, aim: 0, tick: dec ? 40 : 0 } }, keyframes: [] };
    if (dec) { P.launches[1] = { deg: dec.deg, speed: 0.4, aim: 0, tick: 0 }; P.keyframes.push({ id: 1, podId: 1, tick: dec.F, action: 'FLARE', arg: 0 }); }
    for (const aim of solve(H, P, LH, 120, null)) { P.launches[2].aim = aim; r.n++; const e = {}; if (fight(H, H.buildWorld(LH, 'B', {}), P, LH, evs(e))) r.win++; if (e.HACKED) r.hack++; if (e.GUNNED) r.core++; }
  }
  return '瞄准主炮 ' + r.n + ' 局 · 策反成功 ' + r.hack + ' · 主炮打掉设施 ' + r.core + ' 局 · 断网 ' + r.win;
};
out('§2 策反主炮：球面上 ' + pairs + ' 对地表点里，一点在另一点地平线之上的 ' + horizon + ' 对（地表炮永远打不到别的地表设施）');
out('    遵守地平线（HACK_THROUGH=0）· 真实防御：' + hackRow(0, false));
out('    遵守地平线 · 塔全瞎（只验补丁）：' + hackRow(0, true));
out('    允许穿地平线（新特判）· 塔全瞎：' + hackRow(1, true));
out('    允许穿地平线 · 真实防御：' + hackRow(1, false) + ' [' + lap() + ']');

/* ---------- 3) 插件 · 第 4 关猎杀窄窗（STV / VTS）：定格那一拍的最后一击，刺客舱挂各插件 ---------- */
function land(x, y, vx, vy) { for (let t = 0; t < 600; t++) { const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r); vx += g * x * C.DT; vy += g * y * C.DT; x += vx * C.DT; y += vy * C.DT; const rr = Math.sqrt(x * x + y * y); if (rr <= 1) return Math.atan2(y, x); if (rr > C.R_BOUNDS) return null; } return null; }
const demo4 = OD.LEVELS[3].demo;
function hunt(deck, alert) {
  const c = OD.compilePlan(demo4, 4); let s0 = OD.buildWorld(4, deck, { alert }); while (!s0.events.some(e => e.type === 'REVEAL' && e.cause.why === 'CABLE')) s0 = OD.simulateTick(s0, c);
  const t0 = s0.tick, a = s0.bodies.find(b => b.id === 2), core = OD.coreOf(s0.grid.nodes), hd = Math.atan2(a.vy, a.vx), res = {};
  const go = (kfs, plug, e) => { const p = JSON.parse(JSON.stringify(demo4)); for (const k of kfs) p.keyframes.push(k); const s = OD.cloneState(s0); if (plug) Object.assign(s.bodies.find(b => b.id === 2), OD.PLUGINS[plug].stats); return fight(OD, s, p, 4, e ? evs(e) : null); };
  const near = (L, tol) => L !== null && Math.abs(OD.wrapPi(L - core.angle)) <= tol;
  for (const plug of ['none', 'prism', 'mirv', 'ablate', 'tether']) {
    let win = 0; const e = {};
    for (let deg = -180; deg < 180; deg += 2) {
      const dv = C.BURN_IMPULSE / a.mass, bvx = a.vx + Math.cos(hd + deg * D) * dv, bvy = a.vy + Math.sin(hd + deg * D) * dv, kf = { id: 9, podId: 2, tick: t0, action: 'BURN', arg: deg * D };
      if (plug === 'mirv') {                       // 点火同一拍分导，分导方向 45° 一档；母舱或子弹头的纯弹道落进核心 ±7° 才跑完整模拟
        const h2 = Math.atan2(bvy, bvx), M = a.mass, mb = C.MIRV_MASS, k = C.MIRV_V * (M - mb) / M;
        for (let sd = -180; sd < 180; sd += 45) {
          const ux = Math.cos(h2 + sd * D), uy = Math.sin(h2 + sd * D);
          if (!near(land(a.x, a.y, bvx - ux * C.MIRV_V * mb / M, bvy - uy * C.MIRV_V * mb / M), C.EMP_ARC) && !near(land(a.x + ux * 0.03, a.y + uy * 0.03, bvx + ux * k, bvy + uy * k), C.EMP_ARC)) continue;
          if (go([kf, { id: 10, podId: 2, tick: t0, action: 'SPLIT', arg: sd * D }], 'mirv')) { win++; break; }
        }
        continue;
      }
      if (!near(land(a.x, a.y, bvx, bvy), plug === 'ablate' || plug === 'tether' ? 40 * D : C.EMP_ARC)) continue;   // 热电膜 / 交换索可能二次变轨：放宽到 40°
      if (go([kf], plug === 'none' ? null : plug, e)) win++;
    }
    res[plug] = win * 2 + '°' + (plug === 'ablate' ? '（充电 ' + (e.CHARGED || 0) + ' 次）' : plug === 'tether' ? '（触发 ' + (e.TETHER || 0) + ' 次）' : '');
  }
  return res;
}
for (const [deck, alert] of [['STV', false], ['VTS', true]]) {
  const r = hunt(deck, alert);
  out('§3 第 4 关猎杀窗口 ' + deck + (alert ? ' 高警戒' : ' 普通局') + '：不挂 ' + r.none + ' · 棱镜 ' + r.prism + ' · 分导 ' + r.mirv + ' · 热电膜 ' + r.ablate + ' · 交换索 ' + r.tether + ' [' + lap() + ']');
}

/* ---------- 4) 插件 · 第 3 关诱饵 + 刺客（瞄准角把各插件的冲量算进去重新解） ---------- */
const DEC = [{ deg: 70, sp: 0.3, aim: -25, F: 60 }, { deg: 40, sp: 0.3, aim: 20, F: 40 }];
const L3 = {};
for (const plug of ['none', 'prism', 'mirv', 'ablate', 'tether']) {
  let w = 0, n = 0; const e = {};
  for (let deg = 150; deg <= 210; deg += 15) for (const sp of [0.3, 0.45]) for (const side of [90, -90]) for (const dc of DEC) for (const dl of [60]) {
    const P = { launches: { 1: { deg: dc.deg, speed: dc.sp, aim: dc.aim, tick: 0 }, 2: { deg, speed: sp, aim: 0, tick: dl } },
      keyframes: [{ id: 1, podId: 1, tick: dc.F, action: 'FLARE', arg: 0 }, { id: 2, podId: 2, tick: dl + 50, action: 'SILENT', arg: 0 }, { id: 3, podId: 2, tick: dl + 110, action: 'VENT', arg: side * D }] };
    if (plug !== 'none') P.launches[2].plug = plug;
    if (plug === 'mirv') P.keyframes.push({ id: 4, podId: 2, tick: dl + 30, action: 'SPLIT', arg: -side * D });   // 憋气前分导：子弹头带着母舱的外露温度，是第三个被看见的目标
    for (const aim of solve(OD, P, 3, 105, null)) { P.launches[2].aim = aim; n++; if (fight(OD, OD.buildWorld(3, 'B', {}), P, 3, evs(e))) w++; }
  }
  L3[plug] = ratio(w, n) + (plug === 'ablate' ? ' 充电 ' + (e.CHARGED || 0) : plug === 'tether' ? ' 触发 ' + (e.TETHER || 0) : '');
}
out('§4 第 3 关 诱饵+刺客（憋气+侧抛）：' + Object.keys(L3).map(k => ({ none: '不挂', prism: '棱镜', mirv: '分导', ablate: '热电膜', tether: '交换索' })[k] + ' ' + L3[k]).join(' · ') + ' [' + lap() + ']');

/* ---------- 5) 副作用 · 分导在第 4 关「盲打」：不等电缆，刺客直扑两座穹顶中间、一分为二同时砸两座 ---------- */
const blind = [];
/** 分导后两枚弹头的纯弹道落点（与 simulateTick 同一积分格式，只用来筛几何，命中与否以完整对战为准） */
function mirvLand(L, st, sd) {
  let x = C.R_ORBIT * Math.cos(L.angle), y = C.R_ORBIT * Math.sin(L.angle), vx = L.vx, vy = L.vy;
  for (let T = L.tick + 1; T <= st; T++) {
    const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r); vx += g * x * C.DT; vy += g * y * C.DT; x += vx * C.DT; y += vy * C.DT;
    if (x * x + y * y <= 1) return [];
  }
  const M = 10, mb = C.MIRV_MASS, hd = Math.atan2(vy, vx) + sd, ux = Math.cos(hd), uy = Math.sin(hd), k = C.MIRV_V * (M - mb) / M;
  return [land(x, y, vx - ux * C.MIRV_V * mb / M, vy - uy * C.MIRV_V * mb / M), land(x + ux * 0.03, y + uy * 0.03, vx + ux * k, vy + uy * k)];
}
let combos = 0;
for (const [a, b] of [[110, 180], [180, 250]]) {
  let geo = 0; const decks = new Set();
  for (const sp of [0.3, 0.45]) for (const sd of [60, 90, 120]) for (const st of [40, 60, 80]) for (let aim = -30; aim <= 30; aim += 3) {
    combos++;
    const P = { launches: { 2: { deg: (a + b) / 2, speed: sp, aim, tick: 0, plug: 'mirv' } }, keyframes: [{ id: 1, podId: 2, tick: st, action: 'SPLIT', arg: sd * D }] };
    const hit = mirvLand(OD.compilePlan(P, 4).launches[0], st, sd * D).filter(h => h !== null);
    const on = t => hit.some(h => Math.abs(OD.wrapPi(h - t * D)) <= C.EMP_ARC);
    if (!(on(a) && on(b))) continue; geo++;
    for (const dk of OD.DECKS) if (fight(OD, OD.buildWorld(4, dk, {}), P, 4)) decks.add(dk);
  }
  blind.push(a + '°+' + b + '°：几何上同时砸中两座 ' + geo + ' 组 → 真实防御下断网的牌 ' + ([...decks].join('/') || '无'));
}
out('§5 分导盲打第 4 关（' + combos + ' 组里）：' + blind.join(' · ') + ' [' + lap() + ']');
out('runs=' + RUNS + ' 用时 ' + ((Date.now() - T0) / 1000).toFixed(2) + ' 秒');

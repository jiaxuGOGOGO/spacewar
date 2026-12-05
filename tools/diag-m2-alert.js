// M2 体检（秒级，小样本）：第 4 关 高警戒盲盒 × 6 副牌 × 棱镜挂法（不挂 / 挂诱饵 / 挂刺客）。
// 用法: node tools/diag-m2-alert.js        —— 只读 index.html 的 sim-core，不改任何文件。
//
// 口径（和游戏界面一致）：
//   · 计划族：诱饵从 8 个方位角入轨（初速 0.4、正对星球、第 35 tick 点燃）；刺客按示范从 180° 以 0.2 慢速晚 40 tick 入轨待命。
//   · 电缆点亮 = 第 320 tick 前出现 REVEAL{why:'CABLE'}；猎杀定格 = 点亮那一拍刺客舱还活着且还有点火次数。
//   · 致命一击 = 界面里唯一能做的事：在定格那一拍 t0 点火，方向 2° 一档扫 360°。
//     先用与 simulateTick 逐位一致的纯引力积分算落点，只有落进核心 ±EMP_ARC 的方向才跑完整模拟（直到断网 / EMP 全失）。
//   · 猎杀窗口 = 能断网的方向数 × 2°。
const T0 = Date.now();
const OD = require('./load-sim')(), C = OD.C, D = OD.D2R, L4 = OD.LEVELS[3];
const DECOYS = [60, 90, 120, 270, 300, 330];
let RUNS = 0, TICKS = 0, LASED_AFTER_T0 = 0;

function plan(decDeg, plug) {
  const P = { launches: { 1: { deg: decDeg, speed: 0.4, aim: 0, tick: 0 }, 2: { deg: 180, speed: 0.2, aim: 0, tick: 40 } },
    keyframes: [{ id: 1, podId: 1, tick: 35, action: 'FLARE', arg: 0 }] };
  if (plug) P.launches[plug].plug = 'prism';
  return P;
}
const pod = (s, id) => s.bodies.find(b => b.id === id);

/** 跑到电缆点亮（或第 320 tick），返回 { t0, state, hunt, lased, feedMax, oh } */
function base(deck, P, alert) {
  const cmds = OD.compilePlan(P, 4); let s = OD.buildWorld(4, deck, { alert }), lased = false, feedMax = 0, oh = 0; RUNS++;
  while (s.tick < 320) {
    s = OD.simulateTick(s, cmds); TICKS++;
    for (const n of s.grid.nodes) if (n.laser) { if (n.laser.firing && n.laser.targetId === 2) lased = true; if (n.laser.feed > feedMax) feedMax = n.laser.feed; }
    for (const e of s.events) {
      if (e.type === 'OVERHEAT') oh++;
      if (e.type === 'REVEAL' && e.cause.why === 'CABLE') {
        const a = pod(s, 2);
        return { t0: s.tick, state: s, cmds, hunt: !!(a && a.alive && a.burns > 0), lased, feedMax, oh };
      }
    }
    if (s.tick > 45 && !s.bodies.some(b => b.alive)) break;
  }
  return { t0: -1, state: s, cmds, hunt: false, lased, feedMax, oh };
}

/** 纯引力落点：与 simulateTick 的积分格式逐位一致 */
function landing(x, y, vx, vy) {
  for (let t = 0; t < C.MAX_TICKS; t++) {
    const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r);
    vx += g * x * C.DT; vy += g * y * C.DT; x += vx * C.DT; y += vy * C.DT;
    const rr = Math.sqrt(x * x + y * y);
    if (rr <= C.R_PLANET) return Math.atan2(y, x);
    if (rr > C.R_BOUNDS) return null;
  }
  return null;
}
/** 定格帧上的致命一击：返回能断网的点火方向（度） */
function strikes(B, P, mirrorOn) {
  const s0 = OD.cloneState(B.state), a = pod(s0, 2), core = OD.coreOf(s0.grid.nodes), wins = [];
  if (mirrorOn) a.mirror = 1;
  const dv = C.BURN_IMPULSE / a.mass, hd = Math.atan2(a.vy, a.vx);
  for (let deg = -180; deg < 180; deg += 2) {
    const L = landing(a.x, a.y, a.vx + Math.cos(hd + deg * D) * dv, a.vy + Math.sin(hd + deg * D) * dv);
    if (L === null || Math.abs(OD.wrapPi(L - core.angle)) > C.EMP_ARC) continue;
    const p = JSON.parse(JSON.stringify(P)); p.keyframes.push({ id: 9, podId: 2, tick: B.t0, action: 'BURN', arg: deg * D });
    const cmds = OD.compilePlan(p, 4); let s = s0; RUNS++;
    while (s.tick < C.MAX_TICKS && s.gridDownTick < 0 && OD.empCapable(s, cmds)) {
      s = OD.simulateTick(s, cmds); TICKS++;
      if (mirrorOn) for (const n of s.grid.nodes) { const L = n.laser || (n.content && n.content.laser); if (L && L.firing && L.targetId === 2) LASED_AFTER_T0++; }
    }
    if (s.gridDownTick > 0) wins.push(deg);
  }
  return wins;
}

const rows = [], cfgs = [['普通局 · 不挂', false, 0], ['高警戒 · 不挂', true, 0], ['高警戒 · 挂诱饵', true, 1], ['高警戒 · 挂刺客', true, 2]];
const cell = {};
for (const [name, alert, plug] of cfgs) for (const deck of OD.DECKS) {
  const r = { lit: 0, hunt: 0, win: 0, win1: 0, window: 0, feedMax: 0, n: DECOYS.length, demoWin: [] };
  for (const dd of DECOYS) {
    let B;
    if (plug === 2) {                                         // 挂刺客：定格之前刺客没挨过打 → 前缀与「不挂」逐位相同，直接复用
      const ref = cell[deck + '/' + dd];
      B = ref && !ref.lased ? ref : base(deck, plan(dd, 2), alert);
    } else B = base(deck, plan(dd, plug), alert);
    if (plug === 0 && alert) cell[deck + '/' + dd] = B;
    r.feedMax = Math.max(r.feedMax, B.feedMax);
    if (B.t0 < 0) continue;
    r.lit++; if (!B.hunt) continue; r.hunt++;
    const w = strikes(B, plan(dd, plug), plug === 2);
    if (w.length) r.win++;
    r.window += w.length * 2;
    if (dd === 90) r.demoWin = w;
  }
  rows.push([name, deck, r]);
}

const pad = (s, n) => (s + '').padEnd(n);
console.log('表 1 · 第 4 关 6 副牌 × 挂法（诱饵 ' + DECOYS.length + ' 个入轨角；刺客按示范待命；致命一击在定格那一拍点火、2° 一档）');
console.log(pad('配置', 16) + pad('牌', 5) + pad('电缆点亮', 10) + pad('猎杀定格', 10) + pad('能通关的摆法', 14) + pad('猎杀窗口合计', 14) + pad('示范角 90° 的窗口', 22) + '塔抽电峰值');
for (const [name, deck, r] of rows) {
  const dw = r.demoWin.length ? r.demoWin.length * 2 + '°（' + r.demoWin[0] + '°..' + r.demoWin[r.demoWin.length - 1] + '°）' : '—';
  console.log(pad(name, 16) + pad(deck, 5) + pad(r.lit + '/' + r.n, 10) + pad(r.hunt + '/' + r.n, 10) + pad(r.win + '/' + r.n, 14) + pad(r.window + '°', 14) + pad(dw, 22) + r.feedMax);
}
const sum = name => rows.filter(x => x[0] === name).reduce((a, x) => ({ lit: a.lit + x[2].lit, hunt: a.hunt + x[2].hunt, win: a.win + x[2].win, window: a.window + x[2].window }), { lit: 0, hunt: 0, win: 0, window: 0 });
console.log('\n合计（6 副牌 × ' + DECOYS.length + ' 摆法 = ' + 6 * DECOYS.length + '）');
for (const [name] of cfgs) { const s = sum(name); const N = 6 * DECOYS.length; console.log('  ' + pad(name, 16) + '点亮 ' + s.lit + '/' + N + '  定格 ' + s.hunt + '/' + N + '  能通关 ' + s.win + '/' + N + '  窗口合计 ' + s.window + '°'); }
console.log('  挂刺客的致命一击候选航线里，定格之后刺客舱被激光照到的 tick 总数：' + LASED_AFTER_T0 + '（= 0 说明棱镜挂刺客在这族打法里没有任何物理作用）');

// 挂诱饵为什么点不亮：示范角上 L1 的开火 / 抽电时间线
const B = base('TSV', plan(90, 1), true), h = [];
let s = OD.buildWorld(4, 'TSV', { alert: true }); const cm = OD.compilePlan(plan(90, 1), 4); RUNS++;
for (let t = 0; t < 200; t++) { s = OD.simulateTick(s, cm); TICKS++; for (const e of s.events) if ((e.type === 'OVERHEAT' || e.type === 'COOLED' || e.type === 'KILL' || e.type === 'IMPACT') && (e.subject === 3 || e.subject === 1)) h.push(e.type + (e.subject === 3 ? '(L1)' : '(诱饵)') + '@' + e.tick + ' feed=' + s.grid.nodes[3].laser.feed); }
console.log('\n挂诱饵 · 示范角 90°（TSV）：' + h.join('  ') + (B.t0 < 0 ? '  → 电缆没亮' : ''));

// 慢诱饵接力：挂棱镜的诱饵 40 tick 就把塔烧瘫；高警戒的塔 40 tick 就恢复、再开火一轮，两轮之间只回落 40×0.5 = 20，第二轮抽电累计满 50 → 电缆反而亮了
console.log('\n表 1b · 棱镜挂诱饵 · 慢诱饵接力（诱饵 60°/75°、初速 0.25、入轨即点燃；刺客 180° 0.2，晚 40 / 100 / 160 tick）');
for (const alert of [false, true]) {
  const tot = { lit: 0, hunt: 0, win: 0, n: 0 }, per = [];
  for (const deck of OD.DECKS) {
    const r = { lit: 0, win: 0, n: 0, t: new Set() };
    for (const dd of [60, 75]) for (const ad of [40, 100, 160]) {
      const P = { launches: { 1: { deg: dd, speed: 0.25, aim: 0, tick: 0, plug: 'prism' }, 2: { deg: 180, speed: 0.2, aim: 0, tick: ad } }, keyframes: [{ id: 1, podId: 1, tick: 0, action: 'FLARE', arg: 0 }] };
      const B = base(deck, P, alert); r.n++; tot.n++;
      if (B.t0 < 0) continue; r.lit++; tot.lit++; r.t.add(B.t0); if (!B.hunt) continue; tot.hunt++;
      if (strikes(B, P, false).length) { r.win++; tot.win++; }
    }
    per.push(deck + ' 亮' + r.lit + '/' + r.n + ' 胜' + r.win);
  }
  console.log('  ' + (alert ? '高警戒' : '普通局') + '：点亮 ' + tot.lit + '/' + tot.n + '  定格 ' + tot.hunt + '/' + tot.n + '  能通关 ' + tot.win + '/' + tot.n + '   ' + per.join(' · '));
}
console.log('\nruns=' + RUNS + ' ticks=' + TICKS + ' 用时 ' + ((Date.now() - T0) / 1000).toFixed(2) + ' 秒');

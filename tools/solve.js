// 关卡解空间求解器：先用弹道落点解出「命中主变电站」的瞄准角，再在真实防御下跑完整场突袭，统计各类打法的胜局数。
// 用法: node tools/solve.js <关卡 1|2|3> [fine] [KEY=VAL ...]      （KEY=VAL 临时覆盖模拟常数，例如 EMP_ARC=0.14）
// 也可 require：{ make, grids }，供拓扑探索脚本传入自定义关卡对象。
const load = require('./load-sim');

// 弹道只取决于（初速、瞄准角、VENT/BURN 的时刻与方向），与发射方位角无关（引力场旋转对称）、与 SILENT/FLARE 无关。
// 所以每组动作只在空场里扫一次瞄准角，得到「落点相对发射点转过多少度」的表，所有方位角、所有拓扑共用。
const BLANK = { id: 0, pods: [2], quota: 0, grades: [0, 0, 0, 0], nodes: [{ type: 'substation', deg: 0 }], edges: [] };
const AIM_LO = -70, AIM_HI = 70;

function make(OD, level, cache) {
  const D = OD.D2R, lv = typeof level === 'number' ? OD.LEVELS[level - 1] : level, tables = cache || {};
  const blank0 = OD.buildWorld(BLANK, 'B', {});
  // cfg = { deg, sp, S, V, side, B, bdir }：S/V/B = 相对入轨时刻的 tick（缺省 = 不用），side/bdir = 相对航向的角度（度）
  function plan(cfg, aim, delay, decoy) {
    const t0 = delay || 0, P = { launches: { 2: { deg: cfg.deg, speed: cfg.sp, aim: aim, tick: t0 } }, keyframes: [] };
    if (cfg.S >= 0) P.keyframes.push({ id: 1, podId: 2, tick: t0 + cfg.S, action: 'SILENT', arg: 0 });
    if (cfg.V >= 0) P.keyframes.push({ id: 2, podId: 2, tick: t0 + cfg.V, action: 'VENT', arg: cfg.side * D });
    if (cfg.B >= 0) P.keyframes.push({ id: 3, podId: 2, tick: t0 + cfg.B, action: 'BURN', arg: cfg.bdir * D });
    if (decoy) {
      P.launches[1] = { deg: decoy.deg, speed: decoy.sp, aim: decoy.aim, tick: 0 };
      if (decoy.F >= 0) P.keyframes.push({ id: 4, podId: 1, tick: decoy.F, action: 'FLARE', arg: 0 });
    }
    return P;
  }
  function table(cfg) {
    const key = [cfg.sp, cfg.V >= 0 ? cfg.V : -1, cfg.V >= 0 ? cfg.side : 0, cfg.B >= 0 ? cfg.B : -1, cfg.B >= 0 ? cfg.bdir : 0].join('|');
    if (tables[key]) return tables[key];
    const t = [], c0 = Object.assign({}, cfg, { deg: 0, S: -1 });
    for (let aim = AIM_LO; aim <= AIM_HI; aim++) {
      const r = OD.ballistic(blank0, OD.compilePlan(plan(c0, aim, 0, null), BLANK), 2);
      t.push(r.type === 'GROUND' ? { turn: r.angle, tick: r.tick } : null);
    }
    return (tables[key] = t);
  }
  /** 让落点 = 目标方位角（度）的全部瞄准角，附带预计落地 tick */
  function solveAims(cfg, targetDeg) {
    const t = table(cfg), want = (targetDeg - cfg.deg) * D, out = [];
    for (let i = 0; i + 1 < t.length; i++) {
      if (!t[i] || !t[i + 1]) continue;
      const a = OD.wrapPi(t[i].turn - want), b = OD.wrapPi(t[i + 1].turn - want);
      if (Math.abs(a) > 0.6 || Math.abs(b) > 0.6 || a * b > 0 || a === b) continue;
      const f = a / (a - b);
      out.push({ aim: AIM_LO + i + f, tick: Math.round(t[i].tick + (t[i + 1].tick - t[i].tick) * f) });
    }
    return out;
  }
  function evalPlan(P, scenario) {        // 真实防御下的结局
    const r = OD.runMission(OD.buildWorld(lv, scenario || 'B', {}), OD.compilePlan(P, lv));
    let why = ''; const towers = {};
    for (const s of r.history) {
      for (const e of s.events) {
        if (e.type === 'KILL' && e.subject === 2) why = (e.cause.melt ? 'melt' : 'K by ' + e.cause.by.join('+') + ' via' + e.cause.via) + '@' + e.tick;
        if (e.type === 'MELTDOWN' && e.subject === 2) why = 'MELT>' + why;
        if (e.type === 'EMP_HIT' && e.cause.victims.indexOf(0) < 0) why = 'miss ' + e.cause.nearDeg.toFixed(1) + 'deg';
        if (e.type === 'ESCAPE' && e.subject === 2) why = 'escape';
      }
      for (const n of s.grid.nodes) if (n.laser && n.laser.firing) towers[n.id] = 1;
    }
    return { win: r.outcome === 'GRID', tick: r.decidedTick, why: why, fired: Object.keys(towers).length };
  }
  /** 对一批 cfg 求解并实战评估。cfg.S / cfg.V 若写成负数的「落地前 N tick」形式，用 rel:true 交给这里换算 */
  function sweep(cfgs, opt) {
    const wins = [], sub = lv.nodes[0].deg; let n = 0;
    for (const c of cfgs) for (const sol of solveAims(c, sub + ((opt && opt.off) || 0))) {
      n++; const r = evalPlan(plan(c, sol.aim, 0, null), opt && opt.scenario);
      if (r.win) wins.push(Object.assign({ aim: +sol.aim.toFixed(1), hit: r.tick }, c));
    }
    return { n: n, wins: wins };
  }
  return { lv: lv, plan: plan, table: table, solveAims: solveAims, evalPlan: evalPlan, sweep: sweep, tables: tables };
}

/** 标准扫描网格。fine = 发射角 5° 一档、初速 7 档 */
function grids(fine) {
  const degs = [], sps = fine ? [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45] : [0.2, 0.3, 0.45];
  for (let d = 0; d < 360; d += fine ? 5 : 15) degs.push(d);
  const naked = [], silent = [], vent = [];
  for (const deg of degs) for (const sp of sps) {
    naked.push({ deg, sp });
    for (let s = 0; s <= 200; s += 20) {
      silent.push({ deg, sp, S: s });
      for (const dv of [30, 50, 70]) for (const side of [90, -90]) vent.push({ deg, sp, S: s, V: s + dv, side });
    }
  }
  return { naked, silent, vent };
}
const DECOYS = [{ deg: 40, sp: 0.3, aim: 20, F: 40 }, { deg: 50, sp: 0.3, aim: -15, F: 40 }, { deg: 30, sp: 0.35, aim: 25, F: 60 }, { deg: 70, sp: 0.3, aim: -25, F: 60 }, { deg: 20, sp: 0.25, aim: 30, F: 60 }];

if (require.main === module) {
  const ov = {}; let levelNo = 3, fine = false;
  for (const a of process.argv.slice(2)) { if (a === 'fine') fine = true; else if (a.indexOf('=') > 0) { const kv = a.split('='); ov[kv[0]] = kv[1]; } else levelNo = +a; }
  const OD = load(ov), S = make(OD, levelNo), lv = S.lv, G = grids(fine);
  const byDeg = function (wins) { const m = {}; for (const w of wins) m[w.deg] = (m[w.deg] || 0) + 1; return JSON.stringify(m); };
  console.log('关卡 ' + lv.id + ' ' + lv.title + (fine ? ' · 细网格' : ' · 粗网格') + ' · 常数覆盖 ' + JSON.stringify(ov));
  const rn = S.sweep(G.naked), rs = S.sweep(G.silent), rv = S.sweep(G.vent);
  console.log('裸射（无动作珠）        ' + rn.wins.length + '/' + rn.n + ' 胜' + (rn.wins.length ? '  按发射角 ' + byDeg(rn.wins) : ''));
  console.log('只憋气（SILENT）        ' + rs.wins.length + '/' + rs.n + ' 胜' + (rs.wins.length ? '  按发射角 ' + byDeg(rs.wins) : ''));
  console.log('憋气 + 侧抛废热球       ' + rv.wins.length + '/' + rv.n + ' 胜' + (rv.wins.length ? '  按发射角 ' + byDeg(rv.wins) : ''));
  if (rs.wins.length) console.log('  只憋气胜局示例 ' + JSON.stringify(rs.wins.slice(0, 3)));
  if (rv.wins.length) console.log('  侧抛胜局示例   ' + JSON.stringify(rv.wins.slice(0, 3)));
  if (lv.pods.indexOf(1) >= 0) {          // 双舱协同：5 种诱饵 × 6 档刺客入轨延时
    const pool = G.naked.concat(G.vent).filter(c => c.deg >= 150 && c.deg <= 210);
    let n = 0, w = 0, three = 0;
    for (const c of pool) for (const sol of S.solveAims(c, lv.nodes[0].deg)) for (const dc of DECOYS) for (const dl of [0, 20, 40, 60, 80, 100]) {
      n++; const r = S.evalPlan(S.plan(c, sol.aim, dl, dc)); if (r.win) { w++; if (r.fired >= 3) three++; }
    }
    console.log('诱饵 + 刺客协同         ' + w + '/' + n + ' 胜，其中 ' + three + ' 局三座塔都开过火');
  }
}
module.exports = { make, grids, DECOYS, BLANK };

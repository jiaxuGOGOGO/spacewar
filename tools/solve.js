// 求解器：对每种刺客方案先二分出"命中变电站"的瞄准角，再在真实防御下评估生还。
// 用法: node tools/solve.js [KEY=VAL ...]
const ov = {}; for (const a of process.argv.slice(2)) { const [k, v] = a.split('='); ov[k] = v; }
const load = require('./load-sim');
const OD = load(ov), SAFE = load(Object.assign({}, ov, { LASER_DPS: 0 })), D = OD.D2R, SUB = 105 * D;
function L(podId, deg, sp, aim, tick) { const a = deg * D, h = a + Math.PI + aim * D; return { podId, tick: tick || 0, angle: a, vx: sp * Math.cos(h), vy: sp * Math.sin(h) }; }
// 刺客方案 → 指令（VENT 方向 = 抛射时刻速度方向 ± 90°）
function plan(M, cfg, aim, delay) {
  const la = [L(2, cfg.deg, cfg.sp, aim, delay)], kf = [];
  if (cfg.S >= 0) kf.push({ podId: 2, tick: delay + cfg.S, action: 'SILENT' });
  if (cfg.V >= 0) kf.push({ podId: 2, tick: delay + cfg.V, action: 'VENT', arg: cfg.side * D });   // arg 相对航向
  return { launches: la, keyframes: kf };
}
function impact(cfg, aim) {           // 无害激光下的落点偏差（rad），未落地返回 null
  const p = plan(SAFE, cfg, aim, 0); if (!p) return null;
  const c = SAFE.normalizeCommands(p); let s = SAFE.buildWorld('B', {});
  while (s.tick < 400) {
    s = SAFE.simulateTick(s, c);
    for (const e of s.events) if (e.type === 'EMP_HIT') return { d: SAFE.wrapPi(e.cause.angle - SUB), t: e.tick };
    if (s.tick > 5 && !s.bodies.some(b => b.id === 2 && b.alive)) return null;
  }
  return null;
}
function solveAim(cfg) {
  let prev = null, pa = 0;
  for (let aim = -44; aim <= 44; aim += 2) {
    const r = impact(cfg, aim);
    if (r && prev && Math.abs(r.d) < 1.2 && Math.abs(prev.d) < 1.2 && r.d * prev.d <= 0) {
      let lo = pa, hi = aim, dlo = prev.d;
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, m = impact(cfg, mid); if (!m) break; if (m.d * dlo <= 0) hi = mid; else { lo = mid; dlo = m.d; } }
      const a = (lo + hi) / 2; return { aim: a, t: impact(cfg, a).t };
    }
    prev = r; pa = aim;
  }
  return null;
}
function evalReal(sc, cfg, aim, delay, decoy) {
  const p = plan(SAFE, cfg, aim, delay);
  if (decoy) { p.launches.push(L(1, decoy[0], decoy[1], decoy[2], 0)); p.keyframes.push({ podId: 1, tick: decoy[3], action: 'FLARE' }); }
  const c = OD.normalizeCommands(p); let s = OD.buildWorld(sc, {}), death = '';
  while (s.tick < 600) {
    s = OD.simulateTick(s, c);
    for (const e of s.events) {
      if (e.type === 'KILL' && e.subject === 2) death = `K@${e.tick} by${e.cause.by.join('+')} via${e.cause.via}`;
      if (e.type === 'MELTDOWN' && e.subject === 2) death += 'MELT ';
    }
    if (s.gridDownTick > 0) return 'WIN@' + s.gridDownTick;
    if (s.tick > delay + 5 && !s.bodies.some(b => b.id === 2 && b.alive)) return death || 'miss';
  }
  return death || 'timeout';
}
const decoys = [[40, 0.3, 20, 40], [50, 0.3, -15, 40], [30, 0.35, 25, 60], [70, 0.3, -25, 60], [20, 0.25, 30, 60]];
const delays = [0, 20, 40, 60, 80, 100];
const cfgs = [];
for (const deg of [150, 160, 170, 180, 190, 200]) for (const sp of [0.3, 0.45]) {
  cfgs.push({ deg, sp, S: -1, V: -1 });
  for (const S of [20, 50]) { cfgs.push({ deg, sp, S, V: -1 }); for (const V of [S + 60, S + 76]) for (const side of [90, -90]) cfgs.push({ deg, sp, S, V, side }); }
}
let soloW = 0, duoW = 0, n = 0, duoN = 0; const rows = [];
for (const cfg of cfgs) {
  const a = solveAim(cfg); if (!a) continue; n++;
  const solo = evalReal('B', cfg, a.aim, 0, null); if (solo.startsWith('WIN')) soloW++;
  let line = '', w = 0;
  for (const dc of decoys) { let cell = ''; for (const dl of delays) { duoN++; const r = evalReal('B', cfg, a.aim, dl, dc); if (r.startsWith('WIN')) { w++; duoW++; cell += 'W'; } else cell += '.'; } line += cell + ' '; }
  rows.push(`${JSON.stringify(cfg)} aim=${a.aim.toFixed(1)} hit@${a.t} solo=${solo} duo[${line.trim()}] ${w}`);
}
console.log('overrides', JSON.stringify(ov));
console.log(`solvable aims ${n}/${cfgs.length}; solo wins ${soloW}/${n}; duo wins ${duoW}/${duoN}`);
console.log(rows.join('\n'));

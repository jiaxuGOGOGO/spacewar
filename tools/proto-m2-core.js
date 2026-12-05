// M2 原型内核：把 index.html 的 <script id="sim-core"> 读出来，在内存里打上【候选机制补丁】后求值。
// index.html 一个字节都不改；补丁全部是「把物理量挂到实体上，由通用规则读取」，没有任何按舱种 / 插件名 / 关卡号的分支。
//   ① 核心入雾：电网根节点 = 内容为 substation 的节点（可以藏在伪装罩下）；已知世界里根未知 → 塔照常带电、永不判定断网
//   ①b 负载显形：明塔每开火 1 tick，电网负载 +1（不开火时每 tick 回落 LOAD_COOL）；累计到 grid.loadReveal，核心穹顶显形。
//       负载表挂在电网上、不看罩底 → 已知世界里同样在走（发 CORE_EXPOSE），预演读得出【何时】显形，读不出【哪一座】
//   ② LOCK 动作：【锁定已探明核心】—— 核心一旦被探明（或被排除法唯一确定），用仅有的那次 BURN 自动解出点火方向；
//       解出来的落点偏差超过 EMP 半角的一半就放弃（发 LOCK_FAIL），不浪费这次点火
//   ③ 残骸云：任何 shell>0 的物体被击毁 → 沿原轨道下坠的云团；所有【传感器视线 / 激光束】穿云按 Beer–Lambert 衰减
//   ④ 棱镜：炮塔废热每 tick += 1 + 目标.mirror
//   ⑤ 盐腺：VENT 读母舱自己的 ventMass / ventGain；innerHeatMax 本来就是母舱字段
//   ⑥ 换防：炮塔的 slew / wasteMax / cool / ohTicks 挂在炮塔上，传感器 gain 挂在节点上，条令排序 mode 挂在电网上
const fs = require('fs'), path = require('path'), vm = require('vm');

const PATCHES = [
  // —— 常数：残骸云
  ['  EMP_ARC: 7 * D2R,', '  KESSLER_TAU: 4, KESSLER_HALF: 60, KESSLER_R: 0.45, KESSLER_GROW: 0.004, KESSLER_MIN: 0.05,\n  LOAD_COOL: 0.5,\n  EMP_ARC: 7 * D2R,'],
  // —— ② LOCK 动作珠（只是「武装」，点火在 simulateTick 里由通用寻的步骤完成）
  ['const ACTIONS = Object.freeze({', "const ACTIONS = Object.freeze({\n  LOCK: Object.freeze({ order: 4, apply: function (s, b, K, emit) { b.lockArmed = true; emit('LOCK_ARM', b.id, null); } }),"],
  // —— ⑤ 盐腺：废热球质量 / 温度增益读母舱字段
  ['M = b.mass, mb = C.BALL_MASS;', 'M = b.mass, mb = b.ventMass;'],
  ['heat: C.BALL_BASE_HEAT + b.innerHeat,', 'heat: (C.BALL_BASE_HEAT + b.innerHeat) * b.ventGain,'],
  // —— ⑥ 炮塔参数挂在炮塔上（先全局替换读取处，再给 mkLaser 加字段）
  [/C\.LASER_SLEW/g, 'L.slew', 3], [/C\.LASER_WASTE_MAX/g, 'L.wasteMax', 1], [/C\.OVERHEAT_TICKS/g, 'L.ohTicks', 1], [/C\.LASER_COOL/g, 'L.cool', 2],
  ['waste: 0, overheat: 0 };', 'waste: 0, overheat: 0, slew: 6 * D2R, wasteMax: 80, cool: 0.5, ohTicks: 60 };'],
  // —— 状态克隆：带上云团 / 装载 / 条令模式
  ['grid: { capacity: s.grid.capacity,', 'clouds: s.clouds ? s.clouds.map(function (c) { return Object.assign({}, c); }) : [], loadout: s.loadout,\n    grid: { mode: s.grid.mode, loadReveal: s.grid.loadReveal, load: s.grid.load || 0, exposed: !!s.grid.exposed, capacity: s.grid.capacity,'],
  // —— 实体字段
  ['alive: true, lit: isLit(x, y),', 'shell: 0, mirror: 0, ventMass: C.BALL_MASS, ventGain: 1, lockArmed: false, alive: true, lit: isLit(x, y),'],
  // —— ③ 视线 / 光束穿云衰减 + ⑥ 传感器增益
  ['function canSee(sn, b, maxRange) {', 'function canSee(sn, b, maxRange, clouds) {'],
  ['if (signalOf(b) / d2 < C.DETECT_THRESH) return 0;\n  return b.heat / d2 >= C.DETECT_THRESH ? 2 : 1;',
   'const k = (sn.gain || 1) * trans(clouds, sn.x, sn.y, b.x, b.y);\n  if (signalOf(b) * k / d2 < C.DETECT_THRESH) return 0;\n  return b.heat * k / d2 >= C.DETECT_THRESH ? 2 : 1;'],
  ['canSee(n, b, 0)) out.push', 'canSee(n, b, 0, s.clouds)) out.push'],
  ['function sense(sensors, bodies, maxRange) {', 'function sense(sensors, bodies, maxRange, clouds) {'],
  ['const v = canSee(sn, b, maxRange);', 'const v = canSee(sn, b, maxRange, clouds);'],
  ['sense(sensors, bodies, 0);', 'sense(sensors, bodies, 0, s.clouds);'],
  ['sense([n], bodies, n.cloakRadius);', 'sense([n], bodies, n.cloakRadius, s.clouds);'],
  ['function stepLaser(node, L, tgt, info, emit, hits) {', 'function stepLaser(node, L, tgt, info, emit, hits, clouds) {'],
  ['inten = 1 / (1 + q * q);', 'inten = trans(clouds, node.x, node.y, tgt.x, tgt.y) / (1 + q * q);'],
  ['null, emit, hits);\n  }\n  // 伪装罩下', 'null, emit, hits, s.clouds);\n  }\n  // 伪装罩下'],
  ['[0].via } : null, emit, hits);', '[0].via } : null, emit, hits, s.clouds);'],
  // —— ④ 棱镜：废热随目标反射率加倍
  ['L.firing = true; L.waste += 1;', 'L.firing = true; L.waste += 1 + tgt.mirror;'],
  // —— ⑥ 条令排序模式（HOT = 现行；COLD = 冷目标优先）；并列时用公开量「离星球近者优先」
  ['function doctrine(contacts, towers, slots, core) {', 'function doctrine(contacts, towers, slots, core, mode) {'],
  ['return b.c.apparentHeat - a.c.apparentHeat || a.dc', "return (mode === 'COLD' ? a.c.apparentHeat - b.c.apparentHeat : b.c.apparentHeat - a.c.apparentHeat) || a.dc"],
  ['Math.floor(s.grid.capacity / s.grid.laserDraw), sub);', 'Math.floor(s.grid.capacity / s.grid.laserDraw), ORIGIN, s.grid.mode);'],
  // —— 装载：发射时把插件的物理量并到母舱上
  ["emit('LAUNCH', def.id, null);", "if (s.loadout && s.loadout[def.id]) Object.assign(bodies[bodies.length - 1], s.loadout[def.id]);\n    emit('LAUNCH', def.id, null);"],
  // —— ② 寻的步骤：紧跟关键帧之后、积分之前
  ['if (K.tick === prev.tick) applyKeyframe(s, K, emit);',
   "if (K.tick === prev.tick) applyKeyframe(s, K, emit);\n" +
   "  for (const b of bodies) {\n    if (!b.alive || !b.lockArmed || b.burns <= 0) continue;\n    const core = knownCore(nodes); if (!core) continue;\n" +
   "    const sol = aimBurn(b, core.angle);\n    if (sol.miss > C.EMP_ARC * 0.5) { b.lockArmed = false; emit('LOCK_FAIL', b.id, { node: core.id, miss: sol.miss / D2R }); continue; }   // 够不着：窗口已过，不浪费点火\n" +
   "    ACTIONS.BURN.apply(s, b, { arg: sol.arg }, emit); b.lockArmed = false; emit('LOCK_BURN', b.id, { node: core.id, miss: sol.miss / D2R });\n  }"],
  // —— ③ 云团：与飞行体同一个引力积分；光学厚度按半衰期衰减；落地 / 出界 / 稀薄到看不见就清除
  ['  // 6) 伪装罩：',
   "  if (s.clouds.length) {\n    const keep = [], kd = Math.pow(0.5, 1 / C.KESSLER_HALF);\n    for (const c of s.clouds) {\n" +
   "      const r2 = c.x * c.x + c.y * c.y, r = Math.sqrt(r2), g = -C.GM / (r2 * r);\n      c.vx += g * c.x * C.DT; c.vy += g * c.y * C.DT; c.x += c.vx * C.DT; c.y += c.vy * C.DT;\n" +
   "      c.tau *= kd; c.r += C.KESSLER_GROW;\n      const rr = c.x * c.x + c.y * c.y;\n" +
   "      if (c.tau >= C.KESSLER_MIN && rr > 1 && rr < C.R_BOUNDS * C.R_BOUNDS) keep.push(c); else emit('DEBRIS_GONE', 0, { tau: c.tau });\n    }\n    s.clouds = keep;\n  }\n  // 6) 伪装罩："],
  ["    b.detected = 0;\n  }\n  s.tick = T;",
   "    b.detected = 0;\n    if (b.shell > 0) { s.clouds.push({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: C.KESSLER_R, tau: C.KESSLER_TAU * b.shell }); emit('DEBRIS', b.id, null); }\n  }\n  s.tick = T;"],
  // —— ①b 负载显形（线索）：每有一座塔开火，核心就多过一份电流；累计到阈值，罩子捂不住这份热。
  //      电流表挂在电网上：已知世界同样在走 → 预演知道【何时】显形，不知道【哪一座】
  ['  // 11) 击毁结算',
   "  if (s.grid.loadReveal > 0 && !s.grid.exposed) {\n    let f = 0; for (const n of nodes) if (n.type === 'laser' && n.laser.firing) f++;\n" +
   "    s.grid.load = f ? s.grid.load + f : Math.max(0, s.grid.load - C.LOAD_COOL);\n    if (s.grid.load >= s.grid.loadReveal) {\n      s.grid.exposed = true; const core = coreOf(nodes);\n" +
   "      if (!core) emit('CORE_EXPOSE', 0, null);\n      else if (core.type === 'cloaked' && !core.revealed) { core.revealed = true; emit('REVEAL', core.id, { by: 0, why: 'LOAD', what: 'substation' }); }\n    }\n  }\n  // 11) 击毁结算"],
  // —— ① 电网根节点 = 内容为 substation 的节点
  ['const sub = nodes[0];\n  for (const n of nodes) n.powered = false;\n  if (sub.alive) {',
   'const sub = coreOf(nodes);\n  for (const n of nodes) n.powered = !sub && n.alive;       // 已知世界里核心未知：塔照常带电\n  if (!sub) { /* 预演器的诚实边界：不知道核心在哪，就不判定断网 */ } else if (sub.alive) {'],
  // —— 工具函数
  ['/* ---------- 单 tick 推进 ---------- */',
   "const ORIGIN = { x: 0, y: 0 };\n" +
   "function coreOf(nodes) { for (const n of nodes) if (n.type === 'substation' || (n.content && n.content.type === 'substation')) return n; return null; }\n" +
   "/** 玩家此刻【确知】的核心：已探明的那座；或其余罩子都已探明、只剩一座没掀（排除法） */\n" +
   "function knownCore(nodes) {\n  let hid = null, nh = 0;\n  for (const n of nodes) {\n    if (n.type === 'substation') return n;\n    if (n.type !== 'cloaked') continue;\n" +
   "    if (n.revealed) { if (n.content && n.content.type === 'substation') return n; } else { hid = n; nh++; }\n  }\n" +
   "  return nh === 1 && hid.content && hid.content.type === 'substation' ? hid : null;\n}\n" +
   "/** 线段 (x1,y1)-(x2,y2) 穿过各云团的透射率：exp(-Σ tau × 弦长 / 直径) */\n" +
   "function trans(clouds, x1, y1, x2, y2) {\n  if (!clouds || !clouds.length) return 1;\n  let od = 0; const dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);\n  if (L < 1e-9) return 1;\n" +
   "  for (const c of clouds) {\n    const fx = x1 - c.x, fy = y1 - c.y, b = (fx * dx + fy * dy) / L, q = fx * fx + fy * fy - c.r * c.r, disc = b * b - q;\n    if (disc <= 0) continue;\n" +
   "    const sq = Math.sqrt(disc), t0 = Math.max(0, -b - sq), t1 = Math.min(L, -b + sq);\n    if (t1 > t0) od += c.tau * (t1 - t0) / (2 * c.r);\n  }\n  return Math.exp(-od);\n}\n" +
   "/** 纯引力落点（与 simulateTick 同一积分格式） */\n" +
   "function landing(x, y, vx, vy) {\n  for (let t = 1; t <= C.MAX_TICKS; t++) {\n    const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r);\n    vx += g * x * C.DT; vy += g * y * C.DT; x += vx * C.DT; y += vy * C.DT;\n" +
   "    const rr = x * x + y * y;\n    if (rr <= 1) return { angle: Math.atan2(y, x), ticks: t };\n    if (rr > C.R_BOUNDS * C.R_BOUNDS) return null;\n  }\n  return null;\n}\n" +
   "/** 用一次 BURN 把落点挪到 target 方位角：72 个方向粗扫 + 三分细化，返回 { arg, miss, ticks } */\n" +
   "function aimBurn(b, target) {\n  const dv = C.BURN_IMPULSE / b.mass, hd = Math.atan2(b.vy, b.vx);\n" +
   "  const f = function (arg) { const r = landing(b.x, b.y, b.vx + Math.cos(hd + arg) * dv, b.vy + Math.sin(hd + arg) * dv); return r ? { arg: arg, miss: Math.abs(wrapPi(r.angle - target)), ticks: r.ticks } : { arg: arg, miss: 9, ticks: 9999 }; };\n" +
   "  let best = f(0);\n  for (let i = 1; i < 72; i++) { const c = f(i * 5 * D2R); if (c.miss < best.miss) best = c; }\n" +
   "  let lo = best.arg - 5 * D2R, hi = best.arg + 5 * D2R;\n  for (let i = 0; i < 12; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3, a = f(m1), c = f(m2); if (a.miss < best.miss) best = a; if (c.miss < best.miss) best = c; if (a.miss < c.miss) hi = m2; else lo = m1; }\n" +
   "  return best;\n}\n\n/* ---------- 单 tick 推进 ---------- */"],
  ['root.OD = { C: C,', 'root.OD = { landing: landing, aimBurn: aimBurn, knownCore: knownCore, coreOf: coreOf, trans: trans, C: C,'],
];

module.exports = function loadProto() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/<script id="sim-core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('sim-core not found');
  let src = m[1];
  for (const p of PATCHES) {            // 每个补丁都必须命中，否则说明 index.html 变了，原型结论作废
    if (p[0] instanceof RegExp) {
      const n = (src.match(p[0]) || []).length;
      if (n !== p[2]) throw new Error('patch count mismatch ' + p[0] + ': ' + n + ' != ' + p[2]);
      src = src.replace(p[0], p[1]);
    } else {
      const i = src.indexOf(p[0]);
      if (i < 0 || src.indexOf(p[0], i + 1) >= 0) throw new Error('patch target not unique: ' + p[0].slice(0, 50));
      src = src.replace(p[0], function () { return p[1]; });
    }
  }
  const ctx = { globalThis: null, Math, JSON, Object, Array, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.OD;
};

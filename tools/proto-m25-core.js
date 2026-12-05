// M2.5 原型内核：读出 index.html 的 <script id="sim-core">，在内存里打【候选机制补丁】后求值。index.html 一个字节都不改。
// 每个补丁都标了所属候选（family），proto-m25.js 用它统计「这个机制要往核心里加多少行」。
// 原则：全部是挂在实体 / 世界上的物理量，由通用规则读取；没有按关卡号 / 舱种名的分支。不用时全部惰性（前四关逐 tick 不变，proto 里有校验）。
//   moon   · 公转小卫星：s.moon = { r, a0, size, gm }。位置只由 tick 决定（圆轨道角速度 √(GM/r³)）；
//            ① 挡视线（canSee 与条令选塔都做线段-圆遮挡）② 局部引力 -gm/d² ③ 撞上即坠毁（MOON_HIT）
//   hack   · 策反主炮：节点类型 gun（重型激光，hackable）。EMP 落在 gun 上不瘫痪而是 faction 翻成 blue，
//            之后它按最近距离向敌方地面设施开火（节点 hp）。HACK_THROUGH = 0 时遵守与传感器相同的地平线规则
//   mirv   · 插件 splits:1 + 动作 SPLIT：母舱按偏角分出一枚 2 质量的 EMP 子弹头（动量守恒，子弹头继承母舱外露温度）
//   ablate · 插件 ablate:1：被激光照满 ABLATE_N tick → 额外 1 次 BURN
//   tether · 插件 tether:1：一次性动量交换索，靠近己方飞行体（弹性交换）或卫星（相对速度镜面反弹）时触发
const fs = require('fs'), path = require('path'), vm = require('vm');

const P = [];
const add = (family, from, to, count) => P.push({ family, from, to, count });

// —— 常数
add('const', 'ALERT_COOL: 1.0, ALERT_OVERHEAT_TICKS: 40,', 'ALERT_COOL: 1.0, ALERT_OVERHEAT_TICKS: 40,\n' +
  '  MIRV_V: 0.25, MIRV_MASS: 2, MIRV_HP: 30, ABLATE_N: 20, TETHER_R: 0.3, HACK_THROUGH: 0, NODE_HP: 100,');
// —— 插件注册表（normalizeCommands 只认这里登记过的）
add('plugins', "const PLUGINS = Object.freeze({ prism: Object.freeze({ name: '逆向棱镜', stats: Object.freeze({ mirror: 1 }) }) });",
  "const PLUGINS = Object.freeze({ prism: Object.freeze({ name: '逆向棱镜', stats: Object.freeze({ mirror: 1 }) }),\n" +
  "  mirv: Object.freeze({ name: '分导子母弹头', stats: Object.freeze({ splits: 1 }) }),\n" +
  "  ablate: Object.freeze({ name: '受激热电膜', stats: Object.freeze({ ablate: 1 }) }),\n" +
  "  tether: Object.freeze({ name: '动量交换索', stats: Object.freeze({ tether: 1 }) }) });");
// —— MIRV：SPLIT 动作
add('mirv', "    emit('VENT', b.id, { ball: ball.id, ballHeat: ball.heat });\n  } }),",
  "    emit('VENT', b.id, { ball: ball.id, ballHeat: ball.heat });\n  } }),\n" +
  "  SPLIT: Object.freeze({ order: 4, apply: function (s, b, K, emit) {\n" +
  "    if (!(b.splits > 0)) { emit('KF_VOID', b.id, { action: 'SPLIT', why: 'EMPTY' }); return; }\n" +
  "    const hd = Math.atan2(b.vy, b.vx) + K.arg, ux = Math.cos(hd), uy = Math.sin(hd), M = b.mass, mb = C.MIRV_MASS, k = C.MIRV_V * (M - mb) / M;\n" +
  "    const w = mkBody(s.nextId++, 'warhead', 'warhead', b.x + ux * 0.03, b.y + uy * 0.03, b.vx + ux * k, b.vy + uy * k,\n" +
  "      { mass: mb, baseHeat: 0, heat: b.heat, innerHeatMax: 0, flares: 0, vents: 0, burns: 0, canSilent: 0, rcs: C.BALL_RCS, integrity: C.MIRV_HP, payload: 'emp' });\n" +
  "    b.vx -= ux * C.MIRV_V * mb / M; b.vy -= uy * C.MIRV_V * mb / M; b.mass = M - mb; b.splits--;\n" +
  "    s.bodies.push(w); emit('SPLIT', b.id, { child: w.id });\n" +
  "  } }),");
// —— 卫星：世界字段、位置、遮挡
add('moon', '    tick: s.tick, nextId: s.nextId, gridDownTick: s.gridDownTick,\n    bodies:', '    tick: s.tick, nextId: s.nextId, gridDownTick: s.gridDownTick, moon: s.moon,\n    bodies:');
add('moon', '/* ---------- 统一探测公式 ----------',
  "let MOON = null;                       // 本 tick 卫星位置（simulateTick / detectors 开头按 tick 设定）\n" +
  "function moonPos(m, T) { const w = Math.sqrt(C.GM / (m.r * m.r * m.r)), a = m.a0 + w * T * C.DT; return { x: m.r * Math.cos(a), y: m.r * Math.sin(a), vx: -m.r * w * Math.sin(a), vy: m.r * w * Math.cos(a), size: m.size, see: m.opaque !== false }; }\n" +
  "function occluded(x1, y1, x2, y2) {   // 线段与卫星圆盘相交\n" +
  "  if (!MOON.see) return false;\n  const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy, t = L2 > 0 ? Math.max(0, Math.min(1, ((MOON.x - x1) * dx + (MOON.y - y1) * dy) / L2)) : 0;\n" +
  "  const px = x1 + dx * t - MOON.x, py = y1 + dy * t - MOON.y; return px * px + py * py <= MOON.size * MOON.size;\n" +
  "}\n/* ---------- 统一探测公式 ----------");
add('moon', '  if (dx * sn.x + dy * sn.y <= 0) return 0;                     // 低于本地地平线：被星球遮挡',
  '  if (dx * sn.x + dy * sn.y <= 0) return 0;                     // 低于本地地平线：被星球遮挡\n  if (MOON && occluded(sn.x, sn.y, b.x, b.y)) return 0;          // 被卫星挡住');
add('moon', 'function detectors(s, b) {\n  const out = [];', 'function detectors(s, b) {\n  MOON = s.moon ? moonPos(s.moon, s.tick) : null;\n  const out = [];');
add('moon', 'if (d2 <= t.range * t.range && dx * t.x + dy * t.y > 0) elig.push', 'if (d2 <= t.range * t.range && dx * t.x + dy * t.y > 0 && !(MOON && occluded(t.x, t.y, c.x, c.y))) elig.push');
add('moon', 'const s = cloneState(prev), T = prev.tick + 1, bodies = s.bodies, nodes = s.grid.nodes;',
  'const s = cloneState(prev), T = prev.tick + 1, bodies = s.bodies, nodes = s.grid.nodes;\n  MOON = s.moon ? moonPos(s.moon, T) : null;');
add('moon', '    b.vx += g * b.x * C.DT; b.vy += g * b.y * C.DT;',
  '    let ax = g * b.x, ay = g * b.y;\n' +
  '    if (MOON) { const mx = b.x - MOON.x, my = b.y - MOON.y, m2 = mx * mx + my * my, mg = -s.moon.gm / (m2 * Math.sqrt(m2)); ax += mg * mx; ay += mg * my; }\n' +
  '    b.vx += ax * C.DT; b.vy += ay * C.DT;');
add('moon', '    if (b.radius <= C.R_PLANET) {',
  "    if (MOON && (b.x - MOON.x) * (b.x - MOON.x) + (b.y - MOON.y) * (b.y - MOON.y) <= MOON.size * MOON.size) { b.alive = false; b.deathTick = T; b.detected = 0; emit('MOON_HIT', b.id, null); }\n" +
  '    else if (b.radius <= C.R_PLANET) {');
// —— 受激热电膜
add('ablate', '    hits.push({ towerId: node.id, bodyId: tgt.id });',
  "    hits.push({ towerId: node.id, bodyId: tgt.id });\n    if (tgt.ablate) { tgt.charge = (tgt.charge || 0) + 1; if (tgt.charge === C.ABLATE_N) { tgt.burns++; emit('CHARGED', tgt.id, null); } }");
// —— 动量交换索
add('tether', '  // 6) 伪装罩：进入半径',
  "  for (const b of bodies) {\n" +
  "    if (!b.alive || !(b.tether > 0)) continue;\n" +
  "    let o = null; for (const q of bodies) if (q !== b && q.alive && (q.x - b.x) * (q.x - b.x) + (q.y - b.y) * (q.y - b.y) <= C.TETHER_R * C.TETHER_R) { o = q; break; }\n" +
  "    const m = !o && MOON && (MOON.x - b.x) * (MOON.x - b.x) + (MOON.y - b.y) * (MOON.y - b.y) <= (C.TETHER_R + MOON.size) * (C.TETHER_R + MOON.size) ? MOON : null;\n" +
  "    const q = o || m; if (!q) continue;\n" +
  "    const nx = q.x - b.x, ny = q.y - b.y, nl = Math.sqrt(nx * nx + ny * ny), ux = nx / nl, uy = ny / nl, vr = (b.vx - q.vx) * ux + (b.vy - q.vy) * uy;\n" +
  "    if (vr <= 0) continue;                                   // 正在远离：不触发\n" +
  "    if (o) { const J = 2 * b.mass * o.mass / (b.mass + o.mass) * vr; b.vx -= J / b.mass * ux; b.vy -= J / b.mass * uy; o.vx += J / o.mass * ux; o.vy += J / o.mass * uy; }\n" +
  "    else { b.vx -= 2 * vr * ux; b.vy -= 2 * vr * uy; }\n" +
  "    b.tether--; emit('TETHER', b.id, { with: o ? o.id : 'moon' });\n" +
  "  }\n  // 6) 伪装罩：进入半径");
// —— 策反主炮（可选，opts.hack）
const HACK = [];
const addH = (from, to) => HACK.push({ family: 'hack', from, to });
addH("    else if (d.type === 'vault') nodes.push(mkNode(i, 'vault', 'VAULT', d.deg));",
  "    else if (d.type === 'vault') nodes.push(mkNode(i, 'vault', 'VAULT', d.deg));\n" +
  "    else if (d.type === 'gun') nodes.push(mkNode(i, 'laser', 'GUN', d.deg, { laser: mkLaser(a, C.LASER_RANGE * 1.4, C.LASER_DPS * 2, -1, ext), hackable: true, faction: 'red' }));");
addH('for (const n of nodes) if (n.alive && Math.abs(wrapPi(n.angle - b.angle)) <= C.EMP_ARC) { n.alive = false; victims.push(n.id); }',
  "for (const n of nodes) if (n.alive && Math.abs(wrapPi(n.angle - b.angle)) <= C.EMP_ARC) {\n" +
  "          if (n.hackable && n.faction === 'red') { n.faction = 'blue'; emit('HACKED', n.id, null); } else n.alive = false;\n" +
  "          victims.push(n.id);\n        }");
addH('    if (!n.sensor || !n.alive || !n.powered) continue;\n    sensors.push(n);', "    if (!n.sensor || !n.alive || !n.powered || n.faction === 'blue') continue;\n    sensors.push(n);");
addH("    if (n.type !== 'laser') continue;\n    const L = n.laser;", "    if (n.type !== 'laser' || n.faction === 'blue') continue;\n    const L = n.laser;");
addH('  // 11) 击毁结算',
  "  for (const n of nodes) {                                     // 被策反的主炮：向最近的敌方地面设施开火\n" +
  "    if (n.faction !== 'blue' || !n.alive) continue;\n" +
  "    let best = null, bd = 1e9;\n" +
  "    for (const m of nodes) {\n" +
  "      if (m === n || !m.alive || m.faction === 'blue') continue;\n" +
  "      const dx = m.x - n.x, dy = m.y - n.y, d2 = dx * dx + dy * dy;\n" +
  "      if (d2 > n.laser.range * n.laser.range || (!C.HACK_THROUGH && dx * n.x + dy * n.y <= 0)) continue;   // 与传感器同一条地平线规则\n" +
  "      if (d2 < bd) { bd = d2; best = m; }\n" +
  "    }\n" +
  "    n.laser.firing = !!best; if (!best) continue;\n" +
  "    best.hp = (best.hp === undefined ? C.NODE_HP : best.hp) - n.laser.dps * C.DT;\n" +
  "    if (best.hp <= 0) { best.alive = false; emit('GUNNED', best.id, { by: n.id }); }\n" +
  "  }\n  // 11) 击毁结算");

addH('function empCapable(s, cmds) {      // 还有 EMP 战斗部在飞，或尚未入轨',
  'function empCapable(s, cmds) {      // 还有 EMP 战斗部在飞，或尚未入轨\n  for (const n of s.grid.nodes) if (n.faction === \'blue\' && n.alive) return true;   // 被策反的主炮还在开火');
add('export', 'root.OD = { C: C,', 'root.OD = { moonPos: moonPos, C: C,');

function apply(src, list) {
  for (const p of list) {
    const i = src.indexOf(p.from);
    if (i < 0 || src.indexOf(p.from, i + 1) >= 0) throw new Error('patch target missing or not unique (' + p.family + '): ' + p.from.slice(0, 60));
    src = src.replace(p.from, () => p.to);
  }
  return src;
}
/** opts = { hack: bool, C: { KEY: value } } */
module.exports = function loadProto(opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  let src = html.match(/<script id="sim-core">([\s\S]*?)<\/script>/)[1];
  src = apply(src, P.concat(opts.hack ? HACK : []));
  if (opts.C) for (const k in opts.C) src = src.replace(new RegExp('(\\b' + k + ':\\s*)[-0-9.eE]+'), '$1' + opts.C[k]);
  const ctx = { globalThis: null, Math, JSON, Object, Array, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.OD;
};
/** 每个候选机制的核心增量行数（补丁后行数 − 补丁前行数，按 family 汇总） */
module.exports.lineCost = function () {
  const out = {};
  for (const p of P.concat(HACK)) out[p.family] = (out[p.family] || 0) + p.to.split('\n').length - p.from.split('\n').length;
  return out;
};

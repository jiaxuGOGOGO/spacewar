// M2 原型推演（秒级，小样本）：node tools/proto-m2.js
// 只回答三个问题：A 入雾 + 接力能不能治「摇鼠标」；B 三个插件能不能不靠特判自然涌现；C 三波战役的状态流转与两条路线。
// 所有数字都来自 index.html 的同一个 simulateTick（经 proto-m2-core.js 在内存里打补丁），index.html 不改。
//
// 读数时请注意（这些数字是「先挑后跑」的结果，不是无偏估计）：
//   · A 段的场地（穹顶 120/180/240，明塔 85/275/0）是试了 8 种场地之后留下的，留下的是接力最打得通的一个。
//     另外 7 种里：6 种排列全跑的有 6 种，单套接力计划最多赢 4 种排列，其中明塔 150/210/90/270 夹在穹顶之间的那种一局没赢；
//     C 段的「火线场地」（只跑过 3 种排列，单套计划最多赢 2 种）特意留下来对照。
//   · 显形阈值试过 40 / 60 / 80 / 100，但每个值只配过不同的场地，没有在同一场地上扫过；LOAD=60 只在 3 种场地上跑过。
//     罩半径 1.0 → 1.6（让诱饵更容易贴脸掀牌）在 3 种场地上试过：一种从最多赢 3 种排列变成 4 种，一种持平在 4 种，一种掉到 3 种以下，没有采用。
//   · A 段的 12 套接力计划取自探索中打得通的那一族（诱饵从日照侧引火、刺客从 180° 慢速待机），不是随机抽的。
//   · C 段的计划池取自 A 段成绩最好的两套，走查时又按矩阵挑装载：都是在同一批排列上先挑后用，只能说明状态流转，不能当胜率。
//   · 三个插件的数值（云光学厚度 4 / 半衰期 60 tick，反射率 1，盐腺 160/4/1.6）与三种姿态的数值各只跑过这一组，没有对着结果调过。
//   · 探索阶段另外跑过约 2000 局（十来次短跑，单次最长 7 秒），那些一次性脚本没有入库。
const T0 = Date.now();
const OD = require('./proto-m2-core')(), BASE = require('./load-sim')(), D = OD.D2R;
let N = 0; const MARK = [];
const out = function () { console.log(Array.prototype.join.call(arguments, ' ')); };
const pct = function (a, b) { return a + '/' + b + '=' + Math.round(100 * a / b) + '%'; };

/* ---------- 场地 / 计划 / 运行 ---------- */
function mkLevel(domes, towers) {
  return { id: 9, pods: [1, 2], quota: 3, grades: [560, 460, 340, 200], nd: domes.length, edges: [],
    nodes: domes.map(function (d) { return { type: 'cloaked', deg: d }; }).concat(towers.map(function (d) { return { type: 'laser', deg: d }; })) };
}
// contents[i] = 第 i 座穹顶下面是什么；塔全部接在核心上。opt = { load, loadout, mode, laser{}, gain }
function world(lv, contents, opt) {
  opt = opt || {};
  const A = OD.buildWorld(lv, 'A'), s = OD.buildWorld(lv, 'B'); let core = 0;
  for (let i = 0; i < lv.nd; i++) {
    s.grid.nodes[i].content = contents[i] === 'trap' ? A.grid.nodes[i].content : { type: contents[i] };
    if (contents[i] === 'substation') core = i;
  }
  s.grid.edges = []; for (let i = lv.nd; i < lv.nodes.length; i++) s.grid.edges.push([core, i]);
  return dress(s, opt);
}
function dress(s, opt) {
  s.clouds = []; s.loadout = opt.loadout || null; s.grid.mode = opt.mode || 'HOT'; s.grid.loadReveal = opt.load || 0;
  for (const n of s.grid.nodes) { if (n.laser && opt.laser) Object.assign(n.laser, opt.laser); if (n.sensor && opt.gain) n.gain = opt.gain; }
  return s;
}
// dec = { deg, sp, aim, F }；as = { deg, sp, aim, t0, lock, S, V, side, S2 }（S/V/S2 相对入轨 tick，缺省不用）
function mkPlan(dec, as) {
  const P = { launches: {}, keyframes: [] }; let id = 1;
  const kf = function (pod, tick, action, arg) { P.keyframes.push({ id: id++, podId: pod, tick: tick, action: action, arg: arg || 0 }); };
  if (dec) { P.launches[1] = { deg: dec.deg, speed: dec.sp, aim: dec.aim, tick: 0 }; if (dec.F >= 0) kf(1, dec.F, 'FLARE'); }
  if (as) {
    const t = as.t0 || 0; P.launches[2] = { deg: as.deg, speed: as.sp, aim: as.aim || 0, tick: t };
    if (as.lock) kf(2, t + 1, 'LOCK');
    if (as.S >= 0) kf(2, t + as.S, 'SILENT');
    if (as.V >= 0) kf(2, t + as.V, 'VENT', as.side * D);
    if (as.S2 >= 0) kf(2, t + as.S2, 'SILENT');
  }
  return P;
}
// 玩家已知世界：罩底抹掉；连着未探明穹顶的输电线也要抹掉（hideEdges=false 用来演示不抹会怎样）
function known(s, hideEdges) {
  const k = OD.maskWorld(s);
  if (hideEdges) k.grid.edges = k.grid.edges.filter(function (e) { return !e.some(function (i) { const n = k.grid.nodes[i]; return n.type === 'cloaked' && !n.revealed; }); });
  return k;
}
function run(lv, s, P, full) { N++; return OD.runMission(s, OD.compilePlan(P, lv), full); }
function evs(r, types) {
  const o = [];
  for (const s of r.history) for (const e of s.events) if (types.indexOf(e.type) >= 0) o.push(e);
  return o;
}
function hpOf(r, id) { let hp = -1; for (const s of r.history) for (const b of s.bodies) if (b.id === id) hp = b.integrity; return hp; }
const tag = function (e) { return e.tick + ':' + e.type + (e.type === 'REVEAL' ? '(' + e.cause.what + '/' + e.cause.why + ')' : e.type === 'KILL' || e.type === 'LOCK_BURN' ? '#' + e.subject : ''); };

/* =====================================================================================
 * 0) 回归：补丁内核在 M1.5 三关上必须与原内核逐 tick 一致（M2 机制是纯增量）
 * ===================================================================================== */
(function () {
  const proj = function (s) { return JSON.stringify([s.tick, s.gridDownTick, s.bodies.map(function (b) { return [b.id, b.x, b.y, b.heat, b.integrity, b.alive, b.detected]; }),
    s.grid.nodes.map(function (n) { return [n.alive, n.powered, n.revealed, n.laser ? [n.laser.aim, n.laser.waste, n.laser.overheat] : 0]; })]); };
  let bad = 0, runs = 0;
  for (const l of [1, 2, 3]) for (const sc of ['A', 'B']) {
    const a = OD.runMission(OD.buildWorld(l, sc), OD.compilePlan(OD.LEVELS[l - 1].demo, l)), b = BASE.runMission(BASE.buildWorld(l, sc), BASE.compilePlan(BASE.LEVELS[l - 1].demo, l));
    runs++; N++;
    if (a.history.length !== b.history.length || a.outcome !== b.outcome) { bad++; continue; }
    for (let i = 0; i < a.history.length; i++) if (proj(a.history[i]) !== proj(b.history[i])) { bad++; break; }
  }
  out('[0] 回归：补丁内核 vs 原内核，三关示范 × A/B 逐 tick 比对', runs, '局，不一致', bad);
  if (bad) process.exitCode = 1;
})();

/* =====================================================================================
 * A) 治摇鼠标：三座同外观穹顶（核心 / 伏击塔 / 金库 随机排列，共 6 种），三座明塔接在核心上
 * ===================================================================================== */
MARK.push(N);
const ARENA = mkLevel([120, 180, 240], [85, 275, 0]), LOAD = 60;
const PERMS = [['substation', 'trap', 'vault'], ['substation', 'vault', 'trap'], ['trap', 'substation', 'vault'], ['vault', 'substation', 'trap'], ['trap', 'vault', 'substation'], ['vault', 'trap', 'substation']];
const POOL = [];        // 接力计划池，C 段复用
(function () {
  out('\n[A] 穹顶 120°/180°/240°，明塔 85°/275°/0°；罩底 6 种排列逐一实战');
  // —— 预演的诚实边界：6 种排列在玩家已知世界里是同一个状态
  const kinds = function (hide) { const m = {}; for (const pm of PERMS) m[JSON.stringify(known(world(ARENA, pm, { load: LOAD }), hide))] = 1; return Object.keys(m).length; };
  out('  6 种排列在玩家已知世界里有几种长相：输电干线照常画出来 =', kinds(false), '（核心 3 个位置各一种 → 干线一汇聚就把核心指出来了）；干线也入雾 =', kinds(true));

  // —— 打法 1：单发瞎蒙。刺客从某座穹顶正上方径直砸下去（落点 = 发射方位角，不需要瞄准）
  let right = 0, rightN = 0, wrong = 0, wrongN = 0; const why = {};
  for (let i = 0; i < 3; i++) for (const c of [{ sp: 0.45, S: -1 }, { sp: 0.45, S: 115 }, { sp: 0.3, S: 172 }]) for (const pm of PERMS) {
    const r = run(ARENA, world(ARENA, pm, { load: LOAD }), mkPlan(null, { deg: ARENA.nodes[i].deg, sp: c.sp, S: c.S }));
    const hit = pm[i] === 'substation', win = r.outcome === 'GRID';
    if (hit) { rightN++; if (win) right++; else { const k = evs(r, ['KILL']).length ? '途中被击毁' : '其它'; why[k] = (why[k] || 0) + 1; } }
    else { wrongN++; if (win) wrong++; }
  }
  out('  单发瞎蒙  ：蒙对穹顶时', pct(right, rightN), '（没赢的原因', JSON.stringify(why) + '），蒙错时', pct(wrong, wrongN), '→ 总胜率', pct(right + wrong, rightN + wrongN));

  // —— 打法 2：前锋 + 接力。线索 = 负载显形（塔开火累计 LOAD 个「塔·tick」后核心穹顶发热显形）；刺客只按一个【锁定已探明核心】
  const decs = [{ deg: 60, sp: 0.4, aim: 0, F: 30 }, { deg: 300, sp: 0.4, aim: 0, F: 30 }], dist = {}, rows = [];
  let w = 0, n = 0, reachOk = 0, reachWin = 0, reachN = 0, nrN = 0, nrWin = 0, cmp = 0, cmpOk = 0; const lose = {};
  for (const d of decs) for (const sp of [0.2, 0.25, 0.3]) for (const t0 of [0, 40]) {
    const as = { deg: 180, sp: sp, t0: t0, lock: 1 }, P = mkPlan(d, as);
    // 玩家视角：已知世界里预演 → 读出【何时显形】与【那一刻刺客一次点火够得着几座穹顶】
    const pv = run(ARENA, known(world(ARENA, PERMS[0], { load: LOAD }), true), P, true), ex = evs(pv, ['CORE_EXPOSE'])[0];
    let reach = 0;
    if (ex) { const b = pv.history[ex.tick].bodies.filter(function (x) { return x.id === 2 && x.alive; })[0];
      if (b) for (let i = 0; i < 3; i++) if (OD.aimBurn(b, ARENA.nodes[i].deg * D).miss <= OD.C.EMP_ARC * 0.5) reach++; }
    let k = 0, sig = '';
    for (const pm of PERMS) {
      const r = run(ARENA, world(ARENA, pm, { load: LOAD }), P), win = r.outcome === 'GRID';
      if (win) k++; sig += win ? 'W' : 'x';
      const rv = evs(r, ['REVEAL']).filter(function (e) { return e.cause.why === 'LOAD'; })[0];
      if (ex && rv) { cmp++; if (rv.tick === ex.tick) cmpOk++; }
      if (!win) {         // 输在哪：只读事件日志
        const lb = evs(r, ['LOCK_BURN']).length, lf = evs(r, ['LOCK_FAIL']).length, kl = evs(r, ['KILL']).filter(function (e) { return e.subject === 2; })[0];
        const y = !lb && !lf ? '核心始终没显形' : lf ? '显形时已够不着' : !kl ? '其它' : kl.cause.by.some(function (id) { return id < ARENA.nd; }) ? '接力途中被伏击塔击毁' : '接力途中被明塔击毁';
        lose[y] = (lose[y] || 0) + 1;
      }
    }
    w += k; n += 6; dist[k] = (dist[k] || 0) + 1;
    if (reach === 3) { reachN++; reachOk += k === 6 ? 1 : 0; reachWin += k; } else { nrN++; nrWin += k; }
    rows.push({ d: d, as: as, k: k, sig: sig, reach: reach, ex: ex ? ex.tick : -1 });
  }
  rows.sort(function (a, b) { return b.k - a.k; });
  for (const r of rows.slice(0, 2)) POOL.push({ dec: r.d, as: r.as });
  out('  前锋+接力 ：12 套接力计划（诱饵 60°/300° × 刺客初速 0.2/0.25/0.3 × 晚 0/40 tick）× 6 排列 → 总胜率', pct(w, n), '；每套计划赢几种排列：', JSON.stringify(dist));
  out('    输掉的', n - w, '局输在：', JSON.stringify(lose));
  out('    预演读出的显形时刻 vs 实战：72 局里', cmp, '局的核心是被负载逼出来的，其中', cmpOk, '局与预演同一 tick（例：第', rows[0].ex, 'tick）→ 预演知道【何时】掀牌，不知道【哪一座】');
  out('    预演里「显形那一刻够得着 3/3 座穹顶」的计划', reachN, '套，胜率', pct(reachWin, reachN * 6), '，其中全排列通吃', reachOk, '套；够不全的', nrN, '套，胜率', nrN ? pct(nrWin, nrN * 6) : '-');
  out('    最稳的两套：', rows.slice(0, 2).map(function (r) { return '诱饵@' + r.d.deg + '° 刺客初速' + r.as.sp + ' 晚' + r.as.t0 + 'tick → ' + r.sig; }).join(' | '));
  const bad = rows.filter(function (r) { return r.k < 6; })[0];
  if (bad) { const i = bad.sig.indexOf('x'), r = run(ARENA, world(ARENA, PERMS[i], { load: LOAD }), mkPlan(bad.d, bad.as));
    out('    一局翻车样本（核心在', ARENA.nodes[PERMS[i].indexOf('substation')].deg + '°）：', evs(r, ['REVEAL', 'LOCK_BURN', 'LOCK_FAIL', 'KILL', 'EMP_HIT']).map(tag).join(' ')); }

  // —— 对照 1：同样带诱饵，但刺客不接力，从猜的那座穹顶正上方直接砸下去（把「有诱饵」和「有接力」拆开看）
  let gr = 0, grN = 0, gw = 0, gwN = 0;
  for (const d of decs) for (const sp of [0.2, 0.3]) for (let i = 0; i < 3; i++) for (const pm of PERMS) {
    const win = run(ARENA, world(ARENA, pm, { load: LOAD }), mkPlan(d, { deg: ARENA.nodes[i].deg, sp: sp, t0: 40 })).outcome === 'GRID';
    if (pm[i] === 'substation') { grN++; if (win) gr++; } else { gwN++; if (win) gw++; }
  }
  out('  对照 1（带诱饵、不接力、蒙一座）：蒙对时', pct(gr, grN), '，蒙错时', pct(gw, gwN), '→ 总胜率', pct(gr + gw, grN + gwN));

  // —— 对照 2：没有负载线索，只能靠诱饵飞进罩半径 1.0R 亲眼掀牌
  let w2 = 0, n2 = 0;
  for (const d of [{ deg: 180, sp: 0.45, aim: 0, F: 40 }, { deg: 120, sp: 0.4, aim: 12, F: 40 }]) for (const t0 of [0, 40]) for (const pm of PERMS) {
    if (run(ARENA, world(ARENA, pm, {}), mkPlan(d, { deg: 180, sp: 0.2, t0: t0, lock: 1 })).outcome === 'GRID') w2++; n2++;
  }
  out('  对照 2（接力，但无负载线索，只靠诱饵贴脸掀牌；诱饵改飞 180°/120° 去贴穹顶，计划与上面不同）：4 套计划 × 6 排列 → 胜率', pct(w2, n2));
})();

/* =====================================================================================
 * B) 插件涌现：同一套计划，只换母舱身上的物理量
 * ===================================================================================== */
MARK.push(N);
const SHELL = { shell: 1 }, PRISM = { mirror: 1 }, GLAND = { innerHeatMax: 160, ventMass: 4, ventGain: 1.6 };
(function () {
  out('\n[B] 火线场地：变电站 180°，双塔 150°/210° 贴身；诱饵在前直冲，刺客同线尾随（16 套时序）');
  const F = { id: 8, pods: [1, 2], quota: 3, grades: [0, 0, 0, 0], nodes: [{ type: 'substation', deg: 180 }, { type: 'laser', deg: 150 }, { type: 'laser', deg: 210 }], edges: [[0, 1], [0, 2]] };
  const res = { base: [], shell: [], prism: [] }, lo = { base: null, shell: { 1: SHELL }, prism: { 1: PRISM } };
  for (const dsp of [0.45, 0.35]) for (const lag of [20, 40, 60, 80]) for (const asp of [0.45, 0.35]) for (const k in lo) {
    const r = run(F, dress(OD.buildWorld(F, 'B'), { loadout: lo[k] }), mkPlan({ deg: 180, sp: dsp, aim: 0, F: 20 }, { deg: 180, sp: asp, t0: lag }));
    res[k].push({ win: r.outcome === 'GRID', hp: hpOf(r, 2), oh: evs(r, ['OVERHEAT']).map(function (e) { return e.tick; }), r: r, key: dsp + '/' + lag + '/' + asp });
  }
  const line = function (k) {
    const a = res[k], w = a.filter(function (x) { return x.win; }), oh = a.map(function (x) { return x.oh.length ? x.oh[0] : 999; }).sort(function (p, q) { return p - q; });
    return pct(w.length, a.length) + '，胜局刺客剩余完整度 ' + (w.length ? w.map(function (x) { return Math.ceil(x.hp); }).sort(function (p, q) { return q - p; }).join('/') : '-') + '（满 60），首次过热最早 tick ' + (oh[0] === 999 ? '无' : oh[0]);
  };
  out('  无插件        ：', line('base'));
  out('  诱饵装[碎屑壳]：', line('shell'));
  out('  诱饵装[棱镜]  ：', line('prism'));
  const firstShot = function (r) {      // 炮塔第一次打到刺客的那一拍：[tick, 该塔已攒的废热]
    for (const s of r.history) for (const n of s.grid.nodes) if (n.laser && n.laser.firing && n.laser.targetId === 2) return 't' + s.tick + '/废热' + Math.round(n.laser.waste);
    return '没挨打'; };
  for (const k of ['shell', 'prism']) {
    const gain = [], lost = [];
    for (let i = 0; i < 16; i++) { if (res[k][i].win && !res.base[i].win) gain.push(i); if (!res[k][i].win && res.base[i].win) lost.push(i); }
    out('  ' + (k === 'shell' ? '碎屑壳' : '棱镜') + '相对无插件：新赢', gain.length, '套，反而输掉', lost.length, '套' +
      (lost.length ? '；输掉的那套里刺客首次挨打：无插件 ' + firstShot(res.base[lost[0]].r) + ' → 装插件 ' + firstShot(res[k][lost[0]].r) + '（过热线 80）' : ''));
  }
  const sw = res.shell.filter(function (x) { return x.win; })[0];
  if (sw) out('  碎屑壳战例', sw.key, '：', evs(sw.r, ['KILL', 'DEBRIS', 'DEBRIS_GONE', 'OVERHEAT', 'EMP_HIT']).map(tag).join(' '));
  const pw = res.prism.filter(function (x) { return x.win; }).sort(function (a, b) { return b.hp - a.hp; })[0];
  if (pw) out('  棱镜战例  ', pw.key, '：', evs(pw.r, ['KILL', 'OVERHEAT', 'EMP_HIT']).map(tag).join(' '));

  // —— 残骸半衰期：单独放一枚带壳诱饵，看云从生成到消失
  const solo = OD.runSim(dress(OD.buildWorld(F, 'B'), { loadout: { 1: SHELL } }), OD.compilePlan(mkPlan({ deg: 180, sp: 0.35, aim: 0, F: 20 }, null), F), 600); N++;
  let born = -1, gone = -1, tauEnd = 0;
  for (const s of solo) { if (s.clouds.length && born < 0) born = s.tick; if (born >= 0 && gone < 0 && !s.clouds.length) gone = s.tick; if (s.clouds.length) tauEnd = s.clouds[0].tau; }
  const C = OD.C, tr = function (t) { return Math.round(100 * Math.exp(-C.KESSLER_TAU * Math.pow(0.5, t / C.KESSLER_HALF))); };
  out('  残骸云寿命：第', born, 'tick 生成 → 第', gone, 'tick 消失（随残骸原轨道坠地，末态光学厚度', tauEnd.toFixed(2) + '）；就算悬在空中，理论最长', Math.ceil(C.KESSLER_HALF * Math.log2(C.KESSLER_TAU / C.KESSLER_MIN)), 'tick <', C.MAX_TICKS);
  out('  穿云心透射率：0s', tr(0) + '% → 3s', tr(60) + '% → 6s', tr(120) + '% → 9s', tr(180) + '%（任务从不等云散，结束条件不变）');

  // —— 盐腺：第 2 关拓扑（变电站 180°，双塔 145°/215°），憋气 → 侧抛废热球
  const L2 = OD.LEVELS[1], g = { base: { w: 0, n: 0, lure: 0, heat: 0, hp: [] }, gland: { w: 0, n: 0, lure: 0, heat: 0, hp: [] } };
  const mkW = function (k) { return dress(OD.buildWorld(2, 'B'), { loadout: k === 'gland' ? { 2: GLAND } : null }); };
  for (const k in g) for (const deg of [160, 200]) for (const sv of [[55, 125], [40, 105]]) for (const side of [90, -90]) {
    const mk = function (aim) { return mkPlan(null, { deg: deg, sp: 0.45, aim: aim, S: sv[0], V: sv[1], side: side }); };
    const f = function (aim) { const b = OD.ballistic(mkW(k), OD.compilePlan(mk(aim), L2), 2); N++; return b.type === 'GROUND' ? OD.wrapPi(b.angle - Math.PI) : 9; };
    let a0 = 0, f0 = f(a0), a1 = a0 - f0 / D * 0.6, f1 = f(a1);                // 割线法把落点对准 180°
    for (let i = 0; i < 4 && Math.abs(f1) > 0.02 && f1 !== f0; i++) { const a2 = a1 - f1 * (a1 - a0) / (f1 - f0); a0 = a1; f0 = f1; a1 = Math.max(-60, Math.min(60, a2)); f1 = f(a1); }
    if (Math.abs(f1) > OD.C.EMP_ARC) continue;
    const r = run(L2, mkW(k), mk(a1)); g[k].n++;
    if (r.outcome === 'GRID') { g[k].w++; g[k].hp.push(Math.round(hpOf(r, 2))); }
    const v = evs(r, ['VENT'])[0]; if (v) g[k].heat = Math.max(g[k].heat, v.cause.ballHeat);
    for (const s of r.history) for (const n of s.grid.nodes) if (n.laser && n.laser.firing && n.laser.targetId >= 10) g[k].lure++;
  }
  const bend = function (k) {           // 同一条入轨弹道，侧抛前后落点挪了多少度
    const land = function (V) { const b = OD.ballistic(mkW(k), OD.compilePlan(mkPlan(null, { deg: 160, sp: 0.45, aim: -3, S: 55, V: V, side: 90 }), L2), 2); N++; return b.angle; };
    return Math.abs(OD.wrapPi(land(125) - land(-1)) / D).toFixed(1); };
  out('  侧抛一次把落点挪开：无插件', bend('base') + '°，装[盐腺]', bend('gland') + '°；憋气上限', OD.C.SILENT_FILL ? 100 / OD.C.SILENT_FILL : 0, '→', GLAND.innerHeatMax / OD.C.SILENT_FILL, 'tick');
  for (const k in g) out('  ' + (k === 'base' ? '无插件  ' : '装[盐腺]') + '：能瞄上的', g[k].n, '套里赢', g[k].w, '；废热球最高初温', Math.round(g[k].heat),
    '；炮塔被废热球骗走合计', g[k].lure, 'tick；反冲 Δv =', (OD.C.VENT_EJECT_V * (k === 'gland' ? GLAND.ventMass : OD.C.BALL_MASS) / 10).toFixed(2), 'R/s；胜局剩余完整度', g[k].hp.join('/') || '-');
})();

MARK.push(N);
/* =====================================================================================
 * C) 三波战役：敌军明牌零和换防 × 插件装载矩阵 → 保底路线 vs 贪婪路线
 * ===================================================================================== */
(function () {
  // 三种防守姿态：每种 = 一项增益 + 一项代价，全部是炮塔 / 传感器 / 条令上已有的物理量
  const POST = {
    '常规':     { },
    '冷目标优先': { mode: 'COLD', laser: { slew: 6 * D * 0.55 } },            // 不再追最热的；代价：炮塔转速 -45%
    '光学警觉':  { gain: 1.6, laser: { wasteMax: 48 } },                      // 探测距离 ×1.26；代价：连射 2.4 秒就过热（原 4 秒）
  };
  // 明牌换防规则：只看上一波结算单上本来就有的两个数
  const nextPosture = function (st) { return st.lureSec >= 3 ? '冷目标优先' : st.seenSec <= 2 ? '光学警觉' : '常规'; };
  const LOADS = { '无': null, '诱饵:碎屑壳': { 1: SHELL }, '诱饵:棱镜': { 1: PRISM }, '刺客:棱镜': { 2: PRISM }, '刺客:盐腺': { 2: GLAND } };
  const need = function (l) { return l === '无' ? null : l.split(':')[1]; };
  const P3 = [PERMS[0], PERMS[3], PERMS[4]];          // 核心分别在 120° / 180° / 240°
  const vent = { S: 10, V: 70, side: 90, S2: 71 };    // 「憋气 3 秒 → 侧抛废热球 → 恢复散热」变体；LOCK 会自动修正反冲
  const HARD = mkLevel([120, 180, 240], [150, 210, 0]);            // 每座穹顶 30° 旁都蹲着一座明塔
  const d180 = { deg: 180, sp: 0.4, aim: 0, F: 20 };
  const SETS = [
    { name: '宽松场地（同 A：明塔 85°/275°/0°）', lv: ARENA, plans: POOL.concat([{ dec: POOL[0].dec, as: Object.assign({}, POOL[0].as, vent) }]) },
    { name: '火线场地（明塔 150°/210°/0° 贴着穹顶）', lv: HARD, plans: [{ dec: d180, as: { deg: 180, sp: 0.3, t0: 20, lock: 1 } },
      { dec: { deg: 150, sp: 0.4, aim: 0, F: 20 }, as: { deg: 180, sp: 0.25, t0: 20, lock: 1 } }, { dec: d180, as: Object.assign({ deg: 180, sp: 0.3, t0: 30, lock: 1 }, vent) }] },
  ];
  out('\n[C] 三波战役。矩阵每格 = 3 套计划 × 核心 3 个位置共 9 局里赢几局（括号 = 最好的那套计划赢几个位置）');
  for (const S of SETS) {
    S.M = {}; out('  ' + S.name);
    out('    ' + '姿态'.padEnd(7, '　') + Object.keys(LOADS).map(function (l) { return l.padEnd(9, '　'); }).join(''));
    for (const p in POST) { S.M[p] = {}; let line = '    ' + p.padEnd(7, '　');
      for (const l in LOADS) {
        let tot = 0, best = { k: -1, plan: 0 };
        for (let i = 0; i < S.plans.length; i++) {
          let k = 0; for (const pm of P3) if (run(S.lv, world(S.lv, pm, Object.assign({ load: LOAD, loadout: LOADS[l] }, POST[p])), mkPlan(S.plans[i].dec, S.plans[i].as)).outcome === 'GRID') k++;
          tot += k; if (k > best.k) best = { k: k, plan: i };
        }
        S.M[p][l] = { tot: tot, k: best.k, plan: best.plan }; line += (tot + '/9(' + best.k + ')').padEnd(13, ' ');
      }
      out(line); }
  }

  // —— 插件之间的相互牵制：诱饵装棱镜 → 明塔更早过热 → 总开火时间变短 → 负载攒不够，核心不显形
  (function () {
    const pl = SETS[0].plans[0], f = function (lo) {
      const r = run(ARENA, world(ARENA, PERMS[0], { load: LOAD, loadout: lo }), mkPlan(pl.dec, pl.as)); let ft = 0, ml = 0;
      for (const s of r.history) { for (const n of s.grid.nodes) if (n.type === 'laser' && n.laser.firing) ft++; ml = Math.max(ml, s.grid.load || 0); }
      return '明塔开火合计 ' + ft + ' 塔·tick，负载峰值 ' + ml + '/' + LOAD + '，' + (r.outcome === 'GRID' ? '断网' : '失败'); };
    out('  宽松场地同一计划（核心在 120°）：不装 → ' + f(null) + '；诱饵装棱镜 → ' + f({ 1: PRISM }));
  })();

  // —— 搜刮算术：配额 3 发；金库 2 发；没探明的罩子要先花 1 发炸开
  const hv = function (w, order) { let H = OD.harvestInit(ARENA); for (const id of order) H = OD.harvestApply(w, H, id); return H; };
  const demo = world(ARENA, PERMS[0], {}); demo.grid.nodes[0].revealed = true;                    // 核心已显形，金库(2号罩)没探明
  const h1 = hv(demo, [2, 2, 0]); demo.grid.nodes[2].revealed = true; const h2 = hv(demo, [2, 0]);
  out('  搜刮算术：金库没探明 → 炸开 1 + 撬 2 = 3 发用光，核心没拆（过关=' + h1.subDown + '，插件 ' + h1.plugins + '）；飞行中探明 → 撬 2 + 拆核心 1（过关=' + h2.subDown + '，插件 ' + h2.plugins + '，警戒 +' + h2.alert + '）');

  // —— 状态流转走查：三波核心依次在 120° / 180° / 240°；输了也继续（每波免费补给基础母舱）。
  //    每波按上面的矩阵挑「手里有的装载里最好的」→ 这是事先知道哪套好用的最好情况，只用来看状态怎么流转，不是胜率估计
  const campaign = function (S, greedy) {
    let own = [], total = 0, posture = '常规', alertSum = 0, wins = 0; const log = [];
    for (let w = 0; w < 3; w++) {
      let pick = null;
      for (const l in LOADS) { if (need(l) && own.indexOf(need(l)) < 0) continue; const c = S.M[posture][l]; if (!pick || c.tot > pick.c.tot) pick = { l: l, c: c }; }
      const pl = S.plans[pick.c.plan];
      const r = run(S.lv, world(S.lv, P3[w], Object.assign({ load: LOAD, loadout: LOADS[pick.l] }, POST[posture])), mkPlan(pl.dec, pl.as));
      const last = r.history[r.history.length - 1]; let H = OD.harvestInit(S.lv), got = '';
      if (r.outcome === 'GRID') {
        wins++;
        const opts = OD.harvestOptions(last, H), core = opts.filter(function (o) { return o.kind === 'substation'; })[0], vault = opts.filter(function (o) { return o.kind === 'vault'; })[0];
        const order = greedy && vault ? [vault.id, core.id] : [core.id].concat(opts.filter(function (o) { return o.kind === 'laser'; }).slice(0, 2).map(function (o) { return o.id; }));
        for (const id of order) H = OD.harvestApply(last, H, id);
        if (greedy && !vault) got = '金库没探明，没撬';
      }
      const st = OD.settle(S.lv, r.history, r.outcome, H); total += st.score; alertSum += st.alert;
      const np = w < 2 ? nextPosture(st.stats) : '';
      if (H.plugins) {          // 换防公告在前，挑插件在后：挑对下一波姿态最有用的那件
        let bestP = null, bestK = -1;
        for (const l in LOADS) { const c = need(l); if (!c || own.indexOf(c) >= 0) continue; const k = S.M[np || posture][l].tot; if (k > bestK) { bestK = k; bestP = c; } }
        if (bestP) { own = own.concat([bestP]); got = '撬金库 → [' + bestP + ']'; }
      }
      log.push('    第 ' + (w + 1) + ' 波 敌军【' + posture + '】 装载【' + pick.l + '】(矩阵 ' + pick.c.tot + '/9) → ' + (r.outcome === 'GRID' ? '断网@' + r.decidedTick : '失败') +
        ' 诱骗 ' + st.stats.lureSec.toFixed(1) + 's 暴露 ' + st.stats.seenSec.toFixed(1) + 's 评分 ' + st.score + st.grade + (got ? '；' + got : '') + (np ? '；敌军公告下一波【' + np + '】' : ''));
      posture = np || posture;
    }
    return { log: log, total: total, own: own, alert: alertSum, wins: wins };
  };
  for (const S of SETS) for (const g of [false, true]) { const c = campaign(S, g);
    out('  ' + S.name.slice(0, 4) + ' · ' + (g ? '贪婪路线（金库探明了就撬）' : '保底路线（只拆核心与明塔）') + '：赢', c.wins, '/3 波，总分', c.total, '，手里插件', JSON.stringify(c.own), '，累计警戒', c.alert); for (const l of c.log) out(l); }
})();

out('\n各段局数：回归 ' + MARK[0] + '，A ' + (MARK[1] - MARK[0]) + '，B ' + (MARK[2] - MARK[1]) + '，C ' + (N - MARK[2]) + '（含弹道试射）');
out('合计', N, '局模拟，用时', ((Date.now() - T0) / 1000).toFixed(1), '秒');

// M2.5 · 🛰️ 分导子母弹头（SPLIT）+ 第 5 关【星环要塞 · 级联剪枝】的模拟核心契约。由 tools/test-sim.js 调用（同一个 OD、同一个 T）。
// 全部是秒级的小样本断言（参数都是 Step 1 校准脚本实测出来的固定值），不做网格扫表。
module.exports = function (OD, T) {
  const C = OD.C, D = OD.D2R, L5 = OD.LEVELS[4];
  const events = (H, type) => { const out = []; for (const s of H) for (const e of s.events) if (e.type === type) out.push(e); return out; };
  const plan5 = extra => { const p = JSON.parse(JSON.stringify(L5.demo)); if (extra) extra(p); return p; };
  const land = (x, y, vx, vy) => { for (let t = 0; t < 600; t++) { const r2 = x * x + y * y, r = Math.sqrt(r2), g = -C.GM / (r2 * r); vx += g * x * C.DT; vy += g * y * C.DT; x += vx * C.DT; y += vy * C.DT; const rr = Math.sqrt(x * x + y * y); if (rr <= 1) return Math.atan2(y, x); if (rr > C.R_BOUNDS) return null; } return null; };
  const fnv = list => { let h = 0x811c9dc5; for (const s of list) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };

  // 0) 第 4 关零退化：6 副牌 × start/demo × 普通/高警戒 × 不挂/诱饵棱镜/刺客棱镜 = 72 局整场哈希，与 ace46b5 实测摘要相同
  const L4 = OD.LEVELS[3], g4 = [];
  for (const d of OD.DECKS) for (const pk of ['start', 'demo']) for (const alert of [false, true]) for (const plug of [0, 1, 2]) {
    const p = JSON.parse(JSON.stringify(L4[pk])); if (plug && p.launches[plug]) p.launches[plug].plug = 'prism';
    const r = OD.runMission(OD.buildWorld(4, d, { alert }), OD.compilePlan(p, 4)); g4.push(r.outcome + '@' + r.decidedTick + '/' + r.endTick + ':' + OD.hashRange(r.history, 0, r.endTick));
  }
  const w4 = OD.buildWorld(4, 'TSV', {});
  T('level 4 is tick-for-tick identical to ace46b5 (72 whole-mission hashes incl. alert and prism); its world carries no deck pool',
    fnv(g4) === '6e7fcea7' && w4.grid.decks === undefined, 'digest ' + fnv(g4));

  // 1) 常数与注册表
  T('M2.5 constants and registry: MIRV_V 0.25 / MIRV_MASS 2 / MIRV_HP 30; PLUGINS.mirv = { splits: 1 } (frozen); SPLIT runs last in a tick (order 4)',
    C.MIRV_V === 0.25 && C.MIRV_MASS === 2 && C.MIRV_HP === 30 && OD.PLUGINS.mirv.stats.splits === 1 && Object.isFrozen(OD.PLUGINS.mirv.stats) &&
    OD.ACTIONS.SPLIT.order === 4 && Object.keys(OD.PLUGINS).join() === 'prism,mirv');
  T('level 5 is pure topology data: domes 145/180/215, towers 75/285/125/235, core feeds only L1/L2, L3/L4 hang off them; quota 3; 5-deck pool (no VTS)',
    L5.nodes.map(n => n.type[0] + n.deg).join() === 'c145,c180,c215,l75,l285,l125,l235' && JSON.stringify(L5.edges) === '[[-1,3],[-1,4],[3,5],[4,6]]' &&
    L5.quota === 3 && L5.decks.join() === 'STV,SVT,TSV,VST,TVS' && Object.isFrozen(L5.decks));

  // 2) 牌池：每座穹顶战前仍是三种可能；5 副牌的已知世界逐字节相同；牌池外的牌回落到第一副
  const opt = OD.deckOptions(OD.buildWorld(5, 'TSV', {}).grid.nodes, () => null, L5.decks);
  const masks = L5.decks.map(d => JSON.stringify(OD.maskWorld(OD.buildWorld(5, d, {}))));
  T('deck pool: every dome is still substation / trap / vault before the fight; the 5 known worlds are byte-identical; an off-pool deck falls back to the first',
    [0, 1, 2].every(i => Object.keys(opt[i]).sort().join() === 'substation,trap,vault') && new Set(masks).size === 1 &&
    OD.coreOf(OD.buildWorld(5, 'VTS', {}).grid.nodes).id === 0 && OD.buildWorld(5, 'TSV', {}).grid.decks === L5.decks);
  const prev = L5.decks.map(d => { const r = OD.runMission(OD.maskWorld(OD.buildWorld(5, d, {})), OD.compilePlan(L5.demo, 5), true); return r.endTick + OD.hashRange(r.history, 0, r.endTick); });
  T('the demo preview hashes identically under all 5 decks', new Set(prev).size === 1, prev[0]);

  // 3) 串联支路电流：L3 开火的电流经 L1 的干线输送，L1 与 L3 同时开火时 L1 的抽电每拍 +2；示范在 5 副牌里同一拍烧亮电缆
  const HD = OD.runMission(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(L5.demo, 5)).history;
  let dbl = -1, solo = -1;
  for (let i = 1; i < HD.length; i++) {
    const n = HD[i].grid.nodes, df = n[3].laser.feed - HD[i - 1].grid.nodes[3].laser.feed;
    if (dbl < 0 && n[3].laser.firing && n[5].laser.firing && df === 2) dbl = i;
    if (solo < 0 && n[3].laser.firing && !n[5].laser.firing && df === 1) solo = i;
  }
  const cab = L5.decks.map(d => { const e = events(OD.runMission(OD.buildWorld(5, d, {}), OD.compilePlan(L5.demo, 5)).history, 'REVEAL').find(e => e.cause.why === 'CABLE'); return e ? e.tick + ':' + e.cause.by : '-'; });
  T('series feed: the root cable carries every firing tower downstream (L1 + L3 firing -> +2 per tick, L1 alone -> +1); the demo lights the cable at the same tick in all 5 decks',
    dbl > 0 && solo > 0 && new Set(cab).size === 1 && cab[0] === '123:3', 'double@' + dbl + ' single@' + solo + ' cable ' + cab[0]);

  // 4) 分导敲咽喉塔：EMP 子弹头砸瘫 L1 / L2，串联在下游的 L3 / L4 当场断电（实战与预演一致），另一条支路照常带电
  const casc = [[330, -20, -177, 3, 5, 6], [30, 20, 177, 4, 6, 5]].map(([deg, aim, sd, hit, down, other]) => {
    const cm = OD.compilePlan({ launches: { 2: { deg, speed: 0.45, aim, tick: 0, plug: 'mirv' } }, keyframes: [{ id: 5, podId: 2, tick: 40, action: 'SPLIT', arg: sd * D }] }, 5);
    const R = OD.runMission(OD.buildWorld(5, 'TSV', {}), cm, true), M = OD.runMission(OD.maskWorld(OD.buildWorld(5, 'TSV', {})), cm, true);
    const e = events(R.history, 'EMP_HIT').find(x => x.subject >= 10 && x.cause.victims.indexOf(hit) >= 0); if (!e) return { ok: false };
    const sR = R.history[e.tick], sM = M.history[e.tick], sB = R.history[e.tick - 1];
    return { ok: sB.grid.nodes[down].powered && !sR.grid.nodes[down].powered && sR.grid.nodes[down].alive && !sM.grid.nodes[down].powered && sR.grid.nodes[other].powered && sM.grid.nodes[other].powered &&
      OD.detectors(sR, { x: sR.grid.nodes[down].x * 1.3, y: sR.grid.nodes[down].y * 1.3, heat: 100, rcs: 10, lit: true }).indexOf(down) < 0, t: e.tick, n: sR.grid.nodes[down].name };
  });
  T('MIRV surgical cut: an EMP child knocks out the chokepoint L1 / L2 and the tower in series behind it goes dark and blind on the spot (real and preview alike)',
    casc.every(c => c.ok), casc.map(c => c.n + ' dark@' + c.t).join(', '));

  // 5) SPLIT 物理：动量守恒；子体继承载荷 / 实时温度 / 照明弹余量；母舱 splits 用尽后再分就作废
  const s0 = OD.runSim(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(plan5(p => { p.launches[2].plug = 'mirv'; p.launches[1].plug = 'mirv'; p.launches[2].tick = 0; }), 5), 30)[30];
  const sp = OD.cloneState(s0), em = [], emit = (type, subject, cause) => em.push({ type, subject, cause });
  const A = sp.bodies.find(b => b.id === 2), px = A.mass * A.vx, py = A.mass * A.vy, h0 = A.heat;
  OD.ACTIONS.SPLIT.apply(sp, A, { arg: 90 * D }, emit);
  const kid = sp.bodies[sp.bodies.length - 1];
  OD.ACTIONS.SPLIT.apply(sp, A, { arg: 0 }, emit);
  T('SPLIT conserves momentum; the child inherits payload (EMP), live heat and base heat, has no engine (0 burns / vents / silent), mass 2; the 2nd split is void',
    Math.abs(A.mass * A.vx + kid.mass * kid.vx - px) < 1e-12 && Math.abs(A.mass * A.vy + kid.mass * kid.vy - py) < 1e-12 && A.mass === 8 && kid.mass === C.MIRV_MASS &&
    kid.payload === 'emp' && kid.heat === h0 && kid.baseHeat === A.baseHeat && kid.burns + kid.vents + kid.canSilent === 0 && kid.integrity === C.MIRV_HP && kid.parent === 2 &&
    A.splits === 0 && em[0].type === 'SPLIT' && em[0].cause.child === kid.id && em[1].type === 'KF_VOID' && em[1].cause.why === 'EMPTY');
  const nk = OD.normalizeCommands({ launches: [{ podId: 2, tick: 0, angle: 0, vx: 0, vy: 0, plug: 'mirv' }], keyframes: [] }).launches[0];
  const p0 = OD.runSim(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(L5.demo, 5), 70)[70];
  T('MIRV is just a registered plugin (splits = 1 on the pod); an unplugged pod has no splits field and SPLIT on it is void', nk.plug === 'mirv' && s0.bodies.find(b => b.id === 2).splits === 1 &&
    p0.bodies.find(b => b.id === 2).splits === undefined && events(OD.runSim(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(plan5(p => p.keyframes.push({ id: 7, podId: 2, tick: 90, action: 'SPLIT', arg: 0 })), 5), 92), 'KF_VOID').some(e => e.cause.action === 'SPLIT'));

  // 6) 诱饵 FLARE → SPLIT：分出的是无 EMP 的高温子诱饵（继承温度与照明弹余量），两颗火球同时被两座塔照——霸占两个供电名额
  const HF = OD.runMission(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(plan5(p => { p.launches[1].plug = 'mirv'; p.keyframes.push({ id: 7, podId: 1, tick: 40, action: 'SPLIT', arg: -90 * D }); }), 5)).history;
  const se = events(HF, 'SPLIT')[0], cid = se.cause.child, sk = HF[se.tick].bodies.find(b => b.id === cid), sm = HF[se.tick].bodies.find(b => b.id === 1);
  let both = 0; for (const s of HF) { const a = s.grid.nodes.filter(n => n.laser && n.laser.firing && n.laser.targetId === 1).length, b = s.grid.nodes.filter(n => n.laser && n.laser.firing && n.laser.targetId === cid).length; if (a && b) both++; }
  T('decoy FLARE -> SPLIT: a hot fake child (payload none, same heat and flare time) and the mother are lased at the same time, filling both power slots',
    sk.payload === 'none' && sk.cls === 'decoy' && sk.heat === sm.heat && sk.flareTicks === sm.flareTicks && sk.flareTicks > 0 && both > 0 && !events(HF, 'EMP_HIT').some(e => e.subject === cid),
    'child heat ' + sk.heat.toFixed(1) + ' flare ' + sk.flareTicks + ' ticks · both lased ' + both + ' ticks');

  // 7) 💎 棱镜在第 5 关：挂诱饵把咽喉塔 L1 与串联下游的 L3 先后烧到过热；挂刺客 / 不挂都不过热，电缆照样在 123 烧亮
  const pr = [0, 1, 2].map(pl => { const H = OD.runMission(OD.buildWorld(5, 'TSV', {}), OD.compilePlan(plan5(p => { if (pl) p.launches[pl].plug = 'prism'; }), 5)).history;
    return { oh: events(H, 'OVERHEAT').map(e => H[0].grid.nodes[e.subject].name + '@' + e.tick).join(','), cab: (events(H, 'REVEAL').find(e => e.cause.why === 'CABLE') || { tick: -1 }).tick }; });
  T('prism on level 5: on the decoy it burns out the chokepoint L1 and then L3 behind it; on the assassin or unplugged nothing overheats; the cable still lights at 123',
    pr[0].oh === '' && pr[1].oh === 'L1@129,L3@147' && pr[2].oh === '' && pr.every(r => r.cab === 123), pr.map(r => r.oh || '-').join(' | '));

  // 8) 防逃课：单舱裸射（不放任何动作珠）直扑三座穹顶里的真核心，粗网格 0 胜
  let nn = 0, nw = 0;
  const table = {}, blank = OD.buildWorld({ id: 0, pods: [2], quota: 0, grades: [0, 0, 0, 0], nodes: [{ type: 'substation', deg: 0 }], edges: [] }, 'B', {});
  for (const sp2 of [0.2, 0.3, 0.45]) { table[sp2] = []; for (let aim = -60; aim <= 60; aim += 2) { const r = OD.ballistic(blank, OD.compilePlan({ launches: { 2: { deg: 0, speed: sp2, aim, tick: 0 } }, keyframes: [] }, { pods: [2] }), 2); table[sp2].push(r.type === 'GROUND' ? { aim, turn: r.angle } : null); } }
  for (const [dk, core] of [['STV', 145], ['TSV', 180], ['TVS', 215]]) for (let deg = 0; deg < 360; deg += 30) for (const sp2 of [0.2, 0.3, 0.45]) {
    const t = table[sp2]; let best = null;
    for (const x of t) if (x && (!best || Math.abs(OD.wrapPi(x.turn + deg * D - core * D)) < Math.abs(OD.wrapPi(best.turn + deg * D - core * D)))) best = x;
    if (!best || Math.abs(OD.wrapPi(best.turn + deg * D - core * D)) > C.EMP_ARC) continue;
    nn++; if (OD.runMission(OD.buildWorld(5, dk, {}), OD.compilePlan({ launches: { 2: { deg, speed: sp2, aim: best.aim, tick: 0 } }, keyframes: [] }, 5)).outcome === 'GRID') nw++;
  }
  T('anti-cheese: a lone assassin with no beads, aimed straight at the real core in each dome position, never cuts the grid', nn > 20 && nw === 0, nw + '/' + nn);

  // 9) 白板宽容正解：示范定格后，每副牌都有一击断网；在那一击的 ±3° 内照样断网；断网后 3 发配额 = 核心 1 + 金库 2（推理明朗）
  const KEY = { STV: ['VENT', -122], SVT: ['BURN', 43], TSV: ['BURN', -23], VST: ['BURN', -21], TVS: ['VENT', 77] }, wb = [];
  for (const d of L5.decks) {
    const R = OD.runMission(OD.buildWorld(5, d, {}), OD.compilePlan(L5.demo, 5)), t0 = events(R.history, 'REVEAL').find(e => e.cause.why === 'CABLE').tick, [act, deg] = KEY[d];
    const go = x => OD.runMission(R.history[t0], OD.compilePlan(plan5(p => p.keyframes.push({ id: 9, podId: 2, tick: t0, action: act, arg: x * D })), 5));
    const S = go(deg), tol = [-3, 3].every(k => go(deg + k).outcome === 'GRID');
    let hv = null;
    if (S.outcome === 'GRID') {
      const w = S.history[S.history.length - 1], core = OD.coreOf(w.grid.nodes).id, vi = w.grid.nodes.findIndex(n => n.content && n.content.type === 'vault');
      let H = OD.harvestApply(w, OD.harvestInit(5), core); const kv = OD.harvestKind(w.grid.nodes[vi], H, w); H = OD.harvestApply(w, H, vi);
      hv = { kv, used: H.used, sub: H.subDown, plug: H.plugins };
    }
    wb.push({ d, ok: S.outcome === 'GRID' && tol && hv && hv.kv === 'vault' && hv.used === 3 && hv.sub && hv.plug === 1, s: d + ' ' + act[0] + deg });
  }
  T('white route, all 5 decks: from the demo freeze one strike cuts the grid, ±3° around it still does, then core 1 + vault 2 fits the quota of 3',
    wb.every(x => x.ok), wb.map(x => x.s + (x.ok ? '' : '✗')).join(' | '));

  // 10) 分导拓宽猎杀扇面：STV（白板只能侧抛）里挂分导后，定格同拍「点火 + 分导」的命中方向从 0 变成一大片
  const RS = OD.runMission(OD.buildWorld(5, 'STV', {}), OD.compilePlan(plan5(p => { p.launches[2].plug = 'mirv'; }), 5)), tS = events(RS.history, 'REVEAL').find(e => e.cause.why === 'CABLE').tick;
  const sS = RS.history[tS], a = sS.bodies.find(b => b.id === 2), core = OD.coreOf(sS.grid.nodes).angle, hd = Math.atan2(a.vy, a.vx), ok = x => x !== null && Math.abs(OD.wrapPi(x - core)) <= C.EMP_ARC;
  let white = 0, mirv = 0;
  for (let deg = -180; deg < 180; deg += 8) {
    const dv = C.BURN_IMPULSE / a.mass, bvx = a.vx + Math.cos(hd + deg * D) * dv, bvy = a.vy + Math.sin(hd + deg * D) * dv;
    const run = kfs => OD.runMission(sS, OD.compilePlan(plan5(p => { p.launches[2].plug = 'mirv'; for (const k of kfs) p.keyframes.push(k); }), 5)).outcome === 'GRID';
    const kb = { id: 9, podId: 2, tick: tS, action: 'BURN', arg: deg * D };
    if (ok(land(a.x, a.y, bvx, bvy)) && run([kb])) white++;
    const h2 = Math.atan2(bvy, bvx), M = a.mass, mb = C.MIRV_MASS, k = C.MIRV_V * (M - mb) / M;
    for (const sd of [-135, -90, -45, 45, 90, 135]) {
      const ux = Math.cos(h2 + sd * D), uy = Math.sin(h2 + sd * D);
      if (!ok(land(a.x, a.y, bvx - ux * C.MIRV_V * mb / M, bvy - uy * C.MIRV_V * mb / M)) && !ok(land(a.x + ux * 0.03, a.y + uy * 0.03, bvx + ux * k, bvy + uy * k))) continue;
      if (run([kb, { id: 10, podId: 2, tick: tS, action: 'SPLIT', arg: sd * D }])) { mirv++; break; }
    }
  }
  T('MIRV widens the kill fan: in STV a BURN alone at the freeze never hits, BURN + same-tick SPLIT hits from many directions', white === 0 && mirv >= 3, 'BURN ' + white + ' vs BURN+SPLIT ' + mirv + ' (8° steps)');

  // 11) 弹道落点查询同样报出子体的落点（界面的子体磁吸与双弧线读它），且与实战落点一致
  const cmK = OD.compilePlan({ launches: { 2: { deg: 330, speed: 0.45, aim: -20, tick: 0, plug: 'mirv' } }, keyframes: [{ id: 5, podId: 2, tick: 40, action: 'SPLIT', arg: -177 * D }] }, 5);
  const bk = OD.ballistic(OD.maskWorld(OD.buildWorld(5, 'TSV', {})), cmK, 2), hk = events(OD.runMission(OD.buildWorld(5, 'TSV', {}), cmK, true).history, 'EMP_HIT').find(e => e.subject >= 10);
  T('ballistic() also reports each split child\'s landing (same angle and tick as the real impact)', bk.kids && bk.kids.length === 1 && bk.kids[0].type === 'GROUND' && bk.kids[0].angle === hk.cause.angle && bk.kids[0].tick === hk.tick,
    bk.kids ? 'child lands ' + (bk.kids[0].angle / D).toFixed(1) + '° @' + bk.kids[0].tick : 'no kids');
  // 12) 第 5 关零退化：6 副牌 × start/demo × 不挂/诱饵棱镜/刺客棱镜 × 另一舱挂分导 = 72 局整场哈希，与 5cb5d58 实测摘要相同（对决代码只加不改）
  const g5 = [];
  for (const d of OD.DECKS) for (const pk of ['start', 'demo']) for (const plug of [0, 1, 2]) for (const mv of [0, 1]) {
    const p = JSON.parse(JSON.stringify(L5[pk])); if (plug && p.launches[plug]) p.launches[plug].plug = 'prism'; if (mv) p.launches[plug === 2 ? 1 : 2].plug = 'mirv';
    const r = OD.runMission(OD.buildWorld(5, d, {}), OD.compilePlan(p, 5)); g5.push(r.outcome + '@' + r.decidedTick + '/' + r.endTick + ':' + OD.hashRange(r.history, 0, r.endTick));
  }
  T('level 5 is tick-for-tick identical to 5cb5d58 (72 whole-mission hashes incl. prism and MIRV mixes)', fnv(g5) === 'df312bdf', 'digest ' + fnv(g5));

  // 13) 级联剪枝完整闭环：诱饵南侧拖住 L2/L4；刺客北侧入轨即分导，子弹头砸瘫咽喉塔 L1 → 串联下游 L3 当场断电失明（全程未开一炮）→ 母舱顺黑障走廊点火斩首真核心
  const CUT = { launches: { 1: { deg: 270, speed: 0.3, aim: 0, tick: 0 }, 2: { deg: 30, speed: 0.3, aim: -30, tick: 0, plug: 'mirv' } },
    keyframes: [{ id: 1, podId: 1, tick: 30, action: 'FLARE', arg: 0 }, { id: 5, podId: 2, tick: 10, action: 'SPLIT', arg: 45 * D }, { id: 7, podId: 2, tick: 161, action: 'BURN', arg: -174 * D }] };
  const chain = d => {
    const R = OD.runMission(OD.buildWorld(5, d, {}), OD.compilePlan(CUT, 5)), H = R.history, hits = events(H, 'EMP_HIT');
    const kid = hits.find(e => e.subject >= 10), mom = hits.find(e => e.subject === 2), core = OD.coreOf(H[0].grid.nodes).id;
    const t1 = kid ? kid.tick : 0, l3 = H[t1] && H[t1].grid.nodes[5];
    return { R, ok: R.outcome === 'GRID' && kid && kid.cause.victims.join() === '3' && mom && mom.tick > t1 && mom.cause.victims.indexOf(core) >= 0 &&
      l3.alive && !l3.powered && H.every(s => !s.grid.nodes[5].laser.firing) && H[t1].bodies.some(b => b.id === 2 && b.alive) && events(H, 'KILL').every(e => e.subject !== 2),
      s: d + ' ' + R.outcome + (kid ? ' L1@' + kid.tick : '') + (mom ? ' core@' + mom.tick : '') };
  };
  const cS = chain('STV'), cV = chain('SVT');
  const noSplit = OD.runMission(OD.buildWorld(5, 'STV', {}), OD.compilePlan(Object.assign({}, CUT, { keyframes: CUT.keyframes.filter(k => k.action !== 'SPLIT') }), 5)).outcome;
  const L5b = Object.assign({}, L5, { edges: [[-1, 3], [-1, 4], [-1, 5], [4, 6]] });           // 对照：L3 改由核心直供，砸 L1 不再让它失明
  const direct = OD.runMission(OD.buildWorld(L5b, 'STV', {}), OD.compilePlan(CUT, L5b)), kL3 = events(direct.history, 'KILL').find(e => e.subject === 2);
  T('cascade-cut win: the MIRV child knocks out chokepoint L1 → L3 downstream goes dark and never fires → the mother burns down the blind corridor onto the real core (STV, SVT)',
    cS.ok && cV.ok, cS.s + ' | ' + cV.s);
  T('…and the chain is causal: without the SPLIT the same mother dies; with L3 fed straight from the core, L3 shoots the mother down',
    noSplit === 'FAIL' && direct.outcome === 'FAIL' && !!kL3 && direct.history.some(s => s.grid.nodes[5].laser.firing && s.grid.nodes[5].laser.targetId === 2),
    'no SPLIT ' + noSplit + ' · L3 direct ' + direct.outcome + (kL3 ? ' (mother killed @' + kL3.tick + ')' : ''));

  // 14) 第 5 关 💎 逆向棱镜 vs 白板：示范定格的一击斩首方向数（6° 一档，BURN + VENT）与整场过热
  const fan = plug => {
    const out = [], ohs = [];
    for (const d of L5.decks) {
      const p0 = plan5(p => { if (plug) p.launches[plug].plug = 'prism'; });
      const R = OD.runMission(OD.buildWorld(5, d, {}), OD.compilePlan(p0, 5)), t0 = events(R.history, 'REVEAL').find(e => e.cause.why === 'CABLE').tick;
      ohs.push(events(R.history, 'OVERHEAT').map(e => R.history[0].grid.nodes[e.subject].name).join('+'));
      const s0 = R.history[t0], a = s0.bodies.find(b => b.id === 2), core = OD.coreOf(s0.grid.nodes).angle, hd = Math.atan2(a.vy, a.vx); let n = 0;
      for (const act of ['BURN', 'VENT']) for (let deg = -180; deg < 180; deg += 6) {
        const u = hd + deg * D; let vx = a.vx, vy = a.vy;
        if (act === 'BURN') { const dv = C.BURN_IMPULSE / a.mass; vx += Math.cos(u) * dv; vy += Math.sin(u) * dv; } else { const k = C.VENT_EJECT_V * C.BALL_MASS / a.mass; vx -= Math.cos(u) * k; vy -= Math.sin(u) * k; }
        const r = land(a.x, a.y, vx, vy); if (r === null || Math.abs(OD.wrapPi(r - core)) > C.EMP_ARC) continue;
        if (OD.runMission(s0, OD.compilePlan(plan5(p => { if (plug) p.launches[plug].plug = 'prism'; p.keyframes.push({ id: 9, podId: 2, tick: t0, action: act, arg: deg * D }); }), 5)).outcome === 'GRID') n++;
      }
      out.push(n);
    }
    return { n: out, oh: ohs };
  };
  const fw = fan(0), fp = fan(1);
  T('level 5 prism vs white: both clear every deck from the demo freeze; the decoy prism overheats L1 then L3 (white overheats nothing) and never narrows the kill fan, widening it in SVT / VST',
    fw.n.every(x => x > 0) && fp.n.every((x, i) => x >= fw.n[i]) && fp.n[1] > fw.n[1] && fp.n[3] > fw.n[3] && fw.oh.every(x => x === '') && fp.oh.every(x => x === 'L1+L3'),
    'white ' + fw.n.join('/') + ' vs prism ' + fp.n.join('/') + ' · overheat ' + (fw.oh[0] || '-') + ' vs ' + fp.oh[0]);
};

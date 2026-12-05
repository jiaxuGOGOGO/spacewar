// M2 · 第 4 关【穹顶迷雾 · 猎杀时刻】+ 💎 逆向棱镜 的模拟核心契约。由 tools/test-sim.js 调用（同一个 OD、同一个 T）。
// 全部是秒级的小样本断言，不做网格扫表。
module.exports = function (OD, T, load) {
  const C = OD.C, D = OD.D2R, LV = OD.LEVELS, L4 = LV[3];
  const events = (H, type) => { const out = []; for (const s of H) for (const e of s.events) if (e.type === type) out.push(e); return out; };
  const plan4 = (base, extra) => { const p = JSON.parse(JSON.stringify(base)); if (extra) extra(p); return OD.compilePlan(p, 4); };
  const firstDiff = (a, b, from) => { for (let i = from || 0; i < Math.min(a.length, b.length); i++) if (OD.observable(a[i]) !== OD.observable(b[i])) return a[i].tick; return -1; };

  // 0) 前三关零退化：示范局与开局摆法的整场哈希 = 190ca18 实测值（M2 之前打下的基准）
  const GOLD = {
    '1/start': 'FAIL@213/263:07e00c2d', '1/demo': 'GRID@227/271:f9b2cc80', '2/start': 'FAIL@106/156:b053439b', '2/demo': 'GRID@148/192:b2165dab',
    '3/start': 'FAIL@127/177:fbe651a3', '3/demo': 'GRID@271/315:951e86f7' };
  const got = [];
  for (const k in GOLD) for (const sc of ['A', 'B']) {
    const [n, pk] = k.split('/'), r = OD.runMission(OD.buildWorld(+n, sc, {}), OD.compilePlan(LV[n - 1][pk], +n));
    if (r.outcome + '@' + r.decidedTick + '/' + r.endTick + ':' + OD.hashRange(r.history, 0, r.endTick) !== GOLD[k]) got.push(k + sc);
  }
  const w3 = OD.buildWorld(3, 'A', {});
  T('levels 1-3 are tick-for-tick identical to 190ca18 (12 golden mission hashes); their worlds carry no M2 fields',
    got.length === 0 && !w3.grid.deck && w3.grid.exposed === undefined && Object.keys(w3.grid.nodes[1].laser).sort().join() === 'aim,cap,dps,firing,on,overheat,range,targetId,waste' &&
    w3.grid.nodes[4].probe === undefined && OD.coreOf(w3.grid.nodes) === w3.grid.nodes[0], got.length ? 'DIFF ' + got.join(',') : 'GOLDEN SAME');

  // 1) 常数与注册表
  T('M2 constants: WIRE_GLOW 50 / WIRE_COOL 0.5 / PROBE_TICKS 16 / alert cool 1.0 + overheat 40; 6 frozen decks; prism mirror = 1',
    C.WIRE_GLOW === 50 && C.WIRE_COOL === 0.5 && C.PROBE_TICKS === 16 && C.ALERT_COOL === 1 && C.ALERT_OVERHEAT_TICKS === 40 &&
    OD.DECKS.join() === 'STV,SVT,TSV,VST,TVS,VTS' && Object.isFrozen(OD.DECKS) && OD.PLUGINS.prism.stats.mirror === 1 && Object.isFrozen(OD.PLUGINS.prism.stats) &&
    C.PROBE_TICKS === Math.ceil(90 * D / C.LASER_SLEW) + 1);
  T('level 4 is pure topology data: 3 domes 110/180/250, 3 towers 75/285/0 all fed from the hidden core (-1), quota 3',
    L4.nodes.map(n => n.type[0] + n.deg).join() === 'c110,c180,c250,l75,l285,l0' && JSON.stringify(L4.edges) === '[[-1,3],[-1,4],[-1,5]]' && L4.quota === 3 && L4.pods.join() === '1,2');

  // 2) 核心入雾：真实世界里核心随牌走；已知世界里 coreOf = null，六副牌完全不可区分
  const cores = OD.DECKS.map(d => { const w = OD.buildWorld(4, d, {}); return OD.coreOf(w.grid.nodes).id + ':' + w.grid.edges.map(e => e.join('-')).join(','); });
  T('coreOf follows the deck in the real world; edges -1 map to the real core', cores.join(' ') === '0:0-3,0-4,0-5 0:0-3,0-4,0-5 1:1-3,1-4,1-5 1:1-3,1-4,1-5 2:2-3,2-4,2-5 2:2-3,2-4,2-5', cores.join(' '));
  const masks = OD.DECKS.map(d => JSON.stringify(OD.maskWorld(OD.buildWorld(4, d, {}))));
  const m0 = OD.maskWorld(OD.buildWorld(4, 'TSV', {}));
  T('maskWorld: all 6 decks are byte-identical; no content, no core, no edge leads to a dome', new Set(masks).size === 1 && OD.coreOf(m0.grid.nodes) === null && m0.grid.edges.length === 0 && m0.grid.nodes.slice(0, 3).every(n => n.content === null && n.probe === 0));
  const prev = {};
  for (const pk of ['start', 'demo']) prev[pk] = OD.DECKS.map(d => { const r = OD.runMission(OD.maskWorld(OD.buildWorld(4, d, {})), plan4(L4[pk]), true); return r.outcome + r.endTick + OD.hashRange(r.history, 0, r.endTick); });
  T('previews of the start and demo plans hash identically under all 6 decks (the planner cannot tell where the core is)', new Set(prev.start).size === 1 && new Set(prev.demo).size === 1, prev.start[0] + ' / ' + prev.demo[0]);
  const ms = OD.runMission(OD.maskWorld(OD.buildWorld(4, 'TSV', {})), plan4(L4.start), true);
  T('the known world never declares the grid down while the core is hidden (towers stay powered)', ms.outcome !== 'GRID' && ms.history.every(s => s.gridDownTick < 0 && s.grid.nodes.slice(3).every(n => !n.alive || n.powered)), ms.outcome + '@' + ms.decidedTick);

  // 3) 电缆抽电 WIRE_GLOW：示范局里诱饵把 L1 拖到连射，第 50 tick 抽电那一拍真核心被照亮；已知世界同一拍只发 CORE_EXPOSE
  const cab = [];
  for (const d of OD.DECKS) {
    const R = OD.runMission(OD.buildWorld(4, d, {}), plan4(L4.demo)), M = OD.runMission(OD.maskWorld(OD.buildWorld(4, d, {})), plan4(L4.demo), true);
    const rv = events(R.history, 'REVEAL').filter(e => e.cause.why === 'CABLE')[0], ce = events(M.history, 'CORE_EXPOSE')[0], core = OD.coreOf(R.history[0].grid.nodes);
    const t = rv ? rv.tick : -1, feed = t > 0 ? R.history[t].grid.nodes[rv.cause.by].laser.feed : -1, feedB = t > 0 ? R.history[t - 1].grid.nodes[rv.cause.by].laser.feed : -1;
    cab.push({ d, ok: !!rv && rv.subject === core.id && !!ce && ce.tick === t && ce.subject === rv.cause.by && feed === C.WIRE_GLOW && feedB < C.WIRE_GLOW && firstDiff(M.history, R.history) === t, t, by: rv && rv.cause.by });
  }
  T('cable glow: L1 draws its 50th tick of current and lights the real core in all 6 decks; the preview knows WHEN (CORE_EXPOSE same tick), not WHICH',
    cab.every(c => c.ok) && cab.every(c => c.t === cab[0].t && c.by === 3), cab.map(c => c.d + '@' + c.t).join(' '));
  const Mhi = load({ WIRE_GLOW: 1000 }), Rhi = Mhi.runMission(Mhi.buildWorld(4, 'TSV', {}), Mhi.compilePlan(L4.demo, 4));
  T('cable glow is the only thing that exposes the core in the demo (WIRE_GLOW = 1000 -> no CABLE reveal)', !events(Rhi.history, 'REVEAL').some(e => e.cause.why === 'CABLE'));
  const cool = OD.runSim(OD.buildWorld(4, 'TSV', {}), OD.normalizeCommands({ launches: [], keyframes: [] }), 0);
  const cw = OD.cloneState(cool[0]); cw.grid.nodes[3].laser.feed = 10; const cw1 = OD.simulateTick(cw, OD.normalizeCommands({ launches: [], keyframes: [] }));
  T('an idle tower bleeds its cable heat at WIRE_COOL per tick', cw1.grid.nodes[3].laser.feed === 10 - C.WIRE_COOL);

  // 4) 连续静默试探 PROBE_TICKS 与三选二推导
  const probe = (deck, deg, side) => OD.runSim(OD.buildWorld(4, deck, {}), plan4({ launches: { 2: { deg, speed: 0.45, aim: 0, tick: 0 } }, keyframes: [{ id: 1, podId: 2, tick: 100, action: 'VENT', arg: side * D }] }), 200);
  const HV = probe('VST', 150, 90), q = events(HV, 'QUIET')[0];
  let run = 0; if (q) for (let t = q.tick; t > 0 && OD.sense([HV[t].grid.nodes[q.subject]], HV[t].bodies, C.TRAP_RANGE).length; t--) run++;
  const ded = events(HV, 'REVEAL').filter(e => e.cause.why === 'DEDUCE');
  T('probe: a body sits in range of a dome for 16 straight ticks without being shot -> QUIET (no trap); 3-pick-2 deduction then reveals both other domes',
    !!q && q.subject === 0 && run === C.PROBE_TICKS && ded.length === 2 && ded.every(e => e.tick === q.tick && HV[0].grid.nodes[e.subject].content.type === e.cause.what) && ded.map(e => e.subject).sort().join() === '0,2',
    q ? 'QUIET dome' + q.subject + '@' + q.tick + ' after ' + run + ' ticks; deduced ' + ded.map(e => e.subject + '=' + e.cause.what).join(',') : 'no QUIET');
  const HS = probe('STV', 150, 90), qs = events(HS, 'QUIET')[0];
  T('deduction never over-reaches: STV, same probe, one dome scouted as trap + one quiet -> the remaining two stay unknown', !!qs && !events(HS, 'REVEAL').some(e => e.cause.why === 'DEDUCE') && !HS[HS.length - 1].grid.nodes[2].revealed);
  const HT = probe('TSV', 150, 90);
  T('a trap dome is never marked quiet; the known world never emits QUIET', !events(HT, 'QUIET').some(e => HT[0].grid.nodes[e.subject].content.type === 'trap') &&
    !events(OD.runSim(OD.maskWorld(OD.buildWorld(4, 'VST', {})), plan4({ launches: { 2: { deg: 150, speed: 0.45, aim: 0, tick: 0 } }, keyframes: [{ id: 1, podId: 2, tick: 100, action: 'VENT', arg: 90 * D }] }), 200), 'QUIET').length);

  // 5) 猎杀定格：任意 tick 定格续算逐位一致；从定格帧预演到实战，分歧只在确定性地平线之后
  const ARG = { STV: 147, SVT: 147, TSV: 0, VST: 0, TVS: -147, VTS: -147 }, hunt = [];
  for (const d of OD.DECKS) {
    const R = OD.runMission(OD.buildWorld(4, d, {}), plan4(L4.demo)), t0 = events(R.history, 'REVEAL').filter(e => e.cause.why === 'CABLE')[0].tick;
    const cmds = plan4(L4.demo, p => p.keyframes.push({ id: 9, podId: 2, tick: t0, action: 'BURN', arg: ARG[d] * D }));
    const S = OD.runMission(R.history[t0], cmds), F = OD.runMission(OD.buildWorld(4, d, {}), cmds), P = OD.runMission(OD.maskWorld(R.history[t0]), cmds, true);
    const hz = (events(P.history, 'BLIND_ENTER')[0] || { tick: -1 }).tick, fd = firstDiff(P.history, S.history);
    hunt.push({ d, t0, R, out: S.outcome, same: F.endTick === S.endTick && OD.hashRange(F.history, t0, F.endTick) === OD.hashRange(S.history, 0, S.endTick - t0), honest: fd < 0 || (hz > 0 && fd >= hz), hz, fd, S });
  }
  T('HUNT: resuming from the freeze frame with the final strike == the same plan run from tick 0 (bit-identical) in all 6 decks', hunt.every(h => h.same && h.t0 === hunt[0].t0));
  T('HUNT: the strike preview from the frozen known world is honest (diverges only at/after a blind entry) and the strike cuts the grid in all 6 decks',
    hunt.every(h => h.honest && h.out === 'GRID'), hunt.map(h => h.d + ' hz' + h.hz + ' diff' + h.fd).join(' | '));
  const cut = [OD.buildWorld(4, 'TSV', {})], cm = plan4(L4.demo, p => p.keyframes.push({ id: 9, podId: 2, tick: 119, action: 'BURN', arg: 0 }));
  for (const c of [1, 50, 118, 119, 120, 233, 400]) OD.extendSim(cut, cm, c);
  T('pausing at arbitrary ticks (incl. around the freeze frame) changes nothing', OD.hashRange(cut, 0, 400) === OD.hashRange(OD.runSim(OD.buildWorld(4, 'TSV', {}), cm, 400), 0, 400));

  // 6) 搜刮：三选二全明朗后免破壳税；只剩最后一座也直接按已知身份
  const full = h => h.R.history.slice(0, h.t0).concat(h.S.history), last = h => h.S.history[h.S.history.length - 1];
  const wT = last(hunt[2]), h0 = OD.harvestInit(4), oT = OD.harvestOptions(wT, h0);
  const hT = OD.harvestApply(wT, OD.harvestApply(wT, h0, 1), 2), sT = OD.settle(4, full(hunt[2]), 'GRID', hT);
  T('harvest (TSV, decoy brushed dome 110 -> 3-pick-2 resolved): core 1 shot + vault 2 shots, no blind tax -> pass with the prism',
    oT.slice(0, 3).map(o => o.kind + '/' + o.cost).join() === 'trap/1,substation/1,vault/2' && hT.used === 3 && hT.subDown && hT.plugins === 1 && sT.pass && sT.plugins === 1, 'score ' + sT.score + ' grade ' + sT.grade);
  const wS = last(hunt[0]), hS = OD.harvestApply(wS, h0, 1);
  T('harvest (STV, nothing probed): domes stay "unknown" (1-shot blind open); once only one is left its identity is deduced for free',
    OD.harvestOptions(wS, h0)[1].kind === 'unknown' && hS.log[0].what === 'trap' && OD.harvestKind(wS.grid.nodes[2], hS, wS) === 'vault' && OD.harvestOptions(wS, hS)[2].cost === 2 && !hS.opened[2]);

  // 7) 💎 逆向棱镜：mirror = 1 → 照它的塔每 tick 废热 +2，40 tick 过热；挂诱饵烧瘫 L1，但抽电只有 40 < 50，电缆烧不亮
  const pk = (plug, alert, deck) => OD.runMission(OD.buildWorld(4, deck || 'TSV', { alert }), plan4(L4.demo, p => { if (plug) p.launches[plug].plug = 'prism'; })).history;
  const HP = pk(1, false), ov = events(HP, 'OVERHEAT')[0];
  let fired = 0; if (ov) for (let t = ov.tick; t > 0 && HP[t].grid.nodes[ov.subject].laser.firing; t--) fired++;
  const pod1 = HP[5].bodies.find(b => b.id === 1);
  T('prism: the decoy carries mirror = 1 and the tower lasing it overheats after LASER_WASTE_MAX / 2 = 40 firing ticks',
    pod1.mirror === 1 && !!ov && fired === C.LASER_WASTE_MAX / 2 && fired === 40, ov ? 'L' + (ov.subject - 2) + ' overheat@' + ov.tick + ' after ' + fired + ' ticks' : 'no overheat');
  const dark = OD.DECKS.every(d => { const H = pk(1, false, d); return !events(H, 'REVEAL').some(e => e.cause.why === 'CABLE') && Math.max(...H.map(s => s.grid.nodes[3].laser.feed)) === 40; });
  const lit = OD.DECKS.every(d => events(pk(2, false, d), 'REVEAL').some(e => e.cause.why === 'CABLE' && e.tick === 119));
  T('prism trade-off: on the decoy it burns L1 out in 40 ticks so the cable never lights (feed peaks at 40 < 50) in all 6 decks; on the assassin the demo still exposes the core at 119',
    dark && lit);
  const nk = OD.normalizeCommands({ launches: [{ podId: 2, tick: 0, angle: 0, vx: 0, vy: 0, plug: 'warp' }, { podId: 1, tick: 0, angle: 0, vx: 0, vy: 0, plug: 'prism' }], keyframes: [] }).launches;
  T('only registered plugins survive normalization; an unplugged pod has no mirror field at all', nk.find(l => l.podId === 2).plug === undefined && nk.find(l => l.podId === 1).plug === 'prism' &&
    pk(0, false)[5].bodies.find(b => b.id === 1).mirror === undefined && String(OD.doctrine).indexOf('mirror') < 0);

  // 8) 高警戒：明塔 cool 1.0 / ohTicks 40；过热后 2 秒恢复
  const wa = OD.buildWorld(4, 'TSV', { alert: true }), HA = pk(1, true), oa = events(HA, 'OVERHEAT')[0], ca = events(HA, 'COOLED')[0], cn = events(HP, 'COOLED')[0];
  const ia = OD.cloneState(wa); ia.grid.nodes[3].laser.waste = 10; const ia1 = OD.simulateTick(ia, OD.normalizeCommands({ launches: [], keyframes: [] }));
  T('high alert: towers dissipate 1.0 per idle tick (vs 0.5) and recover 40 ticks after overheating (vs 60)',
    wa.grid.nodes.slice(3).every(n => n.laser.cool === 1 && n.laser.ohTicks === 40) && ia1.grid.nodes[3].laser.waste === 9 && !!oa && ca.tick - oa.tick === 40 && cn.tick - ov.tick === 60,
    'overheat@' + (oa && oa.tick) + ' cooled@' + (ca && ca.tick) + ' (normal ' + (cn && cn.tick) + ')');
};

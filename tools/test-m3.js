// M3 · ⚔️ 双人诡道对决：守方布阵 → 标准 level 对象 + DECKS 底牌串 → 现成 OD.buildWorld 的契约。由 tools/test-sim.js 调用（同一个 OD、同一个 T）。
// 全部是秒级小样本：确定性 LCG 抽布阵（无 Math.random），不做网格扫表。
module.exports = function (OD, T) {
  const DU = OD.DUEL, D = OD.D2R;
  let seed = 20261205;
  const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const KINDS = { S: 'substation', T: 'trap', V: 'vault' };

  // 0) 常数：护栏数值与「电缆光晕最多 26° 永远碰不到穹顶」的余量
  T('duel guard rails: domes 110°–250° pairwise ≥ 35°; towers ≥ 35° from any dome (cable halo is 26°), pairwise ≥ 45°, never inside the dome span; ≥ 2 root towers',
    DU.DOME_LO === 110 && DU.DOME_HI === 250 && DU.DOME_GAP === 35 && DU.TOWER_DOME === 35 && DU.TOWER_DOME > 26 && DU.TOWER_GAP === 45 && DU.MIN_ROOTS === 2 && Object.isFrozen(DU));

  // 1) 抽 4000 份随机布阵，只留合法的：每份都编译成标准关卡 → buildWorld → 无环、全连通、开局全塔带电；6 副底牌在 maskWorld 下逐字节相同
  const legal = [];
  for (let i = 0; i < 3000 && legal.length < 80; i++) {
    const n = 3 + rnd(2), d0 = 110 + rnd(71), d1 = d0 + 35 + rnd(Math.max(1, 216 - d0 - 35 + 1 - 35)), domes = [d0, d1, d1 + 35 + rnd(Math.max(1, 250 - d1 - 35 + 1))];
    if (rnd(12) === 0) domes[rnd(3)] += 60;                                                // 少量样本故意越界 / 挤压：同样交给护栏淘汰
    const arc = 360 - (domes[2] - domes[0]) - 2 * DU.TOWER_DOME, towers = [];         // 明塔只在外围防空弧上抽（腹地与贴罩区不抽，抽到太挤的照样交给校验器淘汰）
    for (let k = 0; k < n; k++) towers.push(arc > 0 ? (domes[2] + DU.TOWER_DOME + rnd(arc + 1)) % 360 : rnd(360));
    if (rnd(10) === 0) towers[rnd(n)] = rnd(360);                                          // 一成样本故意乱放一座：护栏必须把它刷掉
    const parent = towers.map(() => -1); if (rnd(2)) parent[2] = rnd(2); if (n === 4 && rnd(2)) parent[3] = parent[2] === 1 ? 0 : 1;
    const sp = { domes, towers, parent, deck: OD.DECKS[rnd(6)], alert: rnd(2) };
    if (OD.duelCheck(sp) === '') legal.push(sp);
  }
  const KEYS = 'edges,goal,grades,id,nodes,pods,quota,start,title';
  let shape = 0, conn = 0, live = 0, masked = 0, chained = 0, coreOk = 0;
  for (const sp of legal) {
    const L = OD.duelLevel(sp);
    if (Object.keys(L).sort().join() === KEYS && L.nodes.length === 3 + sp.towers.length && L.nodes.every(x => Object.keys(x).sort().join() === 'deg,type')) shape++;
    const w = OD.buildWorld(L, sp.deck, { alert: !!sp.alert }), nodes = w.grid.nodes, core = OD.coreOf(nodes);
    if (core && core.type === 'cloaked' && KINDS[sp.deck[core.id]] === 'substation' && w.grid.decks === undefined && nodes.slice(0, 3).every((x, i) => x.content.type === KINDS[sp.deck[i]])) coreOk++;
    // 无环 + 全连通：沿 [上游, 下游] 从核心出发，每座塔恰好一条入边、深度 ≤ 2，全部可达
    const inDeg = {}, seen = { [core.id]: 0 }; let ok = true;
    for (const e of w.grid.edges) inDeg[e[1]] = (inDeg[e[1]] || 0) + 1;
    for (let pass = 0; pass < 4; pass++) for (const e of w.grid.edges) if (seen[e[0]] !== undefined && seen[e[1]] === undefined) seen[e[1]] = seen[e[0]] + 1;
    for (const x of nodes) if (x.type === 'laser' && (inDeg[x.id] !== 1 || !(seen[x.id] >= 1 && seen[x.id] <= 2))) ok = false;
    if (ok && w.grid.edges.every(e => e[0] !== e[1])) conn++;
    if (sp.parent.some(q => q >= 0)) chained++;
    const s1 = OD.simulateTick(w, { launches: [], keyframes: [] });
    if (s1.grid.nodes.every(x => x.type !== 'laser' || x.powered) && s1.gridDownTick < 0) live++;
    const ms = OD.DECKS.map(dk => JSON.stringify(OD.maskWorld(OD.buildWorld(L, dk, { alert: !!sp.alert }))));
    if (new Set(ms).size === 1) masked++;
  }
  T('random legal duel layouts compile to a standard level (same keys as LEVELS, no demo / no deck pool) whose core is the dome dealt ⚡',
    legal.length >= 40 && shape === legal.length && coreOk === legal.length, legal.length + ' legal layouts, ' + chained + ' with series towers');
  T('every legal layout is an acyclic, fully connected defence: each tower has exactly one feed, at most 2 hops from the core, and all towers are powered at tick 1',
    conn === legal.length && live === legal.length, conn + '/' + legal.length + ' acyclic+connected · ' + live + ' live');
  T('the 6 decks are indistinguishable in maskWorld for every legal layout (byte-identical known worlds)', masked === legal.length, masked + '/' + legal.length);

  // 2) 预演同样不可区分：同一份计划在 6 副底牌的已知世界里跑出同一条整场哈希
  const sp0 = { domes: [145, 180, 215], towers: [75, 285, 30, 330], parent: [-1, -1, 0, 1], deck: 'TSV', alert: 0 }, L0 = OD.duelLevel(sp0);
  const pv = OD.DECKS.map(dk => { const r = OD.runMission(OD.maskWorld(OD.buildWorld(L0, dk, {})), OD.compilePlan(L0.start, L0), true); return r.endTick + ':' + OD.hashRange(r.history, 0, r.endTick); });
  T('the default duel layout previews identically under all 6 decks (whole-run hash)', new Set(pv).size === 1, pv[0]);

  // 3) 串联在对决里与第 5 关同一份契约：子塔只经根塔取电，根塔一瘫子塔断电；一场真对局能结算、能搜刮金库
  const cut = (w, id) => { const c = JSON.parse(JSON.stringify(w)); c.grid.nodes[id].alive = false; return OD.simulateTick(c, { launches: [], keyframes: [] }); };
  const wr = OD.buildWorld(L0, 'TSV', {}), r1 = cut(wr, 3), m1 = cut(OD.maskWorld(wr), 3), r2 = cut(wr, 4);
  T('series feed carries over unchanged: knock out root L1 and its child L3 goes dark (in the real world and in the honest preview), L2 / L4 stay live; knock out L2 and only L4 goes dark',
    !r1.grid.nodes[5].powered && r1.grid.nodes[5].alive && r1.grid.nodes[4].powered && r1.grid.nodes[6].powered && !m1.grid.nodes[5].powered && m1.grid.nodes[6].powered &&
    !r2.grid.nodes[6].powered && r2.grid.nodes[5].powered && r1.gridDownTick < 0, 'L1 down → L3 ' + (r1.grid.nodes[5].powered ? 'live' : 'dark') + ' · preview L3 ' + (m1.grid.nodes[5].powered ? 'live' : 'dark'));
  const wv = OD.buildWorld(L0, 'VST', {}); wv.gridDownTick = 5; wv.grid.nodes[1].alive = false;
  const Hv = OD.harvestApply(wv, OD.harvestInit(L0), 0), Hv2 = OD.harvestApply(wv, Hv, 0);
  T('duel harvest uses the standard rules: quota 3, the vault (dome 0 in VST) costs 1 to crack open + 2 to loot', L0.quota === 3 && Hv.used === 1 && Hv.log[0].what === 'vault' && Hv2.used === 3 && Hv2.plugins === 1, JSON.stringify(Hv2.log));

  // 4) 战书码：往返无损、紧凑；任何篡改（叠塔 / 环路 / 子挂子 / 越界 / 塔进腹地 / 贴罩 / 根塔不足 / 校验位 / 乱码）都被同一套校验器拦下
  let rt = 0, maxLen = 0;
  for (const sp of legal) {
    const code = OD.duelEncode(sp), back = OD.duelDecode(code);
    maxLen = Math.max(maxLen, code.length);
    if (back.ok && JSON.stringify(back.spec) === JSON.stringify(sp)) rt++;
  }
  T('#duel= codes round-trip losslessly for every legal layout and stay short', rt === legal.length && maxLen <= 24, rt + '/' + legal.length + ' · ≤ ' + maxLen + ' chars · e.g. ' + OD.duelEncode(sp0));
  const bad = (name, patch) => { const sp = JSON.parse(JSON.stringify(sp0)); patch(sp); return [name, OD.duelDecode(OD.duelEncode(sp))]; };
  const cases = [
    bad('stacked towers', sp => { sp.towers[2] = sp.towers[0]; }),
    bad('towers 30° apart', sp => { sp.towers[2] = 45; }),
    bad('cycle L3↔L4', sp => { sp.parent = [-1, -1, 3, 2]; }),
    bad('child of child', sp => { sp.parent = [-1, -1, 0, 2]; }),
    bad('self loop', sp => { sp.parent = [-1, -1, 2, -1]; }),
    bad('one root only', sp => { sp.parent = [-1, 0, 0, 0]; }),
    bad('dome out of sector', sp => { sp.domes = [100, 180, 215]; }),
    bad('domes 20° apart', sp => { sp.domes = [145, 165, 215]; }),
    bad('tower inside the dome span', sp => { sp.towers[0] = 200; }),
    bad('tower hugging a dome', sp => { sp.towers[0] = 115; sp.domes = [145, 180, 215]; }),
    bad('angle ≥ 360', sp => { sp.towers[0] = 400; }),
  ];
  const why = cases.map(([n, r]) => n + '→' + (r.ok ? 'OK!' : r.why));
  const good = OD.duelEncode(sp0), flip = good.slice(0, 3) + (good[3] === 'a' ? 'b' : 'a') + good.slice(4);
  const sum = str => { let k = 0; for (let i = 0; i < str.length; i++) k += str.charCodeAt(i) * (i + 1); return '0123456789abcdefghijklmnopqrstuvwxyz'[k % 36]; };
  const forged = []; for (const c of '0123456789abcdefghijklmnopqrstuvwxyz') { const b = good.slice(0, -2) + c; forged.push(OD.duelDecode(b + sum(b))); }   // 重新签过名的伪造码：暗扣位遍历 36 种
  const junk = ['', 'hello', 'A' + good.slice(1, -1), good + 'x', good.toUpperCase(), good.slice(0, 8) + '_' + good.slice(9), null];
  const jr = junk.map(c => OD.duelDecode(c));
  T('tampered codes are rejected by the same checker: stacked / clustered towers, cycles, child-of-child, < 2 roots, out-of-sector or squeezed domes, towers in the core span or hugging a dome, out-of-range angles',
    cases.every(([, r]) => !r.ok) && cases[0][1].why === 'TOWER_GAP' && cases[2][1].why === 'CHAIN' && cases[3][1].why === 'CHAIN' && cases[5][1].why === 'ROOTS' && cases[6][1].why === 'DOME_SECTOR' && cases[8][1].why === 'TOWER_CORE' && cases[9][1].why === 'TOWER_DOME',
    why.join(' · '));
  T('…and so are hand-edited strings: a flipped character fails the checksum, junk / truncated codes fail the format; a re-signed forgery decodes to exactly 12 deck×alert values and rejects the other 24 as DECK',
    !OD.duelDecode(flip).ok && OD.duelDecode(flip).why === 'CHECKSUM' && jr.every(r => !r.ok) && forged.filter(r => r.ok).length === 12 && forged.filter(r => r.why === 'DECK').length === 24,
    jr.map(r => r.why).join(',') + ' · forged ok ' + forged.filter(r => r.ok).length + '/36');
  const six = OD.DECKS.map(dk => OD.duelEncode(Object.assign({}, sp0, { deck: dk })));
  T('the deck is not readable from a #duel= link: the 6 decks give 6 different codes that share the whole geometry part and differ only in one scrambled character',
    new Set(six).size === 6 && six.every(c => c.slice(0, -2) === six[0].slice(0, -2)), six.join(' '));
  // 合法布阵的直接校验（不过编码）：三 / 四塔都可行；最紧的四塔布阵也放得下
  T('both 3- and 4-tower layouts are always placeable: the widest dome span (110°–250°) still leaves room for 4 towers ≥ 45° apart',
    OD.duelCheck({ domes: [110, 180, 250], towers: [75, 285, 30, 330], parent: [-1, -1, 0, -1], deck: 'STV', alert: 1 }) === '' &&
    OD.duelCheck({ domes: [145, 180, 215], towers: [75, 285, 0], parent: [-1, -1, -1], deck: 'VTS', alert: 0 }) === '');
};

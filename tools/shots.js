// 用真实鼠标事件在无头 Chromium（1280×720）里走一遍各状态，逐张存整页截图到 .tools-tmp/shots/，并报告版面问题与控制台报错。
// 用法: node tools/shots.js
const path = require('path'), fs = require('fs');
(async () => {
  const browser = await require('./browser')(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); }); page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?debug');
  const out = path.join(__dirname, '..', '.tools-tmp', 'shots'); fs.mkdirSync(out, { recursive: true });
  const box = await page.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const at = p => [box.x + p.x, box.y + p.y];
  const shot = async name => { await page.waitForTimeout(150); const iss = await page.evaluate(() => ODUI.layoutIssues()); await page.screenshot({ path: path.join(out, name + '.png') }); console.log(name + ' :: ' + (iss.length ? 'ISSUES ' + iss.join(' | ') : 'layout ok')); };
  const phase = p => page.waitForFunction(q => ODUI.G.phase === q, p, { timeout: 90000 });
  const orbit = deg => page.evaluate(d => ({ x: ODUI.wx(4.5 * Math.cos(d * Math.PI / 180)), y: ODUI.wy(4.5 * Math.sin(d * Math.PI / 180)) }), deg);
  const trackPt = (id, tick) => page.evaluate(([i, t]) => { const tr = ODUI.G.tracks[i], p = tr.pts[t - tr.t0]; return { x: ODUI.wx(p.x), y: ODUI.wy(p.y) }; }, [id, tick]);
  const node = id => page.evaluate(i => ODUI.G.hit.nodes[i], id);
  const load = (lvNo, plan) => page.evaluate(([n, p]) => { ODUI.G.level = n; ODUI.newGame(p ? ODUI.clonePlan(p === 'demo' ? OD.LEVELS[n - 1].demo : p) : ODUI.clonePlan(OD.LEVELS[n - 1].start)); }, [lvNo, plan]);
  const fast = async () => { await page.click('#bGo'); };          // 执行中再点一次主按钮 = 快进

  // —— 第 1 关
  await page.click('#tabs button:nth-child(1)'); await page.click('#bReset'); await shot('01-L1-规划态');
  let h = await page.evaluate(() => ODUI.G.hit.launch[2]);
  await page.mouse.move(...at({ x: h.px, y: h.py })); await page.mouse.down(); await page.mouse.move(...at(await orbit(180)), { steps: 6 }); await shot('02-L1-落点磁吸');
  await page.mouse.move(...at(await orbit(150)), { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(80);
  // 量磁吸 ①：瞄准角固定 -15°（发射角 150° 时正中主变电站），把发射点沿轨道环拖到一串原始方位角，记录哪些最终命中
  await page.evaluate(() => { ODUI.G.level = 1; ODUI.newGame(ODUI.clonePlan({ launches: { 2: { deg: 150, speed: 0.3, aim: -15, tick: 0 } }, keyframes: [] })); });
  const posHit = [];
  for (let d = 128; d <= 172; d += 1) {
    await page.evaluate(() => { ODUI.G.plan.launches[2].deg = 150; ODUI.newGame(ODUI.G.plan); });
    await page.waitForTimeout(80);                                   // 等一帧：G.hit 里的手柄坐标是上一帧画出来的
    h = await page.evaluate(() => ODUI.G.hit.launch[2]);
    await page.mouse.move(...at({ x: h.px, y: h.py })); await page.mouse.down(); await page.mouse.move(...at(await orbit(d)), { steps: 3 }); await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(60);
    const r = await page.evaluate(() => ({ deg: ODUI.G.plan.launches[2].deg, hit: ODUI.G.preOutcome === 'GRID' }));
    if (d !== 150 && r.deg === 150) throw new Error('拖拽没有生效（方位角 ' + d + '°），这一档不能计入');
    if (r.hit) posHit.push(d);
  }
  const contiguous = posHit.every((v, i) => i === 0 || v === posHit[i - 1] + 1);
  if (!contiguous) throw new Error('命中区间不连续: ' + posHit.join(','));
  await page.evaluate(() => { ODUI.G.plan.launches[2].deg = 150; ODUI.newGame(ODUI.G.plan); }); await page.waitForTimeout(80);
  console.log('磁吸实测 · 拖发射点: 松手在方位角 ' + posHit[0] + '°..' + posHit[posHit.length - 1] + '° 都命中（宽 ' + (posHit[posHit.length - 1] - posHit[0]) + '°；不带磁吸时只有 ±' + 7 + '° = 14° 宽）');
  // 量磁吸 ②：把箭头尖拖到一串原始瞄准角，记录哪些最终命中
  const sweep = [];
  for (let aim = -26; aim <= -4; aim += 0.5) {
    h = await page.evaluate(() => ODUI.G.hit.launch[2]);
    const tip = await page.evaluate(a => { const l = ODUI.G.plan.launches[2], g = l.deg * Math.PI / 180, hd = g + Math.PI + a * Math.PI / 180; return { x: ODUI.wx(4.5 * Math.cos(g) + Math.cos(hd) * l.speed * 3.6), y: ODUI.wy(4.5 * Math.sin(g) + Math.sin(hd) * l.speed * 3.6) }; }, aim);
    await page.mouse.move(...at({ x: h.tx, y: h.ty })); await page.mouse.down(); await page.mouse.move(...at(tip), { steps: 3 }); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(60);
    sweep.push(await page.evaluate(() => ({ aim: +ODUI.G.plan.launches[2].aim.toFixed(2), sp: ODUI.G.plan.launches[2].speed, hit: ODUI.G.preOutcome === 'GRID' })));
    if (Math.abs(sweep[sweep.length - 1].aim - aim) > 10.5) throw new Error('拖箭头没有生效（瞄准角 ' + aim + '°）');
  }
  const raws = []; for (let a = -26; a <= -4; a += 0.5) raws.push(a);
  const hitRaw = raws.filter((a, i) => sweep[i].hit);
  console.log('磁吸实测 · 拖箭头: 松手在原始瞄准角 ' + hitRaw[0] + '°..' + hitRaw[hitRaw.length - 1] + '° 都命中（宽 ' + (hitRaw[hitRaw.length - 1] - hitRaw[0]) + '°；不带磁吸时 -16.2°..-13.6° = 2.6° 宽）');
  const tip = await page.evaluate(() => { const l = ODUI.G.plan.launches[2], g = l.deg * Math.PI / 180, hd = g + Math.PI - 13 * Math.PI / 180; return { x: ODUI.wx(4.5 * Math.cos(g) + Math.cos(hd) * l.speed * 3.6), y: ODUI.wy(4.5 * Math.sin(g) + Math.sin(hd) * l.speed * 3.6) }; });
  h = await page.evaluate(() => ODUI.G.hit.launch[2]);
  await page.mouse.move(...at({ x: h.tx, y: h.ty })); await page.mouse.down(); await page.mouse.move(...at(tip), { steps: 4 }); await page.mouse.up();
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 120); await shot('03-L1-突袭途中');
  await fast(); await phase('HARVEST'); await shot('04-L1-断电搜刮定格');
  await page.mouse.click(...at(await node(0))); await page.mouse.click(...at(await node(1))); await page.click('#bGo'); await phase('DEBRIEF'); await shot('05-L1-结算');

  // —— 第 2 关
  await load(2); await shot('06-L2-规划态-裸射死因');
  await load(2, 'demo'); await page.mouse.move(...at(await trackPt(2, 90)), { steps: 3 }); await shot('07-L2-憋气感知圈');
  await page.mouse.move(box.x + 640, box.y + 20); await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 133); await shot('08-L2-废热球吸走炮口');
  await fast(); await phase('HARVEST');

  // —— 第 3 关
  await page.click('#tabs button:nth-child(3)'); await page.click('#scn button[data-sc="B"]'); await page.click('#bReset'); await shot('09-L3-规划态');
  await load(3, 'demo'); await page.mouse.move(...at(await trackPt(2, 215)), { steps: 3 }); await shot('10-L3-同刻幽灵与炮塔状态');
  // 帧率：第 3 关（最重的一关）拖刺客舱箭头 2 秒
  h = await page.evaluate(() => ODUI.G.hit.launch[2]);
  await page.evaluate(() => { window.__f = 0; window.__t0 = performance.now(); (function k() { window.__f++; window.__raf = requestAnimationFrame(k); })(); });
  await page.mouse.move(...at({ x: h.tx, y: h.ty })); await page.mouse.down();
  for (let i = 0; i < 40; i++) { await page.mouse.move(box.x + h.tx + 12 * Math.sin(i / 3), box.y + h.ty + 12 * Math.cos(i / 4)); await page.waitForTimeout(45); }
  const fps = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__f / ((performance.now() - window.__t0) / 1000); });
  await page.mouse.up(); console.log('拖拽帧率（第 3 关，拖刺客舱箭头，含磁吸与整场重算）: ' + fps.toFixed(0) + ' fps');
  await load(3, { launches: { 1: { deg: 205, speed: 0.4, aim: 0, tick: 0 }, 2: { deg: 180, speed: 0.35, aim: 12, tick: 0 } }, keyframes: [] }); await page.mouse.move(box.x + 640, box.y + 20); await shot('11-L3-确定性地平线');
  await page.click('#bGo'); await page.waitForFunction(() => !document.getElementById('banner').classList.contains('hidden'), null, { timeout: 60000 }); await shot('12-L3-揭晓慢镜');
  await fast(); await page.waitForFunction(() => ODUI.G.phase !== 'EXEC', null, { timeout: 90000 });
  await load(3, 'demo'); await page.click('#bGo'); await fast(); await phase('HARVEST'); await shot('13-L3-断电搜刮定格');
  await page.mouse.click(...at(await node(4))); await page.mouse.click(...at(await node(0))); await shot('14-L3-贪婪两难');
  await page.click('#bGo'); await phase('DEBRIEF'); await shot('15-L3-结算');

  // —— 第 4 关（固定一副牌 TSV，好让截图可复现；正式游戏里是界面层掷骰洗牌）
  await page.evaluate(() => { ODUI.G.forceDeck = 'TSV'; });
  await page.click('#tabs button:nth-child(4)'); await page.click('#bReset'); await page.mouse.move(box.x + 640, box.y + 20); await shot('16-L4-战前迷雾');
  await load(4, 'demo'); await page.mouse.move(box.x + 640, box.y + 20); await shot('17-L4-示范预演');
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 108); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('18-L4-地下电缆升温');
  await page.evaluate(() => { ODUI.G.exec.speed = 1; }); await phase('HUNT'); await page.waitForTimeout(1900); await shot('19-L4-核心败露猎杀定格');
  const g = await page.evaluate(() => ({ x: ODUI.G.hit.hunt.x, y: ODUI.G.hit.hunt.y, h: ODUI.G.hunt.heading }));
  await page.mouse.move(...at(g)); await page.mouse.down();
  await page.mouse.move(...at({ x: g.x + Math.cos(g.h + 0.5) * 70, y: g.y - Math.sin(g.h + 0.5) * 70 }), { steps: 5 }); await shot('20-L4-猎杀拖拽中');
  await page.mouse.move(...at({ x: g.x + Math.cos(g.h) * 70, y: g.y - Math.sin(g.h) * 70 }), { steps: 5 }); await page.mouse.up(); await shot('21-L4-致命一击已瞄准');
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.fx.flashFrom > 0, null, { timeout: 30000 }); await page.waitForTimeout(260); await shot('22-L4-致命一击断网');
  await fast(); await phase('HARVEST'); await shot('23-L4-断电搜刮');
  await page.mouse.click(...at(await node(1))); await page.mouse.click(...at(await node(2))); await shot('24-L4-撬开金库');
  await page.click('#bGo'); await phase('DEBRIEF'); await shot('25-L4-夺得逆向棱镜');
  await page.click('#dAlert'); await load(4, 'demo'); await page.mouse.move(box.x + 640, box.y + 20); await shot('26-L4-高警戒简报-棱镜默认挂刺客');
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 100); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('27-L4-激光橙白反烧');
  await page.evaluate(() => { ODUI.G.exec.speed = 1; }); await page.waitForFunction(() => ODUI.G.view > 112); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('28-L4-棱镜烧瘫L1');

  // —— 第 5 关（固定 TSV）：规划态 → 示范猎杀 → 搜刮解锁分导 → 混搭挂载 → 诱饵双火球 → 分导剪咽喉 / 级联断电 → 猎杀定格分导
  await page.evaluate(() => { ODUI.G.exec.speed = 40; }); await page.waitForFunction(() => ODUI.G.phase !== 'EXEC', null, { timeout: 90000 });
  await page.evaluate(() => { ODUI.G.forceDeck = 'TSV'; ODUI.G.mount = {}; ODUI.G.career.mirv = false; ODUI.G.career.vaulted = {}; });
  await page.click('#tabs button:nth-child(5)'); await page.click('#bReset'); await page.mouse.move(box.x + 640, box.y + 20); await shot('29-L5-规划态-串联高架线');
  await load(5, 'demo'); await page.mouse.move(box.x + 640, box.y + 20); await shot('30-L5-示范预演');
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 112); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('31-L5-串联双塔齐射');
  await page.evaluate(() => { ODUI.G.exec.speed = 1; }); await phase('HUNT'); await page.waitForTimeout(1900); await shot('32-L5-猎杀定格');
  let g5 = await page.evaluate(() => ({ x: ODUI.G.hit.hunt.x, y: ODUI.G.hit.hunt.y, h: ODUI.G.hunt.heading }));
  await page.mouse.move(...at(g5)); await page.mouse.down();
  await page.mouse.move(...at({ x: g5.x + Math.cos(g5.h - 23 * Math.PI / 180) * 70, y: g5.y - Math.sin(g5.h - 23 * Math.PI / 180) * 70 }), { steps: 5 }); await page.mouse.up(); await shot('33-L5-白板一击已瞄准');
  await page.click('#bGo'); await fast(); await phase('HARVEST'); await shot('34-L5-断电搜刮');
  await page.mouse.click(...at(await node(1))); await page.mouse.click(...at(await node(2))); await page.click('#bGo'); await phase('DEBRIEF'); await shot('35-L5-夺得分导子母弹头');
  await page.click('#dRetry');
  await page.click('#lo-prism [data-pod="1"]'); await page.click('#lo-mirv [data-pod="2"]'); await page.mouse.move(box.x + 640, box.y + 20); await shot('36-L5-混搭挂载-诱饵棱镜刺客分导');
  await page.click('#lo-prism [data-pod="0"]'); await page.click('#lo-mirv [data-pod="1"]');
  await page.evaluate(() => { const k = { id: ODUI.G.plan.seq++, podId: 1, tick: 40, action: 'SPLIT', arg: -Math.PI / 2 }; ODUI.G.plan.keyframes.push(k); ODUI.newGame(ODUI.G.plan); });
  await page.waitForTimeout(80); await page.mouse.move(...at(await trackPt(1, 70)), { steps: 3 }); await shot('37-L5-诱饵闪分双火球');
  await page.click('#lo-mirv [data-pod="2"]');
  await load(5, { launches: { 1: { deg: 0, speed: 0.3, aim: 0, tick: 300 }, 2: { deg: 330, speed: 0.45, aim: -20, tick: 0 } }, keyframes: [{ id: 1, podId: 2, tick: 40, action: 'SPLIT', arg: -177 * Math.PI / 180 }] });
  await page.waitForTimeout(80); const kb = await page.evaluate(() => ODUI.G.hit.kfs[0]);
  await page.mouse.move(...at({ x: kb.hx, y: kb.hy })); await page.mouse.down(); await page.mouse.move(...at({ x: kb.hx + 2, y: kb.hy + 2 }), { steps: 2 }); await shot('38-L5-拖分导-母子双弧线磁吸');
  await page.mouse.up(); await page.mouse.move(box.x + 640, box.y + 20);
  await page.click('#bGo'); await page.waitForFunction(() => ODUI.G.view > 292, null, { timeout: 60000 }); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('39-L5-剪断咽喉-L3级联断电');
  await page.evaluate(() => { ODUI.G.exec.speed = 40; }); await page.waitForFunction(() => ODUI.G.phase !== 'EXEC', null, { timeout: 90000 });
  await load(5, 'demo'); await page.click('#bGo'); await phase('HUNT'); await page.waitForTimeout(1900);
  // 先定点火（-23°），再把子弹头朝点火后航向的 +150° 甩出：母舱照样斩首，子弹头另砸一处（同拍组合）
  g5 = await page.evaluate(() => ({ x: ODUI.G.hit.hunt.x, y: ODUI.G.hit.hunt.y, h: ODUI.G.hunt.heading }));
  await page.mouse.move(...at(g5)); await page.mouse.down(); await page.mouse.move(...at({ x: g5.x + Math.cos(g5.h - 23 * Math.PI / 180) * 70, y: g5.y - Math.sin(g5.h - 23 * Math.PI / 180) * 70 }), { steps: 5 }); await page.mouse.up();
  await page.click('#huntSeg [data-act="SPLIT"]');
  const h2 = await page.evaluate(() => ODUI.huntHeading('SPLIT'));
  await page.mouse.move(...at(g5)); await page.mouse.down(); await page.mouse.move(...at({ x: g5.x + Math.cos(h2 + 150 * Math.PI / 180) * 70, y: g5.y - Math.sin(h2 + 150 * Math.PI / 180) * 70 }), { steps: 5 }); await page.mouse.up();
  const won = await page.evaluate(() => ODUI.G.preOutcome); if (won !== 'GRID') throw new Error('点火 + 分导的同拍组合预演没有断网: ' + won);
  await page.mouse.move(box.x + 640, box.y + 20); await shot('40-L5-猎杀定格-点火加分导');

  // —— ⚔️ 双人对决：守方设局（拖拽限位）→ 复制战书 → 黑幕交接 → 战书链接直进攻方破壁 → 上半场揭底 → 下半场设局 → 皇冠 → 非法战书回退
  await page.evaluate(() => { ODUI.G.exec && (ODUI.G.exec.speed = 40); }); await page.waitForFunction(() => ODUI.G.phase !== 'EXEC', null, { timeout: 90000 });
  await page.click('#bDuel'); await page.waitForTimeout(100); await page.mouse.move(box.x + 640, box.y + 20); await shot('41-对决-守方设局');
  const arch = id => page.evaluate(i => ODUI.G.hit.arch.find(h => h.id === i), id), surf = deg => page.evaluate(d => ({ x: ODUI.wx(Math.cos(d * Math.PI / 180)), y: ODUI.wy(Math.sin(d * Math.PI / 180)) }), deg);
  let ha = await arch(3); await page.mouse.move(...at(ha)); await page.mouse.down(); await page.mouse.move(...at(await surf(180)), { steps: 6 }); await shot('42-对决-拖明塔进夜廊被限位');
  await page.mouse.up(); ha = await arch(3); await page.mouse.move(...at(ha)); await page.mouse.down(); await page.mouse.move(...at(await surf(75)), { steps: 6 }); await page.mouse.up();
  if (await page.evaluate(() => ODUI.G.duel.spec.towers[0]) !== 75) throw new Error('L1 没能拖回 75°');
  await page.click('#arCopy'); await page.mouse.move(box.x + 640, box.y + 20); await shot('43-对决-复制战书');
  const code = await page.evaluate(() => /#duel=(.+)$/.exec(document.getElementById('arLink').value)[1]);
  await page.click('#bGo'); await shot('44-对决-黑幕交接');
  // 战书链接：换一个新页面直接打开 #duel=…，跳过守方，直进攻方破壁
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?debug#duel=' + code); await page.waitForTimeout(300);
  if (await page.evaluate(() => !(ODUI.G.duel && ODUI.G.duel.fromCode && ODUI.G.phase === 'PLAN'))) throw new Error('#duel= 战书没有直进攻方破壁');
  const DPLAN = { launches: { 1: { deg: 90, speed: 0.3, aim: 0, tick: 0 }, 2: { deg: 170, speed: 0.45, aim: 0, tick: 40 } }, keyframes: [{ id: 1, podId: 1, tick: 30, action: 'FLARE', arg: 0 }, { id: 2, podId: 2, tick: 60, action: 'SILENT', arg: 0 }] };
  await page.evaluate(p => ODUI.newGame(ODUI.clonePlan(p)), DPLAN); await page.click('#lo-prism [data-pod="2"]'); await page.mouse.move(box.x + 640, box.y + 20); await shot('45-对决-战书破壁-攻方规划态');
  const strikeDuel = async (act, deg, vault, name) => {
    await page.click('#bGo'); await phase('HUNT'); await page.waitForTimeout(1900);
    if (act !== await page.evaluate(() => ODUI.G.hunt.act)) await page.click('#huntSeg [data-act="' + act + '"]');
    await page.evaluate(d => { ODUI.huntAim(d * Math.PI / 180); }, deg); await page.waitForTimeout(250);
    if (await page.evaluate(() => ODUI.G.preOutcome) !== 'GRID') throw new Error('对决猎杀预演没有断网');
    if (name) { await page.mouse.move(box.x + 640, box.y + 20); await shot(name); }
    await page.click('#bGo'); await fast(); await phase('HARVEST');
    const ids = await page.evaluate(() => { const w = ODUI.G.real[ODUI.G.real.length - 1], ns = w.grid.nodes; return { core: OD.coreOf(ns).id, vault: ns.findIndex(n => n.content && n.content.type === 'vault') }; });
    await page.mouse.click(...at(await node(ids.core))); if (vault) { await page.mouse.click(...at(await node(ids.vault))); await page.mouse.click(...at(await node(ids.vault))); }
    await page.click('#bGo'); await phase('DEBRIEF');
  };
  await strikeDuel('VENT', -102, true, '46-对决-猎杀定格-侧抛斩首');
  await page.mouse.move(box.x + 640, box.y + 20); await shot('47-对决-上半场揭底-满贯夺库');
  await page.click('#dRec');
  const replayCode = await page.evaluate(() => (/#replay=(\S+)$/.exec(document.getElementById('dLink').value) || [])[1]);
  if (!replayCode) throw new Error('🎬 复制回放没有生成 #replay= 链接');
  await page.click('#dHalf2'); await page.click('[data-dome="0"] [data-k="T"]'); await page.click('#arN [data-n="3"]'); await page.click('[data-tower="2"] [data-p="-1"]'); await page.click('#arAlert');   // 3 塔全直连（3 个口占满）+ 快冷
  await page.mouse.move(box.x + 640, box.y + 20); await shot('48-对决-下半场-P2设局-3塔快冷');
  await page.click('#arN [data-n="4"]'); await page.mouse.move(box.x + 640, box.y + 20); await shot('51-对决-3T转4T-自动关快冷挂子塔');
  if (await page.evaluate(() => { const sp = ODUI.G.duel.spec; return sp.alert !== 0 || sp.parent[3] < 0 || OD.duelCheck(sp) !== ''; })) throw new Error('3T→4T 没有自动关快冷 / 挂子塔');
  await page.click('#bReset'); await page.click('[data-dome="0"] [data-k="T"]');        // 回到默认布阵（4 塔、无快冷）再扣 TSV：与测好的那一击同一张盘
  if (await page.evaluate(() => JSON.stringify(ODUI.G.duel.spec)) !== '{"domes":[145,180,215],"towers":[75,285,30,330],"parent":[-1,-1,0,1],"deck":"TSV","alert":0}') throw new Error('下半场布阵没回到默认 + TSV');
  await page.click('#bGo'); await page.click('#bGo'); await page.evaluate(p => ODUI.newGame(ODUI.clonePlan(p)), DPLAN);
  await strikeDuel('BURN', -66, false, null);
  await page.mouse.move(box.x + 640, box.y + 20); await shot('49-对决-下半场揭底-皇冠');
  const crown = await page.evaluate(() => (document.getElementById('duelCrown') || {}).textContent || ''); console.log('皇冠: ' + crown);
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?debug#duel=' + code.slice(0, 8) + (code[8] === '0' ? '1' : '0') + code.slice(9)); await page.waitForTimeout(300);
  await page.mouse.move(box.x + 640, box.y + 20); await shot('50-非法战书-安全回退');
  // —— 🎲 诡道盲盒：固定一个种子（只换掉界面层的 Math.random，截图可复现），1 键进单人破壁 → 一镜到底 → 揭底卡
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?debug'); await page.waitForTimeout(200);
  await page.evaluate(() => { let s = 20261206; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216; }; });
  await page.click('#bBox'); await page.mouse.move(box.x + 640, box.y + 20); await shot('52-诡道盲盒-单人破壁规划态');
  console.log('盲盒: ' + await page.evaluate(() => ODUI.G.duel.box + ' ' + OD.duelEncode(ODUI.G.duel.spec)));
  await page.click('#bGo'); await page.waitForFunction(() => { const G = ODUI.G; if (G.exec) G.exec.speed = 6; if (G.phase === 'HUNT') document.getElementById('bGo').click(); if (G.phase === 'HARVEST') document.getElementById('bGo').click(); return G.phase === 'DEBRIEF'; }, null, { timeout: 60000, polling: 50 });
  await page.mouse.move(box.x + 640, box.y + 20); await shot('53-诡道盲盒-揭底卡-诈术名');
  // —— 🎬 #replay= 全知回放：X 光从第 0 拍起 → 猎杀定格照录 → 搜刮 → 揭底卡 → 接管推演
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?debug#replay=' + replayCode); await page.waitForTimeout(150);
  await page.waitForFunction(() => ODUI.G.view > 60); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await page.mouse.move(box.x + 640, box.y + 20); await shot('54-全知回放-X光透视起播');
  await page.evaluate(() => { ODUI.G.exec.speed = 1; }); await page.waitForFunction(() => ODUI.G.exec.phases.indexOf('HUNT') >= 0 && ODUI.G.phase === 'EXEC', null, { timeout: 30000 });
  await page.waitForTimeout(300); await page.evaluate(() => { ODUI.G.exec.speed = 0.0001; }); await shot('55-全知回放-猎杀定格照录不停顿');
  await page.evaluate(() => { ODUI.G.exec.speed = 6; }); await phase('DEBRIEF'); await page.mouse.move(box.x + 640, box.y + 20); await shot('56-全知回放-揭底卡');
  await page.click('#dTake'); await page.mouse.move(box.x + 640, box.y + 20); await shot('57-接管推演-可编辑破壁');
  if (await page.evaluate(() => !(ODUI.G.phase === 'PLAN' && ODUI.G.duel.mode === 'take'))) throw new Error('接管推演没有进入可编辑破壁');
  await browser.close();
  console.log('console errors/warnings: ' + errors.length + (errors.length ? ' :: ' + errors.join(' | ') : ''));
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

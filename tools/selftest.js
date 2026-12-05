// 在无头 Chromium（1280×720）里打开 index.html?selftest，收集控制台输出；任何 FAIL、页面异常或控制台报错都以非零码退出。
// 用法: node tools/selftest.js
const path = require('path');
(async () => {
  const browser = await require('./browser')(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const lines = [], errors = [];
  page.on('console', m => { const t = m.text(); if (t.startsWith('[selftest]')) { lines.push(t); console.log(t); } else if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + t); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?selftest');
  const t0 = Date.now();
  while (!lines.some(l => l.startsWith('[selftest] DONE')) && Date.now() - t0 < 180000) await page.waitForTimeout(250);
  await browser.close();
  const done = lines.find(l => l.startsWith('[selftest] DONE')) || '';
  for (const e of errors) console.log('[console] ' + e);
  console.log('console errors/warnings: ' + errors.length);
  const ok = /pass=\d+ fail=0$/.test(done) && errors.length === 0 && !lines.some(l => l.startsWith('[selftest] FAIL'));
  if (!done) console.log('selftest did not finish');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

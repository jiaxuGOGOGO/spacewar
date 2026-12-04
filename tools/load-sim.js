// 从 index.html 抽出 <script id="sim-core"> 并在 Node 中求值（单一事实来源，不复制代码）
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function loadSim(overrides) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/<script id="sim-core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('sim-core not found');
  let src = m[1];
  if (overrides) for (const k in overrides) src = src.replace(new RegExp('(\\b' + k + ':\\s*)[-0-9.eE]+'), '$1' + overrides[k]);
  const ctx = { globalThis: null, Math, JSON, Object, Array, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.OD;
};

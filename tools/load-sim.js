// 从 index.html 抽出 <script id="sim-core"> 并在 Node 中求值（单一事实来源，不复制代码）
// 用一个独立的 Function 作用域求值：比 vm 上下文快约 3 倍（跨 realm 的对象读写很慢），
// 同时把 window / document / process / require / 计时器 / Date 等全局名遮成 undefined，模拟核心照样碰不到外界。
const fs = require('fs'), path = require('path');
const SHADOW = ['window', 'document', 'process', 'require', 'module', 'exports', 'setTimeout', 'setInterval', 'setImmediate', 'performance', 'Date', 'Buffer', 'fetch'];
module.exports = function loadSim(overrides) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/<script id="sim-core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('sim-core not found');
  let src = m[1];
  if (overrides) for (const k in overrides) src = src.replace(new RegExp('(\\b' + k + ':\\s*)[-0-9.eE]+'), '$1' + overrides[k]);
  const root = {};
  new Function(...['globalThis'].concat(SHADOW), src)(root);
  return root.OD;
};

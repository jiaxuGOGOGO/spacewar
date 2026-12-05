// 无头 Chromium 启动器（仅开发期使用，不是游戏的依赖）。
// 浏览器与缺失的系统库都装在被 .gitignore 忽略的 .tools-tmp/ 里，见 README「界面自测」。
const path = require('path'), fs = require('fs');
const TMP = path.join(__dirname, '..', '.tools-tmp');
module.exports = async function launch() {
  let pw;
  try { pw = require(path.join(TMP, 'node_modules', 'playwright-core')); }
  catch (e) { throw new Error('缺少 .tools-tmp/node_modules/playwright-core，按 README「界面自测」一节安装'); }
  const root = path.join(TMP, 'browsers');
  const dir = fs.readdirSync(root).filter(d => d.startsWith('chromium_headless_shell'))[0];
  const lib = path.join(TMP, 'sysroot', 'usr', 'lib', 'x86_64-linux-gnu');
  return pw.chromium.launch({
    executablePath: path.join(root, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    env: Object.assign({}, process.env, { LD_LIBRARY_PATH: lib + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '') }),
    args: ['--no-sandbox', '--force-device-scale-factor=1'],
  });
};

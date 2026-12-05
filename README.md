# 轨道诡道：太阳系打击链（Orbital Deception）

M1.5。单文件 HTML5 Canvas，原生 JS，零依赖，零美术资源。双击 `index.html` 即可游玩，或 `npm run serve` 后打开 8080 端口。

## 三关

| 关 | 教什么 | 拓扑（方位角） | 可用母舱 / 收割配额 |
| --- | --- | --- | --- |
| 1 引力瞄准 · 斩首断网 | 引力把轨迹拉弯；落点磁吸 | 变电站 200°，塔 80° / 320° | 刺客舱 / 2 发 |
| 2 暗影潜行 · 化毒为宝 | 感知圈、冷憋气、侧抛废热球 | 变电站 180°，塔 145° / 215°，金库 262° | 刺客舱 / 3 发 |
| 3 声东击西 · 完整战术沙盒 | 诱饵骗炮口、电闸名额、未知伪装罩 | 变电站 105°，塔 60° / 150° / 15°，伪装罩 205° | 诱饵舱 + 刺客舱 / 3 发 |

三关共用同一套物理常数、同一条探测公式、同一份防守条令，彼此只差 `LEVELS` 里的拓扑数据。

## 怎么玩

- 拖轨道环上的**发射点**换位置，拖**箭头尖**改方向和力度；拖着就重算，没有「预演」按钮。
- 点一下轨迹放一颗**动作珠**（憋 / 抛 / 闪 / 推），沿轨迹拖动改时刻，拖它的箭头改方向，Delete 或右键删除。
- 悬停任意轨迹或动作珠，整个盘面切到那一刻：另一枚母舱的幽灵位置、各塔的供电与过热状态同步显示。
- 底部时间轴上拖 ▶ 改入轨时刻。方向键微调刚拖过的那枚母舱（不经过磁吸）。
- 点 **🚀 发射突袭**，一次演完。断网后直接点盘面上的建筑搜刮，再收工结算。
- 第 3 关顶栏可切伪装罩剧本：伏击炮 / 金库 / 🎲 盲盒。「观摩示范」会摆好一套能过关的计划并直接起飞。

## 代码结构

`index.html` 里有两个脚本块：

- `<script id="sim-core">`：模拟核心。纯函数 `simulateTick(state, commands)`，20 TPS，无随机数、无时钟、无 DOM。`runMission` 把整场突袭一次算完；预演与实战调同一个函数，只是输入分别是「玩家已知世界」（`maskWorld`）和真实世界。搜刮与结算（`harvestApply` / `settle`）也在这里。
- `<script id="ui">`：界面层。只读模拟结果；落点磁吸只改写玩家的输入，盲盒掷骰也只发生在这一层。

机制、数值与扩展契约见 `LIVING_ECOLOGY.md`。

## 测试

```bash
npm test             # 模拟核心断言（Node，直接从 index.html 抽取 sim-core，不复制代码）
npm run solve -- 2   # 解空间求解器：统计第 2 关 裸射 / 只憋气 / 侧抛 的胜局数（可加 fine、KEY=VAL 覆盖常数）
npm run selftest     # 无头 Chromium 1280×720 打开 index.html?selftest，合成指针事件走完三关全流程
npm run shots        # 真实鼠标事件走一遍各状态，整页截图存到 .tools-tmp/shots/
```

`selftest` 和 `shots` 需要一个无头浏览器，装在被 git 忽略的 `.tools-tmp/` 里（约 300 MB，不是游戏的依赖）：

```bash
mkdir -p .tools-tmp && cd .tools-tmp && echo '{"private":true}' > package.json
npm i playwright-core
PLAYWRIGHT_BROWSERS_PATH=$PWD/browsers npx playwright-core install chromium-headless-shell
```

如果系统缺 `libatk` 之类的库又没有 root，把对应的 `.deb` 用 `dpkg-deb -x` 解到 `.tools-tmp/sysroot/`，`tools/browser.js` 会把它加进 `LD_LIBRARY_PATH`。

## 已知限制

- 只在桌面 Chromium 下验证过，最小宽度 1100px，未适配触屏。
- 预演与实战的逐位一致只保证在同一浏览器内成立；跨机器回放需要把浮点运算换成定点数学。
- 落点方位角按落地 tick 取整，约 1° 一跳。
- 第 2 关存在一条不靠侧抛的窄路（憋气 + 顺向点火硬冲，残血过线），见 `LIVING_ECOLOGY.md` ④。
- 评分、军费、警戒数值是占位值；插件与警戒在 M2 / M3 才生效。

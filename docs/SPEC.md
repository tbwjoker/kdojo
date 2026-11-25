# 复盘 Fupan — v0.2 规格

一个开源的 A 股**复盘与盘感训练**桌面软件。界面和操作参考 TradingView 桌面版（专业看盘布局、画线工具、指标、K 线回放），再加上 A 股短线特有的东西：涨停/炸板/连板梯队、市场情绪周期、盲测回放与判断日志。只做本机看盘与训练，**不接券商、不下单**。

技术栈：Tauri 2（Rust 后端）+ Vite + Preact + TypeScript 前端 + KLineChart v10（Apache-2.0，自带画线与指标）。

## 目录与分工

```
fupan/
  docs/SPEC.md            本文件（接口契约；要改先在最终回复里提出）
  src-tauri/              Rust：数据引擎 + Tauri 命令 + 本地库（日志/自选/画线/设置）   ← Codex
  builder/                Python 数据构建器（从现有 pipeline 迁入，把 vendor zip 建成 store）← Codex
  src/                    前端界面                                                         ← Gemini（agy）
  index.html, package.json, vite.config.ts, tsconfig*.json                                ← Gemini
  src-tauri/tauri.conf.json                                                                ← Codex（窗口设置已由主控设好，勿删）
```
两个 agent 只改自己负责的路径。共同的契约就是下面“命令接口”。

## 数据（不进仓库）

- 现成数据仓库（store）：`/Users/tbwjoker/Projects/Finance/replay/store/`，由 `/Users/tbwjoker/Projects/Finance/replay/pipeline/` 构建，格式见该目录 `README.md`“产物与单位”。约 21GB：`daily/<YYYY>.parquet`、`daily_flags/<YYYY>.parquet`、`sentiment.parquet`、`minute/<YYYY-MM>/<code>.parquet`（价格 int32 分）、`minute_index.parquet`、`names.parquet`、`factors.parquet`。日线 2000-04-03 起，分钟 2023-01-03 起。
- app 通过设置项 `dataDir` 指向 store（首次运行若未设置：前端显示“选择数据目录”向导）。
- 用户自己的东西（日志、自选、画线、设置）放在 app 自己的数据目录（Tauri `app_data_dir`）下的 `fupan.sqlite`，**不写进 store**。
- 原始数据包和 HuggingFace L2 数据有版权/用途限制，**任何数据文件都不能进 git**。

## 命令接口（前端 `invoke('<name>', {...})`，参数 camelCase；返回 JSON camelCase）

时间约定：K 线时间 `t` 为毫秒时间戳（按 Asia/Shanghai 的本地时间转 UTC；日线取当日 15:00 北京时间）；日期字符串 `YYYY-MM-DD`；价格单位元；`volume` 单位**股**（手×100）；`amount` 单位**元**（统一换算，前端不再管供应商单位）。

| 命令 | 参数 | 返回 |
|---|---|---|
| `get_settings` | — | `{ dataDir: string \| null, theme: 'dark'\|'light', upColor: 'red' }` |
| `set_settings` | `{ patch }` | 新 settings；设置 dataDir 时校验目录结构，不合格返回错误 |
| `get_meta` | — | `{ dataDir, dailyRange:[d,d], minuteRange:[d,d] \| null, symbolCount }` |
| `search_symbols` | `{ query, limit? }` | `[{ code:'600519.SH', name, board:'main'\|'chinext'\|'star'\|'bse' }]`，支持代码前缀、名称子串（拼音首字母可选） |
| `get_bars` | `{ code, period, end?, limit?, adjust? }` | `{ code, name, period, adjust, bars:[Bar], hasMore }` |
| `get_day_info` | `{ code, date }` | `{ date, preClose, limitUp, limitDown, isLimitUp, touchedUp, broken, board, isSt, pctChg, turnover, turnoverFree, volumeRatio, pe, peTtm, pb, totalMv, circMv }`（市值单位元） |
| `get_sentiment` | `{ start, end }` | `[{ date, nStocks, nUp, nDown, nLimitUp, nLimitDown, nBroken, brokenRate(0-1), maxBoard, boardLadder:{ "1":n,... }, ydayLimitupRet(%), ydayBoardRet(%), totalAmount(元) }]` |
| `get_ladder` | `{ date }` | `[{ code, name, board, isLimitUp, broken, pctChg, amount(元), turnover, circMv(元) }]` 按 board 降序、成交额降序 |
| `get_trading_days` | `{ start, end }` | `[date]` |
| `random_quiz` | `{ mode:'daily'\|'minute', pool:'all'\|'limitup'\|'broken'\|'first_board'\|'board2plus', start?, end? }` | `{ quizId, mode, code, date }`（规则同旧版：daily 起点前≥120 根、后≥30 根；minute 当天有真实分钟） |
| `journal_add` | `{ entry: { quizId?, mode:'daily'\|'minute'\|'free', code, date, stepDate, stepTime?, action:'buy'\|'sell'\|'hold'\|'flat', confidence(1-5), note } }` | `{ id }`；后端自行写入情绪快照（daily/free 取 stepDate 当天，minute 取上一交易日） |
| `journal_list` | `{ limit? }` | `[{ id, createdAt, ...entry, sentimentSnapshot, outcome }]` |
| `journal_outcome` | `{ id }` | `{ available, nextDate, entryPrice, executionTime, nextOpen, nextClose, nextOpenRet(%), nextCloseRet(%), correct: bool\|null }` |
| `journal_stats` | — | `{ total:{count,evaluated,correct,accuracy}, byMode:{k:{…}}, byAction:{…}, bySentiment:{…} }` |
| `journal_delete` | `{ id }` | `{ ok }` |
| `watchlist_get` / `watchlist_set` | — / `{ codes:[code] }` | `[{ code, name, lastClose, pctChg, date }]`（lastClose/pctChg 取 store 最新一天） |
| `drawings_get` / `drawings_save` | `{ code }` / `{ code, data }` | `data` 为前端给的任意 JSON（KLineChart overlay 列表），原样存取 |

`Bar`：`{ t, open, high, low, close, volume, amount, turnover?, preClose?, limitUp?, limitDown?, isLimitUp?, board? }`（分钟线只有前 7 个字段）。

`get_bars` 细则：
- `period`：`'1m'|'5m'|'15m'|'30m'|'60m'|'1d'|'1w'|'1M'`。分钟周期由 1m 聚合（A 股 5m 第一根 09:31–09:35，09:30 集合竞价那根并入第一根；午休不跨；60m 两根上午两根下午）；周/月由日线聚合。
- `end`：返回 `t <= end` 的最后 `limit` 根（默认 500，上限 5000）；`end` 可以是日期或 `YYYY-MM-DD HH:MM`。省略则到最新。`hasMore` 表示更早还有数据（前端滚动加载更早数据时用最早一根的时间减 1 再请求）。**这是回放不泄露未来的基础：后端绝不返回 end 之后的数据。**
- `adjust`：`'qfq'|'hfq'|'none'`，默认 `'qfq'`。qfq 参照日 = 本次返回的最后一根所在交易日（不是全库最新），这样回放时不会泄露未来分红。分钟线也要支持 qfq（用当日 hfq 因子换算），默认图表用 qfq。
- 性能：单次 `1d` 500 根、`1m` 一天 241 根、`5m` 2000 根都应在 100ms 内（release 构建）。可在启动时把 sentiment/flags/names/factors 读进内存，K 线用 duckdb（`duckdb` crate，bundled）或 `polars`/`arrow` 直接读 parquet。

错误：命令返回 `Err(String)`，信息用中文（如“股票或交易日不存在”“数据目录未设置”）。

## builder（Python，uv）

把 `/Users/tbwjoker/Projects/Finance/replay/pipeline/` 迁入 `fupan/builder/`（不复制 `.venv`、日志、数据），去掉写死的本机路径：原始数据目录和 store 目录都由命令行参数给出。保留测试。README 写清楚：开源用户需要自备数据（目录格式），如何构建 store。L2 交叉核对等只对本机有效的验证改为可选。

## 前端（TradingView 式界面）

整体布局（深色主题，红涨绿跌，中文）：
- **顶部工具栏**：代码/名称搜索框（在图表上直接敲键盘也弹出搜索，像 TV）；周期按钮 1分/5分/15分/30分/60分/日/周/月；复权切换（前复权/后复权/不复权）；指标菜单（主图：MA、EMA、BOLL、SAR；副图：VOL、MACD、KDJ、RSI、OBV、DMI、WR、CCI 等 KLineChart 内置指标，可增删、改参数）；图表类型（蜡烛、空心、OHLC、面积）；截图；**回放**按钮；**盲测训练**按钮；布局切换（单图/双图/四图，各图独立代码与周期）；设置。
- **左侧画线工具栏**：KLineChart 的 overlay：趋势线、射线、线段、水平线、水平射线、价格线、平行通道、斐波那契回调、矩形/价格区间、文字标注；磁吸开关；锁定；隐藏全部；清除全部。画线按 `代码` 持久化（`drawings_save`），切回该股自动恢复。
- **右侧面板**（可收起，标签页）：
  - 自选：列表（名称、最新价、涨跌幅），点击切换主图；增删；
  - 详情：当前光标日的 `get_day_info`（涨停价/跌停价/是否涨停/连板/换手/市值/PE）；
  - 情绪：光标日的情绪卡片 + 近 20 日小折线（涨停数、跌停数、炸板率、连板高度、昨日涨停溢价）；
  - 梯队：光标日的连板梯队（`get_ladder`），点击个股切到该股。
- **底部面板**（可收起）：判断日志列表（含结果对错）与统计（总胜率、按模式/操作/情绪分档）。
- **情绪周期视图**：一个全屏页（顶部切换“图表 / 情绪周期 / 统计”），用 KLineChart 或轻量图表画多年情绪曲线，点某天看梯队、一键用那天开分时回放。
- **首次运行向导**：没有 dataDir 时引导选择数据目录（Tauri dialog 插件），校验通过后进主界面。

图表细节：A 股红涨绿跌；十字光标显示 开高低收、涨跌幅、成交量、换手；涨停 K 线有标记；日内分时图（周期选“分时”）可选：白色价格线 + 黄色均价线 + 昨收基准线 + 涨跌停价线；鼠标滚轮缩放、拖动；滚动到左边自动加载更早数据。

**回放（像 TV 的 Bar Replay）**：点回放 → 在图上点选起点（或输入日期） → 图表只显示起点及之前的数据 → 控制条：播放/暂停、下一根（Shift+→）、速度（0.5/1/2/5/10 根每秒）、选择回放周期、跳回实时、退出。回放中可点“买入/卖出”记录模拟仓位（A 股 T+1、整手、按下一根开盘价成交），控制条显示持仓、成本、浮动盈亏、已实现盈亏；每次买卖自动写一条 `journal_add`（mode='free'）。回放中所有右侧面板（详情/情绪/梯队）都以回放光标日为准，绝不显示光标之后的信息。
**盲测训练**：`random_quiz` 出题，隐藏代码、名称和真实日期（坐标轴日期显示为 T-n），其余同回放；daily/minute 两种；一局结束揭晓并显示本局统计。分时盲测时右侧情绪只显示昨日。

技术要求：
- 前端所有后端调用集中在 `src/api/`：`backend.ts`（Tauri invoke 封装，类型见 `src/api/types.ts`）+ `mock.ts`（不在 Tauri 里运行时，比如浏览器 `npm run dev`，自动用 mock 数据，方便开发截图）。
- 依赖只走 npm，无 CDN。不引入大型 UI 框架；Preact + 少量自写组件。键盘快捷键列表放在设置里可查看。
- `npm run build` 无类型错误。

## 验收（主控做）

- `cargo test`（src-tauri）、`uv run pytest`（builder）、`npm run build` 全通过；
- `npm run tauri build` 产出 `.app` / `.dmg`，双击能打开，选择 store 后能看图、切周期、画线后重启仍在、回放不泄露未来、盲测一局能完成、日志统计正确；
- 仓库不含任何数据、密钥、本机绝对路径（文档里的示例路径除外）。

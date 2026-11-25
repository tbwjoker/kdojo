# v0.5 后端接口与统计口径

Tauri 参数和 JSON 字段使用 camelCase。旧命令参数保持兼容。

## 命令

- `pool_baseline({ mode: 'daily' | 'minute', pool: string }) -> PoolBaseline`
- `random_quiz({ mode, pool, start?: 'YYYY-MM-DD', end?: 'YYYY-MM-DD' }) -> Quiz`
- `journal_stats({ mode?: string, pool?: string, since?: 'YYYY-MM-DD' }) -> Stats`
- `journal_outcome({ id: number }) -> Outcome`，`journal_list` 内的 outcome 同步扩展。

`pool_baseline` 返回示例（示意数值）：

```json
{"samples":100,"upRate":0.47,"baseline":0.53}
```

空池返回 `{"samples":0,"upRate":null,"baseline":null}`。比例为 0–1。

分时 `random_quiz` 返回示例：

```json
{"quizId":"<uuid>","mode":"minute","code":"600519.SH","date":"2024-01-02","startTime":"10:07"}
```

日线不返回 `startTime`。分时 `all`、`relay` 从 `09:30` 开始；`surge5`、`relay_surge` 从当日一分钟数据首次 high 或 close ≥ 昨收 × 1.05 的分钟开始。日线 high 仅用于候选预筛，分钟起点不依赖当日最终收盘和封板结果。`relay` 使用市场前一交易日的涨停标记，不跳过停牌日寻找更早标记。

日线接受 `all/limitup/broken/first_board/board2plus`，分时接受 `all/surge5/relay/relay_surge`。分时向 `random_quiz` 或 `pool_baseline` 传入旧池会返回：

```text
该题池会泄漏当日结果，分时盲测请用冲高题/接力题
```

## Outcome 和 Counts

非新闻 `Outcome` 新增 `thresholdPct: 0.5`、`signedRet: number | null`。比较收益按百分数表示，统一保留十位小数消除 +0.5% 边界的浮点误差。日线比较次日收盘相对当日收盘；分时比较次日开盘相对下一分钟开盘成交价。`buy/hold` 要求比较收益严格大于 0.5，`sell/flat/watch` 要求小于等于 0.5。`watch` 是新增兼容名，原有 `flat` 保留。历史日志读取时实时重算。

第 5 节补充：所有 `Outcome` 带 `scoring: "v2"`，新增 `legacyCorrect: boolean | null`，保留旧的 >0 / ≤0 判定。不可评估时为 null；新闻的 legacyCorrect 与 correct 一致。统计只使用 correct，不使用 legacyCorrect。例如 +0.5% 买入返回 `correct: false, legacyCorrect: true, scoring: "v2"`，原始价格保持不变。

例如 +0.5% 的 buy 返回 `correct: false, thresholdPct: 0.5, signedRet: 0.5`；相同收益的 flat 返回 `correct: true, thresholdPct: 0.5, signedRet: -0.5`。无成交价或无次日行情时 `available: false, correct: null, signedRet: null`。

所有 Counts（含 calibration）新增 `ciLow/ciHigh/baselineBull/baselineBear/baseline/edge/verdict/avgSignedRet/avgBullRet`。evaluated=0 时全部为 null。95% Wilson 区间使用 z=1.959963984540054；55/100 的区间约为 `[0.452446,0.643855]`。`avgBullRet` 在看多比较收益均值上减去 0.2 个百分点，不影响 correct 或 signedRet。没有看多样本时为 null。

新闻题原评分保持不变，`thresholdPct/signedRet` 为 null。含已评估新闻的 Counts 保留 count/evaluated/correct/accuracy 和 Wilson 区间，但交易基准、edge、verdict 与收益均为 null，避免将新闻方向评分与交易收益门槛混用。可通过 `byMode` 或 `assessment` 获取可比较的交易统计。

`assessment.comprehensive` 只计 daily/minute 且 pool=`all`；`assessment.special` 计其余 daily/minute（包括未记录 pool 的旧日志）。free、news、旧分时池不计入 assessment。旧分时日志仍参与原统计；`byPool` 单独使用例如 `limitup · 旧题池（含结果信息）` 的键，与日线 `limitup` 分开。`journal_stats` 的 pool 过滤参数仍传原始池名。

## 全市场基准与性能

日线从全部股票中以固定种子抽取最多 128 支，覆盖这些股票的全部历史；在可评估、符合题池条件的记录中再做最多 200,000 条 reservoir 抽样。因此日线结果是估计值，稀有题池的 samples 可能明显低于 200,000。分时使用 minute_index 覆盖范围内的全市场日线记录，不抽样；分钟覆盖按索引范围判断，不逐文件验证内部缺口，冲高资格使用日线 high 预筛。

**分时天然基准是近似值：使用次日开盘相对当日收盘，不是实际光标后的成交价。** 分时冲高题的实际出题仍通过 minute_day 确认首次触线时刻。基准用市场日历对齐下一交易日，停牌缺行不会跳到更晚一天；同股票同日重复记录合并。日线不套用出题的 120 日历史和 30 日未来长度限制，使用全历史可评估样本。

结果在当前 Engine 内按 `(mode,pool)` 缓存；重新设置数据目录或重启后重建。原地修改 store 不自动使缓存失效。基准查询暂时使用 8 个 DuckDB 工作线程，结束后恢复常规的 2 个；不写 store，也不使用磁盘临时数据库。性能测试为新 Engine 第一次请求，不含 Engine::open，未清空操作系统文件缓存。

## 验证

在 `src-tauri/` 执行，依赖从本机缓存读取：

```sh
CARGO_NET_OFFLINE=true cargo test
CARGO_NET_OFFLINE=true cargo clippy --all-targets -- -D warnings
CARGO_NET_OFFLINE=true cargo fmt --check
CARGO_NET_OFFLINE=true FUPAN_STORE=/path/to/read-only/store cargo test --test real_store -- --ignored --nocapture --test-threads=1
```

`real_pool_baselines` 逐池新建 Engine，输出 samples/upRate/baseline、首次查询和缓存命中耗时，并断言首次查询 < 3 秒及日线 samples ≤ 200,000。可用 `examples/probe.rs` 的 pool_baseline/random_quiz 请求查看完整 JSON。

## 教练的小样本约束

系统提示加入“只有某个分组的已评估样本 ≥ 30 时才能把它说成规律；样本不足时明确说‘样本太少，暂不下结论’”。达到 30 也需结合区间和基准，不能自动宣称优于基准。

模型收到的每个分组都带记录数、已评估样本数、正确率、95% Wilson 区间、同批基准、verdict；少于 30 个已评估样本标“样本不足”。包括总计、综合/专项、模式、操作、情绪快照、信心、题池、阶段、角色、月份。使用本次选中的日志，与 journal_stats 共用聚合实现，不将未选中的日志发送给模型。分时逐条点评使用次日开盘比较收益；收盘归因和实际结果明确不能当作判断时已知的信息。已有点评缓存和历史不重写，更新已有点评需 refresh=true。

## 分时时点检查

新增兼容参数：

- `get_day_info({code, date, asOf?: 'YYYY-MM-DD HH:MM:SS'})`：提供盘中 asOf 时，保留当日已知的 date/preClose/limitUp/limitDown/isSt；最终涨停、触板、炸板、连板、涨跌幅、换手、估值和市值字段全部返回 null。拒绝查询 asOf 所在日之后的交易日。省略 asOf 保持原来的收盘详情行为。
- `get_sentiment({start, end, asOf?: 'YYYY-MM-DD HH:MM:SS'})`：有 asOf 时，只返回该时点已收盘交易日的数据；可返回空数组。
- `get_ladder({date, revealReasons?, asOf?})`：请求日尚未收盘时返回空数组，名单和 flags 也不返回。原实现只隐藏题材/原因，仍泄漏最终涨停/炸板名单，此路径已修复。

按当前前端调用路径检查，结论如下：

| 命令 | 调用与结论 |
| --- | --- |
| random_quiz | 返回起点元数据；surge5/relay_surge 用 minute_day 首次触线时刻，不返回最终 OHLC/flags。 |
| get_bars | 主图传 cursorEnd，分时只含截止分钟；日线/周线/月线只聚合截止时已收盘日线，没有用最终 OHLC 填当日 forming bar。分时 Bar 的 isLimitUp/board 为 null。App 的分时日线背景图 endParam=sentimentDate（前一交易日）；新增 forming bar 从过滤到光标的分钟数据合成，没有读取最终日线 OHLC。 |
| get_day_info | **尚需前端接线**：App 的启动/复习预取、RightPanel 与 ChartPane 仍只传 code/date。最新 RightPanel 已在收到响应后剔除最终字段，其他调用只使用 preClose/limitUp/limitDown，但原始返回体仍包含最终字段。上述调用需传光标 asOf，类型与展示需接受盘中 null。后端已经提供安全返回。 |
| get_ladder | 后端已修复盘中名单泄漏；App/RightPanel 使用前一交易日并传 asOf，当前调用安全。 |
| get_themes | 已按 asOf 隐藏未收盘日的题材/原因；分时盲测的题材实际由上一交易日 ladder 取得。 |
| get_sentiment | App/RightPanel 当前 end 为前一交易日，安全；新增 asOf 还可防止误传当天 end。但切换到 SentimentPage 时会按 meta.dailyRange 读取全历史且未传 asOf，需限制该入口或补上参数。 |
| get_sentiment_overview | SentimentPage 直接请求全历史概览，未传时点；若保留盲测状态切换该页，返回值仍含光标之后的情绪聚合。需前端隔离页面，或后续增加概览的时点协议。 |
| get_news | RightPanel 传光标时刻作为 end；后端按时间过滤，不能读到 end 之后的新闻。 |
| get_trading_days | 仅返回日期，不含情绪值和价格。 |
| journal_add | 返回 id，分时情绪快照取前一交易日，本身不返回判断结果。 |
| journal_list / journal_stats / mistakes_list | **尚有返回值泄漏**：最新前端已移除标准分时作答后的自动刷新，并过滤可见日志；但 BottomPanel 等手动刷新仍可调用 refreshJournal。三条命令均基于完整未来行情评分，返回次日价格/收益或正误。前端必须在揭晓前暂停所有这些请求，或另行引入后端盲测会话及揭晓控制。 |
| journal_outcome / coach_review | 属于事后评估接口。正常分时流程在揭晓或结束错题复习时调用 journal_outcome；日志详情和 coach 对选中日志不施加盲测时点限制，前端必须在未揭晓时隔离访问。 |
| watchlist_get / watchlist_set | 返回 store 最新收盘价，不能作为历史时点数据。当前 RightPanel 在盲测时只锁定切换，仍展示工作区预载的最新行情，需在盲测期间隐藏。 |
| get_meta / search_symbols / pool_baseline | 提供元数据、名称或明确标注的全历史题池统计，不返回本题日内轨迹。 |

后端没有接收“当前盲测是否揭晓”的会话状态，不能凭 date 或日志 id 区分正常复盘和未揭晓盲测。因此本次不能宣称所有当前前端返回均无泄漏。以上遗留点需要 src/ 的实现者接线，本次仅修改 src-tauri/。

测试将 startTime 之后的分钟 OHLCV、当日最终日线 OHLCV、flags、情绪全部改写，并确认 startTime 及之前的各周期 bars、带 asOf 的 day info/ladder/themes/sentiment 返回保持不变；同时验证 15:00 才能获取收盘信息。v0.4 使用现场生成的合成 xgb_limitup/cls_telegraph parquet，不依赖外部路径，也不会因真实样本缺失而跳过。

## 本机基准记录（2026-11-25）

真实 store：`/Users/tbwjoker/Projects/Finance/replay/store`，只读。下表为新 Engine 首次请求；缓存命中耗时均为 0.010–0.027 ms。

| mode / pool | samples | upRate | baseline | 首次 ms |
| --- | ---: | ---: | ---: | ---: |
| daily / all | 200000 | 0.398620000 | 0.601380000 | 1115.856 |
| daily / limitup | 5542 | 0.608985926 | 0.608985926 | 956.687 |
| daily / broken | 2448 | 0.375000000 | 0.625000000 | 943.798 |
| daily / first_board | 4071 | 0.575779907 | 0.575779907 | 948.538 |
| daily / board2plus | 1471 | 0.700883753 | 0.700883753 | 967.986 |
| minute / all | 4750375 | 0.176906876 | 0.823093124 | 2103.302 |
| minute / surge5 | 484886 | 0.269450964 | 0.730549036 | 1965.631 |
| minute / relay | 64666 | 0.309606285 | 0.690393715 | 2378.268 |
| minute / relay_surge | 37375 | 0.352749164 | 0.647250836 | 2121.276 |

- `CARGO_NET_OFFLINE=true cargo clippy --all-targets -- -D warnings`：通过。
- `CARGO_NET_OFFLINE=true cargo fmt --check`：通过。
- `CARGO_NET_OFFLINE=true cargo test`：第 5 节与合成夹具修改后完整通过，43 项通过、3 项真实数据测试默认忽略，无 skip/filter。
- `CARGO_NET_OFFLINE=true FUPAN_STORE=/Users/tbwjoker/Projects/Finance/replay/store cargo test --test real_store -- --ignored --nocapture --test-threads=1`：3 项通过，含四个分时题池起点的真实行情核对。

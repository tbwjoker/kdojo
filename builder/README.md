# KDojo 数据构建器

从本地供应商 ZIP 构建 A 股 parquet store，也支持公开行情每日增量；不接券商、不下单。沿用旧版 `replay_pipeline` 的因果 ST 代理、涨跌停、连板、IPO 排除、出题和日志评估规则。需要 Python 3.12+ 和 [uv](https://docs.astral.sh/uv/)。

## 自备数据

本仓库不提供数据。用户必须自行取得合法授权的供应商 ZIP；原始包、产物以及 L2 数据均不得提交到 git。根目录通过 `--raw` 提供，格式如下（CSV 为 UTF-8/UTF-8-BOM）：

```text
raw/
  全A日K/2024.zip                       # 每股 CSV，如 2024/600519.SH.csv
  复权因子/复权因子_后复权.zip           # 每股 CSV
  沪深分钟数据/Stock_1min_2000-now/
    2024_1min.zip                       # 按年、按股票的 CSV
    2026-02.zip                         # 也支持按月、按日拆分的 sh600519.csv
```

- 日线字段：`code,datetime,open,high,low,close,pre_close,change,pct_chg,volume,amount,turnover,turnover_free,volume_ratio,pe,pe_ttm,pb,ps,ps_ttm,dv_yield,dv_ttm,total_share,float_share,free_share,total_mv,circ_mv`。代码为 `600519.SH` / `000001.SZ` / `xxxxxx.BJ`，日期为 `YYYY-MM-DD`。价格元、量手、额千元、市值万元。
- 因子字段：`股票代码,交易日期,复权因子`，仅后复权；日期支持 `YYYY-MM-DD` 和 `YYYYMMDD`。不向未来借因子，因子缺失时保留 null。
- 分钟字段：`datetime,code,name,open,high,low,close,volume,amount`；代码如 `sh600519`，价格元、量手、额元。时间支持 ISO 与 `YYYY/MM/DD HH:MM[:SS]`。保留 09:30 集合竞价，不补缺分钟。
- 只需日线时可省略分钟包并使用 `--skip-minute`。分钟仅构建 2023 年起的沪深数据。供应商未提供可靠历史名称：名称只展示，不反推历史 ST。

## 构建

在 `builder/` 执行，所有数据路径均显式指定，输出目录应在仓库之外：

```sh
uv sync --dev
uv run replay-build --raw /path/to/raw --store /path/to/store --years 2024 --workers 4
uv run replay-build --raw /path/to/raw --store /path/to/store --skip-minute
uv run pytest
```

不传 `--years` 构建全部日线年包；反复执行会使用 ZIP 签名、CSV CRC、月份哈希增量更新。可用 `uv run python run_background.py --raw /path/to/raw --store /path/to/store` 后台运行，日志与 PID 放在指定输出目录。不要同时构建同一 store，更新完成后重新选择数据目录或重启 KDojo。

## 产物与单位

- `daily/<YYYY>.parquet`：全数值字段、日期、代码、后复权因子，按 code/date 排序；保留供应商单位。
- `daily_flags/<YYYY>.parquet`：按 date/code 排序，含 `is_st,limit_up,limit_down,is_limit_up,touched_up,broken,board,first_board,unlimited`。限价为元，NaN 表示无有效限价。
- `sentiment.parquet`：交易日情绪，`board_ladder` 为 JSON 字符串，`total_amount` 为亿元。
- `minute/<YYYY-MM>/<code>.parquet`：价格 int32 分、无时区北京时间 timestamp、量手、额元，row group 最多 1205 根。公开增量沿用现有文件的 timestamp 精度（本机为毫秒），离线 CSV 构建默认为秒。
- `minute_index.parquet`、`names.parquet`：分钟范围和展示名索引（没有分钟包时可缺省）。`factors.parquet` 保留后复权因子与上市年龄。
- `manifests/`、`flag_state/` 与 JSON 清单：增量构建状态。文件采用临时文件 + 原子替换，非整库原子更新。

KDojo Rust 后端将量转换为股（×100）、日线额转换为元（×1000）、情绪额转换为元（×1e8）、市值转换为元（×10000）。成交额和成交量不复权。

## 可选验证与兼容 HTTP

```sh
uv run replay-verify --store /path/to/store --code 600519.SH --date 2024-02-08
uv run replay-verify --store /path/to/store --code 600519.SH --date 2024-02-08 --l2 /path/to/l2 --output /path/to/report.json
uv run python inspect_raw.py --raw /path/to/raw --year 2024
uv run python check_incremental.py --raw /path/to/raw --store /path/to/store
uv run replay-serve --store /path/to/store --journal /path/to/local-journal.sqlite
```

L2 是可选的授权私有数据，按 `YYYYMMDD.parquet` 提供 `code,amount`（元）；只核对相同股票集合。验证默认只读 store、报告默认输出 stdout。增量检查会显式重跑构建，仅对自己可写的产物使用。兼容 HTTP 固定监听 `127.0.0.1:8765`，不传 `--journal` 时日志仅存内存；不会在 store 中创建 sqlite。前端静态目录需额外指定 `--web-dir`。

## 规则与限制

涨跌停按分四舍五入，不用银行家舍入；直接保留旧版的因果 ST 价格代理，主板 ST 5%、创业板改革后与科创板 20%（包括 ST）、北交所 30%。注册制前五交易日、旧制首日不计涨跌停；跨市场交易日停牌打断连板。不用当前名称回填历史 ST。京市缺因子与部分 IPO 首日缺因子时，安全复权报错，不造因子 1。

daily 起点前至少 120 根、后至少 30 根；minute 必须有真实当日分钟。日志由后端计算情绪快照；minute 用上一市场交易日。daily 按光标收盘到下一市场交易日收盘评价；minute 按下一真实交易分钟开盘成交（午休 11:30 → 13:01），到下一市场交易日开盘评价。次日停牌不跳到复牌日，缺分钟不虚构成交，未评估不计入胜率分母；零收益归看空正确。

供应商退市股缺失有幸存者偏差，分钟高低价可能与日线不同，ST 只是代理而非官方名单。离线构建器不修补或生成任何缺失行情；这些是数据局限，不是可执行策略回测。

迁入后 `uv run pytest` 为 37 项通过；保留原 34 项规则/构建/HTTP 回归，并增加显式路径 CLI、从自备 ZIP 构建日线 store、只读验证不创建 sqlite 的测试。Starlette/httpx 的一条弃用警告沿用旧版，不影响结果。

## 公开行情每日增量

```sh
KDOJO_PROXY=http://127.0.0.1:6152 uv run --locked python update_daily.py --store /path/to/store --xgb-script /path/to/data/fetch/xgb_limitup.py
uv run --locked python -m pytest
```

`update_daily.py` 的股票池为现有 `names.parquet`、历史日线代码与三家交易所官方名单的并集，保留退市、停牌代码。每次有待补日期时读取上交所 `query.sse.com.cn/sseQuery/commonQuery.do` 的主板 A 股及科创板名单、深交所 `www.szse.cn/api/report/ShowReport` 的 `1110/tab1` A 股 XLSX、北交所 `www.bse.cn/nqxxController/nqxxCnzq.do` 的上市公司列表（若分页则顺序读取全部页），用上市日期辨认新股。

缺口日线使用官方 Python 包 Baostock，`replay_pipeline/baostock_source.py` 匿名登录后串行调用 `query_history_k_data_plus`（`frequency=d,adjustflag=3` 不复权），每股一次覆盖缺口。`query_trade_dates` 提供交易日历，15:10 前排除当天；停牌行 `tradestatus=0` 不产生日线。Baostock 使用原生 TCP 协议；本机通过 `KDOJO_PROXY` 的 HTTP CONNECT 隧道连接 `public-api.baostock.com:10030`，仍由官方包完成登录和查询。

`replay_pipeline/tencent.py` 仅使用以下接口：

- `https://qt.gtimg.cn/q=sh600519,sz000001,bj920002`：GBK、`~` 分隔，实测每批 100 只。用于当前名称、收盘快照、市值；校准成功后的单日更新优先使用快照。
- `https://ifzq.gtimg.cn/appstock/app/day/query?code=sh600519`：最近五日分时，`prec` 为昨收；相邻分钟累计金额差用于分钟成交额。北交所历史日线用完整分钟聚合 OHLCV，并取五日分时的昨收和 15:00 累计金额。排除盘后成交，缺少连续点或金额向下修正时该分钟金额留空。
- `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=sh600519,m1,,800`：全市场真实 1 分钟 OHLCV。实测上限 800 根，801/1000/1200/2000 均退回默认 320 根；800 根约覆盖三个完整交易日及前一日尾段，无法任意回溯。

HTTP 行情及官方名单请求设置 `Session.trust_env=False`，不读取环境代理或 `.netrc`，只使用显式 `KDOJO_PROXY`。本机设置 `KDOJO_PROXY=http://127.0.0.1:6152`，LaunchAgent 同样经 Surge 访问。请求严格串行，腾讯请求完成后至少间隔 **1.0 秒**，官方名单至少 0.4 秒，选股宝至少 2 秒。所有来源统一使用 `replay_pipeline/network.py`：没有收到有效响应的超时、断连、连接重置、DNS/URLError 最多额外重试 3 次，依次等待 **15/30/60 秒**；Baostock 断连关闭旧 socket，重新匿名 login 后重试当前股票（包括分页），重登失败也计入该次重试预算。HTTP 403/429/501、WAF 跳转页（含返回 200 的拦截页）、验证码及 Baostock 非 0 error_code 立即停止，不重试，日志记录 Baostock 的码与信息。其他 5xx、HTTP 空响应体、无 socket 错误的 Baostock 协议空响应同样立即停止；不更换 IP。其他 HTTP/JSON 业务错误连续三次停止；单次错误也会令相关交易日不提交。成功 JSON 中没有该股 K 线可表示停牌、退市或分钟窗口之外，记录缺失。

Baostock 每股完整查询成功后原子缓存到 `store/.update-cache/baostock/<源版本>/<截止日>/<代码>.json`，含请求日期范围；失败保留已完成缓存，重跑相同或被缓存覆盖的日期窗口无需重复请求这些股票，未完成的股票重新取完整结果。成功提交全部日期后删除断点缓存。日志 `NETWORK_RETRY` 记录退避；`RUN_END` 报告请求数（包含重试与重新登录）、重试数、缓存命中数及路径。

按约 6000 只估计，分钟及五日分时约 12000 个腾讯请求，仅间隔至少 **200 分钟**，另加约 6000 次 Baostock 历史查询、网络、parquet、备份和选股宝耗时。日志 `ESTIMATE` 使用实际股票池和已观察延迟估计，每 25 股记录阶段进度与剩余时间，`RUN_END` 分别记录腾讯/官方名单、Baostock、选股宝请求数。

写入前先取 Baostock 2026-11-20 沪深全市场样本校验。北交所不在 Baostock 支持范围，报告单列排除只数，不计入沪深覆盖率。覆盖率及 close/pre_close/volume/amount/涨停标记一致率须至少 99%，涨停正例交集/并集至少 95%。价格容差 0.005 元，量容差 1.01 手加万分之一，额容差 0.001 千元加万分之一；同时报告源/原值中位比值。日线校验失败不请求腾讯分钟且不写入。

分钟比较 11-20 在 800 根窗口内（约 13:44 后）与 store 重叠的时间戳。按主控确认的供应商快照合成口径，close/volume 一致率至少 **99.5%**，open/high/low/amount 至少 **97%**；一致率仍使用价格 1 分、量 1.01 手加万分之一、额 1 元加千分之一的原容差。另对每个价格字段的非零绝对差要求中位数不超过 **0.01 元**，amount 非零相对差中位数不超过 **0.5%**（分母为 store 金额，金额差小于 0.005 元视作浮点噪声；零分母的非零差记作无界）。差异分布按源值实际不等统计，不先用一致率容差过滤；缺值计入不一致率。报告和日志记录差异个数、中位数、P90/P95/P99、最大差与缺值数。

达到 200 只重叠股票后预检，每增加 25 只复核；不达标立即停止抓取，将差异分布写入 `store/.update-cache/minute_validation.json` 和日志，未完成日期不提交。预检通过仍继续抓取并检查完整股票池。最终统计写入 `daily_update_report.json` 及 `public_validation.json`，分钟规则版本为 2，旧版本校准不得复用；日线缓存的源版本保持不变，可以继续断点恢复。相同规则版本及基准可复用校准，避免后续分钟窗口过期导致每天无法运行。

Baostock `volume` 股除以 100 转手，`amount` 元除以 1000 转千元，`turn` 保留百分数；`peTTM/pbMRQ/psTTM` 映射到现有字段。流通股本万股可由手数/换手率推算，`circ_mv` 再乘收盘价，精度受换手率影响；总市值等无可靠来源时留空。腾讯快照第 57 字段金额万元乘 10 转千元，第 44/45 字段市值亿元乘 10000 转万元，第 72/73 字段股数除以 10000 转万股（零基索引）。同一日已有 Baostock 数值时快照只补缺字段。有日线金额缺失时，sentiment 的 `total_amount` 同样留空。

后复权因子递推为 `hfq_t = hfq_previous * close_previous / pre_close_t`。确认上市第一日的新股从 1 开始；历史缺因子继续为空。复用 `build_flags(after=...)` 的因果 ST、连板及情绪计算，只处理新日期，原有历史行保持原值。`names.parquet` 更新当前展示名，名称不回填历史 ST。

分钟默认覆盖全市场，排除尚未上市的股票。每股一次 mkline 覆盖全部缺口，系统临时目录缓存供各交易日复用，退出均清理。价格 int32 分、量手、额元，row group 上限 1205；报告列出覆盖、缺失与不足 240 根的股票，窗口之外不虚构数据。北交所历史日线聚合要求至少 240 根且覆盖 09:30 和 15:00，并核对全日累计成交量；不完整则不生成日线。已提交日期不重复抓取。

腾讯分钟 WAF/403/429/501 触发时，立即停止所有请求，未完成交易日不提交，并将 `minute_policy.json` 改为候选股模式，记录 `MINUTE_DOWNGRADE`。**本次不会在限流后再发请求**；下一次正常运行自动使用候选股（涨停/炸板、绝对涨跌幅至少 5%、昨日涨停、各日成交额前 200，去重），北交所尚缺的历史日线仍需分钟聚合。官方名单、日线及选股宝的拒绝不会错误地降级分钟模式。不会循环启动新任务。报告保留降级原因及实际股票池。

每个交易日最后加载指定的 `xgb_limitup.py`，复用其 `parse_day/rebuild/atomic_target`，用统一 HTTP 客户端抓取当前日期，间隔至少 2 秒并共用上述错误策略；合并其 `out/xgb_limitup.parquet` 到 `extras/xgb_limitup.parquet`，不访问 `extras/cls_telegraph.parquet`。不改外部抓取脚本。选股宝失败则当日 store 不提交，先前完整交易日保留；已落盘的 raw 保留供下次续跑。

以交易日为提交边界：当日全市场抓取结束、因子/标记/情绪/分钟索引/选股宝都准备好才写入 store。替换前备份至 `~/.local/share/agent-backups/YYYYMMDD/kdojo-store/<运行时间>/`，内部保持 store 相对路径，选股宝脚本已有输出备份放该目录 `xgb-fetch/`。当日所有产物先暂存，再逐文件原子替换；`update_transaction.json` 记录回滚信息，异常立即回滚当日，先前完成交易日保留，强制结束后下次运行先恢复未完成事务。此过程不是跨文件数据库事务，更新期间请关闭 App，完成后重启。不要同时运行离线 ZIP 构建器；公开增量与原 ZIP 是不同来源，更新后重新全量导入旧 ZIP 会丢失追加日期。

状态写入 `daily_update_manifest.json`、`daily_update_report.json`、`manifests/public/` 与原 `flags_manifest.json`。重复运行按日期/代码或时间戳去重，无新交易日不重写行情。`--log-file` 追加固定日志，运行结束裁到最近 2000 行；默认备份日期按北京时间生成，可用 `--backup-root` 显式指定。

## 供应商周更补缺

替换原目录中的 ZIP 后执行：

```sh
uv run --locked python update_daily.py --from-vendor --raw /path/to/vendor_raw --store /path/to/store
```

`import_vendor.py` 复用离线 CSV 解析、后复权、分钟转换和 flags 构建，逐一读取变更 ZIP。日线按 code/date、因子按 code/date、分钟按 datetime 补缺行，并填充 null/NaN 字段（例如 `pe_ttm,dv_ttm,free_share,turnover_free`）。**已有有限数值包括 0 一律保留**，不会覆盖腾讯/Baostock 数据，也不重新调整已存在的后复权因子。新增或补齐日线后重新计算受影响 flags/sentiment。

支持沪深及京市 2023 年起的年度/月度分钟 ZIP，增量签名及 CRC 写入 `vendor_import_manifest.json`、`manifests/vendor/`。重复执行相同 ZIP 不重写行情。导入使用同一备份、原子替换和回滚机制，不联网，不修改原始 ZIP 或 extras；大规模补缺需要暂存和备份空间。

本机 LaunchAgent 为 `~/Library/LaunchAgents/io.github.tbwjoker.kdojo.update.plist`，绝对路径 uv 使用 builder 的独立环境，每周一至周五 16:40 触发，睡眠错过的日历任务唤醒后补跑。日志为 `~/Library/Logs/kdojo-update.log`。节假日由公开交易日历判断，无新收盘交易日则退出。

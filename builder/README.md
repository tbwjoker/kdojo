# KDojo 数据构建器

完全离线构建 A 股 parquet store，不下载行情、不接券商、不下单。沿用旧版 `replay_pipeline` 的因果 ST 代理、涨跌停、连板、IPO 排除、出题和日志评估规则。需要 Python 3.12+ 和 [uv](https://docs.astral.sh/uv/)。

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
- `minute/<YYYY-MM>/<code>.parquet`：价格 int32 分、无时区秒级北京时间 timestamp、量手、额元，row group 最多 1205 根。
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

供应商退市股缺失有幸存者偏差，分钟高低价可能与日线不同，ST 只是代理而非官方名单。构建器不修补或生成任何缺失行情；这些是数据局限，不是可执行策略回测。

迁入后 `uv run pytest` 为 37 项通过；保留原 34 项规则/构建/HTTP 回归，并增加显式路径 CLI、从自备 ZIP 构建日线 store、只读验证不创建 sqlite 的测试。Starlette/httpx 的一条弃用警告沿用旧版，不影响结果。

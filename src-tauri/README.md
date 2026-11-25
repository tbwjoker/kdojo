# Fupan Rust 后端

Tauri 2 + bundled DuckDB（内置 parquet，禁止自动下载扩展）+ bundled sqlite。默认 `desktop` feature 注册桌面应用；`--no-default-features` 可独立编译数据引擎和无 GUI 测速/对照工具。窗口设置保持 `tauri.conf.json` 原样。

## 接口

所有 Tauri 命令均返回 `Result<…, String>`，错误含中文说明，参数和 JSON 返回字段使用 camelCase：

| 命令 | 参数 |
| --- | --- |
| `get_settings` | 无 |
| `set_settings` | `patch` |
| `get_meta` | 无 |
| `search_symbols` | `query, limit?` |
| `get_bars` | `code, period, end?, limit?, adjust?` |
| `get_day_info` | `code, date` |
| `get_sentiment` | `start, end` |
| `get_ladder` | `date` |
| `get_trading_days` | `start, end` |
| `random_quiz` | `mode, pool, start?, end?` |
| `journal_add` | `entry` |
| `journal_list` | `limit?` |
| `journal_outcome` | `id` |
| `journal_stats` | 无 |
| `journal_delete` | `id` |
| `watchlist_get` | 无 |
| `watchlist_set` | `codes` |
| `drawings_get` | `code` |
| `drawings_save` | `code, data` |

命令签名与字段按 `docs/SPEC.md` 实现。Rust 注册 dialog 插件，仅授予选择文件/目录权限；前端需要安装 `@tauri-apps/plugin-dialog` 并通过 `open({ directory: true, multiple: false })` 选择 store，不需要 fs 插件的 npm 包。

## 存储与安全

- store 只读。目录设置经过结构与 parquet schema 校验；设置失败不会修改旧设置或丢失已加载引擎。没有分钟包的日线 store 也可用，`minuteRange=null`；缺名字时以代码展示。
- 日志、自选、画线、设置仅放在 Tauri `app_data_dir/fupan.sqlite`，WAL 模式；不导入、不修改旧 store 的 `journal.sqlite`。
- 数据与画线从不执行任何交易。没有网络行情、服务器或券商连接。Tauri 查询用后台线程执行，访问引擎/sqlite 串行化。sentiment、names、minute_index 在启动时索引；日线按股/年、分钟按股/月查询，使用有界内存缓存。
- 日线成交量 ×100 为股，成交额 ×1000 为元；分钟量 ×100、额保持元；情绪额 ×1e8 为元；市值 ×10000 为元。量/额不复权。NaN 限价转换为 null/缺省，不重算涨停或连板真值。

## 时间与评估口径

价格使用 `hfq(当日)`；qfq 除以**最后返回 K 线实际交易日**的因子，不以请求 end 或全库最新日为参照。缺因子报错，`none` 仍可用。日线在北京时间 15:00、分钟在原始分钟时间转换为 UTC 毫秒。

`end` 支持 SPEC 的日期与北京时间 `YYYY-MM-DD HH:MM`，额外接受毫秒数值和 RFC3339，便于 `最早 t - 1` 分页。默认 500 根，超过 5000 或小于 1 报错。

周/月先筛选日线收盘时间 `<= end` 的数据，再按 ISO 周/自然月聚合，最后一根可为正在形成中的周/月。开盘取周期内首个实际交易日，高低取已发生日线的极值，收盘取 end 当天或之前最后一条符合截止时间的日线，量/额累加；绝不使用 end 之后的日线或复权因子。日期形式的 end 包含当日收盘，带时间的 end 在 15:00 前不包含当日日线。qfq 仍以实际参与聚合的最后交易日因子为参照。

周/月 `t` 固定为该股票周期内首个实际交易日的 15:00，不随形成中的 K 线推进而改变；以 `最早 t - 1` 分页时会排除整个已返回周期，避免重复。跨年的 ISO 周作为同一周期。分钟聚合仍只返回边界时间不晚于 end 的周期；09:30 并入第一根，午休不跨、不补缺分钟。此处是 SPEC 未明确的周/月时间标签细化，不改任何接口字段。

daily/free 判断按 `stepDate` 收盘到下一**市场交易日**收盘评价；minute 判断按下一真实交易分钟开盘成交，到下一市场交易日开盘评价。11:30 → 13:01，缺下一分钟/收盘不能成交；次日停牌不跳到复牌日。buy/hold 看涨，sell/flat 看空，零收益归看空正确。未评估不进入准确率分母。minute 情绪快照只用上一市场交易日；free 使用当日快照，评估沿用 daily 口径。客户端的 `sentimentSnapshot` 会被忽略。

## 验证

从仓库根目录执行（数据路径改成自己的目录）：

```sh
cargo test --manifest-path src-tauri/Cargo.toml
FUPAN_STORE=/path/to/store cargo test --manifest-path src-tauri/Cargo.toml --test real_store -- --ignored
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo build --release --no-default-features --examples --manifest-path src-tauri/Cargo.toml
src-tauri/target/release/examples/benchmark /path/to/store
```

真实数据回归样本使用 300313.SZ 的 2020-08-24（9.31 元涨停；完整 store 为 4 连板，不把旧版两行合成测试的 2 连板当成真值）、688827.SH 的 2026 年 IPO 缺首日因子和 600519.SH 的 241 分钟。无数据测试自行生成系统临时 parquet/sqlite，`TempDir` 结束自动删除。

`benchmark` 每个周期独立启动新引擎，首请求不共享应用 K 线缓存，随后重复 11 次取中位；耗时包含 JSON 编码，不含引擎启动、不清系统文件缓存，也不含 Tauri WebView IPC。样本日期为现成 store 的 2024-02-08 / 2026-11-20。独立探测工具 `probe` 从 stdin 读取 JSON 请求列表，用户数据仅写系统临时 sqlite，结束自动删除。

2026-11-25 本机 release 实测（600519.SH、qfq，单位 ms）：

| 周期 / 根数 | 首请求 | 缓存后中位 |
| --- | ---: | ---: |
| 1d / 500 | 71.54 | 0.194 |
| 1m / 241 | 21.00 | 0.082 |
| 5m / 2000 | 25.54 | 2.273 |
| 15m / 500 | 18.76 | 0.756 |
| 30m / 500 | 24.17 | 2.378 |
| 60m / 500 | 35.97 | 5.703 |
| 1w / 500 | 215.71 | 1.220 |
| 1M / 250 | 336.29 | 2.965 |

启动索引 204.01 ms；SPEC 指定的三个请求均低于 100 ms。周/月第一次要读取多年日线，首请求不满足 100 ms（SPEC 未对这两个样本规定该阈值），缓存后低于 3 ms。

在 `builder/` 可将原版 Python 作为只读参考启动临时本机 HTTP 对照：

```sh
uv run python compare_legacy.py --legacy /path/to/original/pipeline --store /path/to/store --probe ../src-tauri/target/release/examples/probe
```

对照工具不会改原版源码，禁用原版的 pycache 写入，把其 sqlite 重定向到系统临时目录；原版服务监听 127.0.0.1 的临时端口，退出时关闭并清理。比较日/分钟、涨停/连板、情绪/梯队单位、全部判断动作、午休、收盘未评估以及 stats 分母。

完整 `.app/.dmg` 的构建与交互验收由主控在前端完成后执行 `npm run tauri build`；后端测试不生成/修改 `src/` 或 `dist/`。

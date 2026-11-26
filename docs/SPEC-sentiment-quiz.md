# 历史情绪练习：阶段自评与 5 日预判

情绪阶段沿用 `ice / repair / climax / ebb`，是用户的主观标签，不生成标准答案、不判阶段对错。新增必选预判 `up / down`，只有预判参与正确率统计。历史练习次数与每日情绪打卡分别统计，不计入阶段 1 的累计打卡 10 天。

## 判定与存储

- 后端常量 `SENTIMENT_HORIZON = 5`、`SENTIMENT_RULE = '未来5日涨停家数均值 > T0 涨停家数 为升温'`，实现位于 `src-tauri/src/sentiment_quiz.rs`。
- `L0` 为 T0 涨停家数，`L5` 为其后 5 个交易日涨停家数均值。严格大于算升温，否则降温，相等算降温。只使用 T+1…T+5，不包含 T0 或 T+6。
- `premium5` 为这 5 日中有值的昨日涨停溢价均值（%），全缺失为 null；`maxBoard5` 为最高连板最大值；`limitDown5` 为跌停家数均值。这三项仅作参考，不参与对错。
- SQLite `sentiment_quiz(id, date, phase, forecast, note, created_at)` 仅保存用户输入与记录标识。同一日期可以多次练习。数据库检查 `forecast IN ('up','down')`，不会保存 outcome 或走势图。
- 添加、列表及统计均按当前加载的行情实时计算。日期不再存在或未来不足 5 个交易日时，已存记录的 `outcome` 为 null。

## 命令契约

以下 JSON 字段均为 camelCase。`src/api/types.ts` 是完整前端类型定义。

| 命令 | 参数 | 返回 |
| --- | --- | --- |
| `sentiment_quiz_random` | 无 | `{ quizId, history }`；history 仅包含截至 T0 的 20 日 `nLimitUp / brokenRate / maxBoard / ydayLimitupRet` |
| `sentiment_quiz_add` | `{ date, phase, forecast, note }` 或 `{ quizId, phase, forecast, note }` | 保存记录及 outcome；使用匿名题号时附 `reveal: { windowData, anchorIndex }` |
| `sentiment_quiz_list` | `{ limit? }` | 按 id 倒序的记录及 outcome，省略 limit 返回全部，0 返回空，最多允许 10000 |
| `sentiment_quiz_stats` | 无 | `total, evaluated, correct, accuracy, ciLow, ciHigh, baselineUp, baselineDown, baseline, edge, verdict, byPhase, byForecast` |

盲测使用后端生成的随机 UUID，不向前端发送 T0 日期或任何未来数据。出题至少需要 20 日观察窗口（含 T0）及其后 5 个交易日；保存成功后才返回真实日期和前后最多各 20 日走势，末端不足 20 日按实际展示。阶段 1 不再预载完整历史情绪序列：每日打卡单独读取最新日或光标日，交易日列表仅用于打卡连续天数。阶段 2 的完整序列只在进入阶段 2 时加载，离开时清空；重新进入阶段 1 会重新出题。

同一个 Backend 会话只保留当前题号。相同题号与相同输入重试返回同一记录；揭晓后不能修改输入。重新抽题或切换数据目录使旧题号失效。直接日期调用仍允许同日多条记录；`date` 与 `quizId` 必须且只能提供一个。

## 统计口径

- 比率使用 0…1；相对变化和溢价使用百分数。
- `total` 包含未评估记录；正确率、Wilson 95% 区间及基准只使用已评估记录。
- `baselineUp` = 同批样本实际升温比例；`baselineDown = 1 - baselineUp`；`baseline` 取二者最大值；`edge = accuracy - baseline`。
- 与 v0.5 `Counts` 共用 Wilson 及 verdict 函数：已评估数 <30 为 `insufficient`；区间下限 > baseline 为 `better`；区间上限 < baseline 为 `worse`；其余为 `unclear`。零样本的比率、区间、基准、edge 均为 null，verdict 为 `insufficient`。
- `byPhase` 返回阶段、次数、已评估数、实际升温比例、`(L5/L0 - 1) * 100` 均值、溢价均值及预判正确率。`L0 = 0` 的记录只从相对变化均值中排除；没有有效值的均值为 null。
- `byForecast.up / down` 均包含 `count` 及上述正确率、区间、基准和 verdict 字段。
- 同日多条记录分别计数；重复日期可能导致样本相关，界面明确提示。阶段表描述用户选为该阶段的日期后续表现，不是阶段标签的正确率。

## 验证

```sh
cd src-tauri
cargo test
FUPAN_STORE=<store 路径> cargo test --test real_store -- --ignored --test-threads=1
cd ..
npm run build
node --experimental-strip-types --test src/api/backend.contract.test.mjs
node scripts/sentiment-quiz-smoke.mjs
```

`tests/sentiment_quiz.rs` 使用内存数据及临时 Parquet/SQLite fixture，覆盖边界、缺失数据、v0.5 一致性、阶段与预判分组、零分母、重启持久化、实时重算、匿名响应及提交幂等性。临时目录由 `tempfile` 自动清理，测试不写真实 store。

浏览器验证使用已安装的 Chrome 和隔离的临时浏览器上下文；可用 `CHROME_BIN` 指定浏览器路径，不安装浏览器或修改用户配置。

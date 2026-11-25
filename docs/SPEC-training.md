# v0.3 增补：训练计划 + 情绪周期日期交互

## 后端（Codex，只改 src-tauri/）

1. `journal_add.entry` 新增可选字段（旧数据缺省兼容）：
   - `pool?: 'all'|'limitup'|'broken'|'first_board'|'board2plus'`（盲测出题池；回放/记一笔为空）
   - `tags?: string[]`（如 `["stage3"]`，前端自由使用）
   - `sentimentPhase?: 'ice'|'repair'|'climax'|'ebb'`（用户自己判断的情绪阶段）
   - `role?: 'leader'|'follower'|'laggard'|'unknown'`（用户判断的个股地位：龙头/跟风/补涨）
   `journal_list` 原样返回这些字段。
2. `journal_stats` 增加：`byConfidence`（键 "1".."5"）、`byPool`、`byPhase`（按用户填的 sentimentPhase）、`byRole`，以及 `byMonth`（键 `YYYY-MM`，按 createdAt）。每项仍是 `{count, evaluated, correct, accuracy}`。
   可选参数 `{ mode?, pool?, since? }` 过滤（since 为 createdAt ≥ 的日期）。
3. 训练进度存储：新命令 `training_get` → 任意 JSON（默认 `{}`），`training_set { data }` 原样保存（同 drawings，存 kv 表 key=`training`）。
4. 情绪打卡：新命令
   - `phase_checkin { date, phase:'ice'|'repair'|'climax'|'ebb', note }` → `{ ok }`（同一 date 覆盖）
   - `phase_checkins { start?, end? }` → `[{ date, phase, note, createdAt }]`
   存本地 sqlite 新表。
5. `get_sentiment` 保持不变；新增 `get_sentiment_overview { bucket:'week'|'month' }` → 全历史按周/月聚合的 `[{ start, end, nLimitUpAvg, nLimitDownAvg, brokenRateAvg, maxBoardMax, ydayLimitupRetAvg }]`，给前端做全历史缩略导航条用（要快：<100ms）。
6. cargo test 覆盖新字段兼容（旧 payload 无新字段仍能读）、新统计分组、打卡覆盖写、overview 聚合。

## 前端（Gemini，只改 src/ 等前端文件）

### A. 情绪周期页日期交互（用户反馈“自定义很不方便”）
- 预设按钮（20日/60日/120日/近1年/全部）点击后，起止日期输入框要同步显示**实际可视区间**；拖动/缩放图表后也同步。
- 日期输入支持直接键盘输入 `2024-09-24` / `20240924` / `2024-09` / `2024`（年→整年，月→整月），回车生效；非交易日自动吸附到最近交易日。
- 加“年份/月份快速跳转”：点日期弹出面板，年份网格（2000–至今）+ 月份网格，两次点击即定位，不用在原生日历里一年年翻。
- 图表下方加**全历史缩略导航条**（像 TradingView/同花顺的区间滑块）：显示全历史涨停家数缩略曲线（用 `get_sentiment_overview`），上面有可拖动/可拉伸的选区窗口，拖动即平移、拉边即缩放。
- “历史行情事件”快捷列表：预置若干标志性日期，一点跳到该区间并选中当天梯队，例如：2015-06-15（股灾开始）、2016-01-04（熔断）、2019-02-25（春季行情）、2020-07-06（牛市急涨）、2024-02-05（千股跌停）、2024-02-08（大反弹）、2024-09-24（政策转向）、2024-10-08（高开回落）。事件列表放在一个 JSON 常量里，便于以后增补。
- 记住上次查看的区间（localStorage）。

### B. 训练计划页（顶部导航新增“训练”）
四个阶段（内容见 docs/guide/training.md，由主控提供，页面直接渲染其中的说明文字），每阶段：目标问题、每日/每周任务、过关标准、进度。
- **阶段 1 看懂情绪**：每日“情绪打卡”卡片：显示最新交易日（或回放光标日）的四个指标，让用户选 冰点/修复/高潮/退潮 + 一句理由 → `phase_checkin`。显示连续打卡天数、日历热力图。过关：累计打卡 ≥ 10 天（进度自动）。另提供“历史练习”：随机抽一个历史交易日，隐藏日期，只给四个指标的近 20 日走势，让用户判断阶段，然后显示该日前后 20 天涨停家数走势作为参考（不判对错，只做自查）。
- **阶段 2 认出龙头**：任务清单（可勾选，存 `training_set`）：“完整回放 3 只历史龙头从首板到断板”（提供一个“推荐龙头”列表：从 `get_ladder` 找历史上 `board` 最高的若干只，点一下以首板前一天为起点开启回放）、“连续 5 天在梯队里标出龙头”（记一笔时选 role=leader）。过关：清单全部完成。
- **阶段 3 日线盲测**：一键“开始阶段 3 训练”= 日线盲测 + 当日涨停池 + 20 步，提交时带 `pool`、`tags:['stage3']`，判断面板增加 情绪阶段 / 个股地位 两个快速选择（写入 sentimentPhase、role），备注模板（三行：情绪/地位/判断）。进度区直接用 `journal_stats({mode:'daily', pool:'limitup'})`：判断数（目标 ≥100）、正确率（目标 ≥55%）、高信心(4-5) vs 低信心(1-2) 正确率对比柱图。三项全达标显示“过关”。
- **阶段 4 分时盲测 + 模拟盘**：一键“炸板分时”“首板分时”训练；进度：分时判断数 ≥50、正确率；“你的优势场景”卡片：从 byPhase × byPool 找正确率最高且样本 ≥20 的组合，提示“到模拟盘只做这一类”。附模拟盘纪律清单（单笔 ≤2 成、买前写好止损）。
- 页面顶部总进度（阶段 1→4 的步进条），每月复盘卡片（byMonth 曲线 + 最常见的错误：最近 30 条错误判断里 phase/role 分布）。
- 盲测/回放/记一笔弹窗都加上 情绪阶段、个股地位 两个可选快速标签（不强制）。

验收：`npm run build` 通过；mock 模式完整走一遍训练页四个阶段、情绪周期页日期交互（预设同步、键盘输入、年月跳转、导航条拖拽、事件跳转）。

# v0.4 增补：题材、新闻辨析训练、校准曲线、错题本、AI 复盘教练

## 新数据（只供本机，不进仓库、不随软件分发）

放在数据目录（store）下的 `extras/`，**可选**：缺失时相关功能隐藏或提示“未导入题材/新闻数据”，其他功能不受影响。

- `extras/xgb_limitup.parquet`：每日涨停归因（2019-01 起，部分日期/个股缺失）。列：`date(date), code('600519.SH'), name, first_limit_time(tz Asia/Shanghai), last_limit_time, board(int), change_pct(百分数), stock_reason(可空), plates(JSON 字符串 [{id,name,reason}]), status('ok'|'no_rows'|'no_reason')`。
  **时间语义**：这是事后归因，盘中不可见。回放/盲测中只能在“该交易日收盘之后”展示；盲测中默认只显示题材名（plates.name），原因文字（stock_reason、plate.reason）在揭晓时才显示。
- `extras/cls_telegraph.parquet`：财联社电报（约 100 个选定交易日的窗口：前一交易日 15:00 → 当日 15:30）。列：`id, ctime(tz), modified_time, title, content, level('A'|'B'|'C'…), category, subjects, stock, window_date(date), window_dates, fetched_at`。**只展示 ctime ≤ 光标时刻的条目**。
- 样本文件（开发用）：`/Users/tbwjoker/Projects/Finance/data/fetch/out/xgb_limitup.parquet`、`.../cls_telegraph.parquet`（仅几天）。全量数据正在服务器上抓，完成后主控放进 `/Users/tbwjoker/Projects/Finance/replay/store/extras/`。开发时可把样本复制到一个临时 store 副本或直接在测试里用样本路径，**不要改动真实 store 下除 extras/ 外的任何文件**。

## 后端命令（Codex，src-tauri/）

题材：
- `get_ladder` 返回项新增可选：`plates: [{name, reason?}]`、`reason?`（数据缺失时省略字段）。新增参数 `revealReasons?: bool`（默认 true；false 时不返回 reason 文本，只返回 plates.name）。
- `get_themes { date }` → 当日题材聚合：`[{ plate, count(涨停数), maxBoard, leaders:[{code,name,board,firstLimitTime}](按 board 降序、首封时间升序取前 3), reason?(出现最多的 plate.reason) }]` 按 count 降序。
- `get_meta` 增加 `extras: { themes: {start,end} | null, news: {days: n, start, end} | null }`。

新闻：
- `get_news { start, end, limit?, query? }`：start/end 为 `YYYY-MM-DD HH:MM:SS`，返回 `ctime ∈ [start,end]` 的电报 `[{id, time, title, content, level}]`，按时间倒序；query 为标题/正文子串过滤。
- `news_quiz_random { kind?: 'surge'|'plunge'|'any' }` → 新闻辨析题：
  1. 从有新闻窗口覆盖的交易日中随机选一天 D；
  2. 选当天一只大幅波动的股票（surge：涨停或涨幅 ≥ 7%；plunge：跌幅 ≤ -7%；优先有 xgb 原因的涨停股），且窗口内至少有 1 条电报**相关**（标题或正文含股票名称/代码，或含其 plates.name 之一）；
  3. 题目 = 1–2 条相关电报（“催化”）+ 8 条同窗口、**不相关**的干扰电报（优先 level A/B，时间分布覆盖整个窗口），打乱顺序；
  4. 返回 `{ quizId, date, code, name, items:[{id, time, title, content(截断 300 字)}] }`。答案保存在后端内存/本地库，不返回给前端。
- `news_quiz_answer { quizId, picks:[id], direction:'up'|'down', strength:1|2|3, note }` → `{ correctIds:[id], pickedCorrect:[id], falsePicks:[id], directionCorrect: bool, actualPct, reason?, plates?, minute?:{bars(当日 1m 不复权，同 get_bars 格式), markers:[{id, time}]} }`；同时写一条 `journal_add`（mode='news'，action 由 direction 映射 up→buy / down→sell，confidence=strength 映射 1→2,2→3,3→5，note，tags=['news']，并额外保存 picks/correctIds 便于统计）。
- `journal_stats` 的 byMode 自然包含 'news'；另新增 `news_stats` → `{ quizzes, hitRate(选中至少一条真催化的比例), precision(选中项中真催化占比), directionAccuracy }`。

校准与错题本：
- `journal_stats` 新增 `calibration: [{ confidence:1..5, count, evaluated, correct, accuracy }]`（就是 byConfidence 的数组形态，方便画图）。
- `mistakes_list { due?: bool }` → 判断错误（correct=false）的日志，附 `review: { stage(0..4), dueDate, lastReviewedAt }`；`due=true` 只返回到期的。间隔：错误当天记为 stage 0，到期日 = 创建日 +1 天；每次复习答对 stage+1，间隔依次 1/3/7/14/30 天；答错回到 stage 0。
- `mistake_review { id, correct: bool }` → 新 review 状态（存本地 sqlite）。
- 复习题的出题方式（前端调用已有接口即可）：同一只股票、同一 step 日期，重新进入日线/分时盲测的那一步。

AI 复盘教练：
- 设置新增 `coach: { enabled, baseUrl, model }`；API Key **存 macOS 钥匙串**（`keyring` crate，service=`io.github.tbwjoker.kdojo`，account=`coach`），命令 `coach_set_key { key }`、`coach_has_key` → bool，永远不把 key 返回前端、不写日志、不写 sqlite。
- `coach_review { entryIds:[id] }`：把这些日志（时间、模式、股票名、操作、信心、备注、情绪阶段/地位标签、当时的情绪快照、实际结果、若有题材则附题材）组织成提示词，调用 OpenAI 兼容 `POST {baseUrl}/chat/completions`（非流式，超时 120s，失败返回中文错误，不重试），返回 `{ markdown }`。系统提示词（放在 Rust 常量里，中文）：你是一位 A 股短线复盘教练，读者是新手；逐条点评“推理”而不是只看结果：指出判断依据与当时数据（情绪快照、题材）是否一致、遗漏了什么关键信息、运气成分有多大；最后给 1–2 条下次可执行的改进；不推荐具体股票，不预测未来行情。
- `coach_review` 结果缓存到本地库（按 entryIds 排序后的 key），可 `coach_history` 查看。

测试：extras 缺失时所有旧命令行为不变；题材/新闻只按时间可见性返回；新闻题保证相关/干扰划分正确（用样本构造 fixture）；错题间隔计算；coach 用本地假 HTTP 服务测试，不访问外网。

## 前端（Gemini，src/）

- **题材**：右侧“梯队”与情绪周期页梯队显示题材标签（plates.name）；悬停显示原因（回放/盲测中光标日未收盘前不显示原因，盲测中原因揭晓后显示）。情绪周期页右侧新增“题材”子标签：当日题材排行（`get_themes`），点题材展开该题材的涨停股与龙头。盲测设置加开关“隐藏题材（进阶）”，默认关闭（即默认显示题材名）。
- **快讯面板**：右侧面板新增“快讯”标签：回放/盲测中显示光标时刻之前 24 小时内的电报（`get_news`），新消息淡入；非回放时显示所选交易日的电报；无数据时空状态说明“该日期未导入新闻”。
- **新闻辨析训练**（训练页新增一个模块，放在阶段 2 后作为“专项训练”，也可从顶部“盲测”菜单进入）：
  1. 出题页：显示日期（不隐藏）、股票名称（可选隐藏，默认显示）、前 60 日日 K 小图（截至前一日）、10 条电报卡片（时间 + 标题 + 可展开正文）。用户勾选 1–3 条“你认为会影响这只股票”的消息，选方向（利好/利空）和强度（弱/中/强），写一句理由，提交。
  2. 揭晓页：标出真正的催化消息和用户的选择（对/错/漏），显示当日 1 分钟分时并在对应时间打上消息标记（点击标记高亮对应卡片），显示题材与涨停原因、实际涨跌幅；提供“AI 点评”按钮（若已配置教练）。
  3. 统计：命中率、精确率、方向正确率，最近 20 题趋势。
  - 题目说明里明确提示：干扰项也是同期真实新闻；“相关”的判定是基于是否提到该股或其题材的近似规则，不是唯一标准答案。
- **校准曲线**（统计页）：横轴信心 1–5，纵轴正确率，柱+点，叠加样本数；一句话解读（例如“高信心并不更准，说明直觉还没形成”）。
- **错题本**（统计页或训练页标签）：列出到期复习的错题，点“复习”进入对应盲测那一步（隐藏名称日期），答完调用 `mistake_review`；显示各 stage 数量。
- **AI 教练**：设置页新增“AI 复盘教练”区（启用开关、Base URL、模型名、API Key 输入框——提交给 `coach_set_key` 后清空，只显示“已保存”）；盲测揭晓、新闻辨析揭晓、日志详情里加“AI 点评”按钮，结果用 Markdown 渲染，可在“统计→AI 点评历史”查看。未配置时按钮显示为“去设置 AI 教练”。
- mock.ts 同步实现以上全部接口的逼真 mock（含新闻题）。

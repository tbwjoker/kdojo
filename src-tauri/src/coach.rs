//! AI 复盘教练：密钥只在钥匙串里，提示词由本地日志组织，调用 OpenAI 兼容接口。

use crate::backend::Backend;
use crate::engine::{Result, data_error};
use crate::model::{
    CoachHistory, CoachResponse, CoachSettings, Counts, JournalEntry, Sentiment, Stats,
};
use serde_json::{Value, json};
use std::fmt::Write as _;
use std::sync::Mutex;
use std::time::Duration;

pub const KEYCHAIN_SERVICE: &str = "io.github.tbwjoker.kdojo";
pub const KEYCHAIN_ACCOUNT: &str = "coach";
const MAX_ENTRIES: usize = 50;

pub const SYSTEM_PROMPT: &str = "你是一位 A 股短线复盘教练，读者是刚入门的新手。\
请逐条点评用户每一次判断背后的“推理”，而不是只看结果对错：\
1. 指出判断依据与当时可见的数据（情绪快照、题材、新闻）是否一致；\
2. 指出遗漏了哪些关键信息；\
3. 评估这次结果里运气成分有多大（结论对但理由站不住、或理由合理但结果不好，都要说明）。\
最后给出 1–2 条下次可以直接执行的改进。\
不要推荐具体股票，不要预测未来行情。用简体中文、Markdown 格式回答，语言简洁具体。\
只有某个分组的已评估样本 ≥ 30 时才能把它说成规律；样本不足时明确说‘样本太少，暂不下结论’。\
样本达到 30 也不自动代表优于基准，必须结合 Wilson 区间、同批基准和 verdict。\
正确率仅衡量方向判断，不代表交易收益；收盘后归因和实际结果不得当作判断时已知的依据。";

/// 存取教练 API Key 的后端；正式环境用 macOS 钥匙串，测试用内存实现。
pub trait CoachKeyStore: Send {
    fn get(&self) -> Result<Option<String>>;
    fn set(&self, key: &str) -> Result<()>;
    fn delete(&self) -> Result<()>;
}

pub struct Keychain;

impl Keychain {
    fn entry() -> Result<keyring::Entry> {
        keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
            .map_err(|_| "无法打开系统钥匙串".to_owned())
    }
}

impl CoachKeyStore for Keychain {
    fn get(&self) -> Result<Option<String>> {
        match Self::entry()?.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("读取钥匙串失败".into()),
        }
    }

    fn set(&self, key: &str) -> Result<()> {
        Self::entry()?
            .set_password(key)
            .map_err(|_| "写入钥匙串失败".into())
    }

    fn delete(&self) -> Result<()> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("删除钥匙串条目失败".into()),
        }
    }
}

/// 只存在内存里的密钥后端（测试用）。
#[derive(Default)]
pub struct MemoryKeyStore(Mutex<Option<String>>);

impl CoachKeyStore for MemoryKeyStore {
    fn get(&self) -> Result<Option<String>> {
        Ok(self.0.lock().map_err(|_| "密钥状态锁定失败")?.clone())
    }

    fn set(&self, key: &str) -> Result<()> {
        *self.0.lock().map_err(|_| "密钥状态锁定失败")? = Some(key.into());
        Ok(())
    }

    fn delete(&self) -> Result<()> {
        *self.0.lock().map_err(|_| "密钥状态锁定失败")? = None;
        Ok(())
    }
}

pub(crate) fn validate_settings(settings: &CoachSettings) -> Result<()> {
    let url = settings.base_url.trim();
    if url != settings.base_url || url.len() > 512 {
        return Err("Base URL 不能含首尾空格，且不超过 512 字符".into());
    }
    if !url.is_empty()
        && (!(url.starts_with("http://") || url.starts_with("https://"))
            || url.chars().any(char::is_whitespace))
    {
        return Err("Base URL 应以 http:// 或 https:// 开头".into());
    }
    if settings.model.trim() != settings.model || settings.model.len() > 128 {
        return Err("模型名不能含首尾空格，且不超过 128 字符".into());
    }
    Ok(())
}

/// 一次待发出的教练请求。含密钥，故意不实现 Debug。
pub struct CoachRequest {
    pub cache_key: String,
    pub base_url: String,
    pub model: String,
    key: String,
    pub prompt: String,
}

pub enum CoachPlan {
    Cached(CoachResponse),
    Request(CoachRequest),
}

fn cache_key(entry_ids: &[i64]) -> Result<(String, Vec<i64>)> {
    let mut ids = entry_ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_ENTRIES {
        return Err(format!("一次点评 1 到 {MAX_ENTRIES} 条日志"));
    }
    Ok((serde_json::to_string(&ids).map_err(data_error)?, ids))
}

fn percent(value: Option<f64>) -> String {
    value.map_or_else(|| "无".into(), |value| format!("{value:.2}%"))
}

fn write_group(prompt: &mut String, label: &str, counts: &Counts) {
    let rate = |value: Option<f64>| percent(value.map(|value| value * 100.));
    let sample_note = if counts.evaluated < 30 {
        "；样本不足：样本太少，暂不下结论"
    } else {
        ""
    };
    let _ = writeln!(
        prompt,
        "- {label}：已评估样本 {}（记录 {}），正确率 {}，95% Wilson 区间 [{}, {}]，同批基准 {}，verdict={}{}",
        counts.evaluated,
        counts.count,
        rate(counts.accuracy),
        rate(counts.ci_low),
        rate(counts.ci_high),
        rate(counts.baseline),
        counts.verdict.as_deref().unwrap_or("不适用"),
        sample_note
    );
}

fn write_stats(prompt: &mut String, stats: &Stats) {
    let _ = writeln!(
        prompt,
        "\n## 本次所选日志的统计（交易判断按 v3 重算，未成交不计分）"
    );
    write_group(prompt, "总计", &stats.total);
    write_group(prompt, "综合评估", &stats.assessment.comprehensive);
    write_group(prompt, "专项训练", &stats.assessment.special);
    for (label, groups) in [
        ("模式", &stats.by_mode),
        ("操作", &stats.by_action),
        ("情绪快照", &stats.by_sentiment),
        ("信心", &stats.by_confidence),
        ("题池", &stats.by_pool),
        ("阶段", &stats.by_phase),
        ("角色", &stats.by_role),
        ("月份", &stats.by_month),
    ] {
        for (key, counts) in groups {
            write_group(prompt, &format!("{label}/{key}"), counts);
        }
    }
}

fn snapshot_text(snapshot: &Sentiment) -> String {
    format!(
        "{} 涨停 {} 家、跌停 {} 家、炸板率 {}、最高 {} 板、昨日涨停今日平均 {}、成交额 {:.0} 亿",
        snapshot.date,
        snapshot.n_limit_up,
        snapshot.n_limit_down,
        snapshot
            .broken_rate
            .map_or_else(|| "无".into(), |rate| format!("{:.0}%", rate * 100.0)),
        snapshot.max_board,
        percent(snapshot.yday_limitup_ret),
        snapshot.total_amount / 1e8,
    )
}

fn action_text(mode: &str, action: &str) -> &'static str {
    match (mode, action) {
        ("news", "buy") => "判断利好",
        ("news", _) => "判断利空",
        (_, "buy") => "买入",
        (_, "sell") => "卖出",
        (_, "hold") => "持有",
        _ => "空仓观望",
    }
}

impl Backend {
    pub fn coach_set_key(&mut self, key: &str) -> Result<Value> {
        let key = key.trim();
        if key.is_empty() {
            self.coach_keys.delete()?;
            return Ok(json!({ "ok": true, "saved": false }));
        }
        if key.len() > 1024 || key.chars().any(char::is_control) {
            return Err("API Key 格式无效".into());
        }
        self.coach_keys.set(key)?;
        Ok(json!({ "ok": true, "saved": true }))
    }

    pub fn coach_has_key(&self) -> Result<bool> {
        Ok(self.coach_keys.get()?.is_some_and(|key| !key.is_empty()))
    }

    pub fn coach_history(&self, limit: Option<usize>) -> Result<Vec<CoachHistory>> {
        let limit = crate::engine::checked_limit(limit, 100, 10000)?;
        let mut history = self.local.coach_history()?;
        history.truncate(limit);
        Ok(history)
    }

    fn coach_prompt(&mut self, ids: &[i64]) -> Result<String> {
        let entries = ids
            .iter()
            .map(|id| {
                Ok((
                    *id,
                    self.local.entry_created_at(*id)?,
                    self.local.entry(*id)?,
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        let stats = self.stats_for_entries(&entries)?;
        let mut prompt = format!("请复盘下面 {} 条训练记录：\n", ids.len());
        write_stats(&mut prompt, &stats);
        for (index, (id, created_at, stored)) in entries.into_iter().enumerate() {
            let outcome = self.stored_outcome(&stored)?;
            let entry = JournalEntry {
                id,
                created_at,
                stored,
                outcome,
            };
            let engine = self.engine()?;
            let input = &entry.stored.entry;
            let name = engine
                .symbol(&input.code)
                .map(|symbol| symbol.name.clone())
                .unwrap_or_else(|_| input.code.clone());
            let mode = match input.mode.as_str() {
                "daily" => "日线盲测",
                "minute" => "分时盲测",
                "news" => "新闻辨析",
                _ => "自由复盘",
            };
            let _ = writeln!(prompt, "\n## 第 {} 条（日志 #{}）", index + 1, entry.id);
            let _ = writeln!(prompt, "- 记录时间：{}", entry.created_at);
            let _ = writeln!(prompt, "- 模式：{mode}");
            let _ = writeln!(prompt, "- 股票：{name}（{}）", input.code);
            let _ = writeln!(
                prompt,
                "- 判断时点：{}{}",
                input.step_date,
                input
                    .step_time
                    .as_deref()
                    .map(|time| format!(" {time}"))
                    .unwrap_or_default()
            );
            let _ = writeln!(
                prompt,
                "- 操作：{}，信心 {}/5",
                action_text(&input.mode, &input.action),
                input.confidence
            );
            if let Some(phase) = &input.sentiment_phase {
                let phase = match phase.as_str() {
                    "ice" => "冰点",
                    "repair" => "修复",
                    "climax" => "高潮",
                    _ => "退潮",
                };
                let _ = writeln!(prompt, "- 用户判断的情绪阶段：{phase}");
            }
            if let Some(role) = &input.role {
                let role = match role.as_str() {
                    "leader" => "龙头",
                    "follower" => "跟风",
                    "laggard" => "补涨",
                    _ => "不确定",
                };
                let _ = writeln!(prompt, "- 用户判断的个股地位：{role}");
            }
            if let Some(tags) = input.tags.as_ref().filter(|tags| !tags.is_empty()) {
                let _ = writeln!(prompt, "- 标签：{}", tags.join("、"));
            }
            let note = input.note.trim();
            let _ = writeln!(
                prompt,
                "- 用户写下的理由：{}",
                if note.is_empty() {
                    "（未填写）"
                } else {
                    note
                }
            );
            match &entry.stored.sentiment_snapshot {
                Some(snapshot) => {
                    let _ = writeln!(prompt, "- 当时可见的情绪快照：{}", snapshot_text(snapshot));
                }
                None => {
                    let _ = writeln!(prompt, "- 当时可见的情绪快照：无");
                }
            }
            if let Ok(themes) = engine.theme_records(&input.step_date)
                && let Some(theme) = themes.get(&input.code)
            {
                let plates: Vec<_> = theme
                    .plates
                    .iter()
                    .map(|plate| plate.name.as_str())
                    .collect();
                let _ = writeln!(
                    prompt,
                    "- 当日题材（收盘后归因）：{}；涨停原因：{}",
                    if plates.is_empty() {
                        "无".into()
                    } else {
                        plates.join("、")
                    },
                    theme.reason.as_deref().unwrap_or("无")
                );
            }
            if let Some(news) = &entry.stored.news {
                let hits = news
                    .picks
                    .iter()
                    .filter(|pick| news.correct_ids.contains(pick))
                    .count();
                let _ = writeln!(
                    prompt,
                    "- 新闻辨析：选了 {} 条，其中 {} 条是真正的相关催化（共 {} 条）；当日实际涨跌 {:.2}%",
                    news.picks.len(),
                    hits,
                    news.correct_ids.len(),
                    news.actual_pct
                );
            }
            let outcome = &entry.outcome;
            if outcome.fillable == Some(false) {
                let _ = writeln!(prompt, "- 实际结果：未成交（涨停买不到），不计对错和收益");
            } else if outcome.available {
                let (basis, comparison) = match input.mode.as_str() {
                    _ if outcome.entry_rule == Some("deferred_open") => {
                        ("顺延至次日开盘买入、T+2 开盘卖出", outcome.signed_ret)
                    }
                    "minute" => ("次日开盘比较收益", outcome.next_open_ret),
                    "news" => ("当日涨跌幅", outcome.next_close_ret),
                    _ => ("次日收盘比较收益", outcome.next_close_ret),
                };
                let _ = writeln!(
                    prompt,
                    "- 实际结果：{} {basis} {}，判断{}",
                    outcome.next_date.as_deref().unwrap_or("次日"),
                    percent(comparison),
                    match outcome.correct {
                        Some(true) => "正确",
                        Some(false) => "错误",
                        None => "无法评估",
                    }
                );
                if let Some(threshold) = outcome.threshold_pct {
                    let _ = writeln!(
                        prompt,
                        "- 评分口径：{}，看多需比较收益 > {threshold}% 才正确",
                        outcome.scoring
                    );
                }
            } else {
                let _ = writeln!(prompt, "- 实际结果：暂无（数据未覆盖）");
            }
        }
        Ok(prompt)
    }

    /// 准备点评：命中缓存直接返回，否则组装好请求（不持锁发 HTTP 时用）。
    pub fn coach_prepare(&mut self, entry_ids: &[i64], refresh: bool) -> Result<CoachPlan> {
        let (cache_key, ids) = cache_key(entry_ids)?;
        if !refresh && let Some(markdown) = self.local.cached_coach(&cache_key)? {
            return Ok(CoachPlan::Cached(CoachResponse { markdown }));
        }
        let settings = self.local.settings()?.coach;
        if !settings.enabled || settings.base_url.is_empty() || settings.model.is_empty() {
            return Err("AI 教练未启用，请先在设置里填写 Base URL 和模型名".into());
        }
        let key = self
            .coach_keys
            .get()?
            .filter(|key| !key.is_empty())
            .ok_or("尚未保存 AI 教练的 API Key")?;
        let prompt = self.coach_prompt(&ids)?;
        Ok(CoachPlan::Request(CoachRequest {
            cache_key,
            base_url: settings.base_url,
            model: settings.model,
            key,
            prompt,
        }))
    }

    pub fn coach_finish(&self, request: &CoachRequest, markdown: String) -> Result<CoachResponse> {
        self.local
            .save_coach(&request.cache_key, &request.model, &markdown)?;
        Ok(CoachResponse { markdown })
    }

    /// 单线程一步完成（测试与脚本用）；桌面命令会拆成三段以免长时间持锁。
    pub fn coach_review(&mut self, entry_ids: &[i64], refresh: bool) -> Result<CoachResponse> {
        match self.coach_prepare(entry_ids, refresh)? {
            CoachPlan::Cached(response) => Ok(response),
            CoachPlan::Request(request) => {
                let markdown = call(&request)?;
                self.coach_finish(&request, markdown)
            }
        }
    }
}

fn redact(text: &str, key: &str) -> String {
    let text: String = text.chars().take(300).collect();
    if key.len() >= 4 {
        text.replace(key, "***")
    } else {
        text
    }
}

/// 调用 OpenAI 兼容的 chat/completions（非流式、120 秒超时、不重试）。
pub fn call(request: &CoachRequest) -> Result<String> {
    let url = format!(
        "{}/chat/completions",
        request.base_url.trim_end_matches('/')
    );
    let url = reqwest::Url::parse(&url).map_err(|_| "Base URL 格式无效".to_owned())?;
    let mut builder = reqwest::blocking::Client::builder().timeout(Duration::from_secs(120));
    // 本机模型服务（如 Ollama、LM Studio）不走代理。
    if matches!(
        url.host_str(),
        Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
    ) {
        builder = builder.no_proxy();
    }
    let client = builder
        .build()
        .map_err(|_| "无法创建 HTTP 客户端".to_owned())?;
    let body = json!({
        "model": request.model,
        "stream": false,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            { "role": "user", "content": request.prompt },
        ],
    });
    let response = client
        .post(url)
        .bearer_auth(&request.key)
        .json(&body)
        .send()
        .map_err(|error| {
            if error.is_timeout() {
                "AI 教练请求超时（120 秒），请稍后再试".to_owned()
            } else if error.is_connect() {
                "无法连接 AI 教练服务，请检查 Base URL 和网络".to_owned()
            } else {
                "AI 教练请求失败，请检查 Base URL".to_owned()
            }
        })?;
    let status = response.status();
    let text = response
        .text()
        .map_err(|_| "读取 AI 教练响应失败".to_owned())?;
    let parsed: Option<Value> = serde_json::from_str(&text).ok();
    if !status.is_success() {
        let message = parsed
            .as_ref()
            .and_then(|value| value.pointer("/error/message").and_then(Value::as_str))
            .map(|message| redact(message, &request.key))
            .unwrap_or_default();
        let hint = match status.as_u16() {
            401 | 403 => "，请检查 API Key",
            404 => "，请检查 Base URL 与模型名",
            429 => "，请求过多或额度不足",
            _ => "",
        };
        return Err(format!(
            "AI 教练服务返回错误（HTTP {}{hint}）{}",
            status.as_u16(),
            if message.is_empty() {
                String::new()
            } else {
                format!("：{message}")
            }
        ));
    }
    parsed
        .as_ref()
        .and_then(|value| value.pointer("/choices/0/message/content"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|content| !content.is_empty())
        .map(Into::into)
        .ok_or_else(|| "AI 教练返回内容为空或格式无法识别".into())
}

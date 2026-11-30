use crate::engine::{
    Engine, Result, checked_limit, data_error, legacy_minute_pool, valid_code, valid_phase,
    valid_pool,
};
use crate::local::LocalDb;
use crate::model::*;
use crate::time::day;
use serde_json::{Value, json};
use std::path::Path;

pub struct Backend {
    pub(crate) local: LocalDb,
    engine: Option<Engine>,
    load_error: Option<String>,
    pub(crate) news_quizzes: std::collections::HashMap<String, crate::extras::PendingNewsQuiz>,
    pub(crate) coach_keys: Box<dyn crate::coach::CoachKeyStore>,
    pub(crate) sentiment_quiz: Option<crate::sentiment_quiz::PendingSentimentQuiz>,
}

impl Backend {
    pub fn open(app_data: &Path) -> Result<Self> {
        Self::open_with_keys(app_data, Box::new(crate::coach::Keychain))
    }

    pub fn open_with_keys(
        app_data: &Path,
        coach_keys: Box<dyn crate::coach::CoachKeyStore>,
    ) -> Result<Self> {
        let local = LocalDb::open(app_data)?;
        let mut backend = Self {
            local,
            engine: None,
            load_error: None,
            news_quizzes: std::collections::HashMap::new(),
            coach_keys,
            sentiment_quiz: None,
        };
        if let Some(directory) = backend.local.settings()?.data_dir {
            match Engine::open(Path::new(&directory)) {
                Ok(engine) => backend.engine = Some(engine),
                Err(error) => backend.load_error = Some(error),
            }
        }
        Ok(backend)
    }

    pub fn engine(&mut self) -> Result<&mut Engine> {
        self.engine.as_mut().ok_or_else(|| {
            self.load_error
                .clone()
                .unwrap_or_else(|| "数据目录未设置".into())
        })
    }

    pub fn get_settings(&self) -> Result<Settings> {
        self.local.settings()
    }

    pub fn set_settings(&mut self, patch: Value) -> Result<Settings> {
        let object = patch.as_object().ok_or("patch 必须为设置对象")?;
        let mut settings = self.local.settings()?;
        for key in object.keys() {
            if !matches!(key.as_str(), "dataDir" | "theme" | "upColor" | "coach") {
                return Err(format!("未知设置项：{key}"));
            }
        }
        if let Some(coach) = object.get("coach") {
            let patch = coach.as_object().ok_or("coach 必须为设置对象")?;
            let mut merged = serde_json::to_value(&settings.coach).map_err(data_error)?;
            for (key, value) in patch {
                if !matches!(key.as_str(), "enabled" | "baseUrl" | "model") {
                    return Err(
                        "coach 只接受 enabled、baseUrl、model；密钥请用 coach_set_key".into(),
                    );
                }
                merged[key] = value.clone();
            }
            settings.coach = serde_json::from_value(merged).map_err(|_| "教练设置格式错误")?;
            crate::coach::validate_settings(&settings.coach)?;
        }
        if let Some(theme) = object.get("theme") {
            let theme = theme.as_str().ok_or("theme 必须为 dark 或 light")?;
            if !matches!(theme, "dark" | "light") {
                return Err("theme 必须为 dark 或 light".into());
            }
            settings.theme = theme.into();
        }
        if object
            .get("upColor")
            .is_some_and(|color| color.as_str() != Some("red"))
        {
            return Err("A 股上涨颜色固定为 red".into());
        }
        let replacement = if let Some(directory) = object.get("dataDir") {
            if directory.is_null() {
                settings.data_dir = None;
                Some(None)
            } else {
                let directory = directory
                    .as_str()
                    .ok_or("dataDir 必须为目录字符串或 null")?;
                let engine = Engine::open(Path::new(directory))?;
                settings.data_dir = Some(engine.meta().data_dir);
                Some(Some(engine))
            }
        } else {
            None
        };
        self.local.set_value(
            "settings",
            &serde_json::to_value(&settings).map_err(data_error)?,
        )?;
        if let Some(engine) = replacement {
            self.engine = engine;
            self.load_error = None;
            self.sentiment_quiz = None;
            self.news_quizzes.clear();
        }
        Ok(settings)
    }

    pub fn journal_add(&mut self, entry: JournalInput) -> Result<Value> {
        if entry.mode == "news" {
            return Err("新闻日志请通过 news_quiz_answer 创建".into());
        }
        self.save_journal(entry, None)
    }

    pub(crate) fn save_journal(
        &mut self,
        entry: JournalInput,
        news: Option<NewsEvaluation>,
    ) -> Result<Value> {
        let engine = self.engine()?;
        engine.validate_entry(&entry)?;
        let sentiment_snapshot = engine.snapshot(&entry.mode, &entry.step_date);
        let id = self.local.add_entry(&StoredEntry {
            entry,
            sentiment_snapshot,
            news,
        })?;
        Ok(json!({ "id":id }))
    }

    pub fn journal_list(&mut self, limit: Option<usize>) -> Result<Vec<JournalEntry>> {
        let limit = checked_limit(limit, 200, 10000)?;
        let entries = self.local.entries(Some(limit))?;
        if entries.is_empty() {
            return Ok(Vec::new());
        }
        entries
            .into_iter()
            .map(|(id, created_at, stored)| {
                let outcome = self.stored_outcome(&stored)?;
                Ok(JournalEntry {
                    id,
                    created_at,
                    stored,
                    outcome,
                })
            })
            .collect()
    }

    pub fn journal_outcome(&mut self, id: i64) -> Result<Outcome> {
        let stored = self.local.entry(id)?;
        self.stored_outcome(&stored)
    }

    pub(crate) fn stored_outcome(&mut self, stored: &StoredEntry) -> Result<Outcome> {
        if let Some(news) = &stored.news {
            return Ok(Outcome {
                available: true,
                next_date: Some(stored.entry.step_date.clone()),
                next_close_ret: Some(news.actual_pct),
                correct: Some(news.direction_correct),
                scoring: "v2",
                legacy_correct: Some(news.direction_correct),
                threshold_pct: None,
                ..Outcome::unavailable()
            });
        }
        self.engine()?.outcome(&stored.entry)
    }

    pub fn journal_stats(
        &mut self,
        mode: Option<&str>,
        pool: Option<&str>,
        since: Option<&str>,
    ) -> Result<Stats> {
        if mode.is_some_and(|mode| !matches!(mode, "daily" | "minute" | "free" | "news")) {
            return Err("日志模式应为 daily、minute、free 或 news".into());
        }
        if let Some(pool) = pool {
            valid_pool(pool)?;
        }
        if let Some(since) = since {
            day(since)?;
        }
        let entries: Vec<_> = self
            .local
            .entries(None)?
            .into_iter()
            .filter(|(_, created, stored)| {
                mode.is_none_or(|mode| stored.entry.mode == mode)
                    && pool.is_none_or(|pool| stored.entry.pool.as_deref() == Some(pool))
                    && since.is_none_or(|since| created.as_str() >= since)
            })
            .collect();
        self.stats_for_entries(&entries)
    }

    pub(crate) fn stats_for_entries(
        &mut self,
        entries: &[(i64, String, StoredEntry)],
    ) -> Result<Stats> {
        let mut stats = Stats {
            by_confidence: (1..=5)
                .map(|confidence| (confidence.to_string(), Counts::default()))
                .collect(),
            ..Stats::default()
        };
        if entries.is_empty() {
            stats.calibrate();
            return Ok(stats);
        }
        for (_, created, stored) in entries {
            let outcome = self.stored_outcome(stored)?;
            let action = stored.entry.action.as_str();
            let mode = stored.entry.mode.as_str();
            stats
                .by_scoring
                .entry(outcome.scoring.into())
                .or_default()
                .add(&outcome, action, mode);
            let legacy =
                mode == "minute" && stored.entry.pool.as_deref().is_some_and(legacy_minute_pool);
            if matches!(mode, "daily" | "minute") && !legacy {
                if stored.entry.pool.as_deref() == Some("all") {
                    stats.assessment.comprehensive.add(&outcome, action, mode);
                } else {
                    stats.assessment.special.add(&outcome, action, mode);
                }
            }
            stats
                .by_confidence
                .entry(stored.entry.confidence.to_string())
                .or_default()
                .add(&outcome, action, mode);
            if let Some(pool) = &stored.entry.pool {
                let label = if legacy {
                    format!("{pool} · 旧题池（含结果信息）")
                } else {
                    pool.clone()
                };
                stats
                    .by_pool
                    .entry(label)
                    .or_default()
                    .add(&outcome, action, mode);
            }
            if let Some(phase) = &stored.entry.sentiment_phase {
                stats
                    .by_phase
                    .entry(phase.clone())
                    .or_default()
                    .add(&outcome, action, mode);
            }
            if let Some(role) = &stored.entry.role {
                stats
                    .by_role
                    .entry(role.clone())
                    .or_default()
                    .add(&outcome, action, mode);
            }
            let month = created.get(..7).ok_or("日志创建时间无效")?;
            stats
                .by_month
                .entry(month.into())
                .or_default()
                .add(&outcome, action, mode);
            let broken = stored
                .sentiment_snapshot
                .as_ref()
                .and_then(|snapshot| snapshot.broken_rate);
            let bucket = match broken {
                None => "未知",
                Some(rate) if rate < 0.2 => "炸板率<20%",
                Some(rate) if rate < 0.4 => "炸板率20%-40%",
                _ => "炸板率≥40%",
            };
            stats.total.add(&outcome, action, mode);
            stats
                .by_mode
                .entry(stored.entry.mode.clone())
                .or_default()
                .add(&outcome, action, mode);
            stats
                .by_action
                .entry(stored.entry.action.clone())
                .or_default()
                .add(&outcome, action, mode);
            stats
                .by_sentiment
                .entry(bucket.into())
                .or_default()
                .add(&outcome, action, mode);
        }
        stats.calibrate();
        Ok(stats)
    }

    pub fn journal_delete(&self, id: i64) -> Result<Value> {
        Ok(json!({ "ok":self.local.delete_entry(id)? }))
    }

    pub fn training_get(&self) -> Result<Value> {
        Ok(self.local.value("training")?.unwrap_or_else(|| json!({})))
    }

    pub fn training_set(&self, data: Value) -> Result<Value> {
        self.local.set_value("training", &data)?;
        Ok(data)
    }

    pub fn phase_checkin(&self, date: &str, phase: &str, note: &str) -> Result<Value> {
        day(date)?;
        valid_phase(phase)?;
        self.local.phase_checkin(date, phase, note)?;
        Ok(json!({ "ok": true }))
    }

    pub fn phase_checkins(
        &self,
        start: Option<&str>,
        end: Option<&str>,
    ) -> Result<Vec<PhaseCheckin>> {
        if let Some(start) = start {
            day(start)?;
        }
        if let Some(end) = end {
            day(end)?;
        }
        if start.zip(end).is_some_and(|(start, end)| start > end) {
            return Err("开始日期不能晚于结束日期".into());
        }
        self.local.phase_checkins(start, end)
    }

    pub fn watchlist_get(&mut self) -> Result<Vec<WatchEntry>> {
        let codes: Vec<String> = self
            .local
            .value("watchlist")?
            .map(serde_json::from_value)
            .transpose()
            .map_err(data_error)?
            .unwrap_or_default();
        if codes.is_empty() {
            return Ok(Vec::new());
        }
        self.engine()?.watchlist(&codes)
    }

    pub fn watchlist_set(&mut self, codes: Vec<String>) -> Result<Vec<WatchEntry>> {
        if codes.len() > 10000 {
            return Err("自选股数量不能超过 10000".into());
        }
        let mut unique = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for code in codes {
            valid_code(&code)?;
            if seen.insert(code.clone()) {
                unique.push(code);
            }
        }
        let entries = if unique.is_empty() {
            Vec::new()
        } else {
            self.engine()?.watchlist(&unique)?
        };
        self.local.set_value("watchlist", &json!(unique))?;
        Ok(entries)
    }

    pub fn drawings_get(&self, code: &str) -> Result<Value> {
        valid_code(code)?;
        self.local.drawings(code)
    }

    pub fn drawings_save(&self, code: &str, data: Value) -> Result<Value> {
        valid_code(code)?;
        self.local.save_drawings(code, &data)?;
        Ok(data)
    }
}

use crate::engine::{Engine, Result, checked_limit, data_error, valid_code};
use crate::local::LocalDb;
use crate::model::*;
use serde_json::{Value, json};
use std::path::Path;

pub struct Backend {
    local: LocalDb,
    engine: Option<Engine>,
    load_error: Option<String>,
}

impl Backend {
    pub fn open(app_data: &Path) -> Result<Self> {
        let local = LocalDb::open(app_data)?;
        let mut backend = Self {
            local,
            engine: None,
            load_error: None,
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
            if !matches!(key.as_str(), "dataDir" | "theme" | "upColor") {
                return Err(format!("未知设置项：{key}"));
            }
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
        }
        Ok(settings)
    }

    pub fn journal_add(&mut self, entry: JournalInput) -> Result<Value> {
        let engine = self.engine()?;
        engine.validate_entry(&entry)?;
        let sentiment_snapshot = engine.snapshot(&entry.mode, &entry.step_date);
        let id = self.local.add_entry(&StoredEntry {
            entry,
            sentiment_snapshot,
        })?;
        Ok(json!({ "id":id }))
    }

    pub fn journal_list(&mut self, limit: Option<usize>) -> Result<Vec<JournalEntry>> {
        let limit = checked_limit(limit, 200, 10000)?;
        let entries = self.local.entries(Some(limit))?;
        if entries.is_empty() {
            return Ok(Vec::new());
        }
        let engine = self.engine()?;
        entries
            .into_iter()
            .map(|(id, created_at, stored)| {
                let outcome = engine.outcome(&stored.entry)?;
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
        self.engine()?.outcome(&stored.entry)
    }

    pub fn journal_stats(&mut self) -> Result<Stats> {
        let entries = self.local.entries(None)?;
        let mut stats = Stats::default();
        if entries.is_empty() {
            return Ok(stats);
        }
        let engine = self.engine()?;
        for (_, _, stored) in entries {
            let outcome = engine.outcome(&stored.entry)?;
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
            stats.total.add(&outcome);
            stats
                .by_mode
                .entry(stored.entry.mode)
                .or_default()
                .add(&outcome);
            stats
                .by_action
                .entry(stored.entry.action)
                .or_default()
                .add(&outcome);
            stats
                .by_sentiment
                .entry(bucket.into())
                .or_default()
                .add(&outcome);
        }
        Ok(stats)
    }

    pub fn journal_delete(&self, id: i64) -> Result<Value> {
        Ok(json!({ "ok":self.local.delete_entry(id)? }))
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

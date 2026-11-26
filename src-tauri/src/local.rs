use crate::engine::{Result, data_error};
use crate::model::{CoachHistory, PhaseCheckin, Review, Settings, StoredEntry};
use crate::sentiment_quiz::SentimentQuizRecord;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use std::path::Path;

pub struct LocalDb {
    connection: Connection,
}

impl LocalDb {
    pub fn open(directory: &Path) -> Result<Self> {
        std::fs::create_dir_all(directory).map_err(data_error)?;
        let connection = Connection::open(directory.join("kdojo.sqlite")).map_err(data_error)?;
        connection.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS drawings (code TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS phase_checkins (date TEXT PRIMARY KEY, phase TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sentiment_quiz (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, phase TEXT NOT NULL, forecast TEXT NOT NULL CHECK(forecast IN ('up','down')), note TEXT NOT NULL, created_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS mistake_reviews (entry_id INTEGER PRIMARY KEY REFERENCES journal(id) ON DELETE CASCADE, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS coach_reviews (cache_key TEXT PRIMARY KEY, created_at TEXT NOT NULL, model TEXT NOT NULL, markdown TEXT NOT NULL);
            PRAGMA user_version=4;").map_err(data_error)?;
        Ok(Self { connection })
    }

    pub fn settings(&self) -> Result<Settings> {
        self.value("settings")?
            .map(serde_json::from_value)
            .transpose()
            .map_err(data_error)
            .map(|settings| settings.unwrap_or_default())
    }

    pub fn value(&self, key: &str) -> Result<Option<Value>> {
        let value: Option<String> = self
            .connection
            .query_row("SELECT value FROM kv WHERE key=?", [key], |row| row.get(0))
            .optional()
            .map_err(data_error)?;
        value
            .map(|text| serde_json::from_str(&text))
            .transpose()
            .map_err(data_error)
    }

    pub fn set_value(&self, key: &str, value: &Value) -> Result<()> {
        self.connection.execute("INSERT INTO kv(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,value.to_string()]).map_err(data_error)?;
        Ok(())
    }

    pub fn add_entry(&self, entry: &StoredEntry) -> Result<i64> {
        let payload = serde_json::to_string(entry).map_err(data_error)?;
        let created = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        self.connection
            .execute(
                "INSERT INTO journal(created_at,payload) VALUES (?,?)",
                params![created, payload],
            )
            .map_err(data_error)?;
        Ok(self.connection.last_insert_rowid())
    }

    pub fn entries(&self, limit: Option<usize>) -> Result<Vec<(i64, String, StoredEntry)>> {
        let mut statement = self
            .connection
            .prepare("SELECT id,created_at,payload FROM journal ORDER BY id DESC LIMIT ?")
            .map_err(data_error)?;
        let rows = statement
            .query_map([limit.map(|limit| limit as i64).unwrap_or(-1)], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(data_error)?;
        rows.map(|row| {
            let (id, created, payload) = row.map_err(data_error)?;
            Ok((
                id,
                created,
                serde_json::from_str(&payload).map_err(data_error)?,
            ))
        })
        .collect()
    }

    pub fn entry(&self, id: i64) -> Result<StoredEntry> {
        let payload: Option<String> = self
            .connection
            .query_row("SELECT payload FROM journal WHERE id=?", [id], |row| {
                row.get(0)
            })
            .optional()
            .map_err(data_error)?;
        serde_json::from_str(&payload.ok_or("日志不存在")?).map_err(data_error)
    }

    pub fn delete_entry(&self, id: i64) -> Result<bool> {
        Ok(self
            .connection
            .execute("DELETE FROM journal WHERE id=?", [id])
            .map_err(data_error)?
            > 0)
    }

    pub fn phase_checkin(&self, date: &str, phase: &str, note: &str) -> Result<()> {
        let created = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        self.connection.execute(
            "INSERT INTO phase_checkins(date,phase,note,created_at) VALUES (?,?,?,?) ON CONFLICT(date) DO UPDATE SET phase=excluded.phase,note=excluded.note,created_at=excluded.created_at",
            params![date, phase, note, created],
        ).map_err(data_error)?;
        Ok(())
    }

    pub fn sentiment_quiz_add(
        &self,
        date: &str,
        phase: &str,
        forecast: &str,
        note: &str,
    ) -> Result<SentimentQuizRecord> {
        let created_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        self.connection.execute(
            "INSERT INTO sentiment_quiz(date,phase,forecast,note,created_at) VALUES (?,?,?,?,?)",
            params![date, phase, forecast, note, created_at],
        ).map_err(data_error)?;
        Ok(SentimentQuizRecord {
            id: self.connection.last_insert_rowid(),
            date: date.into(),
            phase: phase.into(),
            forecast: forecast.into(),
            note: note.into(),
            created_at,
            outcome: None,
        })
    }

    pub fn sentiment_quiz_list(&self, limit: Option<usize>) -> Result<Vec<SentimentQuizRecord>> {
        let mut statement = self.connection.prepare(
            "SELECT id,date,phase,forecast,note,created_at FROM sentiment_quiz ORDER BY id DESC LIMIT ?",
        ).map_err(data_error)?;
        let rows = statement
            .query_map([limit.map(|limit| limit as i64).unwrap_or(-1)], |row| {
                Ok(SentimentQuizRecord {
                    id: row.get(0)?,
                    date: row.get(1)?,
                    phase: row.get(2)?,
                    forecast: row.get(3)?,
                    note: row.get(4)?,
                    created_at: row.get(5)?,
                    outcome: None,
                })
            })
            .map_err(data_error)?;
        rows.map(|row| row.map_err(data_error)).collect()
    }

    pub fn entry_created_at(&self, id: i64) -> Result<String> {
        self.connection
            .query_row("SELECT created_at FROM journal WHERE id=?", [id], |row| {
                row.get(0)
            })
            .optional()
            .map_err(data_error)?
            .ok_or_else(|| "日志不存在".into())
    }

    pub fn review(&self, id: i64) -> Result<Option<Review>> {
        let payload: Option<String> = self
            .connection
            .query_row(
                "SELECT payload FROM mistake_reviews WHERE entry_id=?",
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(data_error)?;
        payload
            .map(|payload| serde_json::from_str(&payload))
            .transpose()
            .map_err(data_error)
    }

    pub fn save_review(&self, id: i64, review: &Review) -> Result<()> {
        self.connection.execute("INSERT INTO mistake_reviews(entry_id,payload) VALUES (?,?) ON CONFLICT(entry_id) DO UPDATE SET payload=excluded.payload", params![id, serde_json::to_string(review).map_err(data_error)?]).map_err(data_error)?;
        Ok(())
    }

    pub fn cached_coach(&self, key: &str) -> Result<Option<String>> {
        self.connection
            .query_row(
                "SELECT markdown FROM coach_reviews WHERE cache_key=?",
                [key],
                |row| row.get(0),
            )
            .optional()
            .map_err(data_error)
    }

    pub fn save_coach(&self, key: &str, model: &str, markdown: &str) -> Result<()> {
        let created = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        self.connection.execute(
            "INSERT INTO coach_reviews(cache_key,created_at,model,markdown) VALUES (?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET created_at=excluded.created_at,model=excluded.model,markdown=excluded.markdown",
            params![key, created, model, markdown],
        ).map_err(data_error)?;
        Ok(())
    }

    pub fn coach_history(&self) -> Result<Vec<CoachHistory>> {
        let mut statement = self
            .connection
            .prepare("SELECT cache_key,created_at,model,markdown FROM coach_reviews ORDER BY created_at DESC,cache_key")
            .map_err(data_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })
            .map_err(data_error)?;
        rows.map(|row| {
            let (key, created_at, model, markdown) = row.map_err(data_error)?;
            Ok(CoachHistory {
                entry_ids: serde_json::from_str(&key).map_err(data_error)?,
                key,
                created_at,
                model,
                markdown,
            })
        })
        .collect()
    }

    pub fn phase_checkins(
        &self,
        start: Option<&str>,
        end: Option<&str>,
    ) -> Result<Vec<PhaseCheckin>> {
        let mut statement = self.connection.prepare(
            "SELECT date,phase,note,created_at FROM phase_checkins WHERE (?1 IS NULL OR date>=?1) AND (?2 IS NULL OR date<=?2) ORDER BY date",
        ).map_err(data_error)?;
        let rows = statement
            .query_map(params![start, end], |row| {
                Ok(PhaseCheckin {
                    date: row.get(0)?,
                    phase: row.get(1)?,
                    note: row.get(2)?,
                    created_at: row.get(3)?,
                })
            })
            .map_err(data_error)?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(data_error)
    }

    pub fn drawings(&self, code: &str) -> Result<Value> {
        let data: Option<String> = self
            .connection
            .query_row("SELECT data FROM drawings WHERE code=?", [code], |row| {
                row.get(0)
            })
            .optional()
            .map_err(data_error)?;
        data.map(|text| serde_json::from_str(&text))
            .transpose()
            .map_err(data_error)
            .map(|data| data.unwrap_or_else(|| serde_json::json!([])))
    }

    pub fn save_drawings(&self, code: &str, data: &Value) -> Result<()> {
        self.connection.execute("INSERT INTO drawings(code,data) VALUES (?,?) ON CONFLICT(code) DO UPDATE SET data=excluded.data",params![code,data.to_string()]).map_err(data_error)?;
        Ok(())
    }
}

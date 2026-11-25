use crate::engine::{Result, data_error};
use crate::model::{Settings, StoredEntry};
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
            PRAGMA user_version=1;").map_err(data_error)?;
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

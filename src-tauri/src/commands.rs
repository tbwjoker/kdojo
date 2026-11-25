use crate::backend::Backend;
use crate::engine::Result;
use crate::model::*;
use serde_json::Value;
use std::sync::{Arc, Mutex};
use tauri::State;

pub struct AppState(pub Arc<Mutex<Backend>>);

async fn execute<T: Send + 'static>(
    state: State<'_, AppState>,
    task: impl FnOnce(&mut Backend) -> Result<T> + Send + 'static,
) -> Result<T> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut backend = state.lock().map_err(|_| "本地数据状态锁定失败")?;
        task(&mut backend)
    })
    .await
    .map_err(|error| format!("本地任务执行失败：{error}"))?
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<Settings> {
    execute(state, |backend| backend.get_settings()).await
}

#[tauri::command]
pub async fn set_settings(state: State<'_, AppState>, patch: Value) -> Result<Settings> {
    execute(state, move |backend| backend.set_settings(patch)).await
}

#[tauri::command]
pub async fn get_meta(state: State<'_, AppState>) -> Result<Meta> {
    execute(state, |backend| Ok(backend.engine()?.meta())).await
}

#[tauri::command]
pub async fn search_symbols(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<Symbol>> {
    execute(state, move |backend| {
        backend.engine()?.search(&query, limit)
    })
    .await
}

#[tauri::command]
pub async fn get_bars(
    state: State<'_, AppState>,
    code: String,
    period: String,
    end: Option<Value>,
    limit: Option<usize>,
    adjust: Option<String>,
) -> Result<BarsResponse> {
    execute(state, move |backend| {
        backend
            .engine()?
            .bars(&code, &period, end.as_ref(), limit, adjust.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn get_day_info(
    state: State<'_, AppState>,
    code: String,
    date: String,
) -> Result<DayInfo> {
    execute(state, move |backend| {
        backend.engine()?.day_info(&code, &date)
    })
    .await
}

#[tauri::command]
pub async fn get_sentiment(
    state: State<'_, AppState>,
    start: String,
    end: String,
) -> Result<Vec<Sentiment>> {
    execute(state, move |backend| {
        backend.engine()?.sentiment(&start, &end)
    })
    .await
}

#[tauri::command]
pub async fn get_sentiment_overview(
    state: State<'_, AppState>,
    bucket: String,
) -> Result<Vec<SentimentOverview>> {
    execute(state, move |backend| {
        backend.engine()?.sentiment_overview(&bucket)
    })
    .await
}

#[tauri::command]
pub async fn get_ladder(state: State<'_, AppState>, date: String) -> Result<Vec<LadderEntry>> {
    execute(state, move |backend| backend.engine()?.ladder(&date)).await
}

#[tauri::command]
pub async fn get_trading_days(
    state: State<'_, AppState>,
    start: String,
    end: String,
) -> Result<Vec<String>> {
    execute(state, move |backend| {
        backend.engine()?.trading_days(&start, &end)
    })
    .await
}

#[tauri::command]
pub async fn random_quiz(
    state: State<'_, AppState>,
    mode: String,
    pool: String,
    start: Option<String>,
    end: Option<String>,
) -> Result<Quiz> {
    execute(state, move |backend| {
        backend
            .engine()?
            .quiz(&mode, &pool, start.as_deref(), end.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn journal_add(state: State<'_, AppState>, entry: Value) -> Result<Value> {
    execute(state, move |backend| {
        backend.journal_add(
            serde_json::from_value(entry)
                .map_err(|_| "日志参数格式错误，请检查字段和置信度范围")?,
        )
    })
    .await
}

#[tauri::command]
pub async fn journal_list(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<JournalEntry>> {
    execute(state, move |backend| backend.journal_list(limit)).await
}

#[tauri::command]
pub async fn journal_outcome(state: State<'_, AppState>, id: i64) -> Result<Outcome> {
    execute(state, move |backend| backend.journal_outcome(id)).await
}

#[tauri::command]
pub async fn journal_stats(
    state: State<'_, AppState>,
    mode: Option<String>,
    pool: Option<String>,
    since: Option<String>,
) -> Result<Stats> {
    execute(state, move |backend| {
        backend.journal_stats(mode.as_deref(), pool.as_deref(), since.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn training_get(state: State<'_, AppState>) -> Result<Value> {
    execute(state, |backend| backend.training_get()).await
}

#[tauri::command]
pub async fn training_set(state: State<'_, AppState>, data: Value) -> Result<Value> {
    execute(state, move |backend| backend.training_set(data)).await
}

#[tauri::command]
pub async fn phase_checkin(
    state: State<'_, AppState>,
    date: String,
    phase: String,
    note: String,
) -> Result<Value> {
    execute(state, move |backend| {
        backend.phase_checkin(&date, &phase, &note)
    })
    .await
}

#[tauri::command]
pub async fn phase_checkins(
    state: State<'_, AppState>,
    start: Option<String>,
    end: Option<String>,
) -> Result<Vec<PhaseCheckin>> {
    execute(state, move |backend| {
        backend.phase_checkins(start.as_deref(), end.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn journal_delete(state: State<'_, AppState>, id: i64) -> Result<Value> {
    execute(state, move |backend| backend.journal_delete(id)).await
}

#[tauri::command]
pub async fn watchlist_get(state: State<'_, AppState>) -> Result<Vec<WatchEntry>> {
    execute(state, |backend| backend.watchlist_get()).await
}

#[tauri::command]
pub async fn watchlist_set(
    state: State<'_, AppState>,
    codes: Vec<String>,
) -> Result<Vec<WatchEntry>> {
    execute(state, move |backend| backend.watchlist_set(codes)).await
}

#[tauri::command]
pub async fn drawings_get(state: State<'_, AppState>, code: String) -> Result<Value> {
    execute(state, move |backend| backend.drawings_get(&code)).await
}

#[tauri::command]
pub async fn drawings_save(state: State<'_, AppState>, code: String, data: Value) -> Result<Value> {
    execute(state, move |backend| backend.drawings_save(&code, data)).await
}

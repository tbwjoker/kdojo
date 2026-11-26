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
    as_of: Option<String>,
) -> Result<Value> {
    execute(state, move |backend| {
        backend
            .engine()?
            .day_info_visible(&code, &date, as_of.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn get_sentiment(
    state: State<'_, AppState>,
    start: String,
    end: String,
    as_of: Option<String>,
) -> Result<Vec<Sentiment>> {
    execute(state, move |backend| {
        backend
            .engine()?
            .sentiment_visible(&start, &end, as_of.as_deref())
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
pub async fn get_ladder(
    state: State<'_, AppState>,
    date: String,
    reveal_reasons: Option<bool>,
    as_of: Option<String>,
) -> Result<Vec<LadderEntry>> {
    execute(state, move |backend| {
        backend
            .engine()?
            .ladder_visible(&date, reveal_reasons.unwrap_or(true), as_of.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn get_themes(
    state: State<'_, AppState>,
    date: String,
    as_of: Option<String>,
) -> Result<Vec<Theme>> {
    execute(state, move |backend| {
        backend.engine()?.themes(&date, as_of.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn get_news(
    state: State<'_, AppState>,
    start: String,
    end: String,
    limit: Option<usize>,
    query: Option<String>,
) -> Result<Vec<NewsItem>> {
    execute(state, move |backend| {
        backend
            .engine()?
            .news(&start, &end, limit, query.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn news_quiz_random(
    state: State<'_, AppState>,
    kind: Option<String>,
) -> Result<NewsQuiz> {
    execute(state, move |backend| {
        backend.news_quiz_random(kind.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn news_quiz_answer(
    state: State<'_, AppState>,
    quiz_id: String,
    picks: Value,
    direction: String,
    strength: u8,
    note: Option<String>,
) -> Result<NewsAnswer> {
    execute(state, move |backend| {
        let input: NewsAnswerInput = serde_json::from_value(serde_json::json!({
            "quizId": quiz_id,
            "picks": picks,
            "direction": direction,
            "strength": strength,
            "note": note.unwrap_or_default(),
        }))
        .map_err(|_| "新闻题作答参数格式错误")?;
        backend.news_quiz_answer(input)
    })
    .await
}

#[tauri::command]
pub async fn news_stats(state: State<'_, AppState>) -> Result<NewsStats> {
    execute(state, |backend| backend.news_stats()).await
}

#[tauri::command]
pub async fn mistakes_list(state: State<'_, AppState>, due: Option<bool>) -> Result<Vec<Mistake>> {
    execute(state, move |backend| backend.mistakes_list(due)).await
}

#[tauri::command]
pub async fn mistake_review(state: State<'_, AppState>, id: i64, correct: bool) -> Result<Review> {
    execute(state, move |backend| backend.mistake_review(id, correct)).await
}

#[tauri::command]
pub async fn coach_set_key(state: State<'_, AppState>, key: String) -> Result<Value> {
    execute(state, move |backend| backend.coach_set_key(&key)).await
}

#[tauri::command]
pub async fn coach_has_key(state: State<'_, AppState>) -> Result<bool> {
    execute(state, |backend| backend.coach_has_key()).await
}

#[tauri::command]
pub async fn coach_review(
    state: State<'_, AppState>,
    entry_ids: Vec<i64>,
    refresh: Option<bool>,
) -> Result<CoachResponse> {
    use crate::coach::CoachPlan;
    let shared = state.0.clone();
    let plan = execute(state, move |backend| {
        backend.coach_prepare(&entry_ids, refresh.unwrap_or(false))
    })
    .await?;
    let request = match plan {
        CoachPlan::Cached(response) => return Ok(response),
        CoachPlan::Request(request) => request,
    };
    // HTTP 请求可能长达 120 秒，期间不持有后端锁。
    let (request, markdown) = tauri::async_runtime::spawn_blocking(move || {
        let markdown = crate::coach::call(&request);
        (request, markdown)
    })
    .await
    .map_err(|error| format!("本地任务执行失败：{error}"))?;
    let markdown = markdown?;
    tauri::async_runtime::spawn_blocking(move || {
        let backend = shared.lock().map_err(|_| "本地数据状态锁定失败")?;
        backend.coach_finish(&request, markdown)
    })
    .await
    .map_err(|error| format!("本地任务执行失败：{error}"))?
}

#[tauri::command]
pub async fn coach_history(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<CoachHistory>> {
    execute(state, move |backend| backend.coach_history(limit)).await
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
pub async fn pool_baseline(
    state: State<'_, AppState>,
    mode: String,
    pool: String,
) -> Result<PoolBaseline> {
    execute(state, move |backend| {
        backend.engine()?.pool_baseline(&mode, &pool)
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
pub async fn sentiment_quiz_random(
    state: State<'_, AppState>,
) -> Result<crate::sentiment_quiz::SentimentQuizQuestion> {
    execute(state, |backend| backend.sentiment_quiz_random()).await
}

#[tauri::command]
pub async fn sentiment_quiz_add(
    state: State<'_, AppState>,
    date: Option<String>,
    quiz_id: Option<String>,
    phase: String,
    forecast: String,
    note: String,
) -> Result<crate::sentiment_quiz::SentimentQuizAdded> {
    execute(state, move |backend| {
        backend.sentiment_quiz_add(
            date.as_deref(),
            quiz_id.as_deref(),
            &phase,
            &forecast,
            &note,
        )
    })
    .await
}

#[tauri::command]
pub async fn sentiment_quiz_list(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<crate::sentiment_quiz::SentimentQuizRecord>> {
    execute(state, move |backend| backend.sentiment_quiz_list(limit)).await
}

#[tauri::command]
pub async fn sentiment_quiz_stats(
    state: State<'_, AppState>,
) -> Result<crate::sentiment_quiz::SentimentQuizStats> {
    execute(state, |backend| backend.sentiment_quiz_stats()).await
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

pub mod backend;
pub mod coach;
#[cfg(feature = "desktop")]
mod commands;
pub mod engine;
mod extras;
mod local;
pub mod model;
mod news;
pub mod review;
pub mod sentiment_quiz;
pub mod time;

#[cfg(feature = "desktop")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use commands::*;
    use std::sync::{Arc, Mutex};
    use tauri::Manager;
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            let backend = backend::Backend::open(&directory).map_err(std::io::Error::other)?;
            app.manage(AppState(Arc::new(Mutex::new(backend))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_settings,
            get_meta,
            search_symbols,
            get_bars,
            get_day_info,
            get_sentiment,
            get_sentiment_overview,
            get_ladder,
            get_themes,
            get_news,
            news_quiz_random,
            news_quiz_answer,
            news_stats,
            mistakes_list,
            mistake_review,
            coach_set_key,
            coach_has_key,
            coach_review,
            coach_history,
            get_trading_days,
            random_quiz,
            pool_baseline,
            journal_add,
            journal_list,
            journal_outcome,
            journal_stats,
            journal_delete,
            training_get,
            training_set,
            phase_checkin,
            phase_checkins,
            sentiment_quiz_random,
            sentiment_quiz_add,
            sentiment_quiz_list,
            sentiment_quiz_stats,
            watchlist_get,
            watchlist_set,
            drawings_get,
            drawings_save
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

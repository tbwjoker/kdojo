use chrono::{Datelike, Duration, NaiveDate};
use duckdb::Connection;
use kdojo_lib::backend::Backend;
use kdojo_lib::coach::MemoryKeyStore;
use kdojo_lib::model::{Counts, Outcome, Sentiment};
use kdojo_lib::sentiment_quiz::{SENTIMENT_RULE, SentimentQuizRecord, evaluate, summarize};
use serde_json::{Value, json};
use tempfile::TempDir;

fn series(limits: &[i64]) -> Vec<Sentiment> {
    let start = NaiveDate::from_ymd_opt(2024, 1, 5).unwrap();
    (0..)
        .map(|offset| start + Duration::days(offset))
        .filter(|date| date.weekday().number_from_monday() <= 5)
        .zip(limits)
        .enumerate()
        .map(|(index, (date, limit))| {
            serde_json::from_value(json!({
                "date": date.to_string(), "nStocks": 100, "nUp": 50, "nDown": 50,
                "nLimitUp": limit, "nLimitDown": index, "nBroken": 2, "brokenRate": 0.2,
                "maxBoard": index + 1, "boardLadder": {}, "ydayLimitupRet": index as f64,
                "ydayBoardRet": null, "totalAmount": 1000,
            }))
            .unwrap()
        })
        .collect()
}

fn record(id: i64, series: &[Sentiment], forecast: &str, phase: &str) -> SentimentQuizRecord {
    SentimentQuizRecord {
        id,
        date: series[0].date.clone(),
        phase: phase.into(),
        forecast: forecast.into(),
        note: "合成判断依据".into(),
        created_at: "2024-03-01T08:00:00Z".into(),
        outcome: evaluate(series, &series[0].date, forecast),
    }
}

#[test]
fn equality_is_down_and_only_next_five_trading_days_are_scored() {
    let data = series(&[10, 8, 9, 10, 11, 12, 1000]);
    let outcome = evaluate(&data, &data[0].date, "down").unwrap();
    assert_eq!((outcome.horizon, outcome.l0, outcome.l5), (5, 10, 10.));
    assert_eq!(outcome.actual, "down");
    assert!(outcome.correct);
    assert!(!evaluate(&data, &data[0].date, "up").unwrap().correct);
    assert_eq!(
        (outcome.premium5, outcome.max_board5, outcome.limit_down5),
        (Some(3.), 6, 3.)
    );
    assert_eq!(outcome.rule, SENTIMENT_RULE);
    let mut warming = data.clone();
    warming[5].n_limit_up += 1;
    let outcome = evaluate(&warming, &warming[0].date, "up").unwrap();
    assert_eq!(outcome.actual, "up");
    assert_eq!(outcome.l5, 10.2);
    assert!(outcome.correct);
    warming[1..6].iter_mut().for_each(|day| {
        day.yday_limitup_ret = None;
        day.max_board = 99;
        day.n_limit_down = 999;
    });
    let references = evaluate(&warming, &warming[0].date, "up").unwrap();
    assert!(references.correct);
    assert_eq!(references.premium5, None);
    warming[2].yday_limitup_ret = Some(-2.);
    assert_eq!(
        evaluate(&warming, &warming[0].date, "up").unwrap().premium5,
        Some(-2.)
    );
}

#[test]
fn short_future_and_missing_t0_are_unevaluated() {
    let data = series(&[10, 20, 20, 20, 20]);
    assert!(evaluate(&data, &data[0].date, "up").is_none());
    assert!(evaluate(&data, "2024-01-06", "up").is_none());
    let stats = summarize(&[record(1, &data, "up", "ice")]);
    assert_eq!(
        (stats.total, stats.metrics.evaluated, stats.metrics.correct),
        (1, 0, 0)
    );
    assert_eq!(stats.metrics.verdict, "insufficient");
    let value = serde_json::to_value(stats).unwrap();
    for field in [
        "accuracy",
        "ciLow",
        "ciHigh",
        "baselineUp",
        "baselineDown",
        "baseline",
        "edge",
    ] {
        assert!(value[field].is_null(), "{field}");
    }
    assert!(value["byPhase"][0]["upRate"].is_null());
    assert_eq!(summarize(&[]).total, 0);
}

#[test]
fn baselines_wilson_and_verdicts_match_v05() {
    for (correct, total, verdict) in [
        (55, 100, "unclear"),
        (80, 100, "better"),
        (20, 100, "worse"),
        (29, 29, "insufficient"),
        (30, 30, "better"),
    ] {
        let mut counts = Counts::default();
        let rows: Vec<_> = (0..total)
            .map(|index| {
                let actual_up = index % 2 == 0;
                let forecast_up = actual_up == (index < correct);
                let data = series(&[10, if actual_up { 20 } else { 5 }, 10, 10, 10, 10]);
                let row = record(
                    index,
                    &data,
                    if forecast_up { "up" } else { "down" },
                    "repair",
                );
                counts.add(
                    &Outcome {
                        available: true,
                        correct: Some(index < correct),
                        next_close_ret: Some(if actual_up { 1. } else { -1. }),
                        signed_ret: Some(0.),
                        ..Outcome::unavailable()
                    },
                    "buy",
                    "daily",
                );
                row
            })
            .collect();
        let stats = summarize(&rows);
        assert_eq!(stats.metrics.verdict, verdict);
        assert_eq!(stats.metrics.ci_low, counts.ci_low);
        assert_eq!(stats.metrics.ci_high, counts.ci_high);
        assert_eq!(stats.metrics.baseline_up, counts.baseline_bull);
        assert_eq!(stats.metrics.baseline_down, counts.baseline_bear);
        assert_eq!(stats.metrics.baseline, counts.baseline);
        assert_eq!(stats.metrics.edge, counts.edge);
    }
    let down = series(&[10, 0, 0, 0, 0, 0]);
    let rows: Vec<_> = (0..40)
        .map(|index| record(index, &down, "down", "climax"))
        .collect();
    let stats = summarize(&rows);
    assert_eq!(stats.metrics.baseline_up, Some(0.));
    assert_eq!(stats.metrics.baseline_down, Some(1.));
    assert_eq!(stats.metrics.edge, Some(0.));
    assert_eq!(stats.metrics.verdict, "unclear");
}

#[test]
fn phase_and_forecast_groups_exclude_unevaluated_and_zero_denominators() {
    let up = series(&[10, 20, 20, 20, 20, 20]);
    let down = series(&[20, 10, 10, 10, 10, 10]);
    let zero = series(&[0, 10, 10, 10, 10, 10]);
    let rows = vec![
        record(1, &up, "up", "repair"),
        record(2, &down, "up", "repair"),
        record(3, &up[..3], "down", "repair"),
        record(4, &zero, "down", "ice"),
    ];
    let stats = summarize(&rows);
    assert_eq!(
        (stats.total, stats.metrics.evaluated, stats.metrics.correct),
        (4, 3, 1)
    );
    let phase = stats
        .by_phase
        .iter()
        .find(|group| group.phase == "repair")
        .unwrap();
    assert_eq!((phase.count, phase.evaluated), (3, 2));
    assert_eq!(phase.up_rate, Some(0.5));
    assert_eq!(phase.avg_l5vs_l0_pct, Some(25.));
    assert_eq!(phase.avg_premium5, Some(3.));
    assert_eq!(phase.forecast_accuracy, Some(0.5));
    assert!(
        stats
            .by_phase
            .iter()
            .find(|group| group.phase == "ice")
            .unwrap()
            .avg_l5vs_l0_pct
            .is_none()
    );
    assert_eq!(stats.by_forecast["up"].metrics.accuracy, Some(0.5));
    assert_eq!(stats.by_forecast["down"].count, 2);
    assert_eq!(stats.by_forecast["down"].metrics.evaluated, 1);
    let value = serde_json::to_value(stats).unwrap();
    assert!(value["byPhase"][1].get("avgL5vsL0Pct").is_some());
    assert!(value.get("baselineUp").is_some());
}

fn store(days: usize, future_limit: i64) -> TempDir {
    let directory = tempfile::tempdir().unwrap();
    std::fs::create_dir(directory.path().join("daily")).unwrap();
    std::fs::create_dir(directory.path().join("daily_flags")).unwrap();
    let connection = Connection::open_in_memory().unwrap();
    connection.execute_batch(&format!(
        "CREATE TABLE dates AS SELECT CAST(stamp AS DATE) AS date, row_number() OVER (ORDER BY stamp) AS position
         FROM generate_series(TIMESTAMP '2024-01-05', TIMESTAMP '2024-04-30', INTERVAL 1 DAY) generated(stamp)
         WHERE isodow(stamp)<=5 LIMIT {days};"
    )).unwrap();
    for (path, query) in [
        ("daily/2024.parquet", "SELECT '600519.SH' AS code, date, 10.0 AS open, 10.0 AS high, 10.0 AS low, 10.0 AS close FROM dates".to_owned()),
        ("daily_flags/2024.parquet", "SELECT '600519.SH' AS code,date FROM dates".to_owned()),
        ("factors.parquet", "SELECT '600519.SH' AS code,date,1.0 AS hfq FROM dates".to_owned()),
        ("sentiment.parquet", format!("SELECT date,100::BIGINT AS n_stocks,50::BIGINT AS n_up,50::BIGINT AS n_down,
            CASE WHEN position=1 THEN 10 ELSE {future_limit} END::BIGINT AS n_limit_up,
            2::BIGINT AS n_limit_down,2::BIGINT AS n_broken,0.2::DOUBLE AS broken_rate,3::INTEGER AS max_board,
            '{{}}' AS board_ladder,1.0::DOUBLE AS yday_limitup_ret,1.0::DOUBLE AS yday_board_ret,1.0::DOUBLE AS total_amount FROM dates")),
    ] {
        connection.execute_batch(&format!("COPY ({query}) TO '{}' (FORMAT PARQUET)", directory.path().join(path).display())).unwrap();
    }
    directory
}

#[test]
fn persists_inputs_allows_repeated_dates_and_recomputes_after_reopen() {
    let store = store(30, 20);
    let app = tempfile::tempdir().unwrap();
    let mut backend =
        Backend::open_with_keys(app.path(), Box::<MemoryKeyStore>::default()).unwrap();
    assert_eq!(backend.sentiment_quiz_stats().unwrap().total, 0);
    backend
        .set_settings(json!({ "dataDir": store.path() }))
        .unwrap();
    let first = backend
        .sentiment_quiz_add(Some("2024-01-05"), None, "ice", "up", "先保存依据")
        .unwrap();
    let second = backend
        .sentiment_quiz_add(Some("2024-01-05"), None, "climax", "down", "再练一次")
        .unwrap();
    assert!(first.record.outcome.unwrap().correct);
    assert!(!second.record.outcome.unwrap().correct);
    assert_ne!(first.record.id, second.record.id);
    assert!(
        backend
            .sentiment_quiz_add(Some("2024-01-05"), None, "ice", "flat", "")
            .is_err()
    );
    assert!(
        backend
            .sentiment_quiz_add(Some("2024-01-06"), None, "ice", "up", "")
            .is_err()
    );
    assert!(
        backend
            .sentiment_quiz_add(Some("bad"), None, "ice", "up", "")
            .is_err()
    );
    assert!(
        backend
            .sentiment_quiz_add(Some("2024-01-05"), None, "invalid", "up", "")
            .is_err()
    );
    assert!(backend.phase_checkins(None, None).unwrap().is_empty());
    assert_eq!(
        backend.sentiment_quiz_list(Some(1)).unwrap()[0].id,
        second.record.id
    );
    assert!(backend.sentiment_quiz_list(Some(0)).unwrap().is_empty());
    assert!(backend.sentiment_quiz_list(Some(10001)).is_err());
    drop(backend);
    let mut backend =
        Backend::open_with_keys(app.path(), Box::<MemoryKeyStore>::default()).unwrap();
    let rows = backend.sentiment_quiz_list(None).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].note, "先保存依据");
    let connection = rusqlite::Connection::open(app.path().join("kdojo.sqlite")).unwrap();
    let columns: Vec<String> = connection
        .prepare("SELECT name FROM pragma_table_info('sentiment_quiz')")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(
        columns,
        ["id", "date", "phase", "forecast", "note", "created_at"]
    );
    assert!(connection.execute("INSERT INTO sentiment_quiz(date,phase,forecast,note,created_at) VALUES ('2024-01-05','ice','flat','','')", []).is_err());
    let shorter = self::store(5, 0);
    backend
        .set_settings(json!({ "dataDir": shorter.path() }))
        .unwrap();
    assert!(
        backend
            .sentiment_quiz_list(None)
            .unwrap()
            .iter()
            .all(|row| row.outcome.is_none())
    );
    assert_eq!(backend.sentiment_quiz_stats().unwrap().metrics.evaluated, 0);
    let changed = self::store(30, 0);
    backend
        .set_settings(json!({ "dataDir": changed.path() }))
        .unwrap();
    assert!(
        !backend.sentiment_quiz_list(None).unwrap()[1]
            .outcome
            .as_ref()
            .unwrap()
            .correct
    );
}

#[test]
fn blind_question_hides_dates_and_future_until_persisted_and_is_idempotent() {
    let store = store(25, 20);
    let app = tempfile::tempdir().unwrap();
    let mut backend =
        Backend::open_with_keys(app.path(), Box::<MemoryKeyStore>::default()).unwrap();
    backend
        .set_settings(json!({ "dataDir": store.path() }))
        .unwrap();
    let question = backend.sentiment_quiz_random().unwrap();
    let payload = serde_json::to_value(&question).unwrap();
    assert_eq!(payload.as_object().unwrap().len(), 2);
    assert_eq!(payload["history"].as_array().unwrap().len(), 20);
    for point in payload["history"].as_array().unwrap() {
        assert_eq!(
            point
                .as_object()
                .unwrap()
                .keys()
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["brokenRate", "maxBoard", "nLimitUp", "ydayLimitupRet"]
        );
    }
    assert!(!serde_json::to_string(&question).unwrap().contains("2024-"));
    assert!(
        backend
            .sentiment_quiz_add(None, Some("invalid"), "repair", "up", "")
            .is_err()
    );
    assert!(
        backend
            .sentiment_quiz_add(
                Some("2024-01-05"),
                Some(&question.quiz_id),
                "repair",
                "up",
                ""
            )
            .is_err()
    );
    let saved = backend
        .sentiment_quiz_add(None, Some(&question.quiz_id), "repair", "down", "检查未来")
        .unwrap();
    let reveal = saved.reveal.as_ref().unwrap();
    assert_eq!(reveal.anchor_index, 19);
    assert_eq!(reveal.window_data.len(), 25);
    assert_eq!(saved.record.date, reveal.window_data[19].date);
    assert!(saved.record.outcome.as_ref().unwrap().correct);
    assert_eq!(
        question.history[19].n_limit_up,
        reveal.window_data[19].n_limit_up
    );
    let retried = backend
        .sentiment_quiz_add(None, Some(&question.quiz_id), "repair", "down", "检查未来")
        .unwrap();
    assert_eq!(retried.record.id, saved.record.id);
    assert_eq!(backend.sentiment_quiz_stats().unwrap().total, 1);
    assert!(
        backend
            .sentiment_quiz_add(None, Some(&question.quiz_id), "repair", "up", "检查未来")
            .is_err()
    );
    backend.sentiment_quiz_random().unwrap();
    assert!(
        backend
            .sentiment_quiz_add(None, Some(&question.quiz_id), "repair", "down", "检查未来")
            .is_err()
    );
    let short = self::store(24, 20);
    backend
        .set_settings(json!({ "dataDir": short.path() }))
        .unwrap();
    assert!(backend.sentiment_quiz_random().is_err());
    let short_record = backend
        .sentiment_quiz_add(Some("2024-02-07"), None, "ice", "down", "末日")
        .unwrap();
    assert!(serde_json::to_value(short_record).unwrap()["outcome"].is_null());
    let stats: Value = serde_json::to_value(backend.sentiment_quiz_stats().unwrap()).unwrap();
    assert_eq!(stats["total"], 2);
}

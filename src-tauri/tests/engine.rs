use chrono::Datelike;
use duckdb::Connection;
use kdojo_lib::backend::Backend;
use kdojo_lib::engine::Engine;
use kdojo_lib::model::{BarsResponse, JournalInput};
use kdojo_lib::time::{day, local, timestamp};
use serde_json::{Value, json};
use std::path::Path;
use tempfile::TempDir;

struct Fixture {
    directory: TempDir,
}

impl Fixture {
    fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let store = directory.path();
        std::fs::create_dir_all(store.join("daily")).unwrap();
        std::fs::create_dir_all(store.join("daily_flags")).unwrap();
        std::fs::create_dir_all(store.join("minute/2024-01")).unwrap();
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch("CREATE TABLE source AS SELECT '600519.SH' AS code, CAST(stamp AS DATE) AS date,
            10.0::DOUBLE AS open,11.0::DOUBLE AS high,9.0::DOUBLE AS low,
            CASE WHEN stamp>'2024-01-02' THEN 12.0 ELSE 10.0 END::DOUBLE AS close,
            10.0::DOUBLE AS pre_close,100.0::DOUBLE AS volume,1000.0::DOUBLE AS amount,
            1.0::DOUBLE AS turnover,2.0::DOUBLE AS turnover_free,3.0::DOUBLE AS volume_ratio,
            4.0::DOUBLE AS pe,5.0::DOUBLE AS pe_ttm,6.0::DOUBLE AS pb,
            2000.0::DOUBLE AS total_mv,1000.0::DOUBLE AS circ_mv,0.0::DOUBLE AS pct_chg,
            CASE WHEN stamp<'2024-01-02' THEN 1.0 WHEN stamp='2024-01-02' THEN 2.0 ELSE 4.0 END::DOUBLE AS hfq
            FROM generate_series(TIMESTAMP '2023-01-02',TIMESTAMP '2024-03-08',INTERVAL 1 DAY) generated(stamp)
            WHERE isodow(stamp)<=5;
            INSERT INTO source SELECT '000001.SZ',date,open,high,low,close,pre_close,volume,amount,turnover,turnover_free,volume_ratio,pe,pe_ttm,pb,total_mv,circ_mv,pct_chg,hfq FROM source WHERE code='600519.SH' AND date<>'2024-01-03';
            CREATE TABLE flag_source AS SELECT code,date,11.0::DOUBLE AS limit_up,9.0::DOUBLE AS limit_down,
            (date='2024-01-02' OR day(date)%3=0) AS is_limit_up,true AS touched_up,false AS is_limit_down,
            (date<>'2024-01-02' AND day(date)%3<>0) AS broken,
            CASE WHEN date='2024-01-02' OR day(date)%3=0 THEN 2 ELSE 0 END::INTEGER AS board,false AS is_st,
            false AS first_board,false AS unlimited FROM source;
            CREATE TABLE mood AS SELECT date,2::BIGINT AS n_stocks,1::BIGINT AS n_up,1::BIGINT AS n_down,
            1::BIGINT AS n_limit_up,0::BIGINT AS n_limit_down,0::BIGINT AS n_broken,
            CASE WHEN date='2024-01-01' THEN 0.3 WHEN date='2024-01-03' THEN 0.4 ELSE 0.1 END::DOUBLE AS broken_rate,
            2::INTEGER AS max_board,'{\"2\":1}' AS board_ladder,1.0::DOUBLE AS yday_limitup_ret,
            2.0::DOUBLE AS yday_board_ret,1.0::DOUBLE AS total_amount FROM source WHERE code='600519.SH';
            CREATE TABLE minute_source AS SELECT stamp AS datetime,CAST(stamp AS DATE) AS date,
            1000::INTEGER AS open_cents,1100::INTEGER AS high_cents,900::INTEGER AS low_cents,1000::INTEGER AS close_cents,
            1.0::DOUBLE AS volume,1000.0::DOUBLE AS amount FROM (
            SELECT stamp FROM generate_series(TIMESTAMP '2024-01-02 09:30',TIMESTAMP '2024-01-02 11:30',INTERVAL 1 MINUTE) generated(stamp)
            UNION ALL SELECT stamp FROM generate_series(TIMESTAMP '2024-01-02 13:01',TIMESTAMP '2024-01-02 15:00',INTERVAL 1 MINUTE) generated(stamp)
            UNION ALL SELECT stamp FROM generate_series(TIMESTAMP '2024-01-03 09:30',TIMESTAMP '2024-01-03 11:30',INTERVAL 1 MINUTE) generated(stamp)
            UNION ALL SELECT stamp FROM generate_series(TIMESTAMP '2024-01-03 13:01',TIMESTAMP '2024-01-03 15:00',INTERVAL 1 MINUTE) generated(stamp)) times;").unwrap();
        for year in [2023, 2024] {
            copy(
                &connection,
                &format!("SELECT * FROM source WHERE year(date)={year} ORDER BY code,date"),
                &store.join(format!("daily/{year}.parquet")),
            );
            copy(
                &connection,
                &format!("SELECT * FROM flag_source WHERE year(date)={year} ORDER BY date,code"),
                &store.join(format!("daily_flags/{year}.parquet")),
            );
        }
        copy(
            &connection,
            "SELECT * FROM mood ORDER BY date",
            &store.join("sentiment.parquet"),
        );
        copy(
            &connection,
            "SELECT code,date,hfq FROM source ORDER BY code,date",
            &store.join("factors.parquet"),
        );
        copy(
            &connection,
            "SELECT '600519.SH' AS code,'贵州茅台' AS name UNION ALL SELECT '000001.SZ','平安银行'",
            &store.join("names.parquet"),
        );
        copy(
            &connection,
            "SELECT '600519.SH' AS code,'2024-01' AS month,DATE '2024-01-02' AS first,DATE '2024-01-03' AS last,482::BIGINT AS rows",
            &store.join("minute_index.parquet"),
        );
        copy(
            &connection,
            "SELECT * FROM minute_source ORDER BY datetime",
            &store.join("minute/2024-01/600519.SH.parquet"),
        );
        Self { directory }
    }

    fn engine(&self) -> Engine {
        Engine::open(self.directory.path()).unwrap()
    }

    fn backend(&self, app: &Path) -> Backend {
        let mut backend = Backend::open(app).unwrap();
        backend
            .set_settings(json!({"dataDir":self.directory.path()}))
            .unwrap();
        backend
    }

    fn remove_minute(&self, time: &str) {
        let path = self
            .directory
            .path()
            .join("minute/2024-01/600519.SH.parquet");
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(&format!("CREATE TABLE remaining AS SELECT * FROM read_parquet('{}') WHERE strftime(datetime,'%H:%M')<>'{time}'",path.display())).unwrap();
        copy(
            &connection,
            "SELECT * FROM remaining ORDER BY datetime",
            &path,
        );
    }
}

fn copy(connection: &Connection, query: &str, path: &Path) {
    connection
        .execute_batch(&format!(
            "COPY ({query}) TO '{}' (FORMAT PARQUET,COMPRESSION ZSTD)",
            path.display()
        ))
        .unwrap();
}

fn bars(engine: &mut Engine, period: &str, end: Value, limit: usize, adjust: &str) -> BarsResponse {
    engine
        .bars("600519.SH", period, Some(&end), Some(limit), Some(adjust))
        .unwrap()
}

fn rewrite(path: &Path, change: &str) {
    let connection = Connection::open_in_memory().unwrap();
    connection
        .execute_batch(&format!(
            "CREATE TABLE original AS SELECT * FROM read_parquet('{}'); {change}",
            path.display()
        ))
        .unwrap();
    copy(&connection, "SELECT * FROM original", path);
}

fn input(mode: &str, action: &str, time: Option<&str>, code: &str, date: &str) -> JournalInput {
    serde_json::from_value(
        json!({"mode":mode,"action":action,"stepTime":time,"code":code,"date":date,
        "stepDate":date,"confidence":4,"note":"测试","sentimentSnapshot":{"brokenRate":0.99}}),
    )
    .unwrap()
}

fn assert_fields(actual: &Value, expected: Value) {
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&actual[key], value, "{key}");
    }
}

#[test]
fn threshold_boundaries_recompute_historical_judgments() {
    let fixture = Fixture::new();
    let path = fixture.directory.path().join("daily/2024.parquet");
    let app = tempfile::tempdir().unwrap();
    for (price, expected) in [(10.05, false), (10.051, true)] {
        rewrite(
            &path,
            &format!("UPDATE original SET open={price},close={price} WHERE date='2024-01-03'"),
        );
        let mut backend = fixture.backend(app.path());
        for mode in ["daily", "minute"] {
            for action in ["buy", "hold", "sell", "flat", "watch"] {
                let entry = input(mode, action, Some("09:30"), "600519.SH", "2024-01-02");
                let id = backend.journal_add(entry).unwrap()["id"].as_i64().unwrap();
                let result = backend.journal_outcome(id).unwrap();
                let bullish = matches!(action, "buy" | "hold");
                assert_eq!(
                    result.correct,
                    Some(expected == bullish),
                    "{mode}/{action}/{price}"
                );
                assert_eq!(result.threshold_pct, Some(0.5));
                assert_eq!(result.scoring, "v3");
                assert_eq!(result.legacy_correct, Some(bullish));
                let comparison = if expected { 0.51 } else { 0.5 };
                assert_eq!(
                    result.signed_ret,
                    Some(if bullish { comparison } else { -comparison })
                );
            }
        }
    }
    let mut reopened = fixture.backend(app.path());
    assert_eq!(reopened.journal_outcome(1).unwrap().correct, Some(true));
    assert_eq!(reopened.journal_outcome(1).unwrap().signed_ret, Some(0.51));
}

#[test]
fn surge_start_is_first_minute_touch_and_ignores_later_outcomes() {
    let fixture = Fixture::new();
    let path = fixture
        .directory
        .path()
        .join("minute/2024-01/600519.SH.parquet");
    rewrite(&path, "UPDATE original SET high_cents=1049,close_cents=1000;
        UPDATE original SET high_cents=1050 WHERE strftime(datetime,'%H:%M')='10:07';
        UPDATE original SET high_cents=1100,close_cents=1100 WHERE strftime(datetime,'%H:%M')>'10:07'");
    let mut engine = fixture.engine();
    let quiz = engine
        .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
        .unwrap();
    assert_eq!(quiz.start_time.as_deref(), Some("10:07"));
    assert_eq!(
        engine
            .quiz(
                "minute",
                "relay_surge",
                Some("2024-01-03"),
                Some("2024-01-03")
            )
            .unwrap()
            .start_time
            .as_deref(),
        Some("10:07")
    );
    let prefix = bars(&mut engine, "1m", json!("2024-01-02 10:07"), 241, "none");
    assert!(
        prefix.bars[..prefix.bars.len() - 1]
            .iter()
            .all(|bar| bar.high < 10.5 && bar.close < 10.5)
    );
    assert_eq!(prefix.bars.last().unwrap().high, 10.5);
    rewrite(
        &path,
        "UPDATE original SET high_cents=1000,close_cents=900 WHERE strftime(datetime,'%H:%M')>'10:07'",
    );
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET is_limit_up=false,broken=true,board=0 WHERE date='2024-01-02'",
    );
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET close=9 WHERE date='2024-01-02'",
    );
    let mut changed = fixture.engine();
    assert_eq!(
        changed
            .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
            .unwrap()
            .start_time,
        quiz.start_time
    );
    rewrite(
        &path,
        "UPDATE original SET high_cents=1049,close_cents=1000;
        UPDATE original SET close_cents=1050 WHERE strftime(datetime,'%H:%M')='09:35'",
    );
    assert_eq!(
        fixture
            .engine()
            .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
            .unwrap()
            .start_time
            .as_deref(),
        Some("09:35")
    );
    rewrite(
        &path,
        "UPDATE original SET high_cents=1049,close_cents=1049",
    );
    assert!(
        fixture
            .engine()
            .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
            .is_err()
    );
    rewrite(&path, "UPDATE original SET high_cents=1100");
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET high=10.49",
    );
    assert!(
        fixture
            .engine()
            .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
            .is_err()
    );
}

fn intraday_snapshot(engine: &mut Engine, date: &str, time: &str) -> Value {
    let as_of = format!("{date} {time}:00");
    let end = json!(format!("{date} {time}"));
    json!({
        "minute": engine.bars("600519.SH", "1m", Some(&end), Some(241), Some("none")).unwrap(),
        "fiveMinute": engine.bars("600519.SH", "5m", Some(&end), Some(50), Some("none")).unwrap(),
        "daily": engine.bars("600519.SH", "1d", Some(&end), Some(60), Some("none")).unwrap(),
        "weekly": engine.bars("600519.SH", "1w", Some(&end), Some(10), Some("none")).unwrap(),
        "monthly": engine.bars("600519.SH", "1M", Some(&end), Some(5), Some("none")).unwrap(),
        "dayInfo": engine.day_info_visible("600519.SH", date, Some(&as_of)).unwrap(),
        "ladder": engine.ladder_visible(date, true, Some(&as_of)).unwrap(),
        "themes": engine.themes(date, Some(&as_of)).unwrap(),
        "sentiment": engine.sentiment_visible("2024-01-01", date, Some(&as_of)).unwrap(),
        "snapshot": engine.snapshot("minute", date)
    })
}

#[test]
fn intraday_responses_ignore_future_ohlc_flags_and_sentiment() {
    let fixture = Fixture::new();
    let minute_path = fixture
        .directory
        .path()
        .join("minute/2024-01/600519.SH.parquet");
    rewrite(
        &minute_path,
        "UPDATE original SET high_cents=1049,close_cents=1000;
        UPDATE original SET high_cents=1050 WHERE strftime(datetime,'%H:%M')='10:07'",
    );
    let mut engine = fixture.engine();
    let quiz = engine
        .quiz("minute", "surge5", Some("2024-01-02"), Some("2024-01-02"))
        .unwrap();
    let time = quiz.start_time.as_deref().unwrap();
    assert_eq!(time, "10:07");
    let at_start = intraday_snapshot(&mut engine, &quiz.date, time);
    let before_start = intraday_snapshot(&mut engine, &quiz.date, "10:06");
    for field in [
        "isLimitUp",
        "touchedUp",
        "broken",
        "board",
        "pctChg",
        "turnover",
        "turnoverFree",
        "volumeRatio",
        "pe",
        "peTtm",
        "pb",
        "totalMv",
        "circMv",
    ] {
        assert!(at_start["dayInfo"][field].is_null(), "{field}");
    }
    assert_eq!(at_start["dayInfo"]["preClose"], 10.);
    assert_eq!(at_start["dayInfo"]["limitUp"], 11.);
    assert!(at_start["ladder"].as_array().unwrap().is_empty());
    assert!(at_start["themes"].as_array().unwrap().is_empty());
    assert_eq!(at_start["sentiment"].as_array().unwrap().len(), 1);
    assert_eq!(at_start["sentiment"][0]["date"], "2024-01-01");
    assert_eq!(at_start["snapshot"]["date"], "2024-01-01");
    for period in ["daily", "weekly", "monthly"] {
        assert!(at_start[period]["bars"].as_array().unwrap().iter().all(|bar|
            bar["t"].as_i64().unwrap() < timestamp(day("2024-01-02").unwrap(), 0, 0)));
    }
    assert!(
        at_start["minute"]["bars"]
            .as_array()
            .unwrap()
            .iter()
            .all(|bar| bar["isLimitUp"].is_null() && bar["board"].is_null())
    );
    rewrite(
        &minute_path,
        "UPDATE original SET open_cents=2000,high_cents=3000,low_cents=1500,close_cents=2500,volume=9000,amount=999999 WHERE strftime(datetime,'%H:%M')>'10:07'",
    );
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET high=30,low=1,close=25,volume=9000,amount=999999,pct_chg=150,turnover=99,pe=500 WHERE date='2024-01-02'",
    );
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET is_limit_up=false,touched_up=true,broken=true,board=0 WHERE date='2024-01-02'",
    );
    rewrite(
        &fixture.directory.path().join("sentiment.parquet"),
        "UPDATE original SET n_limit_up=9000,n_broken=8000,broken_rate=0.9 WHERE date='2024-01-02'",
    );
    let mut changed = fixture.engine();
    assert_eq!(intraday_snapshot(&mut changed, &quiz.date, time), at_start);
    assert_eq!(
        intraday_snapshot(&mut changed, &quiz.date, "10:06"),
        before_start
    );
    let closed = changed
        .day_info_visible("600519.SH", &quiz.date, Some("2024-01-02 15:00:00"))
        .unwrap();
    assert_eq!(closed["pctChg"], 150.);
    assert_eq!(closed["broken"], true);
    assert_eq!(
        closed,
        changed
            .day_info_visible("600519.SH", &quiz.date, None)
            .unwrap()
    );
    assert!(
        changed
            .day_info_visible("600519.SH", "2024-01-03", Some("2024-01-02 10:07:00"))
            .is_err()
    );
    assert!(
        changed
            .day_info_visible("600519.SH", &quiz.date, Some("invalid"))
            .is_err()
    );
    assert!(
        changed
            .sentiment_visible(&quiz.date, &quiz.date, Some("2024-01-02 10:07:00"))
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        changed
            .sentiment_visible(&quiz.date, &quiz.date, Some("2024-01-02 15:00:00"))
            .unwrap()[0]
            .n_limit_up,
        9000
    );
}

#[test]
fn relay_uses_previous_market_day_and_legacy_pools_are_daily_only() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    for pool in ["limitup", "broken", "first_board", "board2plus"] {
        assert_eq!(
            engine.quiz("minute", pool, None, None).unwrap_err(),
            "该题池会泄漏当日结果，分时盲测请用冲高题/接力题"
        );
        assert!(
            engine
                .pool_baseline("minute", pool)
                .unwrap_err()
                .contains("泄漏")
        );
    }
    for pool in ["all", "relay", "relay_surge", "surge5"] {
        let quiz = engine
            .quiz("minute", pool, Some("2024-01-03"), Some("2024-01-03"))
            .unwrap();
        assert_eq!(quiz.start_time.as_deref(), Some("09:30"));
    }
    assert!(
        engine
            .quiz("minute", "relay", Some("2024-01-02"), Some("2024-01-02"))
            .is_err()
    );
    assert!(
        engine
            .quiz(
                "minute",
                "relay_surge",
                Some("2024-01-02"),
                Some("2024-01-02")
            )
            .is_err()
    );
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET first_board=true,is_limit_up=true,broken=true,board=2 WHERE date='2024-01-02'",
    );
    let mut engine = fixture.engine();
    for pool in ["all", "limitup", "broken", "first_board", "board2plus"] {
        let quiz = engine
            .quiz("daily", pool, Some("2024-01-02"), Some("2024-01-02"))
            .unwrap();
        assert_eq!(quiz.start_time, None);
        assert!(
            serde_json::to_value(quiz)
                .unwrap()
                .get("startTime")
                .is_none()
        );
    }
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "DELETE FROM original WHERE date='2024-01-02'",
    );
    assert!(
        fixture
            .engine()
            .quiz("minute", "relay", Some("2024-01-03"), Some("2024-01-03"))
            .is_err()
    );
}

#[test]
fn assessment_separates_all_special_legacy_and_free_and_filters() {
    let fixture = Fixture::new();
    let app = tempfile::tempdir().unwrap();
    let mut backend = fixture.backend(app.path());
    for (mode, pool) in [
        ("daily", "all"),
        ("minute", "all"),
        ("daily", "limitup"),
        ("minute", "surge5"),
        ("minute", "relay"),
        ("minute", "relay_surge"),
        ("minute", "limitup"),
        ("free", "all"),
    ] {
        let mut entry = input(mode, "buy", Some("09:30"), "600519.SH", "2024-01-02");
        entry.pool = Some(pool.into());
        backend.journal_add(entry).unwrap();
    }
    let stats = backend.journal_stats(None, None, None).unwrap();
    assert_eq!(stats.total.count, 8);
    assert_eq!(stats.assessment.comprehensive.evaluated, 2);
    assert_eq!(stats.assessment.comprehensive.accuracy, Some(0.5));
    assert_eq!(stats.assessment.comprehensive.baseline, Some(0.5));
    assert_eq!(stats.assessment.special.evaluated, 4);
    assert_eq!(stats.assessment.special.baseline, Some(0.75));
    assert_eq!(stats.by_pool["limitup"].count, 1);
    assert_eq!(stats.by_pool["limitup · 旧题池（含结果信息）"].count, 1);
    assert_eq!(stats.calibration[3].counts.baseline, stats.total.baseline);
    let filtered = backend
        .journal_stats(Some("minute"), Some("limitup"), None)
        .unwrap();
    assert_eq!(filtered.total.count, 1);
    assert_eq!(filtered.assessment.comprehensive.count, 0);
    assert_eq!(filtered.assessment.special.count, 0);
    let filtered = backend
        .journal_stats(Some("minute"), Some("relay"), None)
        .unwrap();
    assert_eq!(filtered.assessment.special.count, 1);
}

fn fillability_fixture() -> Fixture {
    let fixture = Fixture::new();
    let store = fixture.directory.path();
    rewrite(
        &store.join("daily/2024.parquet"),
        "UPDATE original SET open=10.5,close=11 WHERE date='2024-01-02';
        UPDATE original SET open=11.55,close=9 WHERE date='2024-01-03';",
    );
    rewrite(&store.join("daily_flags/2024.parquet"), "UPDATE original SET first_board=(code='600519.SH' AND date IN ('2024-01-01','2024-01-02')),
        limit_up=CASE date WHEN '2024-01-01' THEN 10.004 WHEN '2024-01-03' THEN 11.55 WHEN '2024-01-04' THEN 'NaN'::DOUBLE ELSE 11 END;
        DELETE FROM original WHERE date='2024-01-05';");
    rewrite(
        &store.join("minute/2024-01/600519.SH.parquet"),
        "UPDATE original SET open_cents=1100,amount=NULL WHERE datetime='2024-01-02 13:01'",
    );
    fixture
}

#[test]
fn unfilled_has_paper_prices_but_no_score_or_return() {
    let fixture = fillability_fixture();
    let app = tempfile::tempdir().unwrap();
    let mut backend = fixture.backend(app.path());
    let mut score = |mode, action, date, time| {
        let id = backend
            .journal_add(input(mode, action, time, "600519.SH", date))
            .unwrap()["id"]
            .as_i64()
            .unwrap();
        backend.journal_outcome(id).unwrap()
    };
    let deferred = score("daily", "hold", "2024-01-01", None);
    assert_eq!(
        (deferred.entry_rule, deferred.fillable),
        (Some("deferred_open"), Some(true))
    );
    assert_eq!(
        (
            deferred.entry_date.as_deref(),
            deferred.exit_date.as_deref()
        ),
        (Some("2024-01-02"), Some("2024-01-03"))
    );
    assert_eq!(
        (
            deferred.entry_price,
            deferred.exit_price,
            deferred.signed_ret
        ),
        (Some(10.5), Some(11.55), Some(10.))
    );
    let blocked = score("daily", "buy", "2024-01-02", None);
    let minute = score("minute", "hold", "2024-01-02", Some("11:30"));
    assert_eq!(minute.execution_time.as_deref(), Some("13:01"));
    for outcome in [blocked, minute] {
        assert!(outcome.available);
        assert_eq!(
            (outcome.entry_rule, outcome.fillable),
            (Some("unfilled"), Some(false))
        );
        assert_eq!(
            (
                outcome.correct,
                outcome.legacy_correct,
                outcome.signed_ret,
                outcome.entry_price
            ),
            (None, None, None, None)
        );
        assert_eq!(
            (outcome.next_open, outcome.next_close),
            (Some(11.55), Some(9.))
        );
        assert_eq!(outcome.next_open_ret, Some(5.));
    }
    let normal = score("daily", "buy", "2024-01-03", None);
    assert_eq!(
        (normal.entry_rule, normal.entry_price, normal.fillable),
        (Some("close"), Some(9.), Some(true))
    );
    assert!(!normal.limit_unknown);
    let stats = backend.journal_stats(None, None, None).unwrap();
    assert_eq!(
        (
            stats.total.count,
            stats.total.evaluated,
            stats.total.correct,
            stats.total.unfilled
        ),
        (4, 2, 2, 2)
    );
    assert_eq!(stats.total.accuracy, Some(1.));
    assert_eq!(
        stats.total.avg_bull_ret,
        Some((10. + normal.signed_ret.unwrap()) / 2. - 0.2)
    );
    assert_eq!(stats.calibration[3].counts.unfilled, 2);
    assert_eq!(stats.by_scoring["v3"].evaluated, 2);
    assert!(backend.mistakes_list(None).unwrap().is_empty());
}

#[test]
fn missing_limits_allow_entry_but_missing_calendar_exit_is_unavailable() {
    let fixture = fillability_fixture();
    let mut engine = fixture.engine();
    for date in ["2024-01-04", "2024-01-05"] {
        let outcome = engine
            .outcome(&input("daily", "buy", None, "600519.SH", date))
            .unwrap();
        assert!(outcome.limit_unknown);
        assert_eq!(
            (outcome.fillable, outcome.entry_rule),
            (Some(true), Some("close"))
        );
    }
    let bearish = engine
        .outcome(&input("daily", "watch", None, "600519.SH", "2024-01-02"))
        .unwrap();
    assert_eq!(
        (bearish.entry_rule, bearish.correct),
        (Some("close"), Some(true))
    );
    let no_exit = engine
        .outcome(&input("daily", "buy", None, "000001.SZ", "2024-01-01"))
        .unwrap();
    assert!(!no_exit.available);
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET limit_up=NULL WHERE date='2024-01-02'",
    );
    let unknown_deferred = fixture
        .engine()
        .outcome(&input("daily", "buy", None, "600519.SH", "2024-01-01"))
        .unwrap();
    assert!(unknown_deferred.limit_unknown);
    assert_eq!(unknown_deferred.entry_rule, Some("deferred_open"));
}

#[test]
fn market_baselines_exclude_sealed_entries_and_score_deferred_exits() {
    let fixture = fillability_fixture();
    let mut engine = fixture.engine();
    let daily = engine.pool_baseline("daily", "first_board").unwrap();
    assert_eq!(
        (daily.samples, daily.up_rate, daily.baseline),
        (1, Some(1.), Some(1.))
    );
    let minute = engine.pool_baseline("minute", "all").unwrap();
    assert_eq!(
        (minute.samples, minute.up_rate, minute.baseline),
        (1, Some(1.), Some(1.))
    );
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET open=10.5 WHERE date='2024-01-03'",
    );
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET limit_up=10.5 WHERE date='2024-01-03'",
    );
    let no_gain = fixture
        .engine()
        .pool_baseline("daily", "first_board")
        .unwrap();
    assert_eq!((no_gain.samples, no_gain.up_rate), (1, Some(0.)));
}

#[test]
fn minute_baseline_uses_previous_and_next_calendar_dates_across_years() {
    let fixture = Fixture::new();
    let root = fixture.directory.path();
    rewrite(
        &root.join("minute_index.parquet"),
        "UPDATE original SET month='2023-12',first=DATE '2023-12-29',last=DATE '2023-12-29'",
    );
    rewrite(
        &root.join("daily_flags/2023.parquet"),
        "UPDATE original SET is_limit_up=true WHERE date='2023-12-28'",
    );
    rewrite(
        &root.join("daily/2024.parquet"),
        "UPDATE original SET open=10.1 WHERE date='2024-01-01'",
    );
    let baseline = fixture.engine().pool_baseline("minute", "relay").unwrap();
    assert_eq!((baseline.samples, baseline.up_rate), (1, Some(1.)));
}

#[test]
fn pool_baselines_use_evaluable_market_days_and_cache_per_mode_pool() {
    let fixture = Fixture::new();
    for directory in ["daily", "daily_flags"] {
        rewrite(
            &fixture
                .directory
                .path()
                .join(format!("{directory}/2023.parquet")),
            "DELETE FROM original",
        );
        rewrite(
            &fixture
                .directory
                .path()
                .join(format!("{directory}/2024.parquet")),
            "DELETE FROM original WHERE date NOT BETWEEN '2024-01-01' AND '2024-01-04'",
        );
    }
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET open=10.1 WHERE date='2024-01-03';
        UPDATE original SET open=12 WHERE date='2024-01-04';
        INSERT INTO original SELECT * FROM original WHERE date='2024-01-02'",
    );
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET limit_up=13; INSERT INTO original SELECT * FROM original WHERE date='2024-01-02'",
    );
    let mut engine = fixture.engine();
    for (mode, pool, samples, rate) in [
        ("daily", "all", 4, Some(0.25)),
        ("daily", "limitup", 2, Some(0.5)),
        ("daily", "broken", 2, Some(0.)),
        ("daily", "first_board", 0, None),
        ("daily", "board2plus", 2, Some(0.5)),
        ("minute", "all", 2, Some(0.5)),
        ("minute", "surge5", 2, Some(0.5)),
        ("minute", "relay", 1, Some(0.)),
        ("minute", "relay_surge", 1, Some(0.)),
    ] {
        let baseline = engine.pool_baseline(mode, pool).unwrap();
        assert_eq!(baseline.samples, samples, "{mode}/{pool}");
        assert_eq!(baseline.up_rate, rate, "{mode}/{pool}");
        assert_eq!(baseline.baseline, rate.map(|rate| rate.max(1. - rate)));
        assert_eq!(engine.pool_baseline(mode, pool).unwrap(), baseline);
    }
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET close=10",
    );
    assert_eq!(
        engine.pool_baseline("daily", "all").unwrap().up_rate,
        Some(0.25)
    );
    assert_eq!(
        fixture
            .engine()
            .pool_baseline("daily", "all")
            .unwrap()
            .up_rate,
        Some(0.)
    );
    assert!(engine.pool_baseline("news", "all").is_err());
    assert!(engine.pool_baseline("daily", "surge5").is_err());
    assert!(engine.pool_baseline("minute", "invalid").is_err());
}

#[test]
fn pool_baseline_crosses_year_files_and_handles_missing_minute_coverage() {
    let fixture = Fixture::new();
    for directory in ["daily", "daily_flags"] {
        rewrite(
            &fixture
                .directory
                .path()
                .join(format!("{directory}/2023.parquet")),
            "DELETE FROM original WHERE date<>'2023-12-29'",
        );
        rewrite(
            &fixture
                .directory
                .path()
                .join(format!("{directory}/2024.parquet")),
            "DELETE FROM original WHERE date<>'2024-01-01'",
        );
    }
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET close=10.1",
    );
    std::fs::remove_file(fixture.directory.path().join("minute_index.parquet")).unwrap();
    let mut engine = fixture.engine();
    let daily = engine.pool_baseline("daily", "all").unwrap();
    assert_eq!(daily.samples, 2);
    assert_eq!(daily.up_rate, Some(1.));
    let minute = engine.pool_baseline("minute", "all").unwrap();
    assert_eq!(minute.samples, 0);
    assert_eq!(minute.up_rate, None);
    assert_eq!(minute.baseline, None);
}

#[test]
fn all_periods_and_adjustments_never_leak_future() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let end = timestamp(day("2024-01-03").unwrap(), 10, 17);
    for period in ["1m", "5m", "15m", "30m", "60m", "1d", "1w", "1M"] {
        for adjust in ["qfq", "hfq", "none"] {
            let response = bars(&mut engine, period, json!(end), 20, adjust);
            assert!(
                response.bars.iter().all(|bar| bar.t <= end),
                "{period}/{adjust}"
            );
            assert!(response.bars.windows(2).all(|pair| pair[0].t < pair[1].t));
        }
    }
    let response = bars(&mut engine, "1d", json!("2024-01-02 14:59"), 10, "none");
    assert_eq!(
        local(response.bars.last().unwrap().t)
            .unwrap()
            .date()
            .to_string(),
        "2024-01-01"
    );
}

#[test]
fn qfq_reference_is_last_returned_trading_day_not_latest_store_or_end() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let response = bars(&mut engine, "1d", json!("2024-01-02"), 3, "qfq");
    assert_eq!(response.bars.last().unwrap().close, 10.);
    assert_eq!(response.bars[0].close, 5.);
    assert_eq!(response.bars[0].limit_up, Some(5.5));
    assert_eq!(response.bars[0].pre_close, Some(5.));
    assert_eq!(response.bars[0].volume, 10000.);
    assert_eq!(response.bars[0].amount, 1_000_000.);
    let holiday = bars(&mut engine, "1d", json!("2023-12-31"), 1, "qfq");
    assert_eq!(holiday.bars[0].close, 10.);
    let hfq = bars(&mut engine, "1d", json!("2024-01-02"), 1, "hfq");
    assert_eq!(hfq.bars[0].close, 20.);
    let minute = bars(&mut engine, "1m", json!("2024-01-03"), 482, "qfq");
    assert_eq!(minute.bars[0].close, 5.);
    assert_eq!(minute.bars.last().unwrap().close, 10.);
    let replay = bars(&mut engine, "1m", json!("2024-01-02 15:00"), 241, "qfq");
    assert!(replay.bars.iter().all(|bar| bar.close == 10.));
    let previous_day = bars(&mut engine, "5m", json!("2024-01-03 09:33"), 1, "qfq");
    assert_eq!(
        local(previous_day.bars[0].t).unwrap().date().to_string(),
        "2024-01-02"
    );
    assert_eq!(previous_day.bars[0].close, 10.);
}

#[test]
fn missing_factors_only_block_bars_actually_returned() {
    let fixture = Fixture::new();
    let path = fixture.directory.path().join("daily/2024.parquet");
    rewrite(
        &path,
        "UPDATE original SET hfq=NULL WHERE date='2024-01-01'",
    );
    let mut engine = fixture.engine();
    assert_eq!(
        bars(&mut engine, "1d", json!("2024-01-02"), 1, "qfq").bars[0].close,
        10.
    );
    assert!(
        engine
            .bars(
                "600519.SH",
                "1d",
                Some(&json!("2024-01-02")),
                Some(2),
                Some("qfq")
            )
            .is_err()
    );
    assert_eq!(
        bars(&mut engine, "1d", json!("2024-01-02"), 2, "none")
            .bars
            .len(),
        2
    );
    rewrite(
        &path,
        "UPDATE original SET hfq=NULL WHERE date='2024-01-02'",
    );
    let mut missing = fixture.engine();
    assert!(
        missing
            .bars(
                "600519.SH",
                "1d",
                Some(&json!("2024-01-02")),
                Some(1),
                Some("qfq")
            )
            .is_err()
    );
    assert!(
        missing
            .bars(
                "600519.SH",
                "1m",
                Some(&json!("2024-01-02")),
                Some(241),
                Some("hfq")
            )
            .is_err()
    );
}

#[test]
fn undefined_limit_prices_become_null_without_recalculating_flags() {
    let fixture = Fixture::new();
    rewrite(
        &fixture.directory.path().join("daily_flags/2024.parquet"),
        "UPDATE original SET limit_up='NaN'::DOUBLE,limit_down='NaN'::DOUBLE WHERE date='2024-01-02'",
    );
    let mut engine = fixture.engine();
    let info = engine.day_info("600519.SH", "2024-01-02").unwrap();
    let serialized = serde_json::to_value(info).unwrap();
    assert_eq!(serialized["limitUp"], Value::Null);
    assert_eq!(serialized["limitDown"], Value::Null);
    assert_eq!(serialized["isLimitUp"], true);
    assert_eq!(serialized["board"], 2);
}

#[test]
fn stats_use_all_four_sentiment_buckets_including_unknown() {
    let fixture = Fixture::new();
    rewrite(
        &fixture.directory.path().join("sentiment.parquet"),
        "DELETE FROM original WHERE date='2024-01-04'",
    );
    let app = tempfile::tempdir().unwrap();
    let mut backend = fixture.backend(app.path());
    for (date, action, mode) in [
        ("2024-01-01", "buy", "daily"),
        ("2024-01-02", "buy", "daily"),
        ("2024-01-03", "flat", "daily"),
        ("2024-01-04", "flat", "free"),
    ] {
        backend
            .journal_add(input(mode, action, None, "600519.SH", date))
            .unwrap();
    }
    let stats = backend.journal_stats(None, None, None).unwrap();
    assert_eq!(stats.by_sentiment.len(), 4);
    assert_eq!(stats.by_sentiment["未知"].count, 1);
    assert_eq!(stats.by_sentiment["炸板率≥40%"].count, 1);
    assert_eq!(stats.total.accuracy, Some(0.75));
}

#[test]
fn five_and_sixty_minute_auction_and_lunch_boundaries() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let five = bars(&mut engine, "5m", json!("2024-01-02"), 100, "none");
    assert_eq!(five.bars.len(), 48);
    assert_eq!(
        local(five.bars[0].t).unwrap().format("%H:%M").to_string(),
        "09:35"
    );
    assert_eq!(five.bars[0].volume, 600.);
    assert_eq!(five.bars[0].amount, 6000.);
    assert_eq!(
        local(five.bars[23].t).unwrap().format("%H:%M").to_string(),
        "11:30"
    );
    assert_eq!(
        local(five.bars[24].t).unwrap().format("%H:%M").to_string(),
        "13:05"
    );
    assert_eq!(five.bars[24].volume, 500.);
    let partial = bars(&mut engine, "5m", json!("2024-01-02 09:39"), 100, "none");
    assert_eq!(partial.bars.len(), 1);
    let hour = bars(&mut engine, "60m", json!("2024-01-02"), 100, "none");
    let labels: Vec<_> = hour
        .bars
        .iter()
        .map(|bar| local(bar.t).unwrap().format("%H:%M").to_string())
        .collect();
    assert_eq!(labels, ["10:30", "11:30", "14:00", "15:00"]);
    assert_eq!(hour.bars[0].volume, 6100.);
    assert!(hour.bars[1..].iter().all(|bar| bar.volume == 6000.));
    let minute = bars(&mut engine, "1m", json!("2024-01-02"), 241, "none");
    assert_eq!(minute.bars.len(), 241);
    let serialized = serde_json::to_value(&minute.bars[0]).unwrap();
    assert_eq!(serialized.as_object().unwrap().len(), 7);
}

#[test]
fn weekly_monthly_ohlc_units_and_forming_periods() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let weekly = bars(&mut engine, "1w", json!("2024-01-05"), 2, "none");
    assert_eq!(
        local(weekly.bars[0].t).unwrap().date().to_string(),
        "2023-12-25"
    );
    assert_eq!(weekly.bars[1].open, 10.);
    assert_eq!(weekly.bars[1].close, 12.);
    assert_eq!(weekly.bars[1].volume, 50000.);
    assert_eq!(weekly.bars[1].amount, 5_000_000.);
    assert_eq!(weekly.bars[1].turnover, Some(5.));
    let month = bars(&mut engine, "1M", json!("2024-01-31"), 1, "none");
    assert_eq!(month.bars[0].volume, 230000.);
    assert_eq!(month.bars[0].amount, 23_000_000.);
    let partial = bars(&mut engine, "1w", json!("2024-01-02"), 1, "qfq");
    assert_eq!(partial.bars[0].open, 5.);
    assert_eq!(partial.bars[0].close, 10.);
    assert_eq!(partial.bars[0].high, 11.);
    assert_eq!(partial.bars[0].pre_close, Some(5.));
    assert_eq!(partial.bars[0].volume, 20000.);
    assert_eq!(partial.bars[0].amount, 2_000_000.);
    assert_eq!(
        local(partial.bars[0].t).unwrap().date().to_string(),
        "2024-01-01"
    );
}

#[test]
fn wednesday_end_only_aggregates_monday_through_wednesday() {
    let fixture = Fixture::new();
    rewrite(
        &fixture.directory.path().join("daily/2024.parquet"),
        "UPDATE original SET open=12,high=15,low=8,close=13,volume=200,amount=2000 WHERE date='2024-01-02';
         UPDATE original SET open=14,high=16,low=7,close=15,volume=300,amount=3000 WHERE date='2024-01-03';
         UPDATE original SET open=900,high=9999,low=0.01,close=999,volume=9999,amount=9999,hfq=NULL WHERE date>'2024-01-03'",
    );
    let mut engine = fixture.engine();
    for period in ["1w", "1M"] {
        for (adjust, expected) in [
            ("none", (10., 16., 7., 15.)),
            ("qfq", (2.5, 16., 2.25, 15.)),
            ("hfq", (10., 64., 9., 60.)),
        ] {
            let response = bars(&mut engine, period, json!("2024-01-03"), 2, adjust);
            let partial = response.bars.last().unwrap();
            assert_eq!(partial.t, timestamp(day("2024-01-01").unwrap(), 15, 0));
            assert_eq!(
                (partial.open, partial.high, partial.low, partial.close),
                expected,
                "{period}/{adjust}"
            );
            assert_eq!(partial.volume, 60000.);
            assert_eq!(partial.amount, 6_000_000.);
            assert_eq!(partial.turnover, Some(3.));
        }
        let intraday = bars(&mut engine, period, json!("2024-01-03 14:59"), 1, "none");
        let partial = &intraday.bars[0];
        assert_eq!(
            (partial.open, partial.high, partial.low, partial.close),
            (10., 15., 8., 13.)
        );
        assert_eq!(partial.volume, 30000.);
        assert_eq!(partial.amount, 3_000_000.);
        let suspended = engine
            .bars(
                "000001.SZ",
                period,
                Some(&json!("2024-01-03")),
                Some(1),
                Some("qfq"),
            )
            .unwrap();
        assert_eq!(suspended.bars[0].open, 5.);
        assert_eq!(suspended.bars[0].close, 13.);
        assert_eq!(suspended.bars[0].volume, 30000.);
    }
}

#[test]
fn weekly_monthly_pagination_matches_all_bars_without_duplicate_periods() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    for period in ["1w", "1M"] {
        let all = bars(&mut engine, period, json!("2024-01-17"), 5000, "none");
        assert!(!all.has_more);
        let mut end = json!("2024-01-17");
        for (index, expected) in all.bars.rchunks(2).enumerate() {
            let page = bars(&mut engine, period, end, 2, "none");
            assert_eq!(
                serde_json::to_value(&page.bars).unwrap(),
                serde_json::to_value(expected).unwrap(),
                "{period} page {index}"
            );
            assert_eq!(page.has_more, (index + 1) * 2 < all.bars.len());
            end = json!(page.bars[0].t - 1);
        }
    }
}

#[test]
fn pagination_and_validation() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let recent = bars(&mut engine, "1d", json!("2024-01-02"), 5, "none");
    assert!(recent.has_more);
    let older = bars(&mut engine, "1d", json!(recent.bars[0].t - 1), 5, "none");
    assert!(older.bars.last().unwrap().t < recent.bars[0].t);
    let all = bars(&mut engine, "1d", json!("2024-03-08"), 5000, "none");
    assert!(!all.has_more);
    for period in ["1w", "1M", "5m"] {
        let recent = bars(&mut engine, period, json!("2024-01-03"), 1, "none");
        let previous = bars(&mut engine, period, json!(recent.bars[0].t - 1), 1, "none");
        assert!(previous.bars[0].t < recent.bars[0].t);
        if period == "1w" {
            assert!(
                local(previous.bars[0].t).unwrap().date().iso_week()
                    != local(recent.bars[0].t).unwrap().date().iso_week()
            );
        }
        if period == "1M" {
            assert_ne!(
                local(previous.bars[0].t)
                    .unwrap()
                    .format("%Y-%m")
                    .to_string(),
                local(recent.bars[0].t).unwrap().format("%Y-%m").to_string()
            );
        }
    }
    assert!(engine.bars("../passwd", "1d", None, None, None).is_err());
    assert!(engine.bars("600519.SH", "2d", None, None, None).is_err());
    assert!(
        engine
            .bars("600519.SH", "1d", None, Some(5001), None)
            .is_err()
    );
    assert!(
        engine
            .bars("600519.SH", "1d", Some(&json!("invalid")), None, None)
            .is_err()
    );
    assert!(engine.sentiment("2024-01-02", "2024-01-01").is_err());
    assert_eq!(engine.search("茅台", None).unwrap()[0].code, "600519.SH");
}

#[test]
fn iso_week_crossing_year_does_not_leak_or_duplicate_the_future_part() {
    let fixture = Fixture::new();
    let store = fixture.directory.path();
    let connection = Connection::open_in_memory().unwrap();
    connection.execute_batch(&format!("CREATE TABLE baseline AS SELECT * FROM read_parquet('{}') WHERE code='600519.SH' ORDER BY date LIMIT 1;
        CREATE TABLE baseline_flag AS SELECT * FROM read_parquet('{}') WHERE code='600519.SH' ORDER BY date LIMIT 1;",store.join("daily/2023.parquet").display(),store.join("daily_flags/2023.parquet").display())).unwrap();
    copy(
        &connection,
        "SELECT * REPLACE(DATE '2018-12-28' AS date) FROM baseline UNION ALL SELECT * REPLACE(DATE '2018-12-31' AS date) FROM baseline",
        &store.join("daily/2018.parquet"),
    );
    copy(
        &connection,
        "SELECT * REPLACE(DATE '2018-12-28' AS date) FROM baseline_flag UNION ALL SELECT * REPLACE(DATE '2018-12-31' AS date) FROM baseline_flag",
        &store.join("daily_flags/2018.parquet"),
    );
    copy(
        &connection,
        "SELECT * REPLACE(DATE '2019-01-02' AS date,111111.0 AS high,4.0 AS hfq) FROM baseline",
        &store.join("daily/2019.parquet"),
    );
    copy(
        &connection,
        "SELECT * REPLACE(DATE '2019-01-02' AS date) FROM baseline_flag",
        &store.join("daily_flags/2019.parquet"),
    );
    let mut engine = fixture.engine();
    let partial = bars(&mut engine, "1w", json!("2018-12-31"), 1, "qfq");
    assert_eq!(
        local(partial.bars[0].t).unwrap().date().to_string(),
        "2018-12-31"
    );
    assert_eq!(partial.bars[0].high, 11.);
    assert_eq!(partial.bars[0].volume, 10000.);
    let week = bars(&mut engine, "1w", json!("2019-01-02"), 1, "none");
    assert_eq!(week.bars[0].t, partial.bars[0].t);
    assert_eq!(week.bars[0].high, 111111.);
    assert_eq!(week.bars[0].volume, 20000.);
    let older = bars(&mut engine, "1w", json!(week.bars[0].t - 1), 1, "none");
    assert_eq!(
        local(older.bars[0].t).unwrap().date().to_string(),
        "2018-12-28"
    );
}

#[test]
fn day_info_flags_ladder_sentiment_and_market_value_are_preserved() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let info = engine.day_info("600519.SH", "2024-01-02").unwrap();
    assert_eq!(info.limit_up, Some(11.));
    assert_eq!(info.limit_down, Some(9.));
    assert!(info.is_limit_up && info.touched_up);
    assert_eq!(info.board, 2);
    assert_eq!(info.total_mv, Some(20_000_000.));
    assert_eq!(info.circ_mv, Some(10_000_000.));
    let daily = bars(&mut engine, "1d", json!("2024-01-02"), 1, "none");
    assert_eq!(daily.bars[0].board, Some(2));
    assert_eq!(daily.bars[0].is_limit_up, Some(true));
    let ladder = engine.ladder("2024-01-02").unwrap();
    assert_eq!(ladder.len(), 2);
    assert_eq!(ladder[0].amount, Some(1_000_000.));
    assert_eq!(ladder[0].circ_mv, Some(10_000_000.));
    assert_eq!(
        engine.sentiment("2024-01-02", "2024-01-02").unwrap()[0].total_amount,
        100_000_000.
    );
}

#[test]
fn outcome_matches_python_for_every_mode_action_and_zero_return() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    for mode in ["daily", "minute", "free"] {
        for action in ["buy", "hold", "sell", "flat"] {
            let entry = input(mode, action, Some("09:30"), "600519.SH", "2024-01-02");
            engine.validate_entry(&entry).unwrap();
            let outcome = engine.outcome(&entry).unwrap();
            assert!(outcome.available);
            assert!((outcome.next_close_ret.unwrap() - 20.).abs() < 1e-10);
            assert_eq!(outcome.next_open_ret, Some(0.));
            let bullish = action == "buy" || action == "hold";
            assert_eq!(
                outcome.correct,
                Some(if mode == "minute" { !bullish } else { bullish })
            );
            assert_eq!(
                outcome.execution_time,
                if mode == "minute" {
                    Some("09:31".into())
                } else {
                    None
                }
            );
        }
    }
    let lunch = engine
        .outcome(&input(
            "minute",
            "buy",
            Some("11:30"),
            "600519.SH",
            "2024-01-02",
        ))
        .unwrap();
    assert_eq!(lunch.execution_time, Some("13:01".into()));
    assert!(
        !engine
            .outcome(&input(
                "minute",
                "buy",
                Some("15:00"),
                "600519.SH",
                "2024-01-02"
            ))
            .unwrap()
            .available
    );
    assert!(
        !engine
            .outcome(&input("daily", "buy", None, "000001.SZ", "2024-01-02"))
            .unwrap()
            .available
    );
    assert!(
        !engine
            .outcome(&input("daily", "buy", None, "600519.SH", "2024-03-08"))
            .unwrap()
            .available
    );
}

#[test]
fn missing_next_minute_is_not_filled_and_invalid_cursor_is_rejected() {
    let fixture = Fixture::new();
    fixture.remove_minute("09:31");
    let mut engine = fixture.engine();
    assert!(
        !engine
            .outcome(&input(
                "minute",
                "buy",
                Some("09:30"),
                "600519.SH",
                "2024-01-02"
            ))
            .unwrap()
            .available
    );
    assert!(
        engine
            .validate_entry(&input(
                "minute",
                "buy",
                Some("12:30"),
                "600519.SH",
                "2024-01-02"
            ))
            .is_err()
    );
}

#[test]
fn journal_snapshots_stats_denominators_and_sqlite_persistence() {
    let fixture = Fixture::new();
    let app = tempfile::tempdir().unwrap();
    let mut backend = fixture.backend(app.path());
    for entry in [
        input("daily", "buy", None, "600519.SH", "2024-01-02"),
        input("minute", "buy", Some("09:30"), "600519.SH", "2024-01-02"),
        input("minute", "buy", Some("15:00"), "600519.SH", "2024-01-02"),
        input("free", "flat", None, "000001.SZ", "2024-01-02"),
    ] {
        backend.journal_add(entry).unwrap();
    }
    let journal = backend.journal_list(None).unwrap();
    assert_eq!(
        journal[1].stored.sentiment_snapshot.as_ref().unwrap().date,
        "2024-01-01"
    );
    assert_eq!(
        journal[3].stored.sentiment_snapshot.as_ref().unwrap().date,
        "2024-01-02"
    );
    assert_eq!(
        journal[1]
            .stored
            .sentiment_snapshot
            .as_ref()
            .unwrap()
            .broken_rate,
        Some(0.3)
    );
    let stats = backend.journal_stats(None, None, None).unwrap();
    assert_eq!(
        (
            stats.total.count,
            stats.total.evaluated,
            stats.total.correct
        ),
        (4, 2, 1)
    );
    assert_eq!(stats.total.accuracy, Some(0.5));
    assert_eq!(stats.by_sentiment["炸板率20%-40%"].count, 2);
    assert_eq!(stats.by_mode["free"].accuracy, None);
    let drawing = json!({"overlays":[{"id":"abc","points":[1,2]}],"nested":null});
    assert_eq!(
        backend.drawings_save("600519.SH", drawing.clone()).unwrap(),
        drawing
    );
    backend
        .watchlist_set(vec!["600519.SH".into(), "600519.SH".into()])
        .unwrap();
    backend.set_settings(json!({"theme":"light"})).unwrap();
    drop(backend);
    let mut reopened = Backend::open(app.path()).unwrap();
    assert_eq!(reopened.get_settings().unwrap().theme, "light");
    assert_eq!(reopened.drawings_get("600519.SH").unwrap(), drawing);
    assert_eq!(reopened.watchlist_get().unwrap().len(), 1);
    assert_eq!(
        reopened
            .journal_stats(None, None, None)
            .unwrap()
            .total
            .count,
        4
    );
    assert_eq!(
        reopened.journal_delete(journal[0].id).unwrap(),
        json!({"ok":true})
    );
    assert_eq!(
        reopened.journal_delete(journal[0].id).unwrap(),
        json!({"ok":false})
    );
    assert!(!fixture.directory.path().join("kdojo.sqlite").exists());
    assert!(!fixture.directory.path().join("journal.sqlite").exists());
}

#[test]
fn old_journal_payloads_migrate_and_new_training_fields_round_trip() {
    let fixture = Fixture::new();
    let app = tempfile::tempdir().unwrap();
    let database = rusqlite::Connection::open(app.path().join("kdojo.sqlite")).unwrap();
    database.execute_batch("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE journal (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE drawings (code TEXT PRIMARY KEY, data TEXT NOT NULL);
        PRAGMA user_version=1;").unwrap();
    let legacy = json!({"mode":"daily","code":"600519.SH","date":"2024-01-02",
        "stepDate":"2024-01-02","action":"buy","confidence":4,"sentimentSnapshot":null});
    database
        .execute(
            "INSERT INTO journal(created_at,payload) VALUES (?,?)",
            rusqlite::params!["2024-01-02T00:00:00.000Z", legacy.to_string()],
        )
        .unwrap();
    drop(database);
    let mut backend = fixture.backend(app.path());
    let legacy_rows = backend.journal_list(None).unwrap();
    let old = &legacy_rows[0].stored.entry;
    assert!(old.pool.is_none());
    assert!(old.tags.is_none());
    assert!(old.sentiment_phase.is_none());
    assert!(old.role.is_none());
    assert!(legacy_rows[0].outcome.available);
    let mut extended = legacy;
    extended["pool"] = json!("limitup");
    extended["tags"] = json!(["stage3", "自定义标签", "stage3"]);
    extended["sentimentPhase"] = json!("repair");
    extended["role"] = json!("leader");
    backend
        .journal_add(serde_json::from_value(extended.clone()).unwrap())
        .unwrap();
    backend
        .phase_checkin("2024-01-02", "ice", "迁移后可打卡")
        .unwrap();
    drop(backend);
    let mut reopened = Backend::open(app.path()).unwrap();
    let rows = serde_json::to_value(reopened.journal_list(None).unwrap()).unwrap();
    assert_eq!(rows.as_array().unwrap().len(), 2);
    for field in ["pool", "tags", "sentimentPhase", "role"] {
        assert_eq!(rows[0][field], extended[field]);
        assert!(rows[1].get(field).is_none());
    }
    assert_eq!(reopened.phase_checkins(None, None).unwrap().len(), 1);
    assert_eq!(
        reopened
            .journal_stats(None, None, None)
            .unwrap()
            .total
            .count,
        2
    );
    for field in ["pool", "sentimentPhase", "role"] {
        let mut invalid = extended.clone();
        invalid[field] = json!("invalid");
        assert!(
            reopened
                .journal_add(serde_json::from_value(invalid).unwrap())
                .is_err()
        );
    }
    for field in ["pool", "tags", "sentimentPhase", "role"] {
        extended[field] = Value::Null;
    }
    reopened
        .journal_add(serde_json::from_value(extended).unwrap())
        .unwrap();
}

#[test]
fn training_stats_group_correct_and_unavailable_outcomes_and_filter_created_dates() {
    let fixture = Fixture::new();
    let app = tempfile::tempdir().unwrap();
    let mut backend = fixture.backend(app.path());
    let database = rusqlite::Connection::open(app.path().join("kdojo.sqlite")).unwrap();
    for (mode, action, confidence, pool, phase, role, date, time, created) in [
        (
            "daily",
            "buy",
            5,
            Some("limitup"),
            Some("repair"),
            "leader",
            "2024-01-02",
            None,
            "2025-01-31T23:59:59.999Z",
        ),
        (
            "daily",
            "flat",
            1,
            Some("limitup"),
            Some("ebb"),
            "follower",
            "2024-01-02",
            None,
            "2025-02-01T00:00:00.000Z",
        ),
        (
            "minute",
            "buy",
            2,
            Some("broken"),
            Some("ice"),
            "laggard",
            "2024-01-02",
            Some("15:00"),
            "2025-02-15T12:00:00.000Z",
        ),
        (
            "free",
            "flat",
            3,
            None,
            None,
            "unknown",
            "2024-01-03",
            None,
            "2025-02-28T12:00:00.000Z",
        ),
        (
            "daily",
            "hold",
            4,
            Some("board2plus"),
            Some("climax"),
            "leader",
            "2024-03-08",
            None,
            "2025-03-01T12:00:00.000Z",
        ),
        (
            "daily",
            "buy",
            4,
            Some("first_board"),
            Some("ice"),
            "follower",
            "2024-01-02",
            None,
            "2025-03-02T12:00:00.000Z",
        ),
    ] {
        let mut entry = input(mode, action, time, "600519.SH", date);
        entry.confidence = confidence;
        entry.pool = pool.map(str::to_owned);
        entry.sentiment_phase = phase.map(str::to_owned);
        entry.role = Some(role.into());
        let id = backend.journal_add(entry).unwrap()["id"].as_i64().unwrap();
        database
            .execute(
                "UPDATE journal SET created_at=? WHERE id=?",
                rusqlite::params![created, id],
            )
            .unwrap();
    }
    let stats = serde_json::to_value(backend.journal_stats(None, None, None).unwrap()).unwrap();
    assert_fields(
        &stats["total"],
        json!({"count":6,"evaluated":4,"correct":3,"accuracy":0.75}),
    );
    assert_eq!(stats["byConfidence"].as_object().unwrap().len(), 5);
    assert_fields(
        &stats["byConfidence"]["4"],
        json!({"count":2,"evaluated":1,"correct":1,"accuracy":1.0}),
    );
    assert_fields(
        &stats["byPool"]["limitup"],
        json!({"count":2,"evaluated":2,"correct":1,"accuracy":0.5}),
    );
    assert_fields(
        &stats["byPool"]["broken · 旧题池（含结果信息）"],
        json!({"count":1,"evaluated":0,"correct":0,"accuracy":null}),
    );
    assert_eq!(stats["byPool"].as_object().unwrap().len(), 4);
    assert_fields(
        &stats["byPhase"]["ice"],
        json!({"count":2,"evaluated":1,"correct":1,"accuracy":1.0}),
    );
    assert_eq!(stats["byPhase"]["repair"]["correct"], 1);
    assert_eq!(stats["byPhase"]["ebb"]["accuracy"], 0.0);
    assert_eq!(stats["byPhase"]["climax"]["accuracy"], Value::Null);
    assert_eq!(stats["byPhase"].as_object().unwrap().len(), 4);
    assert_eq!(stats["byRole"]["leader"]["accuracy"], 1.0);
    assert_eq!(stats["byRole"]["follower"]["accuracy"], 0.5);
    assert_eq!(stats["byRole"]["laggard"]["accuracy"], Value::Null);
    assert_eq!(stats["byRole"]["unknown"]["correct"], 1);
    assert_eq!(stats["byMonth"]["2025-01"]["count"], 1);
    assert_fields(
        &stats["byMonth"]["2025-02"],
        json!({"count":3,"evaluated":2,"correct":1,"accuracy":0.5}),
    );
    assert_eq!(stats["byMonth"]["2025-03"]["count"], 2);
    assert_eq!(stats["byMonth"].as_object().unwrap().len(), 3);
    let filtered = serde_json::to_value(
        backend
            .journal_stats(Some("daily"), Some("limitup"), Some("2025-02-01"))
            .unwrap(),
    )
    .unwrap();
    assert_fields(
        &filtered["total"],
        json!({"count":1,"evaluated":1,"correct":0,"accuracy":0.0}),
    );
    for group in [
        "byMode",
        "byAction",
        "bySentiment",
        "byPool",
        "byPhase",
        "byRole",
        "byMonth",
    ] {
        assert_eq!(filtered[group].as_object().unwrap().len(), 1);
        assert_eq!(
            filtered[group]
                .as_object()
                .unwrap()
                .values()
                .next()
                .unwrap(),
            &filtered["total"]
        );
    }
    assert_fields(
        &filtered["byConfidence"]["5"],
        json!({"count":0,"evaluated":0,"correct":0,"accuracy":null}),
    );
    assert_eq!(
        backend
            .journal_stats(None, None, Some("2025-02-01"))
            .unwrap()
            .total
            .count,
        5
    );
    assert_eq!(
        backend
            .journal_stats(Some("minute"), None, None)
            .unwrap()
            .total
            .evaluated,
        0
    );
    assert_eq!(
        backend
            .journal_stats(None, Some("limitup"), None)
            .unwrap()
            .total
            .count,
        2
    );
    assert_eq!(
        backend
            .journal_stats(None, Some("all"), None)
            .unwrap()
            .total
            .count,
        0
    );
    assert_eq!(
        backend
            .journal_stats(None, None, Some("2025-04-01"))
            .unwrap()
            .total
            .count,
        0
    );
    assert!(backend.journal_stats(Some("invalid"), None, None).is_err());
    assert!(backend.journal_stats(None, Some("invalid"), None).is_err());
    assert!(
        backend
            .journal_stats(None, None, Some("2025-02-30"))
            .is_err()
    );
}

#[test]
fn training_progress_accepts_arbitrary_json_and_persists_without_a_store() {
    let app = tempfile::tempdir().unwrap();
    let mut backend = Backend::open(app.path()).unwrap();
    assert_eq!(backend.training_get().unwrap(), json!({}));
    let stats = backend.journal_stats(None, None, None).unwrap();
    assert_eq!(stats.total.count, 0);
    assert_eq!(stats.by_confidence.len(), 5);
    for data in [
        json!({"stage2":{"tasks":[true,false]},"custom":null}),
        json!([1, "自由字段"]),
        json!(true),
        json!(42),
        json!("训练"),
        Value::Null,
    ] {
        assert_eq!(backend.training_set(data.clone()).unwrap(), data);
        drop(backend);
        backend = Backend::open(app.path()).unwrap();
        assert_eq!(backend.training_get().unwrap(), data);
    }
}

#[test]
fn phase_checkins_overwrite_persist_and_filter_inclusive_dates() {
    let app = tempfile::tempdir().unwrap();
    let backend = Backend::open(app.path()).unwrap();
    assert!(backend.phase_checkins(None, None).unwrap().is_empty());
    assert_eq!(
        backend.phase_checkin("2024-01-03", "ice", "初判").unwrap(),
        json!({"ok":true})
    );
    backend.phase_checkin("2024-01-02", "ebb", "退潮").unwrap();
    backend
        .phase_checkin("2024-01-04", "climax", "高潮")
        .unwrap();
    let database = rusqlite::Connection::open(app.path().join("kdojo.sqlite")).unwrap();
    database.execute("UPDATE phase_checkins SET created_at='2000-01-01T00:00:00.000Z' WHERE date='2024-01-03'", []).unwrap();
    backend
        .phase_checkin("2024-01-03", "repair", "修复，保留原文\n第二行")
        .unwrap();
    assert!(
        backend
            .phase_checkin("2024-02-30", "ice", "无效日期")
            .is_err()
    );
    assert!(
        backend
            .phase_checkin("2024-01-05", "invalid", "无效阶段")
            .is_err()
    );
    drop(backend);
    let reopened = Backend::open(app.path()).unwrap();
    let checkins = reopened.phase_checkins(None, None).unwrap();
    assert_eq!(
        checkins
            .iter()
            .map(|row| row.date.as_str())
            .collect::<Vec<_>>(),
        ["2024-01-02", "2024-01-03", "2024-01-04"]
    );
    assert_eq!(checkins[1].phase, "repair");
    assert_eq!(checkins[1].note, "修复，保留原文\n第二行");
    assert_ne!(checkins[1].created_at, "2000-01-01T00:00:00.000Z");
    assert!(chrono::DateTime::parse_from_rfc3339(&checkins[1].created_at).is_ok());
    assert!(serde_json::to_value(&checkins[1]).unwrap()["createdAt"].is_string());
    assert_eq!(
        reopened
            .phase_checkins(Some("2024-01-03"), Some("2024-01-03"))
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        reopened
            .phase_checkins(Some("2024-01-03"), None)
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        reopened
            .phase_checkins(None, Some("2024-01-03"))
            .unwrap()
            .len(),
        2
    );
    assert!(
        reopened
            .phase_checkins(Some("2025-01-01"), None)
            .unwrap()
            .is_empty()
    );
    assert!(
        reopened
            .phase_checkins(Some("2024-01-04"), Some("2024-01-02"))
            .is_err()
    );
    assert!(reopened.phase_checkins(Some("invalid"), None).is_err());
    assert!(reopened.phase_checkins(None, Some("2024-02-30")).is_err());
}

#[test]
fn sentiment_overview_aggregates_iso_weeks_months_and_nullable_metrics() {
    let fixture = Fixture::new();
    rewrite(&fixture.directory.path().join("sentiment.parquet"),
        "CREATE TABLE selected(date DATE, n_limit_up BIGINT, n_limit_down BIGINT, broken_rate DOUBLE, max_board INTEGER, yday_limitup_ret DOUBLE);
        INSERT INTO selected VALUES ('2020-12-31',10,2,0.2,2,1.0),('2021-01-01',30,4,NULL,5,NULL),('2021-01-04',8,6,0.6,3,3.0),('2021-02-01',4,0,NULL,1,NULL),('2021-02-02',8,2,'NaN',4,'NaN');
        CREATE TABLE template AS SELECT * FROM original LIMIT 1;
        DELETE FROM original;
        INSERT INTO original SELECT selected.date,template.n_stocks,template.n_up,template.n_down,selected.n_limit_up,selected.n_limit_down,template.n_broken,selected.broken_rate,selected.max_board,template.board_ladder,selected.yday_limitup_ret,template.yday_board_ret,template.total_amount FROM selected CROSS JOIN template;");
    let engine = fixture.engine();
    let weeks = serde_json::to_value(engine.sentiment_overview("week").unwrap()).unwrap();
    assert_eq!(
        weeks,
        json!([
            {"start":"2020-12-31","end":"2021-01-01","nLimitUpAvg":20.0,"nLimitDownAvg":3.0,"brokenRateAvg":0.2,"maxBoardMax":5,"ydayLimitupRetAvg":1.0},
            {"start":"2021-01-04","end":"2021-01-04","nLimitUpAvg":8.0,"nLimitDownAvg":6.0,"brokenRateAvg":0.6,"maxBoardMax":3,"ydayLimitupRetAvg":3.0},
            {"start":"2021-02-01","end":"2021-02-02","nLimitUpAvg":6.0,"nLimitDownAvg":1.0,"brokenRateAvg":null,"maxBoardMax":4,"ydayLimitupRetAvg":null}
        ])
    );
    let months = serde_json::to_value(engine.sentiment_overview("month").unwrap()).unwrap();
    assert_eq!(
        months,
        json!([
            {"start":"2020-12-31","end":"2020-12-31","nLimitUpAvg":10.0,"nLimitDownAvg":2.0,"brokenRateAvg":0.2,"maxBoardMax":2,"ydayLimitupRetAvg":1.0},
            {"start":"2021-01-01","end":"2021-01-04","nLimitUpAvg":19.0,"nLimitDownAvg":5.0,"brokenRateAvg":0.6,"maxBoardMax":5,"ydayLimitupRetAvg":3.0},
            {"start":"2021-02-01","end":"2021-02-02","nLimitUpAvg":6.0,"nLimitDownAvg":1.0,"brokenRateAvg":null,"maxBoardMax":4,"ydayLimitupRetAvg":null}
        ])
    );
    assert_eq!(
        engine.sentiment("2020-12-31", "2021-02-02").unwrap().len(),
        5
    );
    assert!(engine.sentiment_overview("day").is_err());
}

#[test]
fn quiz_length_pool_and_real_minute_requirements() {
    let fixture = Fixture::new();
    let mut engine = fixture.engine();
    let quiz = engine
        .quiz(
            "daily",
            "board2plus",
            Some("2024-01-02"),
            Some("2024-01-02"),
        )
        .unwrap();
    assert_eq!(quiz.date, "2024-01-02");
    assert!(
        engine
            .quiz("daily", "all", Some("2023-01-02"), Some("2023-01-02"))
            .is_err()
    );
    assert!(
        engine
            .quiz("daily", "all", Some("2024-03-08"), Some("2024-03-08"))
            .is_err()
    );
    assert!(engine.quiz("daily", "first_board", None, None).is_err());
    let minute = engine.quiz("minute", "all", None, None).unwrap();
    assert_eq!(minute.code, "600519.SH");
    assert!(minute.date == "2024-01-02" || minute.date == "2024-01-03");
    std::fs::remove_file(
        fixture
            .directory
            .path()
            .join("minute/2024-01/600519.SH.parquet"),
    )
    .unwrap();
    let mut missing = fixture.engine();
    assert!(missing.quiz("minute", "all", None, None).is_err());
}

#[test]
fn settings_validation_is_atomic_and_daily_only_store_is_supported() {
    let fixture = Fixture::new();
    std::fs::remove_file(fixture.directory.path().join("minute_index.parquet")).unwrap();
    std::fs::remove_file(fixture.directory.path().join("names.parquet")).unwrap();
    let app = tempfile::tempdir().unwrap();
    let mut backend = Backend::open(app.path()).unwrap();
    assert_eq!(backend.engine().err().unwrap(), "数据目录未设置");
    assert!(
        backend
            .set_settings(json!({"dataDir":app.path(),"theme":"light"}))
            .is_err()
    );
    assert_eq!(backend.get_settings().unwrap().theme, "dark");
    backend
        .set_settings(json!({"dataDir":fixture.directory.path()}))
        .unwrap();
    assert!(backend.engine().unwrap().meta().minute_range.is_none());
    assert_eq!(
        backend.engine().unwrap().search("600519", None).unwrap()[0].name,
        "600519.SH"
    );
    backend.set_settings(json!({"dataDir":null})).unwrap();
    assert_eq!(backend.get_settings().unwrap().data_dir, None);
}

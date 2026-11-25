use chrono::Datelike;
use duckdb::Connection;
use fupan_lib::backend::Backend;
use fupan_lib::engine::Engine;
use fupan_lib::model::{BarsResponse, JournalInput};
use fupan_lib::time::{day, local, timestamp};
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
    let stats = backend.journal_stats().unwrap();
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
    let stats = backend.journal_stats().unwrap();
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
    assert_eq!(reopened.journal_stats().unwrap().total.count, 4);
    assert_eq!(
        reopened.journal_delete(journal[0].id).unwrap(),
        json!({"ok":true})
    );
    assert_eq!(
        reopened.journal_delete(journal[0].id).unwrap(),
        json!({"ok":false})
    );
    assert!(!fixture.directory.path().join("fupan.sqlite").exists());
    assert!(!fixture.directory.path().join("journal.sqlite").exists());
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

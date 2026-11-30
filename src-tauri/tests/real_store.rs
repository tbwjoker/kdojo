use duckdb::{Connection, params};
use kdojo_lib::engine::{Engine, THRESHOLD_PCT};
use kdojo_lib::time::{day, timestamp};
use serde_json::json;
use std::path::Path;

#[test]
#[ignore = "需要通过 FUPAN_STORE 指定只读真实数据目录"]
fn real_fillability_comparison() {
    let store = std::env::var("FUPAN_STORE").expect("请设置 FUPAN_STORE");
    let root = Path::new(&store);
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("SET threads=4; SET memory_limit='3GB'; SET temp_directory='' ")
        .unwrap();
    let mut engine = Engine::open(root).unwrap();
    for (mode, pool, flag_date) in [
        ("daily", "limitup", "date"),
        ("minute", "relay", "previous_date"),
    ] {
        let mut query = db.prepare(&format!("WITH calendar AS (SELECT date,lag(date) OVER (ORDER BY date) AS previous_date,
                lead(date) OVER (ORDER BY date) AS next_date FROM read_parquet($1)),
            daily AS (SELECT code,date,open,close FROM read_parquet($2))
            SELECT flags.code, calendar.date::VARCHAR, current.close, following.close, following.open
            FROM calendar JOIN read_parquet($3) flags ON flags.date=calendar.{flag_date} AND flags.is_limit_up
            JOIN daily current ON current.code=flags.code AND current.date=calendar.date
            JOIN daily following ON following.code=flags.code AND following.date=calendar.next_date
            WHERE calendar.date BETWEEN DATE '2026-11-02' AND DATE '2026-11-20'
            ORDER BY hash(flags.code,calendar.date), flags.code,calendar.date LIMIT 128")).unwrap();
        let candidates = query
            .query_map(
                params![
                    root.join("sentiment.parquet").to_str(),
                    root.join("daily/2026.parquet").to_str(),
                    root.join("daily_flags/2026.parquet").to_str()
                ],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, f64>(2)?,
                        row.get::<_, f64>(3)?,
                        row.get::<_, f64>(4)?,
                    ))
                },
            )
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        let (mut old_up, mut new_up, mut old_count, mut filled, mut unfilled) = (0, 0, 0, 0, 0);
        let sampled = candidates.len();
        for (code, date, close, next_close, next_open) in candidates {
            let input =
                serde_json::from_value(json!({"mode":mode,"code":code,"date":date,"stepDate":date,
                "stepTime":"09:30","action":"buy","confidence":3}))
                .unwrap();
            let outcome = engine.outcome(&input).unwrap();
            let old_prices = if mode == "minute" {
                let minute = root
                    .join("minute")
                    .join(&date[..7])
                    .join(format!("{code}.parquet"));
                let open: Option<f64> = if minute.is_file() {
                    db.query_row("SELECT first(open_cents)/100.0 FROM read_parquet(?) WHERE datetime=CAST(? AS TIMESTAMP)",
                        params![minute.to_str(),format!("{date} 09:31:00")], |row| row.get(0)).unwrap()
                } else {
                    None
                };
                open.map(|price| (price, next_open))
            } else {
                Some((close, next_close))
            };
            if let Some((entry, exit)) = old_prices {
                let ret = ((exit / entry - 1.) * 1e12).round() / 1e10;
                if mode == "minute" {
                    assert_eq!(outcome.next_open_ret, Some(ret));
                }
                old_count += 1;
                old_up += usize::from(ret > THRESHOLD_PCT);
            }
            if outcome.fillable == Some(false) {
                unfilled += 1;
            }
            if let Some(ret) = outcome.signed_ret {
                filled += 1;
                new_up += usize::from(ret > THRESHOLD_PCT);
            }
        }
        assert!(filled > 0 && old_count >= filled + unfilled);
        println!(
            "{mode}/{pool}: old={old_up}/{old_count} ({:.2}%), new={new_up}/{filled} ({:.2}%), unfilled={unfilled}/{} ({:.2}%), unavailable={}",
            100. * old_up as f64 / old_count as f64,
            100. * new_up as f64 / filled as f64,
            filled + unfilled,
            100. * unfilled as f64 / (filled + unfilled) as f64,
            sampled - filled - unfilled
        );
    }
}

#[test]
#[ignore = "需要通过 FUPAN_STORE 指定只读真实数据目录"]
fn real_pool_baselines() {
    let store = std::env::var("FUPAN_STORE").expect("请设置 FUPAN_STORE");
    for (mode, pool) in [
        ("daily", "all"),
        ("daily", "limitup"),
        ("daily", "broken"),
        ("daily", "first_board"),
        ("daily", "board2plus"),
        ("minute", "all"),
        ("minute", "surge5"),
        ("minute", "relay"),
        ("minute", "relay_surge"),
    ] {
        let mut engine = Engine::open(Path::new(&store)).unwrap();
        let start = std::time::Instant::now();
        let baseline = engine.pool_baseline(mode, pool).unwrap();
        let elapsed = start.elapsed();
        let cached_start = std::time::Instant::now();
        assert_eq!(engine.pool_baseline(mode, pool).unwrap(), baseline);
        println!(
            "{mode}/{pool}: {} cold_ms={:.3} cached_ms={:.3}",
            serde_json::to_string(&baseline).unwrap(),
            elapsed.as_secs_f64() * 1000.,
            cached_start.elapsed().as_secs_f64() * 1000.
        );
        assert!(baseline.samples > 0);
        assert!(
            baseline
                .up_rate
                .is_some_and(|rate| (0.0..=1.0).contains(&rate))
        );
        assert!(
            baseline
                .baseline
                .is_some_and(|rate| (0.5..=1.0).contains(&rate))
        );
        if mode == "daily" {
            assert!(baseline.samples <= 200_000);
        }
        assert!(
            elapsed.as_secs_f64() < 3.,
            "{mode}/{pool} 超过 3 秒：{elapsed:?}"
        );
    }
}

#[test]
#[ignore = "需要通过 FUPAN_STORE 指定只读真实数据目录"]
fn real_minute_quiz_starts() {
    let store = std::env::var("FUPAN_STORE").expect("请设置 FUPAN_STORE");
    let mut engine = Engine::open(Path::new(&store)).unwrap();
    let end = engine.meta().minute_range.unwrap()[1].clone();
    for pool in ["all", "surge5", "relay", "relay_surge"] {
        let quiz = engine.quiz("minute", pool, Some(&end), Some(&end)).unwrap();
        if matches!(pool, "surge5" | "relay_surge") {
            let previous_close = engine
                .day_info(&quiz.code, &quiz.date)
                .unwrap()
                .pre_close
                .unwrap();
            let bars = engine
                .bars(
                    &quiz.code,
                    "1m",
                    Some(&json!(quiz.date)),
                    Some(241),
                    Some("none"),
                )
                .unwrap();
            let start = timestamp(day(&quiz.date).unwrap(), 0, 0);
            let first = bars
                .bars
                .iter()
                .find(|bar| {
                    bar.t >= start
                        && (bar.high >= previous_close * 1.05 || bar.close >= previous_close * 1.05)
                })
                .unwrap();
            assert_eq!(
                quiz.start_time.as_deref(),
                Some(
                    kdojo_lib::time::local(first.t)
                        .unwrap()
                        .format("%H:%M")
                        .to_string()
                        .as_str()
                )
            );
        } else {
            assert_eq!(quiz.start_time.as_deref(), Some("09:30"));
        }
        if matches!(pool, "relay" | "relay_surge") {
            let start = (day(&quiz.date).unwrap() - chrono::Duration::days(30)).to_string();
            let dates = engine.trading_days(&start, &quiz.date).unwrap();
            assert!(
                engine
                    .day_info(&quiz.code, &dates[dates.len() - 2])
                    .unwrap()
                    .is_limit_up
            );
        }
        println!("{pool}: {}", serde_json::to_string(&quiz).unwrap());
    }
}

#[test]
#[ignore = "需要通过 FUPAN_STORE 指定只读真实数据目录"]
fn real_limitup_ipo_and_replay_reference() {
    let store = std::env::var("FUPAN_STORE").expect("请设置 FUPAN_STORE");
    let mut engine = Engine::open(Path::new(&store)).unwrap();
    let end = json!("2020-08-24");
    let bars = engine
        .bars("300313.SZ", "1d", Some(&end), Some(3), Some("none"))
        .unwrap();
    let last = bars.bars.last().unwrap();
    assert_eq!(last.close, 9.31);
    assert_eq!(last.limit_up, Some(9.31));
    assert_eq!(last.is_limit_up, Some(true));
    assert_eq!(last.board, Some(4));
    assert!(
        bars.bars
            .iter()
            .all(|bar| bar.t <= timestamp(day("2020-08-24").unwrap(), 15, 0))
    );
    let end = json!("2026-11-20");
    let ipo = engine
        .bars("688827.SH", "1d", Some(&end), Some(20), Some("none"))
        .unwrap();
    assert!(ipo.bars[..5].iter().all(|bar| bar.limit_up.is_none()));
    assert!(ipo.bars[5].limit_up.is_some());
    assert!(
        engine
            .bars(
                "688827.SH",
                "1d",
                Some(&json!("2026-11-10")),
                Some(1),
                Some("qfq")
            )
            .is_err()
    );
    let minute = engine
        .bars(
            "600519.SH",
            "1m",
            Some(&json!("2024-02-08")),
            Some(241),
            Some("qfq"),
        )
        .unwrap();
    let unadjusted = engine
        .bars(
            "600519.SH",
            "1m",
            Some(&json!("2024-02-08")),
            Some(241),
            Some("none"),
        )
        .unwrap();
    assert_eq!(minute.bars.len(), 241);
    assert_eq!(
        minute.bars.last().unwrap().close,
        unadjusted.bars.last().unwrap().close
    );
}

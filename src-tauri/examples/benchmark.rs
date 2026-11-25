use fupan_lib::engine::Engine;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().collect();
    if arguments.len() != 2 {
        return Err("用法：benchmark /path/to/store".into());
    }
    let started = Instant::now();
    let engine = Engine::open(Path::new(&arguments[1]))?;
    let startup_ms = started.elapsed().as_secs_f64() * 1000.;
    drop(engine);
    let requests = [
        ("1d", "2026-11-20", 500),
        ("1m", "2024-02-08", 241),
        ("5m", "2026-11-20", 2000),
        ("15m", "2026-11-20", 500),
        ("30m", "2026-11-20", 500),
        ("60m", "2026-11-20", 500),
        ("1w", "2026-11-20", 500),
        ("1M", "2026-11-20", 250),
    ];
    let mut results = Vec::new();
    for (period, end, limit) in requests {
        let mut engine = Engine::open(Path::new(&arguments[1]))?;
        let end = json!(end);
        let mut timings = Vec::new();
        let mut count = 0;
        for attempt in 0..12 {
            let started = Instant::now();
            let response =
                engine.bars("600519.SH", period, Some(&end), Some(limit), Some("qfq"))?;
            let encoded = serde_json::to_vec(&response).map_err(|error| error.to_string())?;
            std::hint::black_box(encoded);
            timings.push(started.elapsed().as_secs_f64() * 1000.);
            count = response.bars.len();
            if attempt == 0 {
                std::hint::black_box(&response);
            }
        }
        let cold = timings[0];
        let maximum = timings.iter().copied().fold(0.0, f64::max);
        timings.remove(0);
        timings.sort_by(f64::total_cmp);
        results.push(json!({"code":"600519.SH","period":period,"end":end,"limit":limit,"adjust":"qfq", "bars":count,
            "firstMs":cold,"warmMedianMs":timings[timings.len()/2],"maxMs":maximum}));
    }
    println!(
        "{}",
        serde_json::to_string_pretty(
            &json!({"startupMs":startup_ms,"includesJsonEncoding":true,"freshEnginePerPeriod":true,"osCacheCleared":false,"requests":results})
        )
        .map_err(|error| error.to_string())?
    );
    Ok(())
}

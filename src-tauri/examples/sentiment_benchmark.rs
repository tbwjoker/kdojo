use kdojo_lib::engine::Engine;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

fn main() -> Result<(), String> {
    let store = std::env::args_os()
        .nth(1)
        .ok_or("用法：sentiment_benchmark /path/to/store")?;
    let started = Instant::now();
    let engine = Engine::open(Path::new(&store))?;
    let startup_ms = started.elapsed().as_secs_f64() * 1000.;
    let mut results = Vec::new();
    for bucket in ["week", "month"] {
        let mut timings = Vec::new();
        let mut count = 0;
        let mut example = None;
        for attempt in 0..101 {
            let started = Instant::now();
            let response = engine.sentiment_overview(bucket)?;
            let encoded = serde_json::to_vec(&response).map_err(|error| error.to_string())?;
            std::hint::black_box(encoded);
            timings.push(started.elapsed().as_secs_f64() * 1000.);
            count = response.len();
            if attempt == 0 {
                example = response.into_iter().next();
            }
        }
        let first_ms = timings.remove(0);
        timings.sort_by(f64::total_cmp);
        results.push(json!({"bucket":bucket,"buckets":count,"firstMs":first_ms,
            "warmMedianMs":timings[50],"warmP95Ms":timings[94],"maxMs":timings[99].max(first_ms),"example":example}));
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&json!({"startupMs":startup_ms,
        "includesJsonEncoding":true,"iterationsPerBucket":101,"requests":results}))
        .map_err(|error| error.to_string())?
    );
    Ok(())
}

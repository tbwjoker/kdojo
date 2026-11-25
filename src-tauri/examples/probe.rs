use kdojo_lib::backend::Backend;
use serde_json::{Value, json};
use std::io::Read;
use std::path::Path;

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().collect();
    if arguments.len() != 2 {
        return Err("用法：probe /path/to/store < requests.json".into());
    }
    let temporary = tempfile::tempdir().map_err(|error| error.to_string())?;
    let mut backend = Backend::open(temporary.path())?;
    backend.set_settings(json!({"dataDir":Path::new(&arguments[1])}))?;
    let mut text = String::new();
    std::io::stdin()
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    let requests: Vec<Value> = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    let mut responses = Vec::new();
    for request in requests {
        let command = request["command"].as_str().ok_or("缺少 command")?;
        let string = |key: &str| request[key].as_str().ok_or_else(|| format!("缺少 {key}"));
        let response = match command {
            "get_bars" => serde_json::to_value(
                backend.engine()?.bars(
                    string("code")?,
                    string("period")?,
                    request.get("end"),
                    request
                        .get("limit")
                        .and_then(|value| value.as_u64())
                        .map(|value| value as usize),
                    request.get("adjust").and_then(|value| value.as_str()),
                )?,
            )
            .map_err(|error| error.to_string())?,
            "get_day_info" => serde_json::to_value(backend.engine()?.day_info_visible(
                string("code")?,
                string("date")?,
                request.get("asOf").and_then(Value::as_str),
            )?)
            .map_err(|error| error.to_string())?,
            "get_sentiment" => serde_json::to_value(backend.engine()?.sentiment_visible(
                string("start")?,
                string("end")?,
                request.get("asOf").and_then(Value::as_str),
            )?)
            .map_err(|error| error.to_string())?,
            "get_sentiment_overview" => {
                serde_json::to_value(backend.engine()?.sentiment_overview(string("bucket")?)?)
                    .map_err(|error| error.to_string())?
            }
            "get_ladder" => serde_json::to_value(backend.engine()?.ladder(string("date")?)?)
                .map_err(|error| error.to_string())?,
            "pool_baseline" => serde_json::to_value(
                backend
                    .engine()?
                    .pool_baseline(string("mode")?, string("pool")?)?,
            )
            .map_err(|error| error.to_string())?,
            "random_quiz" => serde_json::to_value(backend.engine()?.quiz(
                string("mode")?,
                string("pool")?,
                request.get("start").and_then(Value::as_str),
                request.get("end").and_then(Value::as_str),
            )?)
            .map_err(|error| error.to_string())?,
            "journal_add" => backend.journal_add(
                serde_json::from_value(request["entry"].clone())
                    .map_err(|error| error.to_string())?,
            )?,
            "journal_outcome" => serde_json::to_value(
                backend.journal_outcome(request["id"].as_i64().ok_or("缺少 id")?)?,
            )
            .map_err(|error| error.to_string())?,
            "journal_stats" => serde_json::to_value(backend.journal_stats(
                request.get("mode").and_then(Value::as_str),
                request.get("pool").and_then(Value::as_str),
                request.get("since").and_then(Value::as_str),
            )?)
            .map_err(|error| error.to_string())?,
            _ => return Err("不支持的探测命令".into()),
        };
        responses.push(response);
    }
    println!(
        "{}",
        serde_json::to_string(&responses).map_err(|error| error.to_string())?
    );
    Ok(())
}

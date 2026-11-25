use chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, TimeZone, Timelike};
use serde_json::Value;

pub fn day(value: &str) -> Result<NaiveDate, String> {
    if value.len() != 10 {
        return Err("日期格式应为 YYYY-MM-DD".into());
    }
    NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| "日期格式应为 YYYY-MM-DD".into())
}

pub fn timestamp(date: NaiveDate, hour: u32, minute: u32) -> i64 {
    date.and_hms_opt(hour, minute, 0)
        .expect("内部交易时间有效")
        .and_utc()
        .timestamp_millis()
        - 28_800_000
}

pub fn local(timestamp: i64) -> Result<NaiveDateTime, String> {
    DateTime::from_timestamp_millis(timestamp)
        .map(|time| {
            time.with_timezone(&FixedOffset::east_opt(28_800).expect("北京时间有效"))
                .naive_local()
        })
        .ok_or_else(|| "时间戳超出有效范围".into())
}

pub fn cutoff(value: Option<&Value>) -> Result<i64, String> {
    let Some(value) = value else {
        return Ok(i64::MAX);
    };
    if let Some(timestamp) = value.as_i64() {
        local(timestamp)?;
        return Ok(timestamp);
    }
    let text = value.as_str().ok_or("end 应为日期、日期时间或毫秒时间戳")?;
    if text.len() == 10 {
        return Ok(timestamp(day(text)?, 23, 59) + 59_999);
    }
    if let Ok(date_time) = NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M") {
        return Ok(FixedOffset::east_opt(28_800)
            .expect("北京时间有效")
            .from_local_datetime(&date_time)
            .single()
            .expect("北京时间没有夏令时")
            .timestamp_millis());
    }
    if let Ok(date_time) = DateTime::parse_from_rfc3339(text) {
        return Ok(date_time.timestamp_millis());
    }
    Err("end 格式应为 YYYY-MM-DD、YYYY-MM-DD HH:MM 或毫秒时间戳".into())
}

pub fn minute_bucket(timestamp: i64, period: u32) -> Option<i64> {
    let time = local(timestamp).ok()?;
    let clock = time.hour() * 60 + time.minute();
    let start = match clock {
        570..=690 => 570,
        781..=900 => 780,
        _ => return None,
    };
    let offset = (clock - start).max(1);
    let end = start + offset.div_ceil(period) * period;
    Some(self::timestamp(time.date(), end / 60, end % 60))
}

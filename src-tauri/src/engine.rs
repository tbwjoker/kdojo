use crate::model::*;
use crate::time::{cutoff, day, local, minute_bucket, timestamp};
use chrono::{Datelike, Duration, NaiveDate, NaiveTime};
use duckdb::{Connection, params};
use rand::{SeedableRng, rngs::StdRng, seq::SliceRandom};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub type Result<T> = std::result::Result<T, String>;

pub const THRESHOLD_PCT: f64 = 0.5;
const LIMIT_TOLERANCE: f64 = 0.005;

fn at_limit(price: f64, limit: Option<f64>) -> bool {
    limit.is_some_and(|limit| price >= limit - LIMIT_TOLERANCE)
}

fn return_pct(exit: f64, entry: f64) -> f64 {
    ((exit / entry - 1.) * 1e12).round() / 1e10
}

pub(crate) fn legacy_minute_pool(pool: &str) -> bool {
    matches!(pool, "limitup" | "broken" | "first_board" | "board2plus")
}

fn pool_condition(mode: &str, pool: &str) -> Result<&'static str> {
    valid_pool(pool)?;
    match (mode, pool) {
        ("daily" | "minute", "all") => Ok("true"),
        ("daily", "limitup") => Ok("is_limit_up"),
        ("daily", "broken") => Ok("broken"),
        ("daily", "first_board") => Ok("first_board"),
        ("daily", "board2plus") => Ok("board>=2"),
        ("minute", "surge5") => Ok("pre_close>0 AND high>=pre_close*1.05"),
        ("minute", "relay") => Ok("previous_limit_up"),
        ("minute", "relay_surge") => {
            Ok("previous_limit_up AND pre_close>0 AND high>=pre_close*1.05")
        }
        ("minute", _) => Err("该题池会泄漏当日结果，分时盲测请用冲高题/接力题".into()),
        ("daily", _) => Err("日线模式不支持该题池".into()),
        _ => Err("题目模式应为 daily 或 minute".into()),
    }
}

pub fn data_error(error: impl std::fmt::Display) -> String {
    format!("读取本地数据失败：{error}")
}

pub fn valid_code(code: &str) -> Result<()> {
    if code.len() != 9
        || !code.as_bytes()[..6].iter().all(u8::is_ascii_digit)
        || !matches!(&code[6..], ".SH" | ".SZ" | ".BJ")
    {
        return Err("股票代码格式应为 600519.SH、000001.SZ 或六位代码.BJ".into());
    }
    Ok(())
}

pub(crate) fn valid_pool(pool: &str) -> Result<()> {
    if matches!(
        pool,
        "all"
            | "limitup"
            | "broken"
            | "first_board"
            | "board2plus"
            | "surge5"
            | "relay"
            | "relay_surge"
    ) {
        Ok(())
    } else {
        Err("不支持的题池".into())
    }
}

pub(crate) fn valid_phase(phase: &str) -> Result<()> {
    if matches!(phase, "ice" | "repair" | "climax" | "ebb") {
        Ok(())
    } else {
        Err("情绪阶段应为 ice、repair、climax 或 ebb".into())
    }
}

fn quoted(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "''"))
}

fn parquet_files(directory: &Path) -> Result<Vec<PathBuf>> {
    if !directory.is_dir() {
        return Ok(Vec::new());
    }
    let mut files = std::fs::read_dir(directory)
        .map_err(data_error)?
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<std::io::Result<Vec<_>>>()
        .map_err(data_error)?;
    files.retain(|path| {
        path.is_file()
            && path
                .extension()
                .is_some_and(|extension| extension == "parquet")
    });
    files.sort();
    Ok(files)
}

fn finite(row: &duckdb::Row<'_>, index: usize) -> duckdb::Result<Option<f64>> {
    Ok(row
        .get::<_, Option<f64>>(index)?
        .filter(|value| value.is_finite()))
}

#[derive(Clone, Debug)]
struct DailyRecord {
    bar: Bar,
    info: DayInfo,
    hfq: Option<f64>,
}

#[derive(Clone)]
struct MonthIndex {
    month: String,
    first: String,
    last: String,
}

pub struct Engine {
    pub(crate) connection: Connection,
    store: PathBuf,
    daily_files: Vec<PathBuf>,
    symbols: BTreeMap<String, Symbol>,
    sentiments: BTreeMap<String, Sentiment>,
    minute_index: HashMap<String, Vec<MonthIndex>>,
    meta: Meta,
    daily_cache: HashMap<(String, PathBuf), Arc<Vec<DailyRecord>>>,
    minute_cache: HashMap<(String, String), Arc<Vec<Bar>>>,
    baseline_cache: HashMap<(String, String), PoolBaseline>,
}

impl Engine {
    pub fn open(store: &Path) -> Result<Self> {
        let store = store
            .canonicalize()
            .map_err(|_| "数据目录不存在或无法访问".to_owned())?;
        let daily_files = parquet_files(&store.join("daily"))?;
        if daily_files.is_empty()
            || !store.join("sentiment.parquet").is_file()
            || !store.join("factors.parquet").is_file()
            || daily_files.iter().any(|path| {
                !store
                    .join("daily_flags")
                    .join(path.file_name().expect("文件名存在"))
                    .is_file()
            })
        {
            return Err("数据目录结构不完整：需要 daily/、daily_flags/、sentiment.parquet 和 factors.parquet".into());
        }
        let config = duckdb::Config::default()
            .threads(4)
            .map_err(data_error)?
            .enable_autoload_extension(false)
            .map_err(data_error)?;
        let connection = Connection::open_in_memory_with_flags(config).map_err(data_error)?;
        connection.execute_batch("SET memory_limit='3GB'; SET enable_progress_bar=false; SET enable_object_cache=true; SET temp_directory='';").map_err(data_error)?;
        for (name, pattern) in [
            ("daily", "daily/*.parquet"),
            ("flags", "daily_flags/*.parquet"),
            ("sentiment", "sentiment.parquet"),
            ("factors", "factors.parquet"),
        ] {
            connection
                .execute_batch(&format!(
                    "CREATE VIEW {name} AS SELECT * FROM read_parquet({}, hive_partitioning=false)",
                    quoted(&store.join(pattern))
                ))
                .map_err(data_error)?;
        }
        if store.join("names.parquet").is_file() {
            connection
                .execute_batch(&format!(
                    "CREATE TABLE names AS SELECT * FROM read_parquet({})",
                    quoted(&store.join("names.parquet"))
                ))
                .map_err(data_error)?;
        } else {
            connection
                .execute_batch("CREATE TABLE names (code VARCHAR, name VARCHAR)")
                .map_err(data_error)?;
        }
        if store.join("minute_index.parquet").is_file() {
            connection
                .execute_batch(&format!(
                    "CREATE TABLE minute_index AS SELECT * FROM read_parquet({})",
                    quoted(&store.join("minute_index.parquet"))
                ))
                .map_err(data_error)?;
        } else {
            connection.execute_batch("CREATE TABLE minute_index (code VARCHAR, month VARCHAR, first DATE, last DATE, rows BIGINT)").map_err(data_error)?;
        }
        connection.execute_batch("CREATE VIEW bars AS SELECT daily_record.*, flag.* EXCLUDE (code,date) FROM daily daily_record LEFT JOIN flags flag USING(code,date)").map_err(data_error)?;
        let mut symbols = BTreeMap::new();
        {
            let mut statement = connection.prepare("SELECT universe.code, coalesce(names.name, universe.code) FROM (SELECT DISTINCT code FROM daily) universe LEFT JOIN names USING(code) ORDER BY code").map_err(data_error)?;
            let rows = statement
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(data_error)?;
            for row in rows {
                let (code, name) = row.map_err(data_error)?;
                valid_code(&code)?;
                let board = if code.ends_with(".BJ") {
                    "bse"
                } else if code.starts_with("68") {
                    "star"
                } else if code.starts_with("30") {
                    "chinext"
                } else {
                    "main"
                };
                symbols.insert(
                    code.clone(),
                    Symbol {
                        code,
                        name,
                        board: board.into(),
                    },
                );
            }
        }
        let mut sentiments = BTreeMap::new();
        {
            let mut statement = connection.prepare("SELECT strftime(date,'%Y-%m-%d'),n_stocks,n_up,n_down,n_limit_up,n_limit_down,n_broken,broken_rate,max_board,board_ladder,yday_limitup_ret,yday_board_ret,total_amount FROM sentiment ORDER BY date").map_err(data_error)?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        Sentiment {
                            date: row.get(0)?,
                            n_stocks: row.get(1)?,
                            n_up: row.get(2)?,
                            n_down: row.get(3)?,
                            n_limit_up: row.get(4)?,
                            n_limit_down: row.get(5)?,
                            n_broken: row.get(6)?,
                            broken_rate: finite(row, 7)?,
                            max_board: row.get(8)?,
                            board_ladder: BTreeMap::new(),
                            yday_limitup_ret: finite(row, 10)?,
                            yday_board_ret: finite(row, 11)?,
                            total_amount: row.get::<_, f64>(12)? * 1e8,
                        },
                        row.get::<_, String>(9)?,
                    ))
                })
                .map_err(data_error)?;
            for row in rows {
                let (mut sentiment, ladder) = row.map_err(data_error)?;
                sentiment.board_ladder = serde_json::from_str(&ladder).map_err(data_error)?;
                day(&sentiment.date)?;
                sentiments.insert(sentiment.date.clone(), sentiment);
            }
        }
        if sentiments.is_empty() || symbols.is_empty() {
            return Err("数据目录没有股票或交易日数据".into());
        }
        let mut minute_index: HashMap<String, Vec<MonthIndex>> = HashMap::new();
        {
            let mut statement = connection.prepare("SELECT code,month,strftime(first,'%Y-%m-%d'),strftime(last,'%Y-%m-%d') FROM minute_index ORDER BY code,month").map_err(data_error)?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        MonthIndex {
                            month: row.get(1)?,
                            first: row.get(2)?,
                            last: row.get(3)?,
                        },
                    ))
                })
                .map_err(data_error)?;
            for row in rows {
                let (code, index) = row.map_err(data_error)?;
                valid_code(&code)?;
                if index.month.len() != 7 || day(&format!("{}-01", index.month)).is_err() {
                    return Err("分钟索引包含无效月份".into());
                }
                day(&index.first)?;
                day(&index.last)?;
                minute_index.entry(code).or_default().push(index);
            }
        }
        let daily_range = connection
            .query_row(
                "SELECT strftime(min(date),'%Y-%m-%d'),strftime(max(date),'%Y-%m-%d') FROM daily",
                [],
                |row| Ok([row.get::<_, String>(0)?, row.get::<_, String>(1)?]),
            )
            .map_err(data_error)?;
        let first = minute_index
            .values()
            .flatten()
            .map(|index| &index.first)
            .min();
        let last = minute_index
            .values()
            .flatten()
            .map(|index| &index.last)
            .max();
        let minute_range = first
            .zip(last)
            .map(|(first, last)| [first.clone(), last.clone()]);
        let meta = Meta {
            data_dir: store.to_string_lossy().into_owned(),
            daily_range,
            minute_range,
            symbol_count: symbols.len(),
            extras: crate::extras::load(&connection, &store)?,
        };
        Ok(Self {
            connection,
            store,
            daily_files,
            symbols,
            sentiments,
            minute_index,
            meta,
            daily_cache: HashMap::new(),
            minute_cache: HashMap::new(),
            baseline_cache: HashMap::new(),
        })
    }

    pub fn meta(&self) -> Meta {
        self.meta.clone()
    }

    pub(crate) fn has_trading_day(&self, date: &str) -> bool {
        self.sentiments.contains_key(date)
    }

    pub(crate) fn symbol(&self, code: &str) -> Result<&Symbol> {
        valid_code(code)?;
        self.symbols
            .get(code)
            .ok_or_else(|| "股票或交易日不存在".into())
    }

    pub fn search(&self, query: &str, limit: Option<usize>) -> Result<Vec<Symbol>> {
        let limit = checked_limit(limit, 20, 500)?;
        let query = query.trim().to_lowercase();
        Ok(self
            .symbols
            .values()
            .filter(|symbol| {
                symbol.code.to_lowercase().starts_with(&query)
                    || symbol.name.to_lowercase().contains(&query)
                    || (query.is_ascii() && pinyin_initials(&symbol.name).starts_with(&query))
            })
            .take(limit)
            .cloned()
            .collect())
    }

    fn daily_year(&mut self, code: &str, path: &Path) -> Result<Arc<Vec<DailyRecord>>> {
        let key = (code.to_owned(), path.to_path_buf());
        if let Some(records) = self.daily_cache.get(&key) {
            return Ok(records.clone());
        }
        let flags = self
            .store
            .join("daily_flags")
            .join(path.file_name().ok_or("无效日线文件名")?);
        let sql = format!(
            "SELECT strftime(d.date,'%Y-%m-%d'),d.open,d.high,d.low,d.close,d.volume,d.amount,d.pre_close,d.turnover,d.turnover_free,d.volume_ratio,d.pe,d.pe_ttm,d.pb,d.total_mv,d.circ_mv,d.pct_chg,d.hfq,f.limit_up,f.limit_down,f.is_limit_up,f.touched_up,f.broken,f.board,f.is_st FROM (SELECT * FROM read_parquet({},hive_partitioning=false) WHERE code=?) d LEFT JOIN (SELECT * FROM read_parquet({},hive_partitioning=false) WHERE code=?) f USING(code,date) ORDER BY d.date",
            quoted(path),
            quoted(&flags)
        );
        let mut statement = self.connection.prepare(&sql).map_err(data_error)?;
        let rows = statement
            .query_map(params![code, code], |row| {
                let info = DayInfo {
                    date: row.get(0)?,
                    pre_close: finite(row, 7)?,
                    limit_up: finite(row, 18)?,
                    limit_down: finite(row, 19)?,
                    is_limit_up: row.get::<_, Option<bool>>(20)?.unwrap_or(false),
                    touched_up: row.get::<_, Option<bool>>(21)?.unwrap_or(false),
                    broken: row.get::<_, Option<bool>>(22)?.unwrap_or(false),
                    board: row.get::<_, Option<i32>>(23)?.unwrap_or(0),
                    is_st: row.get::<_, Option<bool>>(24)?.unwrap_or(false),
                    pct_chg: finite(row, 16)?,
                    turnover: finite(row, 8)?,
                    turnover_free: finite(row, 9)?,
                    volume_ratio: finite(row, 10)?,
                    pe: finite(row, 11)?,
                    pe_ttm: finite(row, 12)?,
                    pb: finite(row, 13)?,
                    total_mv: finite(row, 14)?.map(|value| value * 10000.),
                    circ_mv: finite(row, 15)?.map(|value| value * 10000.),
                };
                let bar = Bar {
                    t: 0,
                    open: row.get(1)?,
                    high: row.get(2)?,
                    low: row.get(3)?,
                    close: row.get(4)?,
                    volume: row.get::<_, f64>(5)? * 100.,
                    amount: row.get::<_, f64>(6)? * 1000.,
                    turnover: info.turnover,
                    pre_close: info.pre_close,
                    limit_up: info.limit_up,
                    limit_down: info.limit_down,
                    is_limit_up: Some(info.is_limit_up),
                    board: Some(info.board),
                };
                Ok(DailyRecord {
                    bar,
                    info,
                    hfq: finite(row, 17)?,
                })
            })
            .map_err(data_error)?;
        let mut records = rows
            .collect::<duckdb::Result<Vec<_>>>()
            .map_err(data_error)?;
        for record in &mut records {
            record.bar.t = timestamp(day(&record.info.date)?, 15, 0);
        }
        let records = Arc::new(records);
        if self.daily_cache.len() >= 128 {
            self.daily_cache.clear();
        }
        self.daily_cache.insert(key, records.clone());
        Ok(records)
    }

    fn daily_record(&mut self, code: &str, date: &str) -> Result<DailyRecord> {
        self.symbol(code)?;
        day(date)?;
        let filename = format!("{}.parquet", &date[..4]);
        let path = self
            .daily_files
            .iter()
            .find(|path| {
                path.file_name()
                    .is_some_and(|name| name == filename.as_str())
            })
            .cloned();
        if let Some(path) = path {
            let records = self.daily_year(code, &path)?;
            if let Some(record) = records.iter().find(|record| record.info.date == date) {
                return Ok(record.clone());
            }
        }
        Err("股票或交易日不存在".into())
    }

    pub fn day_info(&mut self, code: &str, date: &str) -> Result<DayInfo> {
        Ok(self.daily_record(code, date)?.info)
    }

    pub fn day_info_visible(
        &mut self,
        code: &str,
        date: &str,
        as_of: Option<&str>,
    ) -> Result<Value> {
        let closed = crate::extras::after_close(date, as_of)?;
        let info = self.day_info(code, date)?;
        if closed {
            return serde_json::to_value(info).map_err(data_error);
        }
        let as_of = crate::extras::datetime(as_of.expect("盘中查询必有时点"))?;
        if local(as_of)?.date() < day(date)? {
            return Err("不能查询光标之后交易日的个股信息".into());
        }
        Ok(serde_json::json!({
            "date": info.date,
            "preClose": info.pre_close,
            "limitUp": info.limit_up,
            "limitDown": info.limit_down,
            "isSt": info.is_st,
            "isLimitUp": null,
            "touchedUp": null,
            "broken": null,
            "board": null,
            "pctChg": null,
            "turnover": null,
            "turnoverFree": null,
            "volumeRatio": null,
            "pe": null,
            "peTtm": null,
            "pb": null,
            "totalMv": null,
            "circMv": null
        }))
    }

    fn minute_month(&mut self, code: &str, month: &str) -> Result<Arc<Vec<Bar>>> {
        let key = (code.into(), month.into());
        if let Some(bars) = self.minute_cache.get(&key) {
            return Ok(bars.clone());
        }
        let path = self
            .store
            .join("minute")
            .join(month)
            .join(format!("{code}.parquet"));
        if !path.is_file() {
            return Ok(Arc::new(Vec::new()));
        }
        let mut statement = self.connection.prepare("SELECT epoch_ms(datetime)-28800000,open_cents/100.0,high_cents/100.0,low_cents/100.0,close_cents/100.0,volume*100,amount FROM read_parquet(?,hive_partitioning=false) ORDER BY datetime").map_err(data_error)?;
        let rows = statement
            .query_map([path.to_string_lossy().as_ref()], |row| {
                Ok(Bar {
                    t: row.get(0)?,
                    open: row.get(1)?,
                    high: row.get(2)?,
                    low: row.get(3)?,
                    close: row.get(4)?,
                    volume: row.get(5)?,
                    amount: row.get(6)?,
                    turnover: None,
                    pre_close: None,
                    limit_up: None,
                    limit_down: None,
                    is_limit_up: None,
                    board: None,
                })
            })
            .map_err(data_error)?;
        let bars = Arc::new(
            rows.collect::<duckdb::Result<Vec<_>>>()
                .map_err(data_error)?,
        );
        if self.minute_cache.len() >= 24 {
            self.minute_cache.clear();
        }
        self.minute_cache.insert(key, bars.clone());
        Ok(bars)
    }

    pub(crate) fn minute_day(&mut self, code: &str, date: &str) -> Result<Vec<Bar>> {
        let date = day(date)?;
        let bars = self.minute_month(code, &date.format("%Y-%m").to_string())?;
        let start = timestamp(date, 0, 0);
        let end = start + 86_400_000;
        let selected: Vec<_> = bars
            .iter()
            .filter(|bar| bar.t >= start && bar.t < end)
            .cloned()
            .collect();
        if selected.is_empty() {
            return Err("该股票或日期没有分钟数据".into());
        }
        Ok(selected)
    }

    fn minute_open(&self, code: &str, date: &str, time: &str) -> Result<Option<f64>> {
        let path = self
            .store
            .join("minute")
            .join(&date[..7])
            .join(format!("{code}.parquet"));
        if !path.is_file() {
            return Ok(None);
        }
        self.connection.query_row("SELECT first(open_cents)/100.0 FROM read_parquet(?) WHERE datetime=CAST(? AS TIMESTAMP)",
            params![path.to_string_lossy(),format!("{date} {time}:00")], |row| finite(row, 0)).map_err(data_error)
    }

    pub fn bars(
        &mut self,
        code: &str,
        period: &str,
        end: Option<&Value>,
        limit: Option<usize>,
        adjust: Option<&str>,
    ) -> Result<BarsResponse> {
        let name = self.symbol(code)?.name.clone();
        let limit = checked_limit(limit, 500, 5000)?;
        let end = cutoff(end)?;
        let adjust = adjust.unwrap_or("qfq");
        if !matches!(adjust, "qfq" | "hfq" | "none") {
            return Err("复权方式应为 qfq、hfq 或 none".into());
        }
        let mut bars;
        let has_more;
        if matches!(period, "1d" | "1w" | "1M") {
            let files = self.daily_files.clone();
            let mut records = Vec::new();
            for path in files.iter().rev() {
                if end != i64::MAX
                    && path
                        .file_stem()
                        .and_then(|name| name.to_str())
                        .and_then(|year| year.parse::<i32>().ok())
                        .is_some_and(|year| {
                            year > local(end).map(|time| time.year()).unwrap_or(i32::MAX)
                        })
                {
                    continue;
                }
                records.extend(
                    self.daily_year(code, path)?
                        .iter()
                        .filter(|record| record.bar.t <= end)
                        .cloned(),
                );
                records.sort_by_key(|record| record.bar.t);
                if aggregate_daily(
                    records.iter().map(|record| record.bar.clone()).collect(),
                    period,
                )?
                .len()
                    > limit
                {
                    break;
                }
            }
            let grouped = aggregate_daily(
                records.iter().map(|record| record.bar.clone()).collect(),
                period,
            )?;
            has_more = grouped.len() > limit;
            if let Some(first) = grouped.get(grouped.len().saturating_sub(limit)) {
                let first_key = daily_key(first.t, period)?;
                let last_key = daily_key(grouped.last().expect("有聚合数据").t, period)?;
                let mut selected = Vec::new();
                for record in records {
                    let key = daily_key(record.bar.t, period)?;
                    if key >= first_key && key <= last_key {
                        selected.push(record);
                    }
                }
                records = selected;
            } else {
                records.clear();
            }
            let reference = records.last().and_then(|record| record.hfq);
            let raw = records
                .into_iter()
                .map(|record| {
                    let mut bar = record.bar;
                    scale_bar(&mut bar, scale(record.hfq, reference, adjust)?)?;
                    Ok(bar)
                })
                .collect::<Result<Vec<_>>>()?;
            bars = aggregate_daily(raw, period)?;
        } else {
            let minutes = match period {
                "1m" => 1,
                "5m" => 5,
                "15m" => 15,
                "30m" => 30,
                "60m" => 60,
                _ => return Err("不支持的 K 线周期".into()),
            };
            let months = self.minute_index.get(code).cloned().unwrap_or_default();
            let mut raw = Vec::new();
            for index in months.iter().rev() {
                if end != i64::MAX && index.first > local(end)?.date().to_string() {
                    continue;
                }
                raw.extend(
                    self.minute_month(code, &index.month)?
                        .iter()
                        .filter(|bar| bar.t <= end)
                        .cloned(),
                );
                raw.sort_by_key(|bar| bar.t);
                if aggregate_minute(raw.clone(), minutes, end).len() > limit {
                    break;
                }
            }
            bars = aggregate_minute(raw, minutes, end);
            has_more = bars.len() > limit;
            bars.drain(..bars.len().saturating_sub(limit));
            if adjust != "none" && !bars.is_empty() {
                let reference_date = local(bars.last().expect("有分钟数据").t)?
                    .date()
                    .to_string();
                let reference = self.daily_record(code, &reference_date)?.hfq;
                let mut factors = HashMap::new();
                for bar in &mut bars {
                    let date = local(bar.t)?.date().to_string();
                    let factor = if let Some(factor) = factors.get(&date) {
                        *factor
                    } else {
                        let factor = self.daily_record(code, &date)?.hfq;
                        factors.insert(date, factor);
                        factor
                    };
                    scale_bar(bar, scale(factor, reference, adjust)?)?;
                }
            }
        }
        if bars.is_empty() {
            return Err("股票或交易日不存在，或该时间前没有对应周期数据".into());
        }
        Ok(BarsResponse {
            code: code.into(),
            name,
            period: period.into(),
            adjust: adjust.into(),
            bars,
            has_more,
        })
    }

    pub fn sentiment(&self, start: &str, end: &str) -> Result<Vec<Sentiment>> {
        date_range(start, end)?;
        let rows: Vec<_> = self
            .sentiments
            .range(start.to_owned()..=end.to_owned())
            .map(|(_, row)| row.clone())
            .collect();
        if rows.is_empty() {
            return Err("区间内没有情绪数据".into());
        }
        Ok(rows)
    }

    pub fn sentiment_visible(
        &self,
        start: &str,
        end: &str,
        as_of: Option<&str>,
    ) -> Result<Vec<Sentiment>> {
        let cutoff = as_of.map(crate::extras::datetime).transpose()?;
        Ok(self
            .sentiment(start, end)?
            .into_iter()
            .filter(|row| {
                cutoff.is_none_or(|cutoff| {
                    day(&row.date).is_ok_and(|date| timestamp(date, 15, 0) <= cutoff)
                })
            })
            .collect())
    }

    pub fn sentiment_overview(&self, bucket: &str) -> Result<Vec<SentimentOverview>> {
        if !matches!(bucket, "week" | "month") {
            return Err("bucket 应为 week 或 month".into());
        }
        let mut groups: BTreeMap<(i32, u32), Vec<&Sentiment>> = BTreeMap::new();
        for sentiment in self.sentiments.values() {
            let date = day(&sentiment.date)?;
            let key = if bucket == "week" {
                (date.iso_week().year(), date.iso_week().week())
            } else {
                (date.year(), date.month())
            };
            groups.entry(key).or_default().push(sentiment);
        }
        Ok(groups
            .into_values()
            .map(|rows| SentimentOverview {
                start: rows.first().expect("聚合分组非空").date.clone(),
                end: rows.last().expect("聚合分组非空").date.clone(),
                n_limit_up_avg: rows.iter().map(|row| row.n_limit_up as f64).sum::<f64>()
                    / rows.len() as f64,
                n_limit_down_avg: rows.iter().map(|row| row.n_limit_down as f64).sum::<f64>()
                    / rows.len() as f64,
                broken_rate_avg: average(rows.iter().filter_map(|row| row.broken_rate)),
                max_board_max: rows
                    .iter()
                    .map(|row| row.max_board)
                    .max()
                    .expect("聚合分组非空"),
                yday_limitup_ret_avg: average(rows.iter().filter_map(|row| row.yday_limitup_ret)),
            })
            .collect())
    }

    pub fn trading_days(&self, start: &str, end: &str) -> Result<Vec<String>> {
        Ok(self
            .sentiment(start, end)?
            .into_iter()
            .map(|row| row.date)
            .collect())
    }

    pub fn snapshot(&self, mode: &str, date: &str) -> Option<Sentiment> {
        if matches!(mode, "minute" | "news") {
            self.sentiments
                .range(..date.to_owned())
                .next_back()
                .map(|(_, row)| row.clone())
        } else {
            self.sentiments.get(date).cloned()
        }
    }

    pub fn ladder(&self, date: &str) -> Result<Vec<LadderEntry>> {
        self.ladder_visible(date, true, None)
    }

    pub fn ladder_visible(
        &self,
        date: &str,
        reveal_reasons: bool,
        as_of: Option<&str>,
    ) -> Result<Vec<LadderEntry>> {
        day(date)?;
        if !self.sentiments.contains_key(date) {
            return Err("交易日不存在".into());
        }
        if !crate::extras::after_close(date, as_of)? {
            return Ok(Vec::new());
        }
        let mut statement = self.connection.prepare("SELECT code,board,is_limit_up,broken,pct_chg,amount*1000,turnover,circ_mv*10000 FROM bars WHERE date=? AND (is_limit_up OR broken) ORDER BY board DESC,amount DESC,code").map_err(data_error)?;
        let rows = statement
            .query_map([date], |row| {
                Ok(LadderEntry {
                    code: row.get(0)?,
                    name: String::new(),
                    board: row.get(1)?,
                    is_limit_up: row.get(2)?,
                    broken: row.get(3)?,
                    pct_chg: finite(row, 4)?,
                    amount: finite(row, 5)?,
                    turnover: finite(row, 6)?,
                    circ_mv: finite(row, 7)?,
                    plates: None,
                    reason: None,
                })
            })
            .map_err(data_error)?;
        let mut rows = rows
            .collect::<duckdb::Result<Vec<_>>>()
            .map_err(data_error)?;
        for row in &mut rows {
            row.name = self.symbol(&row.code)?.name.clone();
        }
        if crate::extras::after_close(date, as_of)? {
            let themes = self.theme_records(date)?;
            for row in &mut rows {
                if let Some(theme) = themes.get(&row.code) {
                    row.plates = Some(
                        theme
                            .plates
                            .iter()
                            .cloned()
                            .map(|mut plate| {
                                if !reveal_reasons {
                                    plate.reason = None;
                                }
                                plate
                            })
                            .collect(),
                    );
                    if reveal_reasons {
                        row.reason = theme.reason.clone();
                    }
                }
            }
        }
        Ok(rows)
    }

    pub fn quiz(
        &mut self,
        mode: &str,
        pool: &str,
        start: Option<&str>,
        end: Option<&str>,
    ) -> Result<Quiz> {
        if let Some(start) = start {
            day(start)?;
        }
        if let Some(end) = end {
            day(end)?;
        }
        if let (Some(start), Some(end)) = (start, end) {
            date_range(start, end)?;
        }
        let condition = pool_condition(mode, pool)?;
        let sql = match mode {
            "daily" => format!(
                "WITH candidates AS (SELECT *,row_number() OVER(PARTITION BY code ORDER BY date) AS position,count(*) OVER(PARTITION BY code) AS total FROM bars) SELECT code,strftime(date,'%Y-%m-%d') FROM candidates WHERE position>=121 AND total-position>=30 AND {condition} AND (? IS NULL OR date>=?) AND (? IS NULL OR date<=?) ORDER BY random() LIMIT 1"
            ),
            "minute" => format!(
                "WITH calendar AS (SELECT date,lag(date) OVER(ORDER BY date) AS previous_date FROM sentiment), candidates AS (SELECT current.code,current.date,current.high,current.pre_close,coalesce(previous.is_limit_up,false) AS previous_limit_up FROM daily current JOIN minute_index metadata ON current.code=metadata.code AND strftime(current.date,'%Y-%m')=metadata.month AND current.date BETWEEN metadata.first AND metadata.last JOIN calendar ON current.date=calendar.date LEFT JOIN flags previous ON previous.code=current.code AND previous.date=calendar.previous_date) SELECT code,strftime(date,'%Y-%m-%d') FROM candidates WHERE {condition} AND (? IS NULL OR date>=?) AND (? IS NULL OR date<=?) ORDER BY random() LIMIT 100"
            ),
            _ => return Err("题目模式应为 daily 或 minute".into()),
        };
        let candidates = {
            let mut statement = self.connection.prepare(&sql).map_err(data_error)?;
            let rows = statement
                .query_map(params![start, start, end, end], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(data_error)?;
            rows.collect::<duckdb::Result<Vec<_>>>()
                .map_err(data_error)?
        };
        for (code, date) in candidates {
            let start_time = if mode == "minute" {
                let minutes = match self.minute_day(&code, &date) {
                    Ok(minutes) => minutes,
                    Err(error) if error == "该股票或日期没有分钟数据" => continue,
                    Err(error) => return Err(error),
                };
                if matches!(pool, "surge5" | "relay_surge") {
                    let Some(previous_close) = self.day_info(&code, &date)?.pre_close else {
                        continue;
                    };
                    let Some(first) = minutes.iter().find(|bar| {
                        bar.high >= previous_close * 1.05 || bar.close >= previous_close * 1.05
                    }) else {
                        continue;
                    };
                    Some(local(first.t)?.format("%H:%M").to_string())
                } else {
                    Some("09:30".into())
                }
            } else {
                None
            };
            return Ok(Quiz {
                quiz_id: uuid::Uuid::new_v4().to_string(),
                mode: mode.into(),
                code,
                date,
                start_time,
            });
        }
        Err("该区间和题池没有符合历史长度要求的题目".into())
    }

    pub fn pool_baseline(&mut self, mode: &str, pool: &str) -> Result<PoolBaseline> {
        let condition = pool_condition(mode, pool)?;
        let key = (mode.to_owned(), pool.to_owned());
        if let Some(baseline) = self.baseline_cache.get(&key) {
            return Ok(baseline.clone());
        }
        let (samples, up) = if mode == "daily" {
            self.daily_baseline_counts(pool, condition)?
        } else {
            self.minute_baseline_counts(pool)?
        };
        let up_rate = (samples > 0).then(|| up as f64 / samples as f64);
        let result = PoolBaseline {
            samples,
            up_rate,
            baseline: up_rate.map(|rate| rate.max(1. - rate)),
        };
        self.baseline_cache.insert(key, result.clone());
        Ok(result)
    }

    fn daily_baseline_counts(&self, pool: &str, condition: &str) -> Result<(usize, usize)> {
        let mut codes: Vec<_> = self.symbols.keys().collect();
        codes.shuffle(&mut StdRng::seed_from_u64(5));
        codes.truncate(128);
        let codes = codes
            .into_iter()
            .map(|code| format!("'{code}'"))
            .collect::<Vec<_>>()
            .join(",");
        let daily_filter = format!("code IN ({codes})");
        let selected = if pool == "all" { "true" } else { "selected" };
        let eligible = format!("WITH calendar AS (SELECT date,lead(date) OVER dates AS next_date,lead(date,2) OVER dates AS exit_date
                         FROM sentiment WINDOW dates AS (ORDER BY date)),
                     records AS (SELECT code,date,first(open) AS open,first(close) AS close FROM daily WHERE {daily_filter} GROUP BY code,date),
                     limits AS (SELECT code,date,first(limit_up) AS limit_up,bool_or({condition}) AS selected
                         FROM flags WHERE {daily_filter} GROUP BY code,date),
                     sequenced AS (SELECT *,lead(date) OVER history AS following_date,lead(close) OVER history AS next_close,
                         lead(open) OVER history AS next_open,lead(limit_up) OVER history AS next_limit,
                         lead(date,2) OVER history AS second_date,lead(open,2) OVER history AS second_open,
                         coalesce(isfinite(limit_up) AND close>=limit_up-{LIMIT_TOLERANCE},false) AS sealed
                         FROM records LEFT JOIN limits USING(code,date) WINDOW history AS (PARTITION BY code ORDER BY date))
                     SELECT CASE WHEN sealed THEN next_open ELSE close END AS entry,
                         CASE WHEN sealed THEN second_open ELSE next_close END AS exit
                     FROM sequenced JOIN calendar USING(date) WHERE {selected} AND following_date=next_date
                         AND isfinite(close) AND close>0 AND (NOT sealed OR (second_date=exit_date
                         AND NOT coalesce(isfinite(next_limit) AND next_open>=next_limit-{LIMIT_TOLERANCE},false)))");
        self.baseline_counts(
            &eligible,
            "USING SAMPLE reservoir(200000 ROWS) REPEATABLE (5)",
        )
    }

    fn minute_baseline_counts(&self, pool: &str) -> Result<(usize, usize)> {
        let Some(range) = &self.meta.minute_range else {
            return Ok((0, 0));
        };
        // 分时池没有统一光标，以当日收盘近似成交价，并剔除该时点已封板的样本。
        let surge = if matches!(pool, "surge5" | "relay_surge") {
            "AND current.pre_close>0 AND current.high>=current.pre_close*1.05"
        } else {
            ""
        };
        let mut total = (0, 0);
        for year in day(&range[0])?.year()..=day(&range[1])?.year() {
            let start = format!("{year}-01-01").max(range[0].clone());
            let end = format!("{year}-12-31").min(range[1].clone());
            let previous = self
                .sentiments
                .range(..start.clone())
                .next_back()
                .map_or(&start, |(date, _)| date);
            let next = self
                .sentiments
                .range((
                    std::ops::Bound::Excluded(end.clone()),
                    std::ops::Bound::Unbounded,
                ))
                .next()
                .map_or(&end, |(date, _)| date);
            let relay = if matches!(pool, "relay" | "relay_surge") {
                format!(
                    "SEMI JOIN flags previous ON previous.code=current.code AND previous.date=calendar.previous_date AND previous.is_limit_up AND previous.date BETWEEN DATE '{previous}' AND DATE '{end}'"
                )
            } else {
                String::new()
            };
            let dates = format!("BETWEEN DATE '{start}' AND DATE '{end}'");
            let eligible = format!("WITH calendar AS (SELECT date,lag(date) OVER dates AS previous_date,lead(date) OVER dates AS next_date,
                         strftime(date,'%Y-%m') AS month FROM sentiment WINDOW dates AS (ORDER BY date))
                     SELECT first(current.close) AS entry,first(following.open) AS exit FROM daily current JOIN calendar USING(date)
                     JOIN daily following ON following.code=current.code AND following.date=calendar.next_date
                     SEMI JOIN minute_index metadata ON current.code=metadata.code AND calendar.month=metadata.month
                         AND current.date BETWEEN metadata.first AND metadata.last {relay}
                     ANTI JOIN flags limits ON current.code=limits.code AND current.date=limits.date AND limits.date {dates} AND isfinite(limits.limit_up)
                         AND current.close>=limits.limit_up-{LIMIT_TOLERANCE}
                     WHERE current.date {dates} AND following.date BETWEEN DATE '{start}' AND DATE '{next}' {surge} GROUP BY current.code,current.date");
            let (samples, up) = self.baseline_counts(&eligible, "")?;
            total.0 += samples;
            total.1 += up;
        }
        Ok(total)
    }

    fn baseline_counts(&self, eligible: &str, sample: &str) -> Result<(usize, usize)> {
        let sql = format!(
            "WITH eligible AS ({eligible}),
             valid AS (SELECT round((exit/entry-1)*100,10) AS comparison FROM eligible WHERE entry>0 AND exit>0 AND isfinite(entry) AND isfinite(exit)),
             sampled AS (SELECT * FROM valid {sample}) SELECT count(*),count(*) FILTER (WHERE comparison>{THRESHOLD_PCT}) FROM sampled"
        );
        self.connection
            .query_row(&sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(data_error)
    }

    pub fn validate_entry(&mut self, entry: &JournalInput) -> Result<()> {
        if let Some(pool) = entry.pool.as_deref() {
            valid_pool(pool)?;
        }
        if let Some(phase) = entry.sentiment_phase.as_deref() {
            valid_phase(phase)?;
        }
        if entry
            .role
            .as_deref()
            .is_some_and(|role| !matches!(role, "leader" | "follower" | "laggard" | "unknown"))
        {
            return Err("个股地位应为 leader、follower、laggard 或 unknown".into());
        }
        if !matches!(entry.mode.as_str(), "daily" | "minute" | "free" | "news")
            || !matches!(
                entry.action.as_str(),
                "buy" | "sell" | "hold" | "flat" | "watch"
            )
            || !(1..=5).contains(&entry.confidence)
            || entry.note.chars().count() > 10000
            || entry
                .quiz_id
                .as_ref()
                .is_some_and(|quiz| quiz.is_empty() || quiz.len() > 128)
        {
            return Err("日志模式、操作、置信度或文本长度无效".into());
        }
        self.daily_record(&entry.code, &entry.date)?;
        self.daily_record(&entry.code, &entry.step_date)?;
        if entry.step_date < entry.date {
            return Err("判断日期不能早于题目起点".into());
        }
        if entry.mode == "minute" {
            if entry.step_date != entry.date || entry.step_time.is_none() {
                return Err("分时判断必须指定当日 stepTime".into());
            }
            let time = entry.step_time.as_deref().expect("已检查分钟时间");
            if time.len() != 5 || NaiveTime::parse_from_str(time, "%H:%M").is_err() {
                return Err("分钟时间格式应为 HH:MM".into());
            }
            if self
                .minute_open(&entry.code, &entry.step_date, time)?
                .is_none()
            {
                return Err("分钟光标不存在".into());
            }
        }
        Ok(())
    }

    fn next_record(&mut self, code: &str, date: &str) -> Result<Option<DailyRecord>> {
        let following = self
            .sentiments
            .range((
                std::ops::Bound::Excluded(date.to_owned()),
                std::ops::Bound::Unbounded,
            ))
            .next()
            .map(|(date, _)| date.clone());
        let Some(following) = following else {
            return Ok(None);
        };
        match self.daily_record(code, &following) {
            Ok(record) => Ok(Some(record)),
            Err(error) if error == "股票或交易日不存在" => Ok(None),
            Err(error) => Err(error),
        }
    }

    pub fn outcome(&mut self, entry: &JournalInput) -> Result<Outcome> {
        let current = self.daily_record(&entry.code, &entry.step_date)?;
        let Some(next) = self.next_record(&entry.code, &entry.step_date)? else {
            return Ok(Outcome::unavailable());
        };
        let mut price = current.bar.close;
        let mut execution_time = None;
        if entry.mode == "minute" {
            let Some(step) = entry.step_time.as_deref() else {
                return Ok(Outcome::unavailable());
            };
            let step_time =
                NaiveTime::parse_from_str(step, "%H:%M").map_err(|_| "分钟时间格式应为 HH:MM")?;
            let expected = if step == "11:30" {
                "13:01".to_owned()
            } else {
                (step_time + Duration::minutes(1))
                    .format("%H:%M")
                    .to_string()
            };
            let Some(open) = self.minute_open(&entry.code, &entry.step_date, &expected)? else {
                return Ok(Outcome::unavailable());
            };
            price = open;
            execution_time = Some(expected);
        }
        if !price.is_finite() || price <= 0. {
            return Ok(Outcome::unavailable());
        }
        let bullish = matches!(entry.action.as_str(), "buy" | "hold");
        let check_fill = bullish && matches!(entry.mode.as_str(), "daily" | "minute");
        let mut outcome = Outcome {
            available: true,
            fillable: check_fill.then_some(true),
            limit_unknown: check_fill && current.info.limit_up.is_none(),
            entry_rule: Some(if entry.mode == "minute" {
                "next_minute_open"
            } else {
                "close"
            }),
            next_date: Some(next.info.date.clone()),
            execution_time,
            next_open: Some(next.bar.open),
            next_close: Some(next.bar.close),
            ..Outcome::unavailable()
        };
        if check_fill && at_limit(price, current.info.limit_up) {
            if entry.mode == "daily" {
                let Some(exit) = self.next_record(&entry.code, &next.info.date)? else {
                    return Ok(Outcome::unavailable());
                };
                if ![next.bar.open, exit.bar.open]
                    .into_iter()
                    .all(|value| value.is_finite() && value > 0.)
                {
                    return Ok(Outcome::unavailable());
                }
                outcome.limit_unknown = next.info.limit_up.is_none();
                if !at_limit(next.bar.open, next.info.limit_up) {
                    price = next.bar.open;
                    outcome.entry_rule = Some("deferred_open");
                    outcome.entry_date = Some(next.info.date);
                    outcome.exit_date = Some(exit.info.date);
                    outcome.exit_price = Some(exit.bar.open);
                } else {
                    outcome.fillable = Some(false);
                }
            } else {
                outcome.fillable = Some(false);
            }
        }
        outcome.next_open_ret = Some(return_pct(next.bar.open, price));
        outcome.next_close_ret = Some(return_pct(next.bar.close, price));
        if outcome.fillable == Some(false) {
            outcome.entry_rule = Some("unfilled");
            return Ok(outcome);
        }
        let exit = outcome.exit_price.unwrap_or(if entry.mode == "minute" {
            next.bar.open
        } else {
            next.bar.close
        });
        let comparison = return_pct(exit, price);
        if !comparison.is_finite() {
            return Ok(Outcome::unavailable());
        }
        Ok(Outcome {
            entry_price: Some(price),
            correct: Some(if bullish {
                comparison > THRESHOLD_PCT
            } else {
                comparison <= THRESHOLD_PCT
            }),
            legacy_correct: Some(if bullish {
                comparison > 0.
            } else {
                comparison <= 0.
            }),
            signed_ret: Some(if bullish { comparison } else { -comparison }),
            ..outcome
        })
    }

    pub fn watchlist(&mut self, codes: &[String]) -> Result<Vec<WatchEntry>> {
        let date = self.meta.daily_range[1].clone();
        codes
            .iter()
            .map(|code| {
                let name = self.symbol(code)?.name.clone();
                let record = match self.daily_record(code, &date) {
                    Ok(record) => Some(record),
                    Err(error) if error == "股票或交易日不存在" => None,
                    Err(error) => return Err(error),
                };
                Ok(WatchEntry {
                    code: code.clone(),
                    name,
                    date: date.clone(),
                    last_close: record.as_ref().map(|record| record.bar.close),
                    pct_chg: record.as_ref().and_then(|record| record.info.pct_chg),
                })
            })
            .collect()
    }
}

pub fn checked_limit(limit: Option<usize>, default: usize, maximum: usize) -> Result<usize> {
    let limit = limit.unwrap_or(default);
    if limit == 0 || limit > maximum {
        return Err(format!("limit 应在 1 到 {maximum} 之间"));
    }
    Ok(limit)
}

fn average(values: impl Iterator<Item = f64>) -> Option<f64> {
    let (sum, count) = values.fold((0., 0usize), |(sum, count), value| (sum + value, count + 1));
    (count > 0).then(|| sum / count as f64)
}

fn date_range(start: &str, end: &str) -> Result<()> {
    day(start)?;
    day(end)?;
    if start > end {
        return Err("开始日期不能晚于结束日期".into());
    }
    Ok(())
}

fn scale(factor: Option<f64>, reference: Option<f64>, adjust: &str) -> Result<f64> {
    if adjust == "none" {
        return Ok(1.);
    }
    let factor = factor
        .filter(|factor| factor.is_finite() && *factor > 0.)
        .ok_or("历史复权因子缺失，不能安全复权")?;
    if adjust == "hfq" {
        return Ok(factor);
    }
    let reference = reference
        .filter(|factor| factor.is_finite() && *factor > 0.)
        .ok_or("缺少光标日复权因子，不能安全复权")?;
    Ok(factor / reference)
}

fn scale_bar(bar: &mut Bar, scale: f64) -> Result<()> {
    for price in [&mut bar.open, &mut bar.high, &mut bar.low, &mut bar.close] {
        *price *= scale;
        if !price.is_finite() {
            return Err("行情价格或复权因子无效".into());
        }
    }
    for price in [&mut bar.pre_close, &mut bar.limit_up, &mut bar.limit_down] {
        *price = price
            .map(|price| price * scale)
            .filter(|price| price.is_finite());
    }
    Ok(())
}

fn merge(target: &mut Bar, next: &Bar) {
    target.high = target.high.max(next.high);
    target.low = target.low.min(next.low);
    target.close = next.close;
    target.volume += next.volume;
    target.amount += next.amount;
    target.turnover = target
        .turnover
        .zip(next.turnover)
        .map(|(previous, next)| previous + next);
    target.limit_up = next.limit_up;
    target.limit_down = next.limit_down;
    target.is_limit_up = next.is_limit_up;
    target.board = next.board;
}

fn aggregate_daily(bars: Vec<Bar>, period: &str) -> Result<Vec<Bar>> {
    if period == "1d" {
        return Ok(bars);
    }
    let mut grouped: BTreeMap<(i32, u32), Bar> = BTreeMap::new();
    for bar in bars {
        let key = daily_key(bar.t, period)?;
        if let Some(target) = grouped.get_mut(&key) {
            merge(target, &bar);
        } else {
            grouped.insert(key, bar);
        }
    }
    Ok(grouped.into_values().collect())
}

fn daily_key(timestamp: i64, period: &str) -> Result<(i32, u32)> {
    let date: NaiveDate = local(timestamp)?.date();
    Ok(match period {
        "1d" => (date.year(), date.ordinal()),
        "1w" => (date.iso_week().year(), date.iso_week().week()),
        _ => (date.year(), date.month()),
    })
}

fn aggregate_minute(bars: Vec<Bar>, period: u32, end: i64) -> Vec<Bar> {
    if period == 1 {
        return bars.into_iter().filter(|bar| bar.t <= end).collect();
    }
    let mut grouped: BTreeMap<i64, Bar> = BTreeMap::new();
    for mut bar in bars {
        if bar.t > end {
            continue;
        }
        let Some(bucket) = minute_bucket(bar.t, period) else {
            continue;
        };
        if bucket > end {
            continue;
        }
        bar.t = bucket;
        if let Some(target) = grouped.get_mut(&bucket) {
            merge(target, &bar);
        } else {
            grouped.insert(bucket, bar);
        }
    }
    grouped.into_values().collect()
}

/// 名称的拼音首字母（小写），非汉字字符原样保留（如 "*ST" → "*st"）。
fn pinyin_initials(name: &str) -> String {
    use pinyin::ToPinyin;
    name.chars()
        .map(|c| match c.to_pinyin() {
            Some(p) => p.first_letter().to_owned(),
            None => c.to_lowercase().to_string(),
        })
        .collect()
}

#[cfg(test)]
mod pinyin_tests {
    #[test]
    fn initials() {
        assert_eq!(super::pinyin_initials("贵州茅台"), "gzmt");
        assert_eq!(super::pinyin_initials("*ST天山"), "*stts");
    }
}

use crate::engine::{Engine, Result, checked_limit, data_error};
use crate::model::*;
use crate::time::{day, local, timestamp};
use chrono::{NaiveDateTime, Timelike};
use duckdb::{Connection, params};
use rand::seq::SliceRandom;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;

#[derive(Clone)]
pub(crate) struct ThemeRecord {
    pub leader: ThemeLeader,
    pub plates: Vec<Plate>,
    pub reason: Option<String>,
}

pub(crate) struct PendingNewsQuiz {
    pub date: String,
    pub code: String,
    pub items: Vec<NewsQuizItem>,
    pub correct_ids: Vec<i64>,
    pub actual_pct: f64,
    pub theme: Option<ThemeRecord>,
    pub created: std::time::Instant,
}

pub(crate) fn datetime(value: &str) -> Result<i64> {
    if value.len() != 19 {
        return Err("时间格式应为 YYYY-MM-DD HH:MM:SS".into());
    }
    let time = NaiveDateTime::parse_from_str(value, "%Y-%m-%d %H:%M:%S")
        .map_err(|_| "时间格式应为 YYYY-MM-DD HH:MM:SS")?;
    Ok(timestamp(time.date(), time.hour(), time.minute()) + i64::from(time.second()) * 1000)
}

pub(crate) fn after_close(date: &str, as_of: Option<&str>) -> Result<bool> {
    let close = timestamp(day(date)?, 15, 0);
    Ok(as_of
        .map(datetime)
        .transpose()?
        .is_none_or(|time| time >= close))
}

fn columns(connection: &Connection, view: &str) -> Result<Vec<(String, String)>> {
    let mut statement = connection
        .prepare(&format!("DESCRIBE {view}"))
        .map_err(data_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(data_error)?;
    rows.collect::<duckdb::Result<Vec<_>>>().map_err(data_error)
}

/// 把时间列转成毫秒时间戳；不带时区的时间按北京时间解释。
fn stamp_expression(columns: &[(String, String)], name: &str) -> String {
    match columns.iter().find(|(column, _)| column == name) {
        Some((_, kind)) if kind.contains("TIME ZONE") => format!("epoch_ms({name})"),
        Some((_, kind)) if kind.starts_with("TIMESTAMP") => {
            format!("epoch_ms({name})-28800000")
        }
        _ => "NULL::BIGINT".into(),
    }
}

fn quoted(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "''"))
}

const EMPTY_THEMES: &str = "CREATE TABLE themes (date DATE,code VARCHAR,name VARCHAR,first_stamp BIGINT,board INTEGER,stock_reason VARCHAR,plates VARCHAR,status VARCHAR)";
const EMPTY_NEWS: &str = "CREATE TABLE news (id BIGINT,stamp BIGINT,title VARCHAR,content VARCHAR,level VARCHAR,stock VARCHAR); CREATE TABLE news_windows (id BIGINT,date DATE)";

fn load_themes(connection: &Connection, path: &Path) -> Result<Option<DateRange>> {
    if !path.is_file() {
        connection.execute_batch(EMPTY_THEMES).map_err(data_error)?;
        return Ok(None);
    }
    connection
        .execute_batch(&format!(
            "CREATE VIEW themes_source AS SELECT * FROM read_parquet({})",
            quoted(path)
        ))
        .map_err(data_error)?;
    let columns = columns(connection, "themes_source")?;
    let first = stamp_expression(&columns, "first_limit_time");
    connection.execute_batch(&format!(
        "CREATE VIEW themes AS SELECT date::DATE AS date,code,name,{first} AS first_stamp,board::INTEGER AS board,stock_reason,plates,status FROM themes_source"
    )).map_err(data_error)?;
    connection
        .query_row(
            "SELECT strftime(min(date),'%Y-%m-%d'),strftime(max(date),'%Y-%m-%d') FROM themes",
            [],
            |row| {
                Ok(row
                    .get::<_, Option<String>>(0)?
                    .zip(row.get::<_, Option<String>>(1)?)
                    .map(|(start, end)| DateRange { start, end }))
            },
        )
        .map_err(data_error)
}

fn load_news(connection: &Connection, path: &Path) -> Result<Option<NewsRange>> {
    if !path.is_file() {
        connection.execute_batch(EMPTY_NEWS).map_err(data_error)?;
        return Ok(None);
    }
    connection
        .execute_batch(&format!(
            "CREATE VIEW news_source AS SELECT * FROM read_parquet({})",
            quoted(path)
        ))
        .map_err(data_error)?;
    let columns = columns(connection, "news_source")?;
    let has = |name: &str| columns.iter().any(|(column, _)| column == name);
    let stamp = stamp_expression(&columns, "ctime");
    let level = if has("level") {
        "coalesce(level,'')"
    } else {
        "''"
    };
    let stock = if has("stock") {
        "coalesce(stock,'')"
    } else {
        "''"
    };
    let window = if has("window_date") {
        "window_date::DATE"
    } else {
        "NULL::DATE"
    };
    let windows = if has("window_dates") {
        "window_dates"
    } else {
        "[]::DATE[]"
    };
    connection.execute_batch(&format!(
        "CREATE VIEW news AS SELECT id::BIGINT AS id,{stamp} AS stamp,coalesce(title,'') AS title,coalesce(content,'') AS content,{level} AS level,{stock} AS stock FROM news_source WHERE id IS NOT NULL AND ctime IS NOT NULL;
        CREATE VIEW news_windows AS SELECT DISTINCT id::BIGINT AS id,date FROM (SELECT id,{window} AS date FROM news_source UNION ALL SELECT id,unnest({windows}) AS date FROM news_source) WHERE id IS NOT NULL AND date IS NOT NULL"
    )).map_err(data_error)?;
    connection
        .query_row(
            "SELECT count(DISTINCT date),strftime(min(date),'%Y-%m-%d'),strftime(max(date),'%Y-%m-%d') FROM news_windows",
            [],
            |row| {
                let days = row.get::<_, usize>(0)?;
                Ok(row
                    .get::<_, Option<String>>(1)?
                    .zip(row.get::<_, Option<String>>(2)?)
                    .map(|(start, end)| NewsRange { days, start, end }))
            },
        )
        .map_err(data_error)
}

/// 载入可选的 extras；文件缺失或格式不对时退回空表，不影响原有功能。
pub(crate) fn load(connection: &Connection, store: &Path) -> Result<ExtrasMeta> {
    let mut errors = Vec::new();
    let themes = load_themes(connection, &store.join("extras/xgb_limitup.parquet")).unwrap_or_else(
        |error| {
            errors.push(format!("题材数据无法读取：{error}"));
            None
        },
    );
    if errors.len() == 1 {
        connection
            .execute_batch(&format!(
                "DROP VIEW IF EXISTS themes; DROP VIEW IF EXISTS themes_source; {EMPTY_THEMES}"
            ))
            .map_err(data_error)?;
    }
    let before = errors.len();
    let news = load_news(connection, &store.join("extras/cls_telegraph.parquet")).unwrap_or_else(
        |error| {
            errors.push(format!("新闻数据无法读取：{error}"));
            None
        },
    );
    if errors.len() > before {
        connection
            .execute_batch(&format!(
                "DROP VIEW IF EXISTS news_windows; DROP VIEW IF EXISTS news; DROP VIEW IF EXISTS news_source; {EMPTY_NEWS}"
            ))
            .map_err(data_error)?;
    }
    Ok(ExtrasMeta {
        themes,
        news,
        error: (!errors.is_empty()).then(|| errors.join("；")),
    })
}

impl Engine {
    pub(crate) fn theme_records(&self, date: &str) -> Result<BTreeMap<String, ThemeRecord>> {
        day(date)?;
        let mut statement = self.connection.prepare("SELECT code,coalesce(name,code),coalesce(board,0)::INTEGER,first_stamp,stock_reason,plates FROM themes WHERE date=? AND code IS NOT NULL AND status IN ('ok','no_reason') ORDER BY code").map_err(data_error)?;
        let rows = statement
            .query_map([date], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i32>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                ))
            })
            .map_err(data_error)?;
        let mut records = BTreeMap::new();
        for row in rows {
            let (code, name, board, first, reason, plates) = row.map_err(data_error)?;
            let mut plates = parse_plates(plates.as_deref());
            let mut seen = HashSet::new();
            plates.retain(|plate| !plate.name.trim().is_empty() && seen.insert(plate.name.clone()));
            for plate in &mut plates {
                plate.reason = plate
                    .reason
                    .take()
                    .filter(|reason| !reason.trim().is_empty());
            }
            records.insert(
                code.clone(),
                ThemeRecord {
                    leader: ThemeLeader {
                        code,
                        name,
                        board,
                        first_limit_time: first
                            .map(local)
                            .transpose()?
                            .map(|time| time.format("%H:%M:%S").to_string()),
                    },
                    plates,
                    reason: reason.filter(|reason| !reason.trim().is_empty()),
                },
            );
        }
        Ok(records)
    }

    pub fn themes(&self, date: &str, as_of: Option<&str>) -> Result<Vec<Theme>> {
        if !after_close(date, as_of)? {
            return Ok(Vec::new());
        }
        let mut groups: BTreeMap<String, (Vec<ThemeLeader>, BTreeMap<String, usize>)> =
            BTreeMap::new();
        for record in self.theme_records(date)?.into_values() {
            for plate in record.plates {
                let (leaders, reasons) = groups.entry(plate.name).or_default();
                leaders.push(record.leader.clone());
                if let Some(reason) = plate.reason {
                    *reasons.entry(reason).or_default() += 1;
                }
            }
        }
        let mut themes: Vec<_> = groups
            .into_iter()
            .map(|(plate, (mut leaders, reasons))| {
                leaders.sort_by(|left, right| {
                    right
                        .board
                        .cmp(&left.board)
                        .then_with(|| {
                            left.first_limit_time
                                .as_deref()
                                .unwrap_or("~")
                                .cmp(right.first_limit_time.as_deref().unwrap_or("~"))
                        })
                        .then_with(|| left.code.cmp(&right.code))
                });
                let count = leaders.len();
                let max_board = leaders[0].board;
                leaders.truncate(3);
                let reason = reasons
                    .into_iter()
                    .max_by(|left, right| left.1.cmp(&right.1).then_with(|| right.0.cmp(&left.0)))
                    .map(|(reason, _)| reason);
                Theme {
                    plate,
                    count,
                    max_board,
                    leaders,
                    reason,
                }
            })
            .collect();
        themes.sort_by(|left, right| {
            right
                .count
                .cmp(&left.count)
                .then_with(|| left.plate.cmp(&right.plate))
        });
        Ok(themes)
    }

    pub fn news(
        &self,
        start: &str,
        end: &str,
        limit: Option<usize>,
        query: Option<&str>,
    ) -> Result<Vec<NewsItem>> {
        let start = datetime(start)?;
        let end = datetime(end)?;
        if start > end {
            return Err("开始时间不能晚于结束时间".into());
        }
        let limit = checked_limit(limit, 200, 10000)?;
        let query = query.map(str::trim).unwrap_or("");
        if query.chars().count() > 100 {
            return Err("搜索词不能超过 100 字".into());
        }
        let rows = self.read_news(
            "SELECT id,stamp,title,content,level,stock FROM news WHERE stamp BETWEEN ?1 AND ?2 AND (contains(title,?3) OR contains(content,?3)) ORDER BY stamp DESC,id DESC LIMIT ?4",
            params![start, end, query, (limit * 2) as i64],
        )?;
        let mut items: Vec<_> = rows.into_iter().map(|(item, _)| item).collect();
        items.truncate(limit);
        Ok(items)
    }

    /// 读取电报并按 id 去重（同一条可能出现在相邻两个窗口里）。
    fn read_news(
        &self,
        sql: &str,
        parameters: impl duckdb::Params,
    ) -> Result<Vec<(NewsItem, String)>> {
        let mut statement = self.connection.prepare(sql).map_err(data_error)?;
        let rows = statement
            .query_map(parameters, |row| {
                Ok((
                    row.get::<_, i64>(1)?,
                    NewsItem {
                        id: row.get(0)?,
                        time: String::new(),
                        title: row.get(2)?,
                        content: row.get(3)?,
                        level: row.get(4)?,
                    },
                    row.get::<_, String>(5)?,
                ))
            })
            .map_err(data_error)?;
        let mut seen = HashSet::new();
        let mut items = Vec::new();
        for row in rows {
            let (stamp, mut item, stock) = row.map_err(data_error)?;
            if !seen.insert(item.id) {
                continue;
            }
            item.time = local(stamp)?.format("%Y-%m-%d %H:%M:%S").to_string();
            items.push((item, stock));
        }
        Ok(items)
    }

    /// 某交易日新闻窗口（前一交易日 15:00 → 当日 15:30）内的电报，按时间升序。
    pub(crate) fn news_window(&self, date: &str) -> Result<Vec<(NewsItem, String)>> {
        let Some(previous) = self.snapshot("news", date).map(|snapshot| snapshot.date) else {
            return Ok(Vec::new());
        };
        self.read_news(
            "SELECT news.id,stamp,title,content,level,stock FROM news JOIN news_windows ON news.id=news_windows.id WHERE news_windows.date=?1::DATE AND stamp BETWEEN ?2 AND ?3 ORDER BY stamp,news.id",
            params![date, timestamp(day(&previous)?, 15, 0), timestamp(day(date)?, 15, 30)],
        )
    }

    pub(crate) fn news_question(
        &mut self,
        kind: Option<&str>,
    ) -> Result<(NewsQuiz, PendingNewsQuiz)> {
        let condition = match kind.unwrap_or("any") {
            "surge" => "(coalesce(is_limit_up,false) OR pct_chg>=7)",
            "plunge" => "pct_chg<=-7",
            "any" => "(coalesce(is_limit_up,false) OR abs(pct_chg)>=7)",
            _ => return Err("kind 应为 surge、plunge 或 any".into()),
        };
        let dates = {
            let mut statement = self.connection.prepare("SELECT DISTINCT strftime(date,'%Y-%m-%d') AS day FROM news_windows ORDER BY random()").map_err(data_error)?;
            statement
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(data_error)?
                .collect::<duckdb::Result<Vec<_>>>()
                .map_err(data_error)?
        };
        let mut rng = rand::rng();
        for date in dates {
            if !self.has_trading_day(&date) {
                continue;
            }
            let items = self.news_window(&date)?;
            if items.len() < 9 {
                continue;
            }
            let themes = self.theme_records(&date)?;
            let mut candidates = {
                let mut statement = self.connection.prepare(&format!("SELECT code,pct_chg,coalesce(is_limit_up,false) FROM bars WHERE date=?::DATE AND {condition} AND pct_chg IS NOT NULL ORDER BY random()")).map_err(data_error)?;
                statement
                    .query_map([&date], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, f64>(1)?,
                            row.get::<_, bool>(2)?,
                        ))
                    })
                    .map_err(data_error)?
                    .collect::<duckdb::Result<Vec<_>>>()
                    .map_err(data_error)?
            };
            // 优先有涨停原因的涨停股；sort_by_key 稳定，同组内保持随机顺序。
            candidates.sort_by_key(|(code, _, limit_up)| {
                !(*limit_up && themes.get(code).is_some_and(|theme| theme.reason.is_some()))
            });
            for (code, actual_pct, _) in candidates {
                if !actual_pct.is_finite() {
                    continue;
                }
                let Ok(symbol) = self.symbol(&code) else {
                    continue;
                };
                let name = symbol.name.clone();
                let theme = themes.get(&code);
                let mut related = Vec::new();
                let mut unrelated = Vec::new();
                for (item, stock) in &items {
                    if related_to(item, &code, &name, theme) {
                        related.push(item);
                    } else if !tagged_with(stock, &code) {
                        unrelated.push(item);
                    }
                }
                if related.is_empty() || unrelated.len() < 8 {
                    continue;
                }
                related.shuffle(&mut rng);
                related.truncate(2);
                let mut correct_ids: Vec<i64> = related.iter().map(|item| item.id).collect();
                correct_ids.sort_unstable();
                let mut selected = related;
                // 干扰项：按时间等分 8 段，每段各取一条，段内优先 A/B 级。
                for index in 0..8 {
                    let start = index * unrelated.len() / 8;
                    let end = (index + 1) * unrelated.len() / 8;
                    let mut bucket = unrelated[start..end].to_vec();
                    bucket.shuffle(&mut rng);
                    bucket.sort_by_key(|item| !matches!(item.level.as_str(), "A" | "B"));
                    selected.push(bucket[0]);
                }
                selected.shuffle(&mut rng);
                let items: Vec<_> = selected
                    .into_iter()
                    .map(|item| NewsQuizItem {
                        id: item.id,
                        time: item.time.clone(),
                        title: item.title.clone(),
                        content: item.content.chars().take(300).collect(),
                    })
                    .collect();
                let quiz = NewsQuiz {
                    quiz_id: uuid::Uuid::new_v4().to_string(),
                    date: date.clone(),
                    code: code.clone(),
                    name,
                    items: items.clone(),
                };
                let pending = PendingNewsQuiz {
                    date,
                    code,
                    items,
                    correct_ids,
                    actual_pct,
                    theme: theme.cloned(),
                    created: std::time::Instant::now(),
                };
                return Ok((quiz, pending));
            }
        }
        Err("未导入新闻数据，或没有同时满足大幅波动、相关新闻和 8 条干扰新闻的题目".into())
    }
}

fn parse_plates(text: Option<&str>) -> Vec<Plate> {
    let values: Vec<serde_json::Value> =
        serde_json::from_str(text.unwrap_or("[]")).unwrap_or_default();
    values
        .iter()
        .filter_map(|value| {
            let name = value.get("name")?.as_str()?.trim();
            (!name.is_empty()).then(|| Plate {
                name: name.into(),
                reason: value
                    .get("reason")
                    .and_then(|reason| reason.as_str())
                    .map(str::trim)
                    .filter(|reason| !reason.is_empty())
                    .map(Into::into),
            })
        })
        .collect()
}

/// 判定电报是否“相关”：标题或正文含股票名称、6 位代码或其题材名之一。
pub(crate) fn related_to(
    item: &NewsItem,
    code: &str,
    name: &str,
    theme: Option<&ThemeRecord>,
) -> bool {
    let contains = |text: &str| {
        let text = text.trim();
        !text.is_empty() && (item.title.contains(text) || item.content.contains(text))
    };
    contains(name)
        || contains(&code[..6])
        || theme.is_some_and(|theme| theme.plates.iter().any(|plate| contains(&plate.name)))
}

/// 财联社自己给电报打的股票标签（如 sz000063）；这类电报不当作干扰项。
fn tagged_with(stock: &str, code: &str) -> bool {
    let Some((number, market)) = code.split_once('.') else {
        return false;
    };
    stock.contains(&format!("{}{number}", market.to_ascii_lowercase()))
}

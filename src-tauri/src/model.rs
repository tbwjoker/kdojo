use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub data_dir: Option<String>,
    pub theme: String,
    pub up_color: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_dir: None,
            theme: "dark".into(),
            up_color: "red".into(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub data_dir: String,
    pub daily_range: [String; 2],
    pub minute_range: Option<[String; 2]>,
    pub symbol_count: usize,
}

#[derive(Clone, Debug, Serialize)]
pub struct Symbol {
    pub code: String,
    pub name: String,
    pub board: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bar {
    pub t: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
    pub amount: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turnover: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pre_close: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit_up: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit_down: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_limit_up: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub board: Option<i32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BarsResponse {
    pub code: String,
    pub name: String,
    pub period: String,
    pub adjust: String,
    pub bars: Vec<Bar>,
    pub has_more: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayInfo {
    pub date: String,
    pub pre_close: Option<f64>,
    pub limit_up: Option<f64>,
    pub limit_down: Option<f64>,
    pub is_limit_up: bool,
    pub touched_up: bool,
    pub broken: bool,
    pub board: i32,
    pub is_st: bool,
    pub pct_chg: Option<f64>,
    pub turnover: Option<f64>,
    pub turnover_free: Option<f64>,
    pub volume_ratio: Option<f64>,
    pub pe: Option<f64>,
    pub pe_ttm: Option<f64>,
    pub pb: Option<f64>,
    pub total_mv: Option<f64>,
    pub circ_mv: Option<f64>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sentiment {
    pub date: String,
    pub n_stocks: i64,
    pub n_up: i64,
    pub n_down: i64,
    pub n_limit_up: i64,
    pub n_limit_down: i64,
    pub n_broken: i64,
    pub broken_rate: Option<f64>,
    pub max_board: i32,
    pub board_ladder: BTreeMap<String, i64>,
    pub yday_limitup_ret: Option<f64>,
    pub yday_board_ret: Option<f64>,
    pub total_amount: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentOverview {
    pub start: String,
    pub end: String,
    pub n_limit_up_avg: f64,
    pub n_limit_down_avg: f64,
    pub broken_rate_avg: Option<f64>,
    pub max_board_max: i32,
    pub yday_limitup_ret_avg: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseCheckin {
    pub date: String,
    pub phase: String,
    pub note: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LadderEntry {
    pub code: String,
    pub name: String,
    pub board: i32,
    pub is_limit_up: bool,
    pub broken: bool,
    pub pct_chg: Option<f64>,
    pub amount: Option<f64>,
    pub turnover: Option<f64>,
    pub circ_mv: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quiz {
    pub quiz_id: String,
    pub mode: String,
    pub code: String,
    pub date: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalInput {
    #[serde(default)]
    pub quiz_id: Option<String>,
    pub mode: String,
    pub code: String,
    pub date: String,
    pub step_date: String,
    #[serde(default)]
    pub step_time: Option<String>,
    pub action: String,
    pub confidence: u8,
    #[serde(default)]
    pub note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pool: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sentiment_phase: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredEntry {
    #[serde(flatten)]
    pub entry: JournalInput,
    pub sentiment_snapshot: Option<Sentiment>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub available: bool,
    pub next_date: Option<String>,
    pub entry_price: Option<f64>,
    pub execution_time: Option<String>,
    pub next_open: Option<f64>,
    pub next_close: Option<f64>,
    pub next_open_ret: Option<f64>,
    pub next_close_ret: Option<f64>,
    pub correct: Option<bool>,
}

impl Outcome {
    pub fn unavailable() -> Self {
        Self {
            available: false,
            next_date: None,
            entry_price: None,
            execution_time: None,
            next_open: None,
            next_close: None,
            next_open_ret: None,
            next_close_ret: None,
            correct: None,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: i64,
    pub created_at: String,
    #[serde(flatten)]
    pub stored: StoredEntry,
    pub outcome: Outcome,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Counts {
    pub count: usize,
    pub evaluated: usize,
    pub correct: usize,
    pub accuracy: Option<f64>,
}

impl Counts {
    pub fn add(&mut self, outcome: &Outcome) {
        self.count += 1;
        self.evaluated += usize::from(outcome.available);
        self.correct += usize::from(outcome.correct == Some(true));
        self.accuracy = (self.evaluated > 0).then(|| self.correct as f64 / self.evaluated as f64);
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total: Counts,
    pub by_mode: BTreeMap<String, Counts>,
    pub by_action: BTreeMap<String, Counts>,
    pub by_sentiment: BTreeMap<String, Counts>,
    pub by_confidence: BTreeMap<String, Counts>,
    pub by_pool: BTreeMap<String, Counts>,
    pub by_phase: BTreeMap<String, Counts>,
    pub by_role: BTreeMap<String, Counts>,
    pub by_month: BTreeMap<String, Counts>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchEntry {
    pub code: String,
    pub name: String,
    pub last_close: Option<f64>,
    pub pct_chg: Option<f64>,
    pub date: String,
}

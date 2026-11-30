use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub data_dir: Option<String>,
    pub theme: String,
    pub up_color: String,
    #[serde(default)]
    pub coach: CoachSettings,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_dir: None,
            theme: "dark".into(),
            up_color: "red".into(),
            coach: CoachSettings::default(),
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
    pub extras: ExtrasMeta,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plates: Option<Vec<Plate>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quiz {
    pub quiz_id: String,
    pub mode: String,
    pub code: String,
    pub date: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_time: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolBaseline {
    pub samples: usize,
    pub up_rate: Option<f64>,
    pub baseline: Option<f64>,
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
    #[serde(default, flatten)]
    pub news: Option<NewsEvaluation>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub available: bool,
    pub fillable: Option<bool>,
    pub limit_unknown: bool,
    pub entry_rule: Option<&'static str>,
    pub entry_date: Option<String>,
    pub exit_date: Option<String>,
    pub exit_price: Option<f64>,
    pub next_date: Option<String>,
    pub entry_price: Option<f64>,
    pub execution_time: Option<String>,
    pub next_open: Option<f64>,
    pub next_close: Option<f64>,
    pub next_open_ret: Option<f64>,
    pub next_close_ret: Option<f64>,
    pub correct: Option<bool>,
    pub legacy_correct: Option<bool>,
    pub scoring: &'static str,
    pub threshold_pct: Option<f64>,
    pub signed_ret: Option<f64>,
}

impl Outcome {
    pub fn unavailable() -> Self {
        Self {
            available: false,
            fillable: None,
            limit_unknown: false,
            entry_rule: None,
            entry_date: None,
            exit_date: None,
            exit_price: None,
            next_date: None,
            entry_price: None,
            execution_time: None,
            next_open: None,
            next_close: None,
            next_open_ret: None,
            next_close_ret: None,
            correct: None,
            legacy_correct: None,
            scoring: "v3",
            threshold_pct: Some(crate::engine::THRESHOLD_PCT),
            signed_ret: None,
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
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub count: usize,
    pub unfilled: usize,
    pub evaluated: usize,
    pub correct: usize,
    pub accuracy: Option<f64>,
    pub ci_low: Option<f64>,
    pub ci_high: Option<f64>,
    pub baseline_bull: Option<f64>,
    pub baseline_bear: Option<f64>,
    pub baseline: Option<f64>,
    pub edge: Option<f64>,
    pub verdict: Option<String>,
    pub avg_signed_ret: Option<f64>,
    pub avg_bull_ret: Option<f64>,
    #[serde(skip)]
    comparisons: usize,
    #[serde(skip)]
    up: usize,
    #[serde(skip)]
    signed_sum: f64,
    #[serde(skip)]
    bull_count: usize,
    #[serde(skip)]
    bull_sum: f64,
}

impl Counts {
    pub fn add(&mut self, outcome: &Outcome, action: &str, mode: &str) {
        self.count += 1;
        if outcome.fillable == Some(false) {
            self.unfilled += 1;
            return;
        }
        if !outcome.available || outcome.correct.is_none() {
            return;
        }
        self.evaluated += 1;
        self.correct += usize::from(outcome.correct == Some(true));
        let accuracy = self.correct as f64 / self.evaluated as f64;
        self.accuracy = Some(accuracy);
        let (low, high) = wilson_interval(self.correct, self.evaluated);
        self.ci_low = Some(low);
        self.ci_high = Some(high);
        let comparison = match (outcome.entry_rule, mode) {
            (Some("deferred_open"), _) => outcome.signed_ret,
            (_, "minute") => outcome.next_open_ret,
            _ => outcome.next_close_ret,
        };
        if mode != "news"
            && let (Some(comparison), Some(signed)) = (comparison, outcome.signed_ret)
        {
            let bullish = matches!(action, "buy" | "hold");
            self.comparisons += 1;
            self.up += usize::from(comparison > crate::engine::THRESHOLD_PCT);
            self.signed_sum += signed;
            if bullish {
                self.bull_count += 1;
                self.bull_sum += comparison;
            }
        }
        if self.comparisons == self.evaluated {
            let bull = self.up as f64 / self.comparisons as f64;
            let baseline = bull.max(1. - bull);
            self.baseline_bull = Some(bull);
            self.baseline_bear = Some(1. - bull);
            self.baseline = Some(baseline);
            self.edge = Some(accuracy - baseline);
            self.avg_signed_ret = Some(self.signed_sum / self.comparisons as f64);
            self.avg_bull_ret =
                (self.bull_count > 0).then(|| self.bull_sum / self.bull_count as f64 - 0.2);
            self.verdict = Some(stat_verdict(self.evaluated, low, high, baseline).into());
        } else {
            self.baseline_bull = None;
            self.baseline_bear = None;
            self.baseline = None;
            self.edge = None;
            self.verdict = None;
            self.avg_signed_ret = None;
            self.avg_bull_ret = None;
        }
    }
}

pub(crate) fn stat_verdict(evaluated: usize, low: f64, high: f64, baseline: f64) -> &'static str {
    if evaluated < 30 {
        "insufficient"
    } else if low > baseline {
        "better"
    } else if high < baseline {
        "worse"
    } else {
        "unclear"
    }
}

pub(crate) fn wilson_interval(correct: usize, evaluated: usize) -> (f64, f64) {
    let samples = evaluated as f64;
    let accuracy = correct as f64 / samples;
    let squared_z = 1.959963984540054_f64.powi(2);
    let denominator = 1. + squared_z / samples;
    let center = (accuracy + squared_z / (2. * samples)) / denominator;
    let margin = (squared_z
        * (accuracy * (1. - accuracy) / samples + squared_z / (4. * samples * samples)))
        .sqrt()
        / denominator;
    ((center - margin).max(0.), (center + margin).min(1.))
}

#[derive(Debug, Default, Serialize)]
pub struct Assessment {
    pub comprehensive: Counts,
    pub special: Counts,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total: Counts,
    pub by_scoring: BTreeMap<String, Counts>,
    pub assessment: Assessment,
    pub by_mode: BTreeMap<String, Counts>,
    pub by_action: BTreeMap<String, Counts>,
    pub by_sentiment: BTreeMap<String, Counts>,
    pub by_confidence: BTreeMap<String, Counts>,
    pub by_pool: BTreeMap<String, Counts>,
    pub by_phase: BTreeMap<String, Counts>,
    pub by_role: BTreeMap<String, Counts>,
    pub by_month: BTreeMap<String, Counts>,
    pub calibration: Vec<Calibration>,
}

impl Stats {
    pub fn calibrate(&mut self) {
        self.calibration = (1..=5)
            .map(|confidence| Calibration {
                confidence,
                counts: self
                    .by_confidence
                    .get(&confidence.to_string())
                    .cloned()
                    .unwrap_or_default(),
            })
            .collect();
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct CoachSettings {
    pub enabled: bool,
    pub base_url: String,
    pub model: String,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct ExtrasMeta {
    pub themes: Option<DateRange>,
    pub news: Option<NewsRange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct DateRange {
    pub start: String,
    pub end: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct NewsRange {
    pub days: usize,
    pub start: String,
    pub end: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Plate {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeLeader {
    pub code: String,
    pub name: String,
    pub board: i32,
    pub first_limit_time: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    pub plate: String,
    pub count: usize,
    pub max_board: i32,
    pub leaders: Vec<ThemeLeader>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct NewsItem {
    #[serde(with = "news_id")]
    pub id: i64,
    pub time: String,
    pub title: String,
    pub content: String,
    pub level: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct NewsQuizItem {
    #[serde(with = "news_id")]
    pub id: i64,
    pub time: String,
    pub title: String,
    pub content: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsQuiz {
    pub quiz_id: String,
    pub date: String,
    pub code: String,
    pub name: String,
    pub items: Vec<NewsQuizItem>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsEvaluation {
    #[serde(with = "news_ids")]
    pub picks: Vec<i64>,
    #[serde(with = "news_ids")]
    pub correct_ids: Vec<i64>,
    pub direction_correct: bool,
    pub actual_pct: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsAnswer {
    pub journal_id: i64,
    #[serde(with = "news_ids")]
    pub correct_ids: Vec<i64>,
    #[serde(with = "news_ids")]
    pub picked_correct: Vec<i64>,
    #[serde(with = "news_ids")]
    pub false_picks: Vec<i64>,
    pub direction_correct: bool,
    pub actual_pct: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plates: Option<Vec<Plate>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minute: Option<NewsMinute>,
}

#[derive(Debug, Serialize)]
pub struct NewsMinute {
    pub bars: Vec<Bar>,
    pub markers: Vec<NewsMarker>,
}

#[derive(Clone, Debug, Serialize)]
pub struct NewsMarker {
    #[serde(with = "news_id")]
    pub id: i64,
    pub time: String,
    pub t: i64,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsStats {
    pub quizzes: usize,
    pub hit_rate: f64,
    pub precision: f64,
    pub direction_accuracy: f64,
    pub recent: Vec<NewsRecent>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsRecent {
    pub id: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quiz_id: Option<String>,
    pub date: String,
    pub code: String,
    pub hit: bool,
    pub precision: f64,
    pub direction_correct: bool,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsAnswerInput {
    pub quiz_id: String,
    #[serde(with = "news_ids")]
    pub picks: Vec<i64>,
    pub direction: String,
    pub strength: u8,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Serialize)]
pub struct Calibration {
    pub confidence: u8,
    #[serde(flatten)]
    pub counts: Counts,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub stage: u8,
    pub due_date: String,
    pub last_reviewed_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Mistake {
    #[serde(flatten)]
    pub entry: JournalEntry,
    pub review: Review,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CoachResponse {
    pub markdown: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoachHistory {
    pub key: String,
    pub entry_ids: Vec<i64>,
    pub created_at: String,
    pub model: String,
    pub markdown: String,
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

/// 新闻 id 对前端统一序列化为字符串，读取时数字和字符串都接受。
pub mod news_id {
    use serde::{Deserialize, Deserializer, Serializer};

    #[derive(Deserialize)]
    #[serde(untagged)]
    pub(crate) enum Raw {
        Number(i64),
        Text(String),
    }

    impl Raw {
        pub(crate) fn value<E: serde::de::Error>(self) -> Result<i64, E> {
            match self {
                Raw::Number(value) => Ok(value),
                Raw::Text(text) => text
                    .trim()
                    .parse()
                    .map_err(|_| E::custom("新闻 id 必须为整数")),
            }
        }
    }

    pub fn serialize<S: Serializer>(id: &i64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(id)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<i64, D::Error> {
        Raw::deserialize(deserializer)?.value()
    }
}

pub mod news_ids {
    use super::news_id::Raw;
    use serde::ser::SerializeSeq;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(ids: &[i64], serializer: S) -> Result<S::Ok, S::Error> {
        let mut sequence = serializer.serialize_seq(Some(ids.len()))?;
        for id in ids {
            sequence.serialize_element(&id.to_string())?;
        }
        sequence.end()
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<i64>, D::Error> {
        Vec::<Raw>::deserialize(deserializer)?
            .into_iter()
            .map(Raw::value)
            .collect()
    }
}

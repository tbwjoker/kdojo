use crate::backend::Backend;
use crate::engine::{Result, valid_phase};
use crate::model::{Sentiment, stat_verdict, wilson_interval};
use crate::time::day;
use rand::Rng;
use serde::Serialize;
use std::collections::BTreeMap;

pub const SENTIMENT_HORIZON: usize = 5;
pub const SENTIMENT_RULE: &str = "未来5日涨停家数均值 > T0 涨停家数 为升温";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizOutcome {
    pub horizon: usize,
    pub l0: i64,
    pub l5: f64,
    pub actual: String,
    pub correct: bool,
    pub premium5: Option<f64>,
    pub max_board5: i32,
    pub limit_down5: f64,
    pub rule: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizRecord {
    pub id: i64,
    pub date: String,
    pub phase: String,
    pub forecast: String,
    pub note: String,
    pub created_at: String,
    pub outcome: Option<SentimentQuizOutcome>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizPoint {
    pub n_limit_up: i64,
    pub broken_rate: Option<f64>,
    pub max_board: i32,
    pub yday_limitup_ret: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizQuestion {
    pub quiz_id: String,
    pub history: Vec<SentimentQuizPoint>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizReveal {
    pub window_data: Vec<Sentiment>,
    pub anchor_index: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizAdded {
    #[serde(flatten)]
    pub record: SentimentQuizRecord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reveal: Option<SentimentQuizReveal>,
}

pub(crate) struct PendingSentimentQuiz {
    id: String,
    date: String,
    saved: Option<SentimentQuizRecord>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizMetrics {
    pub evaluated: usize,
    pub correct: usize,
    pub accuracy: Option<f64>,
    pub ci_low: Option<f64>,
    pub ci_high: Option<f64>,
    pub baseline_up: Option<f64>,
    pub baseline_down: Option<f64>,
    pub baseline: Option<f64>,
    pub edge: Option<f64>,
    pub verdict: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizGroup {
    pub count: usize,
    #[serde(flatten)]
    pub metrics: SentimentQuizMetrics,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizPhase {
    pub phase: String,
    pub count: usize,
    pub evaluated: usize,
    pub up_rate: Option<f64>,
    pub avg_l5vs_l0_pct: Option<f64>,
    pub avg_premium5: Option<f64>,
    pub forecast_accuracy: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentimentQuizStats {
    pub total: usize,
    #[serde(flatten)]
    pub metrics: SentimentQuizMetrics,
    pub by_phase: Vec<SentimentQuizPhase>,
    pub by_forecast: BTreeMap<String, SentimentQuizGroup>,
}

fn mean(values: impl Iterator<Item = f64>) -> Option<f64> {
    let values: Vec<_> = values.collect();
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

pub fn evaluate(series: &[Sentiment], date: &str, forecast: &str) -> Option<SentimentQuizOutcome> {
    let index = series
        .binary_search_by(|row| row.date.as_str().cmp(date))
        .ok()?;
    let future = series.get(index + 1..index + 1 + SENTIMENT_HORIZON)?;
    let l0 = series[index].n_limit_up;
    let sum: i64 = future.iter().map(|row| row.n_limit_up).sum();
    let actual = if sum > l0 * SENTIMENT_HORIZON as i64 {
        "up"
    } else {
        "down"
    };
    Some(SentimentQuizOutcome {
        horizon: SENTIMENT_HORIZON,
        l0,
        l5: sum as f64 / SENTIMENT_HORIZON as f64,
        actual: actual.into(),
        correct: forecast == actual,
        premium5: mean(future.iter().filter_map(|row| row.yday_limitup_ret)),
        max_board5: future.iter().map(|row| row.max_board).max()?,
        limit_down5: future
            .iter()
            .map(|row| row.n_limit_down as f64)
            .sum::<f64>()
            / SENTIMENT_HORIZON as f64,
        rule: SENTIMENT_RULE,
    })
}

fn metrics(records: &[&SentimentQuizRecord]) -> SentimentQuizMetrics {
    let outcomes: Vec<_> = records
        .iter()
        .filter_map(|record| record.outcome.as_ref())
        .collect();
    let evaluated = outcomes.len();
    let correct = outcomes.iter().filter(|outcome| outcome.correct).count();
    let accuracy = (evaluated > 0).then(|| correct as f64 / evaluated as f64);
    let interval = (evaluated > 0).then(|| wilson_interval(correct, evaluated));
    let baseline_up = mean(
        outcomes
            .iter()
            .map(|outcome| f64::from(outcome.actual == "up")),
    );
    let baseline_down = baseline_up.map(|up| 1. - up);
    let baseline = baseline_up.map(|up| up.max(1. - up));
    SentimentQuizMetrics {
        evaluated,
        correct,
        accuracy,
        ci_low: interval.map(|(low, _)| low),
        ci_high: interval.map(|(_, high)| high),
        baseline_up,
        baseline_down,
        baseline,
        edge: accuracy
            .zip(baseline)
            .map(|(accuracy, baseline)| accuracy - baseline),
        verdict: interval
            .zip(baseline)
            .map_or("insufficient", |((low, high), baseline)| {
                stat_verdict(evaluated, low, high, baseline)
            })
            .into(),
    }
}

pub fn summarize(records: &[SentimentQuizRecord]) -> SentimentQuizStats {
    let mut phases: BTreeMap<String, Vec<&SentimentQuizRecord>> = BTreeMap::new();
    for record in records {
        phases.entry(record.phase.clone()).or_default().push(record);
    }
    SentimentQuizStats {
        total: records.len(),
        metrics: metrics(&records.iter().collect::<Vec<_>>()),
        by_phase: phases
            .into_iter()
            .map(|(phase, rows)| {
                let stats = metrics(&rows);
                let outcomes: Vec<_> = rows.iter().filter_map(|row| row.outcome.as_ref()).collect();
                SentimentQuizPhase {
                    phase,
                    count: rows.len(),
                    evaluated: stats.evaluated,
                    up_rate: stats.baseline_up,
                    avg_l5vs_l0_pct: mean(
                        outcomes
                            .iter()
                            .filter(|outcome| outcome.l0 > 0)
                            .map(|outcome| (outcome.l5 / outcome.l0 as f64 - 1.) * 100.),
                    ),
                    avg_premium5: mean(outcomes.iter().filter_map(|outcome| outcome.premium5)),
                    forecast_accuracy: stats.accuracy,
                }
            })
            .collect(),
        by_forecast: ["up", "down"]
            .into_iter()
            .map(|forecast| {
                let rows: Vec<_> = records
                    .iter()
                    .filter(|record| record.forecast == forecast)
                    .collect();
                (
                    forecast.into(),
                    SentimentQuizGroup {
                        count: rows.len(),
                        metrics: metrics(&rows),
                    },
                )
            })
            .collect(),
    }
}

impl Backend {
    pub fn sentiment_quiz_random(&mut self) -> Result<SentimentQuizQuestion> {
        let series = self.engine()?.sentiment("0001-01-01", "9999-12-31")?;
        let candidates: Vec<_> = (19..series.len().saturating_sub(SENTIMENT_HORIZON)).collect();
        if candidates.is_empty() {
            return Err("需要至少 25 个交易日的历史情绪数据（含未来 5 日）".into());
        }
        let mut selected = rand::rng().random_range(0..candidates.len());
        if candidates.len() > 1
            && self
                .sentiment_quiz
                .as_ref()
                .is_some_and(|pending| pending.date == series[candidates[selected]].date)
        {
            selected = (selected + 1) % candidates.len();
        }
        let index = candidates[selected];
        let quiz_id = uuid::Uuid::new_v4().to_string();
        let history = series[index - 19..=index]
            .iter()
            .map(|row| SentimentQuizPoint {
                n_limit_up: row.n_limit_up,
                broken_rate: row.broken_rate,
                max_board: row.max_board,
                yday_limitup_ret: row.yday_limitup_ret,
            })
            .collect();
        self.sentiment_quiz = Some(PendingSentimentQuiz {
            id: quiz_id.clone(),
            date: series[index].date.clone(),
            saved: None,
        });
        Ok(SentimentQuizQuestion { quiz_id, history })
    }

    pub fn sentiment_quiz_add(
        &mut self,
        date: Option<&str>,
        quiz_id: Option<&str>,
        phase: &str,
        forecast: &str,
        note: &str,
    ) -> Result<SentimentQuizAdded> {
        valid_phase(phase)?;
        if !matches!(forecast, "up" | "down") {
            return Err("预判应为 up 或 down".into());
        }
        let (date, saved) = match (date, quiz_id) {
            (Some(date), None) => (date.to_owned(), None),
            (None, Some(quiz_id)) => {
                let pending = self
                    .sentiment_quiz
                    .as_ref()
                    .filter(|pending| pending.id == quiz_id)
                    .ok_or("题目已失效，请重新抽题")?;
                (pending.date.clone(), pending.saved.clone())
            }
            _ => return Err("date 与 quizId 必须且只能提供一个".into()),
        };
        day(&date)?;
        if saved.as_ref().is_some_and(|saved| {
            saved.phase != phase || saved.forecast != forecast || saved.note != note
        }) {
            return Err("本题已保存，不能修改揭晓前的判断".into());
        }
        let series = self.engine()?.sentiment("0001-01-01", "9999-12-31")?;
        let index = series
            .binary_search_by(|row| row.date.cmp(&date))
            .map_err(|_| "该日期没有情绪数据")?;
        let outcome = evaluate(&series, &date, forecast);
        let mut record = match saved {
            Some(saved) => saved,
            None => self
                .local
                .sentiment_quiz_add(&date, phase, forecast, note)?,
        };
        record.outcome = outcome;
        let reveal = if quiz_id.is_some() {
            if let Some(pending) = self.sentiment_quiz.as_mut() {
                pending.saved = Some(record.clone());
            }
            let start = index.saturating_sub(20);
            Some(SentimentQuizReveal {
                window_data: series[start..(index + 21).min(series.len())].to_vec(),
                anchor_index: index - start,
            })
        } else {
            None
        };
        Ok(SentimentQuizAdded { record, reveal })
    }

    pub fn sentiment_quiz_list(
        &mut self,
        limit: Option<usize>,
    ) -> Result<Vec<SentimentQuizRecord>> {
        if limit.is_some_and(|limit| limit > 10000) {
            return Err("limit 不能超过 10000".into());
        }
        let mut records = self.local.sentiment_quiz_list(limit)?;
        if !records.is_empty() {
            let series = self.engine()?.sentiment("0001-01-01", "9999-12-31")?;
            for record in &mut records {
                record.outcome = evaluate(&series, &record.date, &record.forecast);
            }
        }
        Ok(records)
    }

    pub fn sentiment_quiz_stats(&mut self) -> Result<SentimentQuizStats> {
        Ok(summarize(&self.sentiment_quiz_list(None)?))
    }
}

use kdojo_lib::model::{Counts, Outcome};
use serde_json::json;

fn outcome(comparison: f64, bullish: bool) -> Outcome {
    Outcome {
        available: true,
        next_open_ret: Some(comparison),
        next_close_ret: Some(comparison),
        correct: Some((comparison > 0.5) == bullish),
        signed_ret: Some(if bullish { comparison } else { -comparison }),
        ..Outcome::unavailable()
    }
}

fn scored(correct: usize, samples: usize) -> Counts {
    let mut counts = Counts::default();
    for index in 0..samples {
        let comparison = if index % 2 == 0 { 1. } else { -1. };
        let bullish = (comparison > 0.5) == (index < correct);
        counts.add(
            &outcome(comparison, bullish),
            if bullish { "buy" } else { "sell" },
            "daily",
        );
    }
    counts
}

#[test]
fn wilson_baselines_edges_and_all_verdicts() {
    let counts = scored(55, 100);
    assert!((counts.ci_low.unwrap() - 0.452446).abs() < 0.000001);
    assert!((counts.ci_high.unwrap() - 0.643855).abs() < 0.000001);
    assert_eq!(counts.baseline_bull, Some(0.5));
    assert_eq!(counts.baseline_bear, Some(0.5));
    assert_eq!(counts.baseline, Some(0.5));
    assert!((counts.edge.unwrap() - 0.05).abs() < 1e-10);
    assert_eq!(counts.verdict.as_deref(), Some("unclear"));
    assert_eq!(scored(80, 100).verdict.as_deref(), Some("better"));
    assert_eq!(scored(20, 100).verdict.as_deref(), Some("worse"));
    assert_eq!(scored(29, 29).verdict.as_deref(), Some("insufficient"));
    assert_eq!(scored(30, 30).verdict.as_deref(), Some("better"));
    assert!(scored(0, 100).ci_low.unwrap().abs() < 1e-10);
    assert!((scored(100, 100).ci_high.unwrap() - 1.).abs() < 1e-10);
}

#[test]
fn returns_costs_threshold_and_unavailable_samples() {
    let mut counts = Counts::default();
    counts.add(&outcome(2., true), "buy", "daily");
    counts.add(&outcome(-0.4, false), "watch", "minute");
    counts.add(&outcome(0.5, true), "hold", "daily");
    counts.add(&Outcome::unavailable(), "buy", "daily");
    assert_eq!((counts.count, counts.evaluated, counts.correct), (4, 3, 2));
    assert!((counts.baseline_bull.unwrap() - 1. / 3.).abs() < 1e-10);
    assert!((counts.baseline_bear.unwrap() - 2. / 3.).abs() < 1e-10);
    assert!(counts.edge.unwrap().abs() < 1e-10);
    assert!((counts.avg_signed_ret.unwrap() - 2.9 / 3.).abs() < 1e-10);
    assert!((counts.avg_bull_ret.unwrap() - 1.05).abs() < 1e-10);
    let mut bears = Counts::default();
    bears.add(&outcome(0.5, false), "flat", "daily");
    assert_eq!(bears.baseline, Some(1.));
    assert_eq!(bears.avg_signed_ret, Some(-0.5));
    assert_eq!(bears.avg_bull_ret, None);
    let mut empty = Counts::default();
    assert_eq!(Outcome::unavailable().legacy_correct, None);
    assert_eq!(Outcome::unavailable().scoring, "v3");
    empty.add(&Outcome::unavailable(), "buy", "minute");
    let value = serde_json::to_value(empty).unwrap();
    for field in [
        "accuracy",
        "ciLow",
        "ciHigh",
        "baselineBull",
        "baselineBear",
        "baseline",
        "edge",
        "verdict",
        "avgSignedRet",
        "avgBullRet",
    ] {
        assert_eq!(value[field], json!(null), "{field}");
    }
}

#[test]
fn minute_counts_use_next_open_and_news_does_not_get_a_trading_baseline() {
    let mut counts = Counts::default();
    let mut minute = outcome(-1., false);
    minute.next_close_ret = Some(10.);
    counts.add(&minute, "sell", "minute");
    assert_eq!(counts.baseline_bull, Some(0.));
    assert_eq!(counts.avg_signed_ret, Some(1.));
    counts.add(
        &Outcome {
            available: true,
            correct: Some(true),
            threshold_pct: None,
            ..Outcome::unavailable()
        },
        "buy",
        "news",
    );
    assert_eq!(counts.accuracy, Some(1.));
    assert!(counts.baseline.is_none() && counts.edge.is_none());
}

#[test]
fn statistics_ignore_legacy_correctness() {
    let mut counts = Counts::default();
    let mut entry = outcome(0.5, true);
    entry.legacy_correct = Some(true);
    counts.add(&entry, "buy", "daily");
    assert_eq!(counts.correct, 0);
    assert_eq!(counts.accuracy, Some(0.));
    assert_eq!(counts.edge, Some(-1.));
}

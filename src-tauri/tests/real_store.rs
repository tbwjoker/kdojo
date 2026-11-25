use kdojo_lib::engine::Engine;
use kdojo_lib::time::{day, timestamp};
use serde_json::json;
use std::path::Path;

#[test]
#[ignore = "需要通过 FUPAN_STORE 指定只读真实数据目录"]
fn real_limitup_ipo_and_replay_reference() {
    let store = std::env::var("FUPAN_STORE").expect("请设置 FUPAN_STORE");
    let mut engine = Engine::open(Path::new(&store)).unwrap();
    let end = json!("2020-08-24");
    let bars = engine
        .bars("300313.SZ", "1d", Some(&end), Some(3), Some("none"))
        .unwrap();
    let last = bars.bars.last().unwrap();
    assert_eq!(last.close, 9.31);
    assert_eq!(last.limit_up, Some(9.31));
    assert_eq!(last.is_limit_up, Some(true));
    assert_eq!(last.board, Some(4));
    assert!(
        bars.bars
            .iter()
            .all(|bar| bar.t <= timestamp(day("2020-08-24").unwrap(), 15, 0))
    );
    let end = json!("2026-11-20");
    let ipo = engine
        .bars("688827.SH", "1d", Some(&end), Some(20), Some("none"))
        .unwrap();
    assert!(ipo.bars[..5].iter().all(|bar| bar.limit_up.is_none()));
    assert!(ipo.bars[5].limit_up.is_some());
    assert!(
        engine
            .bars(
                "688827.SH",
                "1d",
                Some(&json!("2026-11-10")),
                Some(1),
                Some("qfq")
            )
            .is_err()
    );
    let minute = engine
        .bars(
            "600519.SH",
            "1m",
            Some(&json!("2024-02-08")),
            Some(241),
            Some("qfq"),
        )
        .unwrap();
    let unadjusted = engine
        .bars(
            "600519.SH",
            "1m",
            Some(&json!("2024-02-08")),
            Some(241),
            Some("none"),
        )
        .unwrap();
    assert_eq!(minute.bars.len(), 241);
    assert_eq!(
        minute.bars.last().unwrap().close,
        unadjusted.bars.last().unwrap().close
    );
}

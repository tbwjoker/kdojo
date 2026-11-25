//! v0.4：题材、新闻辨析、校准、错题本、AI 教练。
//! 用合成行情、题材和新闻构造临时 store，tempfile 自动清理。

use duckdb::Connection;
use kdojo_lib::backend::Backend;
use kdojo_lib::coach::MemoryKeyStore;
use kdojo_lib::model::NewsAnswerInput;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use tempfile::TempDir;

fn copy(connection: &Connection, query: &str, path: &Path) {
    connection
        .execute_batch(&format!(
            "COPY ({query}) TO '{}' (FORMAT PARQUET)",
            path.display()
        ))
        .unwrap();
}

struct Fixture {
    store: TempDir,
    app: TempDir,
}

impl Fixture {
    fn new(with_extras: bool) -> Self {
        let store = tempfile::tempdir().unwrap();
        let root = store.path();
        for directory in ["daily", "daily_flags", "minute/2019-02", "extras"] {
            std::fs::create_dir_all(root.join(directory)).unwrap();
        }
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch("
            CREATE TABLE names AS SELECT * FROM (VALUES ('000063.SZ','中兴通讯'),('000410.SZ','沈阳机床'),('000555.SZ','神州信息'),('000001.SZ','平安银行')) v(code,name);
            CREATE TABLE days AS SELECT CAST(stamp AS DATE) AS date FROM generate_series(TIMESTAMP '2019-01-02',TIMESTAMP '2019-03-08',INTERVAL 1 DAY) g(stamp) WHERE isodow(stamp)<=5;
            CREATE TABLE source AS SELECT code,date,
              CASE WHEN (code='000063.SZ' AND date='2019-02-25') OR (code IN ('000410.SZ','000555.SZ') AND date='2019-01-15') THEN 10.0 ELSE 0.0 END::DOUBLE AS pct_chg
              FROM names CROSS JOIN days;
            CREATE TABLE daily_source AS SELECT code,date,10.0::DOUBLE AS open,11.0::DOUBLE AS high,9.0::DOUBLE AS low,
              (10.0*(1+pct_chg/100))::DOUBLE AS close,10.0::DOUBLE AS pre_close,100.0::DOUBLE AS volume,1000.0::DOUBLE AS amount,
              1.0::DOUBLE AS turnover,2.0::DOUBLE AS turnover_free,3.0::DOUBLE AS volume_ratio,4.0::DOUBLE AS pe,5.0::DOUBLE AS pe_ttm,
              6.0::DOUBLE AS pb,2000.0::DOUBLE AS total_mv,1000.0::DOUBLE AS circ_mv,pct_chg,1.0::DOUBLE AS hfq FROM source;
            CREATE TABLE flag_source AS SELECT code,date,11.0::DOUBLE AS limit_up,9.0::DOUBLE AS limit_down,
              (pct_chg>=10) AS is_limit_up,(pct_chg>=10) AS touched_up,false AS is_limit_down,false AS broken,
              CASE WHEN pct_chg>=10 THEN 1 ELSE 0 END::INTEGER AS board,false AS is_st,(pct_chg>=10) AS first_board,false AS unlimited FROM source;
            CREATE TABLE mood AS SELECT date,4::BIGINT AS n_stocks,1::BIGINT AS n_up,1::BIGINT AS n_down,1::BIGINT AS n_limit_up,
              0::BIGINT AS n_limit_down,0::BIGINT AS n_broken,0.1::DOUBLE AS broken_rate,1::INTEGER AS max_board,'{\"1\":1}' AS board_ladder,
              1.0::DOUBLE AS yday_limitup_ret,2.0::DOUBLE AS yday_board_ret,1.0::DOUBLE AS total_amount FROM days;
            CREATE TABLE minute_source AS SELECT stamp AS datetime,CAST(stamp AS DATE) AS date,1000::INTEGER AS open_cents,1100::INTEGER AS high_cents,
              900::INTEGER AS low_cents,1100::INTEGER AS close_cents,1.0::DOUBLE AS volume,1000.0::DOUBLE AS amount FROM (
              SELECT stamp FROM generate_series(TIMESTAMP '2019-02-25 09:30',TIMESTAMP '2019-02-25 11:30',INTERVAL 1 MINUTE) g(stamp)
              UNION ALL SELECT stamp FROM generate_series(TIMESTAMP '2019-02-25 13:01',TIMESTAMP '2019-02-25 15:00',INTERVAL 1 MINUTE) g(stamp));
        ").unwrap();
        copy(
            &connection,
            "SELECT * FROM daily_source ORDER BY code,date",
            &root.join("daily/2019.parquet"),
        );
        copy(
            &connection,
            "SELECT * FROM flag_source ORDER BY date,code",
            &root.join("daily_flags/2019.parquet"),
        );
        copy(
            &connection,
            "SELECT * FROM mood ORDER BY date",
            &root.join("sentiment.parquet"),
        );
        copy(
            &connection,
            "SELECT code,date,1.0::DOUBLE AS hfq FROM source ORDER BY code,date",
            &root.join("factors.parquet"),
        );
        copy(
            &connection,
            "SELECT * FROM names",
            &root.join("names.parquet"),
        );
        copy(
            &connection,
            "SELECT '000063.SZ' AS code,'2019-02' AS month,DATE '2019-02-25' AS first,DATE '2019-02-25' AS last,241::BIGINT AS rows",
            &root.join("minute_index.parquet"),
        );
        copy(
            &connection,
            "SELECT * FROM minute_source ORDER BY datetime",
            &root.join("minute/2019-02/000063.SZ.parquet"),
        );
        if with_extras {
            connection.execute_batch(r#"
                CREATE TABLE synthetic_themes AS SELECT * FROM (VALUES
                    (DATE '2019-01-14','000001.SZ','平安银行',TIMESTAMPTZ '2019-01-14 01:45:00+00',1,'合成测试：金融题材','[{"name":"金融","reason":"合成测试因素"}]','ok'),
                    (DATE '2019-01-15','000410.SZ','沈阳机床',TIMESTAMPTZ '2019-01-15 01:35:00+00',3,'合成测试：沈阳企业自动化项目','[{"name":"工业互联网","reason":"合成测试项目"}]','ok'),
                    (DATE '2019-01-15','000555.SZ','神州信息',TIMESTAMPTZ '2019-01-15 01:40:00+00',2,'合成测试：数字化项目','[{"name":"工业互联网","reason":"合成测试项目"}]','ok'),
                    (DATE '2019-01-15','000001.SZ','平安银行',TIMESTAMPTZ '2019-01-15 01:50:00+00',2,'合成测试：金融信息化','[{"name":"工业互联网","reason":"合成测试项目"},{"name":"金融","reason":"合成测试因素"}]','ok'),
                    (DATE '2019-01-15','000063.SZ','中兴通讯',TIMESTAMPTZ '2019-01-15 02:00:00+00',1,'合成测试：设备项目','[{"name":"工业互联网","reason":"合成测试项目"}]','ok'),
                    (DATE '2019-02-25','000063.SZ','中兴通讯',TIMESTAMPTZ '2019-02-25 01:35:00+00',1,'5G 商用预期','[{"name":"通信设备","reason":"合成测试催化"}]','ok')
                ) synthetic(date,code,name,first_limit_time,board,stock_reason,plates,status);
                CREATE TABLE synthetic_news AS SELECT
                    (9007199254741000+item_index)::BIGINT AS id,
                    CAST('2019-02-25 01:'||lpad(item_index::VARCHAR,2,'0')||':00+00' AS TIMESTAMPTZ) AS ctime,
                    CASE item_index WHEN 0 THEN '合成新闻：中兴通讯测试催化 A'
                        WHEN 1 THEN '合成新闻：通信设备测试催化 B'
                        ELSE '合成新闻：其他行业样本 '||item_index END AS title,
                    repeat('合成测试文本，仅用于验证程序。',40) AS content,
                    'B' AS level,
                    CASE WHEN item_index IN (0,2) THEN 'sz000063' ELSE '' END AS stock,
                    DATE '2019-02-25' AS window_date,
                    [DATE '2019-02-25'] AS window_dates
                    FROM range(34) generated(item_index);
            "#).unwrap();
            copy(
                &connection,
                "SELECT * FROM synthetic_themes ORDER BY date,code",
                &root.join("extras/xgb_limitup.parquet"),
            );
            copy(
                &connection,
                "SELECT * FROM synthetic_news ORDER BY ctime,id",
                &root.join("extras/cls_telegraph.parquet"),
            );
        }
        Self {
            store,
            app: tempfile::tempdir().unwrap(),
        }
    }

    fn backend(&self) -> Backend {
        let mut backend =
            Backend::open_with_keys(self.app.path(), Box::new(MemoryKeyStore::default())).unwrap();
        backend
            .set_settings(json!({ "dataDir": self.store.path() }))
            .unwrap();
        backend
    }
}

fn sample_news(fixture: &Fixture) -> HashMap<i64, (String, String)> {
    let connection = Connection::open_in_memory().unwrap();
    let mut statement = connection
        .prepare(&format!(
            "SELECT id,coalesce(title,'')||'\n'||coalesce(content,''),coalesce(stock,'') FROM read_parquet('{}')",
            fixture.store.path().join("extras/cls_telegraph.parquet").display()
        ))
        .unwrap();
    statement
        .query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn to_json<T: serde::Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap()
}

fn id(value: &Value) -> i64 {
    value
        .as_str()
        .expect("新闻 id 以字符串返回")
        .parse()
        .unwrap()
}

#[test]
fn missing_extras_keep_old_behaviour() {
    let fixture = Fixture::new(false);
    let mut backend = fixture.backend();
    let engine = backend.engine().unwrap();
    let meta = to_json(&engine.meta());
    assert_eq!(meta["extras"], json!({ "themes": null, "news": null }));
    let ladder = to_json(&engine.ladder("2019-01-15").unwrap());
    assert_eq!(ladder.as_array().unwrap().len(), 2);
    for row in ladder.as_array().unwrap() {
        assert!(row.get("plates").is_none() && row.get("reason").is_none());
    }
    assert!(engine.themes("2019-01-15", None).unwrap().is_empty());
    assert!(
        engine
            .news("2019-01-01 00:00:00", "2019-12-31 00:00:00", None, None)
            .unwrap()
            .is_empty()
    );
    assert!(backend.news_quiz_random(None).is_err());
    let stats = to_json(&backend.news_stats().unwrap());
    assert_eq!(stats["quizzes"], 0);
    // 损坏的 extras 只让 extras 失效，数据目录照常打开。
    std::fs::write(
        fixture.store.path().join("extras/xgb_limitup.parquet"),
        b"not parquet",
    )
    .unwrap();
    let mut backend = fixture.backend();
    let meta = to_json(&backend.engine().unwrap().meta());
    assert!(meta["extras"]["themes"].is_null());
    assert!(meta["extras"]["error"].as_str().unwrap().contains("题材"));
    assert!(backend.engine().unwrap().ladder("2019-01-15").is_ok());
}

#[test]
fn themes_and_ladder_respect_close_visibility() {
    let fixture = Fixture::new(true);
    let mut backend = fixture.backend();
    let engine = backend.engine().unwrap();
    let meta = to_json(&engine.meta());
    assert_eq!(
        meta["extras"]["themes"],
        json!({ "start": "2019-01-14", "end": "2019-02-25" })
    );
    assert_eq!(
        meta["extras"]["news"],
        json!({ "days": 1, "start": "2019-02-25", "end": "2019-02-25" })
    );

    let full = to_json(&engine.ladder("2019-01-15").unwrap());
    let shenji = full
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["code"] == "000410.SZ")
        .unwrap();
    assert!(shenji["reason"].as_str().unwrap().contains("沈阳"));
    assert!(
        shenji["plates"]
            .as_array()
            .unwrap()
            .iter()
            .any(|plate| plate["name"] == "工业互联网" && plate["reason"].is_string())
    );

    let hidden = to_json(&engine.ladder_visible("2019-01-15", false, None).unwrap());
    for row in hidden.as_array().unwrap() {
        assert!(row.get("reason").is_none());
        for plate in row["plates"].as_array().unwrap() {
            assert!(plate.get("reason").is_none() && plate["name"].is_string());
        }
    }
    let intraday = to_json(
        &engine
            .ladder_visible("2019-01-15", true, Some("2019-01-15 14:59:59"))
            .unwrap(),
    );
    assert!(intraday.as_array().unwrap().is_empty());
    let after = to_json(
        &engine
            .ladder_visible("2019-01-15", true, Some("2019-01-15 15:00:00"))
            .unwrap(),
    );
    assert_eq!(after, full);

    assert!(
        engine
            .themes("2019-01-15", Some("2019-01-15 10:00:00"))
            .unwrap()
            .is_empty()
    );
    let themes = to_json(&engine.themes("2019-01-15", None).unwrap());
    let themes = themes.as_array().unwrap();
    assert!(!themes.is_empty());
    for pair in themes.windows(2) {
        assert!(pair[0]["count"].as_u64() >= pair[1]["count"].as_u64());
    }
    for theme in themes {
        let leaders = theme["leaders"].as_array().unwrap();
        assert!(!leaders.is_empty() && leaders.len() <= 3);
        assert_eq!(theme["maxBoard"], leaders[0]["board"]);
        assert!(leaders.len() as u64 <= theme["count"].as_u64().unwrap());
        for pair in leaders.windows(2) {
            let (left, right) = (pair[0]["board"].as_i64(), pair[1]["board"].as_i64());
            assert!(
                left > right
                    || (left == right
                        && pair[0]["firstLimitTime"].as_str()
                            <= pair[1]["firstLimitTime"].as_str())
            );
        }
    }
    let industry = themes
        .iter()
        .find(|theme| theme["plate"] == "工业互联网")
        .unwrap();
    assert!(
        industry["leaders"]
            .as_array()
            .unwrap()
            .iter()
            .any(|leader| leader["code"] == "000410.SZ")
    );
    // 带时区的首封时间按北京时间输出。
    let first = industry["leaders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|leader| leader["code"] == "000410.SZ")
        .unwrap();
    assert_eq!(first["firstLimitTime"], "09:35:00");
    assert_eq!(industry["count"], 4);
    assert_eq!(industry["leaders"].as_array().unwrap().len(), 3);
}

#[test]
fn news_only_up_to_end_in_reverse_order_with_query() {
    let fixture = Fixture::new(true);
    let mut backend = fixture.backend();
    let engine = backend.engine().unwrap();
    let all = engine
        .news(
            "2019-02-22 15:00:00",
            "2019-02-25 15:30:00",
            Some(10000),
            None,
        )
        .unwrap();
    assert_eq!(all.len(), sample_news(&fixture).len());
    let items = engine
        .news("2019-02-25 09:00:00", "2019-02-25 09:30:00", None, None)
        .unwrap();
    assert!(!items.is_empty());
    for pair in items.windows(2) {
        assert!(pair[0].time >= pair[1].time);
    }
    assert!(
        items
            .iter()
            .all(|item| item.time.as_str() >= "2019-02-25 09:00:00"
                && item.time.as_str() <= "2019-02-25 09:30:00")
    );
    let limited = engine
        .news("2019-02-25 09:00:00", "2019-02-25 09:30:00", Some(3), None)
        .unwrap();
    assert_eq!(limited.len(), 3);
    assert_eq!(limited[0].id, items[0].id);
    let zte = engine
        .news(
            "2019-02-22 15:00:00",
            "2019-02-25 15:30:00",
            None,
            Some("中兴通讯"),
        )
        .unwrap();
    assert!(
        !zte.is_empty()
            && zte
                .iter()
                .all(|item| item.title.contains("中兴通讯") || item.content.contains("中兴通讯"))
    );
    assert!(
        engine
            .news("2019-02-25 10:00:00", "2019-02-25 09:00:00", None, None)
            .is_err()
    );
    assert!(
        engine
            .news("2019-02-25", "2019-02-25 09:00:00", None, None)
            .is_err()
    );
    assert_eq!(
        to_json(&items[0])["id"].as_str().map(str::is_empty),
        Some(false)
    );
}

#[test]
fn news_quiz_partition_answer_journal_and_stats() {
    let fixture = Fixture::new(true);
    let mut backend = fixture.backend();
    let full = sample_news(&fixture);
    let related = |id: i64| {
        let text = &full[&id].0;
        ["中兴通讯", "000063", "通信设备"]
            .iter()
            .any(|needle| text.contains(needle))
    };
    assert!(backend.news_quiz_random(Some("plunge")).is_err());
    assert!(backend.news_quiz_random(Some("bad")).is_err());
    let mut seen_distractors = HashSet::new();
    for _ in 0..5 {
        let quiz = to_json(&backend.news_quiz_random(Some("surge")).unwrap());
        assert_eq!(
            (
                quiz["code"].as_str(),
                quiz["date"].as_str(),
                quiz["name"].as_str()
            ),
            (Some("000063.SZ"), Some("2019-02-25"), Some("中兴通讯"))
        );
        assert!(quiz.get("correctIds").is_none());
        let items = quiz["items"].as_array().unwrap();
        let ids: Vec<i64> = items.iter().map(|item| id(&item["id"])).collect();
        assert_eq!(ids.iter().collect::<HashSet<_>>().len(), ids.len());
        let catalysts: Vec<i64> = ids.iter().copied().filter(|id| related(*id)).collect();
        assert!((1..=2).contains(&catalysts.len()));
        assert_eq!(ids.len(), catalysts.len() + 8);
        for item in items {
            assert!(item["content"].as_str().unwrap().chars().count() <= 300);
            let item_id = id(&item["id"]);
            if !related(item_id) {
                assert!(
                    !full[&item_id].1.contains("sz000063"),
                    "干扰项不应带该股标签"
                );
                seen_distractors.insert(item_id);
            }
            let time = item["time"].as_str().unwrap();
            assert!(("2019-02-22 15:00:00"..="2019-02-25 15:30:00").contains(&time));
        }

        let picks = [catalysts[0], *ids.iter().find(|id| !related(**id)).unwrap()];
        let answer = backend
            .news_quiz_answer(serde_json::from_value::<NewsAnswerInput>(json!({
                "quizId": quiz["quizId"], "picks": picks.iter().map(|id| id.to_string()).collect::<Vec<_>>(),
                "direction": "up", "strength": 3, "note": "中兴通讯 5G 催化"
            })).unwrap())
            .unwrap();
        let mut correct = answer.correct_ids.clone();
        correct.sort_unstable();
        let mut expected = catalysts.clone();
        expected.sort_unstable();
        assert_eq!(correct, expected);
        assert_eq!(answer.picked_correct, vec![picks[0]]);
        assert_eq!(answer.false_picks, vec![picks[1]]);
        assert!(answer.direction_correct);
        assert_eq!(answer.actual_pct, 10.0);
        assert_eq!(answer.reason.as_deref(), Some("5G 商用预期"));
        assert_eq!(answer.plates.as_ref().unwrap()[0].name, "通信设备");
        let minute = answer.minute.as_ref().unwrap();
        assert_eq!(minute.bars.len(), 241);
        assert_eq!(minute.markers.len(), ids.len());
        // 同一题不能重复作答。
        assert!(backend.news_quiz_answer(serde_json::from_value(json!({
            "quizId": quiz["quizId"], "picks": [picks[0]], "direction": "up", "strength": 1, "note": ""
        })).unwrap()).is_err());
    }
    assert!(seen_distractors.len() > 8, "多次出题的干扰项应有随机性");

    // 选不在题中的新闻、或选 0 条都拒绝。
    let quiz = backend.news_quiz_random(None).unwrap();
    let bad = |picks: Value| {
        serde_json::from_value::<NewsAnswerInput>(json!({
            "quizId": quiz.quiz_id, "picks": picks, "direction": "down", "strength": 2, "note": ""
        }))
        .unwrap()
    };
    assert!(backend.news_quiz_answer(bad(json!([1]))).is_err());
    assert!(backend.news_quiz_answer(bad(json!([]))).is_err());
    // 方向答错：成为错题。
    let wrong = backend
        .news_quiz_answer(bad(json!([quiz.items[0].id])))
        .unwrap();
    assert!(!wrong.direction_correct);

    let list = to_json(&backend.journal_list(None).unwrap());
    let latest = &list[0];
    assert_eq!(
        (
            latest["mode"].as_str(),
            latest["action"].as_str(),
            latest["confidence"].as_u64()
        ),
        (Some("news"), Some("sell"), Some(3))
    );
    assert_eq!(latest["tags"], json!(["news"]));
    assert!(latest["picks"][0].is_string() && latest["correctIds"].is_array());
    assert_eq!(latest["outcome"]["correct"], false);
    assert_eq!(latest["outcome"]["legacyCorrect"], false);
    assert_eq!(latest["outcome"]["scoring"], "v2");
    assert_eq!(list[1]["confidence"], 5);
    assert_eq!(list[1]["outcome"]["correct"], true);
    assert_eq!(list[1]["outcome"]["legacyCorrect"], true);
    // 新闻日志只能经 news_quiz_answer 创建。
    let manual = serde_json::from_value(json!({"mode":"news","code":"000063.SZ","date":"2019-02-25","stepDate":"2019-02-25","action":"buy","confidence":3})).unwrap();
    assert!(backend.journal_add(manual).is_err());

    let stats = to_json(&backend.news_stats().unwrap());
    assert_eq!(stats["quizzes"], 6);
    assert!(
        (stats["hitRate"].as_f64().unwrap() - 5.0 / 6.0).abs() < 1e-9
            || stats["hitRate"].as_f64().unwrap() == 1.0
    );
    assert!((stats["directionAccuracy"].as_f64().unwrap() - 5.0 / 6.0).abs() < 1e-9);
    assert_eq!(stats["recent"].as_array().unwrap().len(), 6);

    let journal = to_json(&backend.journal_stats(None, None, None).unwrap());
    assert_eq!(journal["byMode"]["news"]["count"], 6);
    assert_eq!(journal["byMode"]["news"]["correct"], 5);
    let calibration = journal["calibration"].as_array().unwrap();
    assert_eq!(calibration.len(), 5);
    for (key, value) in json!({"confidence":5,"count":5,"evaluated":5,"correct":5,"accuracy":1.0})
        .as_object()
        .unwrap()
    {
        assert_eq!(&calibration[4][key], value);
    }
    assert!(journal["byMode"]["news"]["baseline"].is_null());
    assert!(latest["outcome"]["thresholdPct"].is_null());
    assert!(latest["outcome"]["signedRet"].is_null());
    assert_eq!(journal["assessment"]["comprehensive"]["count"], 0);
    assert_eq!(journal["assessment"]["special"]["count"], 0);
    assert_eq!(calibration[2]["count"], 1);
    assert_eq!(calibration[2]["correct"], 0);
    assert_eq!(calibration[0]["accuracy"], Value::Null);
    let only_news = to_json(&backend.journal_stats(Some("news"), None, None).unwrap());
    assert_eq!(only_news["total"]["count"], 6);
}

#[test]
fn mistakes_due_and_review_schedule_persist() {
    let fixture = Fixture::new(true);
    let mut backend = fixture.backend();
    let quiz = backend.news_quiz_random(None).unwrap();
    let wrong = backend
        .news_quiz_answer(serde_json::from_value(json!({
            "quizId": quiz.quiz_id, "picks": [quiz.items[0].id], "direction": "down", "strength": 1, "note": "看空"
        })).unwrap())
        .unwrap();
    let quiz = backend.news_quiz_random(None).unwrap();
    let right = backend
        .news_quiz_answer(serde_json::from_value(json!({
            "quizId": quiz.quiz_id, "picks": [quiz.items[0].id], "direction": "up", "strength": 1, "note": "看多"
        })).unwrap())
        .unwrap();
    let all = backend.mistakes_list(None).unwrap();
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].entry.id, wrong.journal_id);
    let created = kdojo_lib::review::local_date(&all[0].entry.created_at).unwrap();
    assert_eq!(all[0].review.stage, 0);
    assert_eq!(
        all[0].review.due_date,
        (created + chrono::Duration::days(1)).to_string()
    );
    assert!(backend.mistakes_list_at(true, created).unwrap().is_empty());
    assert_eq!(
        backend
            .mistakes_list_at(true, created + chrono::Duration::days(1))
            .unwrap()
            .len(),
        1
    );

    assert!(backend.mistake_review(right.journal_id, true).is_err());
    assert!(backend.mistake_review(999_999, true).is_err());
    let reviewed = backend.mistake_review(wrong.journal_id, true).unwrap();
    assert_eq!(reviewed.stage, 1);
    assert_eq!(
        reviewed.due_date,
        (kdojo_lib::review::today() + chrono::Duration::days(3)).to_string()
    );
    assert!(reviewed.last_reviewed_at.is_some());
    drop(backend);
    let mut reopened = fixture.backend();
    let listed = to_json(&reopened.mistakes_list(Some(false)).unwrap());
    assert_eq!(listed[0]["review"]["stage"], 1);
    assert_eq!(listed[0]["id"], wrong.journal_id);
    assert_eq!(
        reopened
            .mistake_review(wrong.journal_id, false)
            .unwrap()
            .stage,
        0
    );
    // 删除日志后复习状态级联删除。
    reopened.journal_delete(wrong.journal_id).unwrap();
    assert!(reopened.mistakes_list(None).unwrap().is_empty());
}

/// 假服务收到的 (路径, 请求头, JSON 请求体)。
type Captured = (String, HashMap<String, String>, Value);

/// 只接一次连接的本地假 OpenAI 服务；返回 (地址, 收到的请求)。
fn fake_server(status: &'static str, body: String) -> (String, std::thread::JoinHandle<Captured>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/v1/", listener.local_addr().unwrap());
    let handle = std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        let path = line.split_whitespace().nth(1).unwrap().to_owned();
        let mut headers = HashMap::new();
        loop {
            let mut header = String::new();
            reader.read_line(&mut header).unwrap();
            let header = header.trim_end();
            if header.is_empty() {
                break;
            }
            let (name, value) = header.split_once(':').unwrap();
            headers.insert(name.to_ascii_lowercase(), value.trim().to_owned());
        }
        let length: usize = headers["content-length"].parse().unwrap();
        let mut request = vec![0; length];
        reader.read_exact(&mut request).unwrap();
        let mut stream = reader.into_inner();
        write!(stream, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        (path, headers, serde_json::from_slice(&request).unwrap())
    });
    (address, handle)
}

#[test]
fn coach_uses_local_server_caches_and_never_stores_key() {
    let fixture = Fixture::new(true);
    let mut backend = fixture.backend();
    let quiz = backend.news_quiz_random(Some("surge")).unwrap();
    let answer = backend
        .news_quiz_answer(serde_json::from_value(json!({
            "quizId": quiz.quiz_id, "picks": [quiz.items[0].id], "direction": "up", "strength": 2, "note": "通信板块走强"
        })).unwrap())
        .unwrap();
    let ids = [answer.journal_id];

    assert!(
        backend
            .coach_review(&ids, false)
            .unwrap_err()
            .contains("未启用")
    );
    assert!(
        backend
            .set_settings(json!({"coach":{"baseUrl":"ftp://x"}}))
            .is_err()
    );
    assert!(
        backend
            .set_settings(json!({"coach":{"apiKey":"x"}}))
            .is_err()
    );
    let secret = "sk-test-secret-0123456789";
    let (address, server) = fake_server(
        "200 OK",
        json!({"choices":[{"message":{"role":"assistant","content":"## 点评\n推理与题材一致。"}}]})
            .to_string(),
    );
    let settings = backend
        .set_settings(json!({"coach":{"enabled":true,"baseUrl":address,"model":"test-model"}}))
        .unwrap();
    assert_eq!(
        to_json(&settings)["coach"],
        json!({"enabled":true,"baseUrl":address,"model":"test-model"})
    );
    assert!(!backend.coach_has_key().unwrap());
    assert!(
        backend
            .coach_review(&ids, false)
            .unwrap_err()
            .contains("API Key")
    );
    backend.coach_set_key(&format!("  {secret} ")).unwrap();
    assert!(backend.coach_has_key().unwrap());

    let review = backend.coach_review(&ids, false).unwrap();
    assert_eq!(review.markdown, "## 点评\n推理与题材一致。");
    let (path, headers, request) = server.join().unwrap();
    assert_eq!(path, "/v1/chat/completions");
    assert_eq!(headers["authorization"], format!("Bearer {secret}"));
    assert_eq!(request["model"], "test-model");
    assert_eq!(request["stream"], false);
    assert!(
        request["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("短线复盘教练")
    );
    let prompt = request["messages"][1]["content"].as_str().unwrap();
    let system = request["messages"][0]["content"].as_str().unwrap();
    assert!(system.contains("已评估样本 ≥ 30"));
    assert!(system.contains("样本太少，暂不下结论"));
    let groups: Vec<_> = prompt
        .lines()
        .filter(|line| line.contains("已评估样本"))
        .collect();
    assert!(groups.len() >= 10);
    for group in groups {
        for needle in ["正确率", "95% Wilson 区间", "同批基准", "样本不足"] {
            assert!(group.contains(needle), "{group}");
        }
    }
    for needle in [
        "中兴通讯",
        "新闻辨析",
        "判断利好",
        "信心 3/5",
        "通信板块走强",
        "通信设备",
        "5G 商用预期",
        "10.00%",
    ] {
        assert!(prompt.contains(needle), "提示词缺少 {needle}");
    }
    assert!(!prompt.contains(secret));

    // 缓存命中：服务器已关闭也能返回；重复 id 归一化为同一 key。
    let cached = backend.coach_review(&[ids[0], ids[0]], false).unwrap();
    assert_eq!(cached.markdown, review.markdown);
    let history = to_json(&backend.coach_history(None).unwrap());
    assert_eq!(history.as_array().unwrap().len(), 1);
    assert_eq!(history[0]["entryIds"], json!(ids));
    assert_eq!(history[0]["model"], "test-model");

    // 失败返回中文错误，且错误信息里不回显密钥。
    let (address, server) = fake_server(
        "401 Unauthorized",
        json!({"error":{"message":format!("Incorrect API key provided: {secret}")}}).to_string(),
    );
    backend
        .set_settings(json!({"coach":{"baseUrl":address}}))
        .unwrap();
    let error = backend.coach_review(&ids, true).unwrap_err();
    server.join().unwrap();
    assert!(
        error.contains("HTTP 401") && error.contains("API Key") && !error.contains(secret),
        "{error}"
    );
    assert!(backend.coach_review(&[], false).is_err());
    assert!(backend.coach_review(&[987_654], true).is_err());

    // 密钥不进 sqlite（含 WAL）。
    drop(backend);
    for entry in std::fs::read_dir(fixture.app.path()).unwrap() {
        let bytes = std::fs::read(entry.unwrap().path()).unwrap();
        assert!(
            !bytes
                .windows(secret.len())
                .any(|window| window == secret.as_bytes())
        );
    }
    let mut backend = fixture.backend();
    backend.coach_set_key("").unwrap();
    assert!(!backend.coach_has_key().unwrap());
}

#[test]
fn coach_marks_each_small_group_and_only_counts_selected_entries() {
    let fixture = Fixture::new(false);
    let mut backend = fixture.backend();
    let mut ids = Vec::new();
    for index in 0..31 {
        let entry = serde_json::from_value(json!({
            "mode":"daily", "code":"000063.SZ", "date":"2019-02-25", "stepDate":"2019-02-25",
            "action":"buy", "confidence":if index < 29 { 3 } else { 5 },
            "pool":if index < 29 { "all" } else { "limitup" },
            "sentimentPhase":"repair", "role":"leader", "note":"合成测试理由"
        }))
        .unwrap();
        ids.push(backend.journal_add(entry).unwrap()["id"].as_i64().unwrap());
    }
    backend.set_settings(json!({"coach":{"enabled":true,"baseUrl":"http://127.0.0.1:9/v1","model":"test-model"}})).unwrap();
    backend.coach_set_key("synthetic-test-key").unwrap();
    let kdojo_lib::coach::CoachPlan::Request(request) =
        backend.coach_prepare(&ids[..30], true).unwrap()
    else {
        panic!("首次请求不应命中缓存");
    };
    let prompt = request.prompt;
    let total = prompt
        .lines()
        .find(|line| line.starts_with("- 总计："))
        .unwrap();
    assert!(total.contains("已评估样本 30（记录 30）"));
    assert!(!total.contains("样本不足"));
    assert!(total.contains("正确率 0.00%"));
    assert!(total.contains("Wilson 区间 [0.00%, 11.35%]"));
    assert!(total.contains("同批基准 100.00%"));
    for label in ["综合评估", "题池/all", "信心/3"] {
        let group = prompt
            .lines()
            .find(|line| line.starts_with(&format!("- {label}：")))
            .unwrap();
        assert!(
            group.contains("已评估样本 29") && group.contains("样本不足"),
            "{group}"
        );
    }
    for label in ["专项训练", "题池/limitup", "信心/5"] {
        let group = prompt
            .lines()
            .find(|line| line.starts_with(&format!("- {label}：")))
            .unwrap();
        assert!(
            group.contains("已评估样本 1（记录 1）") && group.contains("样本不足"),
            "{group}"
        );
    }
    for label in [
        "模式/daily",
        "操作/buy",
        "阶段/repair",
        "角色/leader",
        "月份/",
        "情绪快照/",
    ] {
        assert!(prompt.contains(&format!("- {label}")));
    }
    assert!(prompt.contains("v2，看多需比较收益 > 0.5% 才正确"));
}

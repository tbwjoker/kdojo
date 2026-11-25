//! 错题本：间隔复习。错误当天 stage 0、次日到期；答对 stage+1，
//! 间隔依次 1/3/7/14/30 天；答错回到 stage 0（次日到期）。

use crate::backend::Backend;
use crate::engine::Result;
use crate::model::{Mistake, Review};
use chrono::{DateTime, Duration, FixedOffset, NaiveDate, Utc};

pub const INTERVALS: [i64; 5] = [1, 3, 7, 14, 30];

fn beijing() -> FixedOffset {
    FixedOffset::east_opt(28_800).expect("北京时间有效")
}

/// 日志创建时间（UTC RFC3339）对应的北京日期。
pub fn local_date(created_at: &str) -> Result<NaiveDate> {
    DateTime::parse_from_rfc3339(created_at)
        .map(|time| time.with_timezone(&beijing()).date_naive())
        .map_err(|_| "日志创建时间无效".into())
}

pub fn today() -> NaiveDate {
    Utc::now().with_timezone(&beijing()).date_naive()
}

pub fn initial(created_at: &str) -> Result<Review> {
    Ok(Review {
        stage: 0,
        due_date: (local_date(created_at)? + Duration::days(INTERVALS[0])).to_string(),
        last_reviewed_at: None,
    })
}

pub fn next(review: &Review, correct: bool, now: DateTime<Utc>) -> Review {
    let stage = if correct {
        (review.stage + 1).min(4)
    } else {
        0
    };
    let today = now.with_timezone(&beijing()).date_naive();
    Review {
        stage,
        due_date: (today + Duration::days(INTERVALS[usize::from(stage)])).to_string(),
        last_reviewed_at: Some(now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
    }
}

impl Backend {
    pub fn mistakes_list(&mut self, due: Option<bool>) -> Result<Vec<Mistake>> {
        self.mistakes_list_at(due.unwrap_or(false), today())
    }

    #[doc(hidden)]
    pub fn mistakes_list_at(&mut self, due: bool, today: NaiveDate) -> Result<Vec<Mistake>> {
        let today = today.to_string();
        let mut mistakes = Vec::new();
        for entry in self.journal_list(Some(10000))? {
            if entry.outcome.correct != Some(false) {
                continue;
            }
            let review = match self.local.review(entry.id)? {
                Some(review) => review,
                None => initial(&entry.created_at)?,
            };
            if due && review.due_date > today {
                continue;
            }
            mistakes.push(Mistake { entry, review });
        }
        mistakes.sort_by(|left, right| {
            left.review
                .due_date
                .cmp(&right.review.due_date)
                .then_with(|| left.entry.id.cmp(&right.entry.id))
        });
        Ok(mistakes)
    }

    pub fn mistake_review(&mut self, id: i64, correct: bool) -> Result<Review> {
        self.mistake_review_at(id, correct, Utc::now())
    }

    #[doc(hidden)]
    pub fn mistake_review_at(
        &mut self,
        id: i64,
        correct: bool,
        now: DateTime<Utc>,
    ) -> Result<Review> {
        let stored = self.local.entry(id)?;
        if self.stored_outcome(&stored)?.correct != Some(false) {
            return Err("这条日志不是错题".into());
        }
        let current = match self.local.review(id)? {
            Some(review) => review,
            None => initial(&self.local.entry_created_at(id)?)?,
        };
        let review = next(&current, correct, now);
        self.local.save_review(id, &review)?;
        Ok(review)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn initial_due_is_next_beijing_day() {
        // UTC 16:30 已是北京时间次日 00:30。
        let review = initial("2026-01-01T16:30:00.000Z").unwrap();
        assert_eq!(review.stage, 0);
        assert_eq!(review.due_date, "2026-01-03");
        assert!(review.last_reviewed_at.is_none());
        assert_eq!(
            initial("2026-01-01T02:00:00.000Z").unwrap().due_date,
            "2026-01-02"
        );
    }

    #[test]
    fn intervals_progress_cap_and_reset() {
        let mut review = initial("2026-01-01T02:00:00.000Z").unwrap();
        let expected = [
            (1, "2026-01-05"),
            (2, "2026-01-09"),
            (3, "2026-01-16"),
            (4, "2026-02-01"),
            (4, "2026-02-01"),
        ];
        for (stage, due) in expected {
            review = next(&review, true, at("2026-01-02T02:00:00Z"));
            assert_eq!((review.stage, review.due_date.as_str()), (stage, due));
        }
        review = next(&review, false, at("2026-03-01T20:00:00Z"));
        assert_eq!(review.stage, 0);
        assert_eq!(review.due_date, "2026-03-03");
        assert_eq!(
            review.last_reviewed_at.as_deref(),
            Some("2026-03-01T20:00:00.000Z")
        );
    }
}

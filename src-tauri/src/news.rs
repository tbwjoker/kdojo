use crate::backend::Backend;
use crate::engine::Result;
use crate::model::*;
use std::collections::HashSet;

const MAX_PENDING: usize = 100;

impl Backend {
    pub fn news_quiz_random(&mut self, kind: Option<&str>) -> Result<NewsQuiz> {
        let (quiz, pending) = self.engine()?.news_question(kind)?;
        while self.news_quizzes.len() >= MAX_PENDING {
            let oldest = self
                .news_quizzes
                .iter()
                .min_by_key(|(_, pending)| pending.created)
                .map(|(id, _)| id.clone())
                .expect("非空");
            self.news_quizzes.remove(&oldest);
        }
        self.news_quizzes.insert(quiz.quiz_id.clone(), pending);
        Ok(quiz)
    }

    pub fn news_quiz_answer(&mut self, input: NewsAnswerInput) -> Result<NewsAnswer> {
        let action = match input.direction.as_str() {
            "up" => "buy",
            "down" => "sell",
            _ => return Err("direction 应为 up 或 down".into()),
        };
        let confidence = match input.strength {
            1 => 2,
            2 => 3,
            3 => 5,
            _ => return Err("strength 应为 1、2 或 3".into()),
        };
        let pending = self
            .news_quizzes
            .get(&input.quiz_id)
            .ok_or("新闻题不存在、已作答或应用已重启，请重新出题")?;
        let offered: HashSet<i64> = pending.items.iter().map(|item| item.id).collect();
        let mut picks = Vec::new();
        for id in input.picks {
            if !offered.contains(&id) {
                return Err("所选新闻不在本题中".into());
            }
            if !picks.contains(&id) {
                picks.push(id);
            }
        }
        if picks.is_empty() || picks.len() > 3 {
            return Err("请选择 1 到 3 条新闻".into());
        }
        let correct_ids = pending.correct_ids.clone();
        let picked_correct: Vec<i64> = picks
            .iter()
            .copied()
            .filter(|id| correct_ids.contains(id))
            .collect();
        let false_picks: Vec<i64> = picks
            .iter()
            .copied()
            .filter(|id| !correct_ids.contains(id))
            .collect();
        let actual_pct = pending.actual_pct;
        let direction_correct = match action {
            "buy" => actual_pct > 0.0,
            _ => actual_pct < 0.0,
        };
        let (date, code) = (pending.date.clone(), pending.code.clone());
        let theme = pending.theme.clone();
        let mut markers: Vec<NewsMarker> = pending
            .items
            .iter()
            .filter_map(|item| {
                let stamp = crate::extras::datetime(&item.time).ok()?;
                Some(NewsMarker {
                    id: item.id,
                    time: item.time.clone(),
                    t: stamp,
                })
            })
            .collect();
        markers.sort_by_key(|marker| (marker.t, marker.id));
        let entry = JournalInput {
            quiz_id: Some(input.quiz_id.clone()),
            mode: "news".into(),
            code: code.clone(),
            date: date.clone(),
            step_date: date.clone(),
            step_time: None,
            action: action.into(),
            confidence,
            note: input.note,
            pool: None,
            tags: Some(vec!["news".into()]),
            sentiment_phase: None,
            role: None,
        };
        let evaluation = NewsEvaluation {
            picks,
            correct_ids: correct_ids.clone(),
            direction_correct,
            actual_pct,
        };
        let journal = self.save_journal(entry, Some(evaluation))?;
        let journal_id = journal["id"].as_i64().ok_or("日志写入失败")?;
        self.news_quizzes.remove(&input.quiz_id);
        let minute = self
            .engine()?
            .minute_day(&code, &date)
            .ok()
            .filter(|bars| !bars.is_empty())
            .map(|bars| NewsMinute { bars, markers });
        Ok(NewsAnswer {
            journal_id,
            correct_ids,
            picked_correct,
            false_picks,
            direction_correct,
            actual_pct,
            reason: theme.as_ref().and_then(|theme| theme.reason.clone()),
            plates: theme
                .map(|theme| theme.plates)
                .filter(|plates| !plates.is_empty()),
            minute,
        })
    }

    pub fn news_stats(&mut self) -> Result<NewsStats> {
        let mut stats = NewsStats::default();
        let (mut hits, mut picked, mut picked_correct, mut directions) = (0, 0, 0, 0);
        for (id, created_at, stored) in self.local.entries(None)? {
            let Some(news) = stored.news.as_ref() else {
                continue;
            };
            let correct = news
                .picks
                .iter()
                .filter(|pick| news.correct_ids.contains(pick))
                .count();
            stats.quizzes += 1;
            hits += usize::from(correct > 0);
            picked += news.picks.len();
            picked_correct += correct;
            directions += usize::from(news.direction_correct);
            if stats.recent.len() < 20 {
                stats.recent.push(NewsRecent {
                    id,
                    quiz_id: stored.entry.quiz_id.clone(),
                    date: stored.entry.date.clone(),
                    code: stored.entry.code.clone(),
                    hit: correct > 0,
                    precision: ratio(correct, news.picks.len()),
                    direction_correct: news.direction_correct,
                    created_at,
                });
            }
        }
        stats.recent.reverse();
        stats.hit_rate = ratio(hits, stats.quizzes);
        stats.precision = ratio(picked_correct, picked);
        stats.direction_accuracy = ratio(directions, stats.quizzes);
        Ok(stats)
    }
}

fn ratio(numerator: usize, denominator: usize) -> f64 {
    if denominator == 0 {
        0.0
    } else {
        numerator as f64 / denominator as f64
    }
}

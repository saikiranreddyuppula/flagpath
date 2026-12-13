use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::db::DbPool;
use crate::models::{now_iso, user::read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlagEvalStat {
    pub flag_id: String,
    pub environment_id: String,
    pub day: String,
    pub count: i64,
    pub last_evaluated_at: DateTime<Utc>,
}

impl FlagEvalStat {
    pub async fn record(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        day: &str,
        count: i64,
    ) -> Result<(), sqlx::Error> {
        // Try INSERT then UPDATE on conflict — portable across all 3 drivers.
        let res = db.query(
            "INSERT INTO flag_eval_stats (flag_id, environment_id, day, count, last_evaluated_at) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(flag_id)
        .bind(environment_id)
        .bind(day)
        .bind(count)
        .bind(now_iso())
        .execute()
        .await;

        if res.is_err() {
            db.query(
                "UPDATE flag_eval_stats SET count = count + ?, last_evaluated_at = ? \
                 WHERE flag_id = ? AND environment_id = ? AND day = ?",
            )
            .bind(count)
            .bind(now_iso())
            .bind(flag_id)
            .bind(environment_id)
            .bind(day)
            .execute()
            .await?;
        }
        Ok(())
    }

    pub async fn list_for_flag(
        db: &DbPool,
        flag_id: &str,
        limit: i64,
    ) -> Result<Vec<FlagEvalStat>, sqlx::Error> {
        let rows = db.query(
            "SELECT flag_id, environment_id, day, count, last_evaluated_at \
             FROM flag_eval_stats WHERE flag_id = ? ORDER BY day DESC LIMIT ?",
        )
        .bind(flag_id)
        .bind(limit)
        .fetch_all()
        .await?;
        rows.iter()
            .map(|r| {
                Ok(FlagEvalStat {
                    flag_id: r.try_get("flag_id")?,
                    environment_id: r.try_get("environment_id")?,
                    day: r.try_get("day")?,
                    count: r.try_get::<i64>("count")?,
                    last_evaluated_at: read_dt_pub(r, "last_evaluated_at")?,
                })
            })
            .collect()
    }
}

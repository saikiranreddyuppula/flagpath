use std::borrow::Cow;

use once_cell::sync::Lazy;
use regex::{Captures, Regex};
use sqlx::any::{AnyArguments, AnyRow};
use sqlx::mysql::{MySqlArguments, MySqlRow};
use sqlx::{Any, Arguments, Decode, Encode, Error, MySql, Row, Type};

use super::{DbPool, Driver, Pool};

// Only SQL templates go through this adapter. Values always use prepared
// statement parameters. Skip quoted strings, identifiers and SQL comments.
fn dialect(driver: Driver, sql: &str) -> Cow<'_, str> {
    if driver == Driver::Sqlite {
        return Cow::Borrowed(sql);
    }
    static TOKENS: Lazy<Regex> = Lazy::new(|| {
        Regex::new(concat!(
            r#"(?s)'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|--[^\n]*|/\*.*?\*/"#,
            r"|\?|\bkey\b|\bSUM\((?:v\.)?count\)",
        ))
        .unwrap()
    });
    let mut index = 0;
    TOKENS.replace_all(sql, |caps: &Captures<'_>| {
        let token = &caps[0];
        match (driver, token) {
            (Driver::Postgres, "?") => {
                index += 1;
                format!("${index}")
            }
            (Driver::Mysql, "key") => "`key`".to_owned(),
            // SUM(BIGINT) returns NUMERIC/DECIMAL; the application uses i64 counters.
            (Driver::Postgres, s) if s.starts_with("SUM(") => format!("CAST({s} AS BIGINT)"),
            (Driver::Mysql, s) if s.starts_with("SUM(") => format!("CAST({s} AS SIGNED)"),
            _ => token.to_owned(),
        }
    })
}

pub enum DbRow {
    Any(AnyRow),
    Mysql(MySqlRow),
}

impl DbRow {
    pub fn try_get<'r, T>(&'r self, name: &str) -> Result<T, Error>
    where
        T: Decode<'r, Any> + Type<Any> + Decode<'r, MySql> + Type<MySql>,
    {
        match self {
            Self::Any(row) => row.try_get(name),
            Self::Mysql(row) => row.try_get(name),
        }
    }
}

enum Params<'q> {
    Any(&'q sqlx::AnyPool, AnyArguments<'q>),
    Mysql(&'q sqlx::MySqlPool, MySqlArguments),
}

pub struct Query<'q> {
    sql: Cow<'q, str>,
    params: Result<Params<'q>, Error>,
}

impl DbPool {
    pub fn query<'q>(&'q self, sql: &'q str) -> Query<'q> {
        Query {
            sql: dialect(self.kind, sql),
            params: Ok(match &self.pool {
                Pool::Any(pool) => Params::Any(pool, AnyArguments::default()),
                Pool::Mysql(pool) => Params::Mysql(pool, MySqlArguments::default()),
            }),
        }
    }
}

impl<'q> Query<'q> {
    pub fn bind<T>(mut self, value: T) -> Self
    where
        T: 'q + Encode<'q, Any> + Type<Any> + Encode<'q, MySql> + Type<MySql>,
    {
        if let Ok(args) = &mut self.params {
            let result = match args {
                Params::Any(_, args) => args.add(value),
                Params::Mysql(_, args) => args.add(value),
            };
            if let Err(err) = result {
                self.params = Err(Error::Encode(err));
            }
        }
        self
    }

    pub async fn execute(self) -> Result<u64, Error> {
        Ok(match self.params? {
            Params::Any(pool, args) => sqlx::query_with(&self.sql, args)
                .execute(pool)
                .await?
                .rows_affected(),
            Params::Mysql(pool, args) => sqlx::query_with(&self.sql, args)
                .execute(pool)
                .await?
                .rows_affected(),
        })
    }

    pub async fn fetch_all(self) -> Result<Vec<DbRow>, Error> {
        match self.params? {
            Params::Any(pool, args) => {
                sqlx::query_with(&self.sql, args)
                    .map(DbRow::Any)
                    .fetch_all(pool)
                    .await
            }
            Params::Mysql(pool, args) => {
                sqlx::query_with(&self.sql, args)
                    .map(DbRow::Mysql)
                    .fetch_all(pool)
                    .await
            }
        }
    }

    pub async fn fetch_optional(self) -> Result<Option<DbRow>, Error> {
        match self.params? {
            Params::Any(pool, args) => {
                sqlx::query_with(&self.sql, args)
                    .map(DbRow::Any)
                    .fetch_optional(pool)
                    .await
            }
            Params::Mysql(pool, args) => {
                sqlx::query_with(&self.sql, args)
                    .map(DbRow::Mysql)
                    .fetch_optional(pool)
                    .await
            }
        }
    }

    pub async fn fetch_one(self) -> Result<DbRow, Error> {
        self.fetch_optional().await?.ok_or(Error::RowNotFound)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregate_counts_stay_integers() {
        assert_eq!(
            dialect(Driver::Mysql, "SUM(count)"),
            "CAST(SUM(count) AS SIGNED)"
        );
        assert_eq!(
            dialect(Driver::Postgres, "SUM(v.count)"),
            "CAST(SUM(v.count) AS BIGINT)"
        );
    }

    #[test]
    fn dialect_keeps_values_and_quoted_text_separate() {
        let input =
            "SELECT r.key, key_hash, 'key?''?' FROM roles r WHERE key = ? AND name LIKE ? -- ?";
        assert_eq!(dialect(Driver::Sqlite, input), input);
        assert_eq!(
            dialect(Driver::Postgres, input),
            "SELECT r.key, key_hash, 'key?''?' FROM roles r WHERE key = $1 AND name LIKE $2 -- ?"
        );
        assert_eq!(
            dialect(Driver::Mysql, input),
            "SELECT r.`key`, key_hash, 'key?''?' FROM roles r WHERE `key` = ? AND name LIKE ? -- ?"
        );
    }
}

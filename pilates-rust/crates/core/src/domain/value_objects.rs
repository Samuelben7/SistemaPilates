//! Value Objects — Email, CpfCnpj, Percentual, ValorMonetario.

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Email validado (regex do validator crate).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Email(String);

impl Email {
    pub fn new(s: &str) -> Result<Self, String> {
        let s = s.trim().to_lowercase();
        // validação simples: contém @ e . no domínio
        if s.contains('@') && s.split('@').nth(1).map_or(false, |d| d.contains('.')) {
            Ok(Self(s))
        } else {
            Err(format!("Email inválido: {}", s))
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn into_string(self) -> String {
        self.0
    }
}

impl std::fmt::Display for Email {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// CPF ou CNPJ (apenas dígitos; validação completa de dígitos verificadores fica para futuro).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct CpfCnpj(String);

impl CpfCnpj {
    pub fn new(s: &str) -> Self {
        // mantém só dígitos (mesmo comportamento do frontend via regex /\D/g)
        let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
        Self(digits)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Percentual 0..=100.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Percentual(pub u8);

impl Percentual {
    pub fn new(v: u8) -> Result<Self, String> {
        if v <= 100 {
            Ok(Self(v))
        } else {
            Err(format!("Percentual fora de 0-100: {}", v))
        }
    }

    pub fn as_decimal(self) -> Decimal {
        Decimal::from(self.0)
    }
}

/// Valor monetário (envolope em torno de `rust_decimal::Decimal` para semântica).
pub type ValorMonetario = Decimal;

/// Helpers de timezone (alinhado com `America/Sao_Paulo` do Django).
pub mod tz {
    use chrono::{DateTime, TimeZone, Utc};
    use chrono_tz::Tz;

    pub fn sp_tz() -> Tz {
        chrono_tz::America::Sao_Paulo
    }

    pub fn now_utc() -> DateTime<Utc> {
        Utc::now()
    }

    pub fn now_local() -> DateTime<Tz> {
        sp_tz().from_utc_datetime(&Utc::now().naive_utc())
    }

    pub fn to_local(dt: DateTime<Utc>) -> DateTime<Tz> {
        dt.with_timezone(&sp_tz())
    }
}

/// Date math (substitui `dateutil.relativedelta` do Python).
pub mod date_math {
    use chrono::{Datelike, Duration, NaiveDate};

    pub fn add_months(d: NaiveDate, months: i32) -> NaiveDate {
        let total = d.year() as i32 * 12 + d.month() as i32 - 1 + months;
        let new_year = total.div_euclid(12);
        let new_month = (total.rem_euclid(12) + 1) as u32;
        let day = d.day().min(last_day_of_month(new_year, new_month));
        NaiveDate::from_ymd_opt(new_year, new_month, day).unwrap_or(d)
    }

    pub fn add_years(d: NaiveDate, years: i32) -> NaiveDate {
        let new_year = d.year() + years;
        let day = d.day().min(last_day_of_month(new_year, d.month()));
        NaiveDate::from_ymd_opt(new_year, d.month(), day).unwrap_or(d)
    }

    pub fn add_weeks(d: NaiveDate, weeks: i32) -> NaiveDate {
        d + Duration::weeks(weeks as i64)
    }

    pub fn add_days(d: NaiveDate, days: i64) -> NaiveDate {
        d + Duration::days(days)
    }

    fn last_day_of_month(year: i32, month: u32) -> u32 {
        let (next_y, next_m) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
        let first_next = NaiveDate::from_ymd_opt(next_y, next_m, 1).unwrap();
        (first_next - Duration::days(1)).day()
    }
}

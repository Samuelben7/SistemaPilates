//! Regra de competência da folha de pagamento.
//!
//! - `dia_pagamento >= 25`: pagamento no último dia útil do mês corrente e
//!   competência = mês corrente.
//! - `dia_pagamento == 1`: pagamento no primeiro dia útil do mês corrente e
//!   competência = mês anterior.
//! - `2..=24`: pagamento no dia configurado (ou próximo dia útil) e
//!   competência = mês anterior.
//!
//! Sábados/domingos não são dias úteis. Feriados nacionais não estão no
//! calendário ainda; se necessário, entram como uma tabela de feriados.

use chrono::{Datelike, Duration, NaiveDate, Weekday};

pub fn is_weekday(date: NaiveDate) -> bool {
    !matches!(date.weekday(), Weekday::Sat | Weekday::Sun)
}

pub fn first_business_day(ano: i32, mes: u32) -> NaiveDate {
    let mut d = NaiveDate::from_ymd_opt(ano, mes, 1).unwrap();
    while !is_weekday(d) {
        d += Duration::days(1);
    }
    d
}

pub fn last_business_day(ano: i32, mes: u32) -> NaiveDate {
    let (ny, nm) = if mes == 12 { (ano + 1, 1) } else { (ano, mes + 1) };
    let mut d = NaiveDate::from_ymd_opt(ny, nm, 1).unwrap() - Duration::days(1);
    while !is_weekday(d) {
        d -= Duration::days(1);
    }
    d
}

pub fn next_business_day_on_or_after(ano: i32, mes: u32, dia: u32) -> NaiveDate {
    let last = last_day(ano, mes);
    let mut d = NaiveDate::from_ymd_opt(ano, mes, dia.min(last)).unwrap();
    while !is_weekday(d) {
        d += Duration::days(1);
    }
    // Se caiu no mês seguinte, usa o primeiro dia útil do próximo mês.
    if d.month() != mes {
        first_business_day(d.year(), d.month())
    } else {
        d
    }
}

fn last_day(ano: i32, mes: u32) -> u32 {
    let (ny, nm) = if mes == 12 { (ano + 1, 1) } else { (ano, mes + 1) };
    (NaiveDate::from_ymd_opt(ny, nm, 1).unwrap() - Duration::days(1)).day()
}

/// Data de vencimento da folha para o mês corrente.
pub fn due_date(ano: i32, mes: u32, dia_pagamento: i16) -> NaiveDate {
    match dia_pagamento {
        d if d >= 25 => last_business_day(ano, mes),
        1 => first_business_day(ano, mes),
        d => next_business_day_on_or_after(ano, mes, d as u32),
    }
}

/// Competência (mês/ano) que a folha paga.
pub fn competencia(hoje: NaiveDate, dia_pagamento: i16) -> (i32, i16) {
    if dia_pagamento >= 25 {
        (hoje.year(), hoje.month() as i16)
    } else if hoje.month() == 1 {
        (hoje.year() - 1, 12)
    } else {
        (hoje.year(), hoje.month() as i16 - 1)
    }
}

pub fn is_due_today(hoje: NaiveDate, dia_pagamento: i16) -> bool {
    due_date(hoje.year(), hoje.month(), dia_pagamento) == hoje
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dia_30_usa_ultimo_dia_util_do_mes() {
        let hoje = NaiveDate::from_ymd_opt(2026, 4, 30).unwrap();
        assert!(is_due_today(hoje, 30));
        let (ano, mes) = competencia(hoje, 30);
        assert_eq!((ano, mes), (2026, 4));
    }

    #[test]
    fn dia_1_usa_primeiro_dia_util_e_mes_anterior() {
        let hoje = NaiveDate::from_ymd_opt(2026, 6, 1).unwrap(); // segunda
        assert!(is_due_today(hoje, 1));
        assert_eq!(competencia(hoje, 1), (2026, 5));
    }

    #[test]
    fn dia_5_nao_inclui_dias_do_mes_atual() {
        let hoje = NaiveDate::from_ymd_opt(2026, 6, 5).unwrap();
        assert!(is_due_today(hoje, 5));
        assert_eq!(competencia(hoje, 5), (2026, 5));
    }

    #[test]
    fn dia_5_no_fim_de_semana_escorrega_para_segunda() {
        let sexta = NaiveDate::from_ymd_opt(2026, 6, 5).unwrap();
        let sabado = NaiveDate::from_ymd_opt(2026, 6, 6).unwrap();
        assert!(!is_due_today(sabado, 5));
        assert_eq!(due_date(2026, 6, 5), sexta);
    }
}

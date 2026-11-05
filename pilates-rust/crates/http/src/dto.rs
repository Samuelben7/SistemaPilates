//! DTO — Data Transfer Objects compatíveis com os serializers do Django.
//!
//! Cada função aqui recebe um struct `Db*` e devolve um `serde_json::Value`
//! com os campos denormalizados esperados pelo frontend.

use rust_decimal::Decimal;
use serde_json::{json, Value};

/// Helper: converte Decimal para string "0.00" (formato JSON do DRF).
pub fn dec_to_str(d: &Decimal) -> String {
    format!("{:.2}", d)
}

/// Plano DTO — campos denormalizados compatíveis com `PlanoSerializer`.
pub fn plano_to_dto(p: &db::schema::DbPlano, estudio_nome: &str) -> Value {
    json!({
        "id": p.id,
        "estudio_id": p.estudio_id,
        "estudio_nome": estudio_nome,
        "nome": p.nome,
        "tipo": p.tipo,
        "tipo_display": tipo_plano_display(&p.tipo),
        "periodicidade": p.periodicidade,
        "periodicidade_display": periodicidade_display(&p.periodicidade),
        "vezes_por_semana": p.vezes_por_semana,
        "quantidade_aulas": p.quantidade_aulas,
        "valor_total": dec_to_str(&p.valor_total),
        "valor_por_aula": dec_to_str(&p.valor_por_aula),
        "duracao_aula_minutos": p.duracao_aula_minutos,
        "total_aulas_periodo": total_aulas_periodo(p),
        "ativo": p.ativo,
        "criado_em": p.criado_em,
        "atualizado_em": p.atualizado_em,
    })
}

fn tipo_plano_display(t: &str) -> &'static str {
    match t {
        "fixo" => "Fixo",
        "rotativo" => "Rotativo",
        _ => "",
    }
}

fn periodicidade_display(p: &str) -> &'static str {
    match p {
        "diario" => "Diário",
        "semanal" => "Semanal",
        "mensal" => "Mensal",
        "trimestral" => "Trimestral",
        "semestral" => "Semestral",
        "anual" => "Anual",
        _ => "",
    }
}

fn total_aulas_periodo(p: &db::schema::DbPlano) -> Option<i32> {
    match p.tipo.as_str() {
        "rotativo" => p.quantidade_aulas,
        "fixo" => {
            let v = p.vezes_por_semana.unwrap_or(0);
            let s = match p.periodicidade.as_str() {
                "diario" => 1,
                "semanal" => 1,
                "mensal" => 4,
                "trimestral" => 12,
                "semestral" => 24,
                "anual" => 48,
                _ => 0,
            };
            Some(v * s)
        }
        _ => None,
    }
}

/// MatriculaPlano DTO — campos denormalizados.
pub fn matricula_plano_to_dto(
    mp: &db::schema::DbMatriculaPlano,
    aluno_nome: &str,
    aluno_email: &str,
    aluno_foto: Option<&str>,
    plano_nome: &str,
    plano_tipo: &str,
    plano_valor: Decimal,
    horarios_vinculados: Vec<Value>,
    vigente: bool,
    total_aulas_realizadas: i64,
) -> Value {
    json!({
        "id": mp.id,
        "aluno": mp.aluno_id,
        "aluno_nome": aluno_nome,
        "aluno_email": aluno_email,
        "aluno_foto": aluno_foto,
        "aluno_foto_url": aluno_foto,
        "plano": mp.plano_id,
        "plano_nome": plano_nome,
        "plano_tipo": plano_tipo,
        "plano_valor": dec_to_str(&plano_valor),
        "data_inicio": mp.data_inicio.to_string(),
        "data_fim": mp.data_fim.to_string(),
        "valor_pago": dec_to_str(&mp.valor_pago),
        "status": mp.status,
        "status_display": status_matricula_display(&mp.status),
        "vigente": vigente,
        "aulas_restantes": mp.aulas_restantes,
        "total_aulas_realizadas": total_aulas_realizadas,
        "horarios_vinculados": horarios_vinculados,
        "observacoes": mp.observacoes,
        "criado_em": mp.criado_em,
        "atualizado_em": mp.atualizado_em,
    })
}

fn status_matricula_display(s: &str) -> &'static str {
    match s {
        "ativo" => "Ativo",
        "suspenso" => "Suspenso",
        "cancelado" => "Cancelado",
        "finalizado" => "Finalizado",
        _ => "",
    }
}

/// Contrato Instrutora DTO.
pub fn contrato_to_dto(
    c: &db::schema::DbContratoInstrutora,
    estudo_nome: &str,
    instrutora_nome: &str,
    instrutora_email: &str,
    vigente: bool,
) -> Value {
    json!({
        "id": c.id,
        "estudio_id": c.estudio_id,
        "estudio_nome": estudo_nome,
        "instrutora": c.instrutora_id,
        "instrutora_nome": instrutora_nome,
        "instrutora_email": instrutora_email,
        "percentual_pagamento": dec_to_str(&c.percentual_pagamento),
        "percentual_totalpass": dec_to_str(&c.percentual_totalpass),
        "data_inicio": c.data_inicio.to_string(),
        "data_fim": c.data_fim.map(|d| d.to_string()),
        "ativo": c.ativo,
        "vigente": vigente,
        "observacoes": c.observacoes,
        "criado_em": c.criado_em,
        "atualizado_em": c.atualizado_em,
    })
}

/// Matrícula (horário) DTO.
pub fn matricula_to_dto(
    m: &db::schema::DbMatricula,
    aluno_nome: &str,
    aluno_email: &str,
    aluno_foto: Option<&str>,
    instrutora_id: i64,
    instrutora_nome: &str,
    dia_nome: &str,
    horario_str: &str,
    estudio_logo: Option<&str>,
) -> Value {
    json!({
        "id": m.id,
        "aluno": m.aluno_id,
        "aluno_nome": aluno_nome,
        "aluno_email": aluno_email,
        "aluno_foto": aluno_foto,
        "atribuicao": m.atribuicao_id,
        "matricula_plano": m.matricula_plano_id,
        "instrutora_id": instrutora_id,
        "instrutora_nome": instrutora_nome,
        "dia_nome": dia_nome,
        "horario_str": horario_str,
        "estudio_logo": estudio_logo,
        "criada_em": m.criada_em,
    })
}

/// Horário DTO.
pub fn horario_to_dto(h: &db::schema::DbHorarioDisponivel, dia_nome: &str) -> Value {
    json!({
        "id": h.id,
        "dia": h.dia_id,
        "dia_nome": dia_nome,
        "inicio": h.inicio.to_string(),
        "fim": h.fim.to_string(),
        "horario_str": format!("{} - {}", h.inicio, h.fim),
        "duracao_minutos": h.duracao_minutos,
        "capacidade_por_instrutora": h.capacidade_por_instrutora,
    })
}

/// Dia DTO.
pub fn dia_to_dto(d: &db::schema::DbDiaDisponivel) -> Value {
    json!({
        "id": d.id,
        "estudio_id": d.estudio_id,
        "dia_semana": d.dia_semana,
        "dia_nome": dia_nome_int(d.dia_semana),
        "ativo": d.ativo,
    })
}

pub fn dia_nome_int(n: i16) -> &'static str {
    match n {
        0 => "Segunda",
        1 => "Terça",
        2 => "Quarta",
        3 => "Quinta",
        4 => "Sexta",
        5 => "Sábado",
        6 => "Domingo",
        _ => "",
    }
}

/// Usuario DTO — usado em instrutoras, alunos.
pub fn usuario_to_dto(u: &db::schema::DbUsuario) -> Value {
    json!({
        "id": u.id,
        "email": u.email,
        "first_name": u.first_name,
        "last_name": u.last_name,
        "is_active": u.is_active,
        "cpf_cnpj": u.cpf_cnpj,
        "tipo": u.tipo,
        "data_nascimento": u.data_nascimento.map(|d| d.to_string()),
        "cep": u.cep,
        "estado": u.estado,
        "bairro": u.bairro,
        "numero": u.numero,
        "complemento": u.complemento,
        "foto_perfil": u.foto_perfil,
        "foto_perfil_url": u.foto_perfil,
        "estudio_id": u.estudio_id,
        "date_joined": u.date_joined,
        "last_login": u.last_login,
    })
}

/// Aula DTO.
pub fn aula_to_dto(a: &db::schema::DbAulaMinistrada, aluno_nome: &str, instrutora_nome: &str, plano_nome: &str) -> Value {
    let status_display = match a.status.as_str() {
        "aguardando" => "Aguardando",
        "confirmado" => "Presença confirmada",
        "finalizada" => "Finalizada",
        "nao_compareceu" => "Não compareceu",
        "ausencia_justificada" => "Ausência justificada",
        "ausencia_profissional" => "Ausência profissional",
        _ => "",
    };
    json!({
        "id": a.id,
        "matricula_plano": a.matricula_plano_id,
        "aluno_nome": aluno_nome,
        "instrutora": a.instrutora_id,
        "instrutora_nome": instrutora_nome,
        "atribuicao": a.atribuicao_id,
        "plano_nome": plano_nome,
        "data_aula": a.data_aula.to_string(),
        "horario_inicio": a.horario_inicio.to_string(),
        "horario_fim": a.horario_fim.to_string(),
        "status": a.status,
        "status_display": status_display,
        "sigla_status": status_sigla(&a.status),
        "presente": a.presente,
        "aula_dada": a.aula_dada,
        "permite_reposicao": a.permite_reposicao,
        "valor_aula": dec_to_str(&a.valor_aula),
        "valor_instrutora": dec_to_str(&a.valor_instrutora),
        "percentual_aplicado": dec_to_str(&a.percentual_aplicado),
        "valor_base_aula_plano": dec_to_str(&a.valor_base_aula_plano),
        "observacoes": a.observacoes,
        "criado_em": a.criado_em,
        "atualizado_em": a.atualizado_em,
    })
}

fn status_sigla(s: &str) -> &'static str {
    match s {
        "aguardando" => "A",
        "finalizada" => "F",
        "nao_compareceu" => "N",
        "ausencia_justificada" => "AJ",
        "ausencia_profissional" => "AP",
        _ => "",
    }
}

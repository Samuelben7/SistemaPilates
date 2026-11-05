# Auditoria de Compatibilidade: Django ↔ Rust ↔ Frontend React Native

> Varredura 2026-07-04. Status: BACKEND_RUST tem **~20%** das rotas implementadas; **80% faltam**.

## Sumário
- Total rotas Django + actions custom: ~58
- Rust implementado: 12 rotas (5 auth + 7 planos/aulas/matriculas_plano)
- **Gap: 46 rotas (~80%)**
- Aliases Django não suportados: 6 (`/dias_disponiveis/`, `/horarios_disponiveis/`, `/atribuicoes_instrutoras/`, etc)

## Tabela de Compatibilidade

| # | Rota Django | Verbo | Status Rust | Status Front | Notas |
|---|---|---|---|---|---|
| **AUTENTICAÇÃO** | | | | | |
| 1 | `/api/login/` | POST | ✅ `/api/login` | ✅ | OK (validado E2E) |
| 2 | `/api/register/` | POST | ✅ `/api/register` | ✅ | OK |
| 3 | `/api/refresh/` | POST | ✅ `/api/refresh` | (não usado pelo front) | OK |
| 4 | `/api/logout/` | POST | ✅ `/api/logout` | (não usado pelo front) | OK |
| 5 | `/api/confirm-email/<uid>/<token>/` | GET | ❌ falta | (link do email) | frontend não chama direto |
| **ESTÚDIOS** | | | | | |
| 6 | `/api/estudios/` | GET | ❌ falta | ✅ usa | CRUD base |
| 7 | `/api/estudios/` | POST | ❌ falta | (uso interno) | |
| 8 | `/api/estudios/{id}/` | GET | ❌ falta | ✅ usa | |
| 9 | `/api/estudios/{id}/` | PATCH | ❌ falta | ✅ SetupScreen, EditProfileScreen | upload `logo` multipart |
| 10 | `/api/estudios/{id}/` | DELETE | ❌ falta | (sem uso claro) | |
| **INSTRUTORAS** | | | | | |
| 11 | `/api/instrutoras/` | GET | ❌ falta | ✅ ListarInstrutoras | filtra por estudio |
| 12 | `/api/instrutoras/` | POST | ❌ falta | ✅ AdicionarInstrutora | |
| 13 | `/api/instrutoras/{id}/` | GET | ❌ falta | ✅ AtribuicaoInstrutora | |
| 14 | `/api/instrutoras/{id}/` | PATCH | ❌ falta | ✅ EditProfileScreen | |
| 15 | `/api/instrutoras/{id}/` | DELETE | ❌ falta | ✅ ListarInstrutoras | |
| 16 | `/api/instrutoras/{id}/agenda_completa/` | GET | ❌ falta | ✅ AgendaInstrutoras | JSON complexo aninhado |
| 17 | `/api/instrutoras/{id}/alunos/` | GET | ❌ falta | ✅ AgendaInstrutoras | |
| **ALUNOS** | | | | | |
| 18 | `/api/alunos/` | GET | ❌ falta | ✅ MatricularAlunoScreen, ListarAlunos | |
| 19 | `/api/alunos/` | POST | ❌ falta | ✅ AdicionarAlunoScreen | |
| 20 | `/api/alunos/{id}/` | GET | ❌ falta | (uso interno) | |
| 21 | `/api/alunos/{id}/` | PATCH | ❌ falta | ✅ EditProfileScreen | upload `foto_perfil` |
| 22 | `/api/alunos/{id}/` | DELETE | ❌ falta | (sem uso claro) | |
| 23 | `/api/alunos/{id}/horarios/` | GET | ❌ falta | ✅ AgendaInstrutoras | |
| **DIAS** | | | | | |
| 24 | `/api/dias/` | GET | ❌ falta | ✅ ScheduleManagementScreen | |
| 25 | `/api/dias/` | POST | ❌ falta | ✅ | |
| 26 | `/api/dias/{id}/` | GET | ❌ falta | (interno) | |
| 27 | `/api/dias/{id}/` | PATCH | ❌ falta | ✅ | |
| 28 | `/api/dias/{id}/` | DELETE | ❌ falta | ✅ | |
| 29 | `/api/dias_disponiveis/` | GET (alias) | ❌ falta | ✅ AtribuicaoInstrutoraScreen | **alias legado** — obrigatório! |
| **HORÁRIOS** | | | | | |
| 30 | `/api/horarios/` | GET | ❌ falta | ✅ ScheduleManagementScreen | |
| 31 | `/api/horarios/` | POST | ❌ falta | ✅ | |
| 32 | `/api/horarios/{id}/` | PATCH | ❌ falta | ✅ | |
| 33 | `/api/horarios/{id}/` | DELETE | ❌ falta | ✅ | |
| 34 | `/api/horarios/{id}/vagas/` | GET | ❌ falta | (cálculo interno) | |
| 35 | `/api/horarios_disponiveis/` | GET (alias) | ❌ falta | ✅ AtribuicaoInstrutoraScreen | **alias legado** |
| 36 | `/api/horarios/disponiveis/` | GET (action) | ❌ falta | ✅ ScheduleManagementScreen | |
| 37 | `/api/dias/disponiveis/` | GET (action) | ❌ falta | ✅ ScheduleManagementScreen | |
| **ATRIBUIÇÕES** | | | | | |
| 38 | `/api/atribuicoes/` | GET | ❌ falta | ✅ AtribuicaoInstrutoraScreen | aceita ?instrutora= |
| 39 | `/api/atribuicoes/` | POST | ❌ falta | ✅ | |
| 40 | `/api/atribuicoes/{id}/` | DELETE | ❌ falta | ✅ | |
| 41 | `/api/atribuicoes_instrutoras/` | GET (alias) | ❌ falta | ✅ (alias legado) | |
| **MATRÍCULAS (horário)** | | | | | |
| 42 | `/api/matriculas/` | GET | ❌ falta | ✅ MatriculasScreen | |
| 43 | `/api/matriculas/` | POST | ❌ falta | ✅ MatricularAluno, Matriculas | |
| 44 | `/api/matriculas/{id}/` | DELETE | ❌ falta | ✅ Matriculas | |
| 45 | `/api/matriculas/por_instrutora/` | GET | ❌ falta | ✅ AgendaInstrutoras | |
| **PLANOS** | | | | | |
| 46 | `/api/planos/` | GET | ✅ `/api/planos` | ✅ ListarPlanosScreen | OK (validado E2E) |
| 47 | `/api/planos/` | POST | ✅ `/api/planos` | ✅ CriarPlanoScreen | OK (validado E2E) |
| 48 | `/api/planos/{id}/` | GET | ✅ `/api/planos/{id}` | (interno) | OK |
| 49 | `/api/planos/{id}/` | PATCH | ✅ `/api/planos/{id}` | (uso interno) | OK |
| 50 | `/api/planos/{id}/` | DELETE | ✅ `/api/planos/{id}` | (uso interno) | OK |
| 51 | `/api/planos/{id}/estatisticas/` | GET | ❌ falta | (interno) | action detail |
| **CONTRATOS** | | | | | |
| 52 | `/api/contratos_instrutoras/` | GET | ❌ falta | ✅ FinanceiroScreen | |
| 53 | `/api/contratos_instrutoras/` | POST | ❌ falta | ✅ | |
| 54 | `/api/contratos_instrutoras/{id}/` | PATCH | ❌ falta | ✅ | |
| 55 | `/api/contratos_instrutoras/vigentes/` | GET | ❌ falta | (interno) | action |
| **MATRÍCULAS DE PLANO** | | | | | |
| 56 | `/api/matriculas_plano/` | GET | ✅ `/api/matriculas_plano` | ✅ MatriculasScreen | |
| 57 | `/api/matriculas_plano/` | POST | ✅ `/api/matriculas_plano` | ✅ MatricularAluno | |
| 58 | `/api/matriculas_plano/ativas/` | GET | ✅ `/api/matriculas_plano/ativas` | ✅ AgendaInstrutoras | |
| 59 | `/api/matriculas_plano/{id}/` | GET | ✅ `/api/matriculas_plano/{id}` | (interno) | |
| 60 | `/api/matriculas_plano/{id}/` | PATCH | ✅ `/api/matriculas_plano/{id}` | ✅ | |
| 61 | `/api/matriculas_plano/{id}/` | DELETE | ✅ `/api/matriculas_plano/{id}` | (interno) | |
| 62 | `/api/matriculas_plano/{id}/renovar/` | POST | ✅ `/api/matriculas_plano/{id}/renovar` | (interno) | |
| **AULAS MINISTRADAS** | | | | | |
| 63 | `/api/aulas_ministradas/` | GET | ✅ `/api/aulas_ministradas` | (interno) | |
| 64 | `/api/aulas_ministradas/{id}/` | GET | ✅ `/api/aulas_ministradas/{id}` | (interno) | |
| 65 | `/api/aulas_ministradas/por_mes/` | GET | ❌ falta | ❌ (não usado) | query ?mes=&ano= |
| 66 | `/api/aulas_ministradas/marcar_presenca/` | POST | ❌ falta | ❌ (não usado) | bulk |
| 67 | `/api/aulas_ministradas/atualizar_status/` | POST | ⚠️ parcialmente | ❌ | criado `{id}/atualizar_status` mas contrato é detail_False |
| 68 | `/api/aulas_ministradas/registrar_aula/` | POST | ✅ | ✅ AgendaInstrutoras | |
| 69 | `/api/aulas_ministradas/consultar_status/` | GET | ❌ falta | ✅ AgendaInstrutoras | |
| 70 | `/api/aulas_ministradas/recalcular_valores/` | POST | ✅ | (interno) | |
| 71 | `/api/aulas_ministradas/relatorio_instrutora/` | GET | ❌ falta | (interno) | |
| **PAGAMENTOS** | | | | | |
| 72 | `/api/pagamentos_instrutoras/` | GET | ❌ falta | ✅ FinanceiroScreen | |
| 73 | `/api/pagamentos_instrutoras/` | POST | ❌ falta | (interno) | |
| 74 | `/api/pagamentos_instrutoras/{id}/` | GET | ❌ falta | (interno) | |
| 75 | `/api/pagamentos_instrutoras/{id}/` | PATCH | ❌ falta | (interno) | |
| 76 | `/api/pagamentos_instrutoras/{id}/calcular/` | POST | ❌ falta | (interno) | |
| 77 | `/api/pagamentos_instrutoras/{id}/marcar_como_pago/` | POST | ❌ falta | (interno) | |
| 78 | `/api/pagamentos_instrutoras/gerar_mes/` | POST | ❌ falta | (interno) | |
| **FINANCEIRO / DASHBOARD** | | | | | |
| 79 | `/api/financeiro/dashboard/` | GET | ❌ falta | ✅ FinanceiroScreen | query ?mes=&ano=&instrutora_id= |
| 80 | `/api/financeiro/instrutora/{id}/` | GET | ❌ falta | (interno) | |
| 81 | `/api/financeiro/meu-resumo/` | GET | ❌ falta | (interno) | |
| 82 | `/api/financeiro/relatorio-mensal/{id}/` | GET | ❌ falta | (interno) | |
| 83 | `/api/financeiro/meu-relatorio/` | GET | ❌ falta | (interno) | |
| **OUTROS** | | | | | |
| 84 | `/api/aniversarios/` | GET | ❌ falta | ✅ HomeScreen | |
| 85 | `/api/estatisticas-atendimentos/` | GET | ❌ falta | ✅ HomeScreen | |

## Resumo por Categoria

| Categoria | Total | Implementadas | % |
|---|---|---|---|
| Auth | 5 | 4 | 80% |
| Estudios | 5 | 0 | 0% |
| Instrutoras + actions | 7 | 0 | 0% |
| Alunos + actions | 6 | 0 | 0% |
| Dias + aliases | 6 | 0 | 0% |
| Horários + aliases | 8 | 0 | 0% |
| Atribuições | 4 | 0 | 0% |
| Matrículas (horário) + actions | 4 | 0 | 0% |
| Planos + actions | 6 | 5 | 83% |
| Contratos + actions | 4 | 0 | 0% |
| Matrículas plano | 7 | 7 | 100% |
| Aulas + actions | 9 | 3 | 33% |
| Pagamentos + actions | 7 | 0 | 0% |
| Financeiro | 5 | 0 | 0% |
| Outros | 2 | 0 | 0% |
| **TOTAL** | **85** | **23** | **27%** |

## 🔴 Bugs / Divergências Críticas

1. **`/api/aulas_ministradas/atualizar_status/` (detail=False no Django)**
   - Django: `@action(detail=False)` → URL: `/aulas_ministradas/atualizar_status/`
   - Rust: criei `/aulas_ministradas/{id}/atualizar_status` (detail=True)
   - **Frontend NÃO chama** esse endpoint no mapeamento que tenho — mas vou re-verificar
   - **Fix:** mover rota para `detail=False` (sem `{id}`)

2. **Aliases críticos não implementados**
   - `/dias_disponiveis/` ← frontend usa em AtribuicaoInstrutoraScreen
   - `/horarios_disponiveis/` ← frontend usa em AtribuicaoInstrutoraScreen
   - `/atribuicoes_instrutoras/` ← alias legado
   - **Sem esses aliases, frontend quebra** em várias telas

3. **`/api/horarios/disponiveis/` e `/api/dias/disponiveis/` (actions)**
   - ScheduleManagementScreen usa esses endpoints
   - Não implementados

4. **Endpoints críticos do Financeiro**
   - FinanceiroScreen chama `GET /financeiro/dashboard/?mes=&ano=&instrutora_id=`
   - **Sem isso, tela inicial de finanças quebra completamente**

5. **Endpoint `confirm-email`**
   - Não existe no Rust; frontend recebe link do email, abre no browser
   - Atualmente o usuário ativa manual via SQL — precisa desse endpoint

## Compatibilidade de Payload JSON (verificações necessárias)

Coisas para validar antes do cutover 1:1:

### Login (validado ✅)
- Request: `{email, password}`
- Response: `{access, refresh, user_id, email, first_name, last_name, tipo}`  ← **FALTA `estudio` e `estudios`** no Rust

### Plano CRUD (validado ✅)
- Response: `id, estudio_id, nome, tipo, periodicidade, vezes_por_semana, quantidade_aulas, valor_total, valor_por_aula, duracao_aula_minutos, ativo, criado_em, atualizado_em`
- **Faltam campos denormalizados**: `estudio_nome`, `tipo_display`, `periodicidade_display`, `total_aulas_periodo` (PlanoSerializer)

### MatriculaPlano (CRÍTICO para MatriculasScreen)
- Response Django tem: `id, aluno, plano, data_inicio, data_fim, status, valor_pago, aulas_restantes, total_aulas_realizadas, observacoes, criado_em, atualizado_em, aluno_nome, aluno_email, aluno_foto, plano_nome, plano_tipo, plano_valor, status_display, vigente, horarios_vinculados: [...]`
- **Rust retorna apenas DbMatriculaPlano puro** — faltam `aluno_nome`, `plano_nome`, `horarios_vinculados`, etc

### InstrutoraDetalhada — JSON gigante
- Frontend espera JSON aninhado complexo: `agenda: [{id, dia_semana, dia_nome, ativo, horarios: [{id, inicio, fim, capacidade, atribuicao_id, vagas_ocupadas, vagas_disponiveis, alunos_matriculados: [...]}]}]`
- **Rust não implementou**

## 🎯 Plano para 100% de compatibilidade

### Fase A — Aliases críticos (1 iteração)
- [ ] `/dias_disponiveis/` (alias de `/dias/`)
- [ ] `/horarios_disponiveis/` (alias de `/horarios/`)
- [ ] `/atribuicoes_instrutoras/` (alias de `/atribuicoes/`)
- [ ] `/horarios/disponiveis/` (action)
- [ ] `/dias/disponiveis/` (action)
- [ ] `/aulas_ministradas/atualizar_status/` (mover para detail=False)

### Fase B — CRUDs base restantes (5 recursos)
- [ ] `EstudioViewSet` (CRUD completo)
- [ ] `InstrutoraViewSet` (CRUD + agenda_completa + alunos)
- [ ] `AlunoViewSet` (CRUD + horarios)
- [ ] `DiaDisponivelViewSet` (CRUD)
- [ ] `HorarioDisponivelViewSet` (CRUD + vagas)
- [ ] `AtribuicaoInstrutoraViewSet` (CRUD)
- [ ] `MatriculaViewSet` (CRUD + por_instrutora)
- [ ] `ContratoInstrutoraViewSet` (CRUD + vigentes)
- [ ] `PagamentoInstrutoraViewSet` (CRUD + calcular + marcar_pago + gerar_mes)

### Fase C — Actions complexas (4 actions)
- [ ] `/instrutoras/{id}/agenda_completa/` (JSON aninhado gigante)
- [ ] `/instrutoras/{id}/alunos/`
- [ ] `/alunos/{id}/horarios/`
- [ ] `/matriculas/por_instrutora/`
- [ ] `/horarios/{id}/vagas/`
- [ ] `/contratos_instrutoras/vigentes/`
- [ ] `/planos/{id}/estatisticas/`
- [ ] `/pagamentos_instrutoras/{id}/calcular/`
- [ ] `/pagamentos_instrutoras/{id}/marcar_como_pago/`
- [ ] `/pagamentos_instrutoras/gerar_mes/`

### Fase D — APIViews especializadas (5 endpoints)
- [ ] `/financeiro/dashboard/`
- [ ] `/financeiro/instrutora/{id}/`
- [ ] `/financeiro/meu-resumo/`
- [ ] `/financeiro/relatorio-mensal/{id}/`
- [ ] `/financeiro/meu-relatorio/`
- [ ] `/aniversarios/`
- [ ] `/estatisticas-atendimentos/`
- [ ] `/aulas_ministradas/por_mes/`
- [ ] `/aulas_ministradas/marcar_presenca/`
- [ ] `/aulas_ministradas/consultar_status/`
- [ ] `/aulas_ministradas/relatorio_instrutora/`
- [ ] `/confirm-email/<uid>/<token>/`

### Fase E — Compat de payloads
- [ ] Login retorna `estudio` (singular ou `estudios` lista)
- [ ] Plano retorna `estudio_nome`, `tipo_display`, `periodicidade_display`, `total_aulas_periodo`
- [ ] MatriculaPlano com `aluno_nome`, `plano_nome`, `aluno_foto`, `horarios_vinculados[]`
- [ ] InstrutoraDetalhada com `agenda[]` aninhado completo
- [ ] MatriculaPlano `total_aulas_realizadas`, `vigente`

## Estimativa
- **85 endpoints × ~30 linhas Rust cada = ~2.500 linhas**
- Atualmente: ~6.700 linhas Rust
- Adicional: ~2.500 linhas para 100%
- **Tempo estimado: 2-3 horas de codificação focada** (sem DB real para testar)

## Recomendação
Comitar este relatório, autorizar continuação por mais 2-3 horas para chegar a ~85% de compat (sem os payloads denormalizados), e depois rodar o **compat_check** end-to-end com Django+Rust em paralelo para fechar os 15% finais.

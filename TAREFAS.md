# 📋 Tarefas pendentes — mova (Pilates)

_Atualizado em 2026-07-13_

## ✅ Concluídas
- Corrigir EditProfile (ReferenceError + endpoint `/usuarios/{id}` PATCH em JSON)
- Financeiro: dashboard, gráficos (pizza + mensal), recalcular valores, relatório completo
- Corrigir criar plano (refatorado pro apiService — sem IP hardcoded, parsing seguro)
- Marcar aula como dada (infere instrutora da atribuição)
- Agenda puxando da API (fix do tuple desalinhado + data_fim + alunos únicos)
- Reset de senha da Priscila; iOS AutoFill "Senha Forte" suprimido no GlassInput
- **#4 Bloquear aluno com 2 matrículas ativas** (backend: rejeita nova ativa se já há ativa)
- **#9 Push Notifications** — infra completa e **testada no iPhone real** (backend Rust → fila Redis → Expo → APNs). Consumer + scheduler rodando. Push aula dada/falta → dona; vencimento 7d/dia → dona+aluno (scheduler horário).
- **#7 RBAC (backend + telas base)** — ver abaixo o que sobrou
- **#8 Regras do estúdio (backend + tela)** — ver abaixo

## ⏳ Pendentes

### #2 — Alunos/Matrícula puxando da API (sem cache)
Erro de sync local `matriculas.aluno_id`, "sem instrutora", horários nos detalhes da matrícula. Migrar ListarAlunos e Matriculas pra API direto.

### #5 — Telas de Evolução/Prontuário — ✅ CONCLUÍDO
- Backend: `pendentes-evolucao` agora com **RBAC** (AuthUser: instrutora só as dela, dona do estúdio, aluno 403) e **dedup** (some da lista o que já tem evolução em `evolucao` por aluno+data). `evolucoes/create` usa `registrado_por_id` do JWT. Pendência traz `aluno_id`.
- Front: `EvolucaoScreen` (lista de pendências) + `EvolucaoFormScreen` (mapa corporal 8 partes MMII/MMSS × 3 flags, dor chegada/saída 0-10, power house, observações, + modal de **histórico/prontuário** do aluno). Wired na Home (item Evoluções p/ dona+instrutora) e DrawerMenu.
- **Testado ponta a ponta:** pendente → registra (201) → some dos pendentes → aparece no histórico; RBAC 403 p/ aluno.

### #7 — RBAC — ✅ CONCLUÍDO
- Backend: extractor `AuthUser` (Bearer/JWT); financeiro (dashboard/resumo/relatório) **owner-only (403)**; `matricula_plano` create → aluno bloqueado, instrutora só com `pode_matricular`.
- Endpoints: `PATCH /instrutoras/{id}/permissao`, `GET /estudios/{id}/permissoes`, `GET|PATCH /estudios/{id}/regras`.
- Login expõe `user.pode_matricular` (instrutora).
- Frontend: DrawerMenu e grid da Home **filtrados por papel**; add-instrutora só dona; `ConfiguracoesScreen` (dona libera matrícula por instrutora + define regras).
- **Aluno (auto-atendimento)**: `AlunoPainelScreen` + `GET /alunos/{id}/painel` (contrato vigente + grade + próximas aulas) e `POST /alunos/{id}/presenca` (Eu vou / Não vou). Guard: só o próprio aluno ou a dona. **Testado 200/403/401.**

### #8 — Regras configuráveis por estúdio — ✅ CONCLUÍDO
- Colunas `estudio.max_reposicoes_mes` (default 2) e `antecedencia_reposicao_horas`; endpoints GET/PATCH; UI na ConfiguracoesScreen (steppers).
- **Lógica aplicada** no `POST /alunos/{id}/presenca`: ausência libera reposição só se aviso ≥ antecedência E dentro do teto/mês. **Testado: 2 liberadas, 3ª negada.**

### #11 — Agendar reposição em horário livre — ✅ CONCLUÍDO
- Vínculo `aula_ministrada.reposicao_de_id` (aula de reposição → crédito de ausência).
- `GET /alunos/{id}/reposicoes` (créditos não usados), `/reposicoes/horarios` (slots livres por data: cap − ativos + faltas no dia − reposições no dia), `POST /reposicoes/agendar`. **Testado: crédito→slots→agendar→crédito consumido.**
- **Dinheiro vai pra quem cobre**: valor segue `aula.instrutora_id` (= instrutora do slot) + contrato dela. Relatório da instrutora marca `reposicao`/`tipo_aula` + resumo `reposicoes{quantidade,valor}`.
- Front: seção "Reposições a agendar" + modal de horários no `AlunoPainelScreen`.

### #12 — (FUTURO, por último) Substituição entre instrutoras
A pede substituição a B → B recebe push + botão Aceitar → transfere aulas do dia de A p/ B.

### Refinamentos pedidos (próximo passo, pós-#11)
- Painel do aluno (1ª tela): destaque grande "vou/não vou" para a **aula mais próxima**; as distantes ficam na lista.
- Card **"Meu Contrato"** separado: aulas/semana, aulas/mês, valor total, instrutora.

### #9 — Push: quase tudo fiado
- [x] Aluno marca que **não vai** → dona (via fila; testado)
- [x] Reposição agendada → dona (via fila)
- [x] **Lembrete de aula** X h antes → aluno (`tick_lembretes` no scheduler; janela [X,X+1), dedup; **testado**: "Sua aula está chegando 🧘"). X configurável (`estudio.lembrete_aula_horas`, default 3) na tela de Configurações.
- [ ] Agrupar por turma quando vários faltarem na mesma aula (única pendência de push)

### Aluno — frequência (feito nesta rodada)
- Painel mostra **Presenças/Faltas semana e mês** (card "Minha Frequência"), destaque da aula mais próxima e card "Meu Contrato".
- Fix: `syncAlunoData` virou no-op (estava estourando `NOT NULL matriculas.aluno_id`); aluno é 100% API.
- Fix: IP hardcoded no `AtendimentosCard` → usa config central.

### #10 — Foto de perfil em todas as telas + upload — ✅ CONCLUÍDO
- Backend: `POST /usuarios/{id}/foto` (multipart, RBAC self/dona) salva em MEDIA_ROOT e grava `/media/...`; `/media` servido estático (ServeDir); retorna URL absoluta via Host. **Testado:** upload 200, serve image/png, aparece na lista.
- Frontend: helper `resolveFotoUrl` + `uploadUserPhoto` no apiService; componente `Avatar` (foto ou iniciais) usado em DrawerMenu, ListarInstrutoras, ListarAlunos, AlunoPainel; EditProfile agora **faz upload** da foto escolhida.
- Falta (refino): trocar avatares que ainda usam Image cru em telas menos usadas (Financeiro, Setup, Matriculas, AgendaInstrutoras) pelo `Avatar`.

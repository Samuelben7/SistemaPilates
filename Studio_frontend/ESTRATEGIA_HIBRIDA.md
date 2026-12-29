# 🔄 Estratégia Híbrida: API + SQLite Cache

## 📋 Nova Abordagem

**SEMPRE** buscar da API primeiro, salvar no SQLite como cache, e usar SQLite como fallback se offline.

---

## ✅ Fluxo Correto

### 1. **Login** (Sync inicial completo):
```javascript
1. Usuário faz login
2. Sincroniza TUDO da API → SQLite
3. Dados disponíveis offline
```

### 2. **Telas** (Híbrido):
```javascript
1. Tentar buscar da API
2. Se sucesso:
   - Salvar no SQLite (atualizar cache)
   - Usar dados da API
3. Se falhar (offline):
   - Usar cache do SQLite
   - Mostrar indicador "offline"
```

---

## 🎯 Implementação

### AgendaInstrutoras (Exemplo):

```javascript
const loadAgendaInstrutora = async (instrutoraId, mes, ano) => {
  // 1. TENTAR API PRIMEIRO
  try {
    const result = await fetchList(`/instrutoras/${instrutoraId}/agenda_completa/`);

    if (result.success) {
      // 2. SALVAR NO SQLITE (cache)
      await syncService.processAgendaCompleta(instrutoraId, result.data);

      // 3. BUSCAR DO SQLITE (com filtro de mês)
      const agenda = await agendaHelper.getAgendaCompleta(instrutoraId, mes, ano);

      // 4. USAR DADOS ATUALIZADOS
      setAgendaData({ agenda });
      return;
    }
  } catch (apiError) {
    console.warn('⚠️ API falhou, usando cache');
  }

  // 5. FALLBACK: USAR CACHE SQLITE
  const agenda = await agendaHelper.getAgendaCompleta(instrutoraId, mes, ano);
  setAgendaData({ agenda });
};
```

---

## 📊 Benefícios

### Performance:
- ⚡ **API sempre atualizada** quando online
- ⚡ **Funciona offline** com cache
- ⚡ **Filtros rápidos** no SQLite (por mês, status, etc)

### Sincronização:
- ✅ **Dados frescos** da API
- ✅ **Cache local** para offline
- ✅ **Sincronização automática** ao abrir telas

### UX:
- 📱 **App funciona offline**
- 🔄 **Atualização automática** ao voltar online
- ⚡ **Carregamento rápido** do cache enquanto busca API

---

## 🔍 Debug Adicionado

### DatabaseService.getAgendaInstrutora():
```javascript
// Debug para ver quantas atribuições a instrutora tem
console.log(`🔍 Debug: Instrutora ${id} tem ${total} atribuições`);

// Debug para ver quantos registros a query retornou
console.log(`🔍 Debug: Query retornou ${result.length} registros`);

// Se vazio, mostra a primeira atribuição para debug
console.log('🔍 Debug: Primeira atribuição:', atribuicao);
```

Isso vai ajudar a identificar se o problema é:
1. Dados não foram sincronizados
2. Query está errada
3. Relacionamentos quebrados

---

## 📝 Padrão para Todas as Telas

### Padrão de Implementação:

```javascript
const loadData = async () => {
  setLoading(true);

  // 1. Tentar API
  try {
    const result = await fetchList('/endpoint');

    if (result.success) {
      // 2. Salvar no SQLite
      await syncService.syncEntityData(result.data);

      // 3. Buscar do SQLite (com filtros)
      const data = await databaseService.findWhere('table', 'filters');

      // 4. Usar dados
      setData(data);
      setLoading(false);
      return;
    }
  } catch (error) {
    console.warn('⚠️ API offline, usando cache');
  }

  // 5. Fallback: Cache SQLite
  const cachedData = await databaseService.findWhere('table', 'filters');
  setData(cachedData);
  setLoading(false);
};
```

---

## 🔄 Quando Sincronizar

### Login:
- ✅ Sincronização completa de tudo

### Pull-to-refresh:
- ✅ Re-sincronizar dados da tela atual

### Background (futuro):
- 🔄 Sync periódico a cada 15 minutos
- 🔄 Sync ao abrir app
- 🔄 Sync quando voltar online

---

## ⚠️ O Que Estava Errado

### ANTES (Errado):
```javascript
// ❌ Sempre usa SQLite, nunca atualiza
const agenda = await agendaHelper.getAgendaCompleta(id, mes, ano);
setAgendaData({ agenda });
// Resultado: Dados desatualizados, 0 registros
```

### AGORA (Correto):
```javascript
// ✅ Busca API, salva SQLite, usa cache filtrado
const result = await fetchList('/api/agenda');
await syncService.save(result.data);
const agenda = await agendaHelper.getAgendaCompleta(id, mes, ano);
setAgendaData({ agenda });
// Resultado: Dados atualizados, funciona offline
```

---

## 🧪 Como Testar

### 1. Online (API funcionando):
```
1. Fazer login
2. Abrir AgendaInstrutoras
3. Logs esperados:
   ✅ Dados da API recebidos, processando...
   ✅ Agenda da API carregada: X dias
```

### 2. Offline (sem internet):
```
1. Desligar WiFi
2. Abrir AgendaInstrutoras
3. Logs esperados:
   ⚠️ API falhou, usando cache
   ✅ Agenda do cache carregada: X dias
```

### 3. Dados atualizados:
```
1. Modificar algo no Django admin
2. Pull-to-refresh no app
3. Dados devem atualizar imediatamente
```

---

## 🎯 Próximas Telas

Aplicar o mesmo padrão em:

### MatriculasScreen:
```javascript
// 1. API
const result = await fetchList('/matriculas_plano/');
await syncService.syncMatriculasPlano(result.data);

// 2. SQLite com filtros
const matriculas = await databaseService.getMatriculasAtivas();
```

### FinanceiroScreen:
```javascript
// 1. API
const result = await fetchList(`/aulas_ministradas/por_mes/?mes=${mes}&ano=${ano}`);
await syncService.syncAulas(result.data);

// 2. SQLite com filtros
const aulas = await databaseService.getAulasMes(mes, ano, instrutoraId);
```

### HomeScreen:
```javascript
// 1. API
const [alunos, matriculas, aulas] = await Promise.all([
  fetchList('/alunos/'),
  fetchList('/matriculas_plano/'),
  fetchList('/aulas_ministradas/'),
]);

// 2. Sync
await syncService.syncEstudioData();

// 3. SQLite para estatísticas
const stats = await databaseService.query('SELECT COUNT(*) ...');
```

---

**Data:** 12 de Janeiro de 2026
**Versão:** 2.0
**Status:** ✅ Implementado em AgendaInstrutoras

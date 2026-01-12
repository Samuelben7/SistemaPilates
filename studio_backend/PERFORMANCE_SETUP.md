# 🚀 Guia de Configuração de Alta Performance - Seu Pilates Backend

Sistema otimizado com **Redis**, **Celery** e técnicas avançadas de cache para suportar múltiplos estúdios de Pilates.

## 📋 Índice

1. [Pré-requisitos](#pré-requisitos)
2. [Instalação](#instalação)
3. [Configuração do Redis](#configuração-do-redis)
4. [Configuração do Celery](#configuração-do-celery)
5. [Executando o Sistema](#executando-o-sistema)
6. [Monitoramento](#monitoramento)
7. [Otimizações Implementadas](#otimizações-implementadas)
8. [Troubleshooting](#troubleshooting)

---

## 🔧 Pré-requisitos

### Sistema Operacional

- **Ubuntu/Debian**: `sudo apt-get install redis-server`
- **macOS**: `brew install redis`
- **Windows**: Baixar de [Redis for Windows](https://github.com/microsoftarchive/redis/releases)

### Python

- Python 3.10 ou superior
- pip atualizado: `pip install --upgrade pip`

---

## 📦 Instalação

### 1. Clonar o repositório e instalar dependências

```bash
cd studio_backend

# Criar ambiente virtual
python -m venv venv

# Ativar ambiente virtual
# Linux/Mac:
source venv/bin/activate
# Windows:
venv\Scripts\activate

# Instalar dependências
pip install -r requirements.txt
```

### 2. Criar diretório de logs

```bash
mkdir -p logs
```

### 3. Aplicar migrations

```bash
python manage.py makemigrations
python manage.py migrate
```

---

## 🗄️ Configuração do Redis

### 1. Iniciar o Redis

```bash
# Linux/Mac
redis-server

# Ou como serviço
sudo systemctl start redis-server
sudo systemctl enable redis-server

# Verificar se está rodando
redis-cli ping
# Deve retornar: PONG
```

### 2. Testar conexão do Django com Redis

```bash
python manage.py shell
```

```python
from django.core.cache import cache

# Testar set/get
cache.set('test_key', 'Hello Redis!', timeout=60)
print(cache.get('test_key'))  # Deve retornar: Hello Redis!
```

### 3. Configuração avançada do Redis (Opcional)

Edite `/etc/redis/redis.conf`:

```conf
# Aumentar memória máxima (exemplo: 2GB)
maxmemory 2gb

# Política de remoção quando memória estiver cheia
maxmemory-policy allkeys-lru

# Persistência (desabilite para melhor performance se não precisar)
save ""

# Conexões simultâneas
maxclients 10000
```

Reinicie o Redis:
```bash
sudo systemctl restart redis-server
```

---

## ⚙️ Configuração do Celery

### 1. Estrutura de processos Celery

O sistema usa 3 processos principais:

1. **Celery Worker** - Processa tarefas assíncronas
2. **Celery Beat** - Agendador de tarefas periódicas
3. **Flower** (Opcional) - Interface web de monitoramento

### 2. Iniciar Celery Worker

```bash
# Terminal 1: Worker para processar tarefas
celery -A pilates worker --loglevel=info --concurrency=4

# Em produção, use:
celery -A pilates worker --loglevel=info --concurrency=8 --max-tasks-per-child=1000
```

**Parâmetros importantes:**
- `--concurrency=4`: Número de workers simultâneos (ajuste conforme CPU)
- `--max-tasks-per-child=1000`: Recicla workers para evitar memory leaks
- `--loglevel=info`: Nível de log (debug, info, warning, error)

### 3. Iniciar Celery Beat (Tarefas Agendadas)

```bash
# Terminal 2: Beat para tarefas agendadas
celery -A pilates beat --loglevel=info --scheduler django_celery_beat.schedulers:DatabaseScheduler
```

**Tarefas agendadas automaticamente:**
- **Limpar cache expirado**: A cada hora
- **Gerar pagamentos mensais**: Dia 1 de cada mês às 3h
- **Atualizar estatísticas**: A cada 15 minutos
- **Enviar lembretes de aniversário**: Diariamente às 8h

### 4. Iniciar Flower (Monitoramento - Opcional)

```bash
# Terminal 3: Flower para monitoramento
celery -A pilates flower --port=5555

# Acesse: http://localhost:5555
```

---

## 🚀 Executando o Sistema

### Desenvolvimento

Você precisará de **4 terminais**:

```bash
# Terminal 1: Redis
redis-server

# Terminal 2: Django
python manage.py runserver

# Terminal 3: Celery Worker
celery -A pilates worker --loglevel=info

# Terminal 4: Celery Beat
celery -A pilates beat --loglevel=info
```

### Produção (usando Supervisor)

Instale o Supervisor:

```bash
sudo apt-get install supervisor
```

Crie `/etc/supervisor/conf.d/pilates.conf`:

```ini
[program:pilates_celery_worker]
command=/path/to/venv/bin/celery -A pilates worker --loglevel=info --concurrency=8
directory=/path/to/studio_backend
user=www-data
autostart=true
autorestart=true
stdout_logfile=/var/log/celery/worker.log
stderr_logfile=/var/log/celery/worker_error.log

[program:pilates_celery_beat]
command=/path/to/venv/bin/celery -A pilates beat --loglevel=info
directory=/path/to/studio_backend
user=www-data
autostart=true
autorestart=true
stdout_logfile=/var/log/celery/beat.log
stderr_logfile=/var/log/celery/beat_error.log

[program:pilates_flower]
command=/path/to/venv/bin/celery -A pilates flower --port=5555
directory=/path/to/studio_backend
user=www-data
autostart=true
autorestart=true
stdout_logfile=/var/log/celery/flower.log
stderr_logfile=/var/log/celery/flower_error.log
```

Recarregar Supervisor:

```bash
sudo supervisorctl reread
sudo supervisorctl update
sudo supervisorctl start all
```

---

## 📊 Monitoramento

### 1. Flower - Interface Web

Acesse `http://localhost:5555` para ver:

- ✅ Tasks em execução
- ✅ Tasks completadas
- ✅ Tasks com erro
- ✅ Workers ativos
- ✅ Gráficos de performance

### 2. Redis - Monitorar uso de memória

```bash
# Ver informações do Redis
redis-cli info memory

# Ver todas as chaves em cache
redis-cli keys "pilates:*"

# Ver estatísticas de cache
redis-cli info stats
```

### 3. Logs

```bash
# Logs do Django
tail -f logs/pilates.log

# Logs do Celery (se usando Supervisor)
tail -f /var/log/celery/worker.log
tail -f /var/log/celery/beat.log
```

---

## ⚡ Otimizações Implementadas

### 1. **Cache Inteligente com Redis**

- ✅ Dashboard financeiro cacheado por 1 hora
- ✅ Estatísticas de atendimentos cacheadas por 15 minutos
- ✅ Relatórios de instrutoras cacheados por 2 horas
- ✅ Aniversariantes cacheados por 1 hora
- ✅ Agenda de instrutoras cacheada por 30 minutos

### 2. **Invalidação Automática de Cache**

Signals configurados para invalidar cache automaticamente quando:
- ✅ Aula é criada/atualizada/deletada
- ✅ Matrícula é criada/atualizada/deletada
- ✅ Contrato é alterado
- ✅ Pagamento é registrado

### 3. **Tarefas Assíncronas com Celery**

- ✅ **Envio de emails**: Não bloqueia requisições HTTP
- ✅ **Geração de relatórios**: Processamento em background
- ✅ **Recálculo de valores**: Em massa sem travar a aplicação
- ✅ **Lembretes de aniversário**: Enviados automaticamente

### 4. **Otimizações de Queries**

- ✅ `select_related()` para reduzir queries N+1
- ✅ `prefetch_related()` para relacionamentos many-to-many
- ✅ Agregações no banco de dados
- ✅ Serializers otimizados para listagem

### 5. **Compressão de Dados**

- ✅ Tarefas Celery com compressão gzip
- ✅ Cache Redis com compressão zlib
- ✅ Redução de tráfego de rede

---

## 🔍 Testando as Otimizações

### 1. Testar Cache

```python
from app.cache import cache_dashboard_financeiro, get_dashboard_financeiro_cache

# Cachear dados
data = {'total_aulas': 100, 'valor_total': 5000}
cache_dashboard_financeiro(estudio_id=1, mes=1, ano=2026, data=data)

# Recuperar do cache
cached_data = get_dashboard_financeiro_cache(estudio_id=1, mes=1, ano=2026)
print(cached_data)  # Deve retornar os dados cacheados
```

### 2. Testar Tarefas Assíncronas

```python
from app.tasks import enviar_email_ativacao

# Disparar task assíncrona
result = enviar_email_ativacao.delay(
    user_email='teste@exemplo.com',
    user_id=1,
    uid='abc123',
    token='token123',
    domain='localhost:8000'
)

# Verificar status
print(result.status)  # PENDING, STARTED, SUCCESS, FAILURE
print(result.result)  # Resultado quando completo
```

### 3. Testar Performance

Use o Django Debug Toolbar para visualizar:

```bash
pip install django-debug-toolbar

# Adicione em INSTALLED_APPS no settings.py
# E configure conforme documentação oficial
```

---

## 🐛 Troubleshooting

### Redis não conecta

```bash
# Verificar se Redis está rodando
sudo systemctl status redis-server

# Ver logs do Redis
sudo journalctl -u redis-server -f

# Testar conexão manualmente
redis-cli ping
```

### Celery não processa tasks

```bash
# Verificar workers ativos
celery -A pilates inspect active

# Verificar tasks registradas
celery -A pilates inspect registered

# Limpar fila de tasks
celery -A pilates purge
```

### Cache não funciona

```python
# No Django shell
from django.core.cache import cache

# Limpar todo o cache
cache.clear()

# Verificar configuração
from django.conf import settings
print(settings.CACHES)
```

### Memory leaks no Celery

```bash
# Ajustar max_tasks_per_child para reciclar workers
celery -A pilates worker --max-tasks-per-child=500
```

---

## 📈 Métricas de Performance Esperadas

Com as otimizações implementadas:

- ✅ **Dashboard financeiro**: < 100ms (com cache) vs 2-5s (sem cache)
- ✅ **Listagem de instrutoras**: < 50ms vs 500ms
- ✅ **Agenda completa**: < 200ms vs 1-3s
- ✅ **Envio de emails**: Instantâneo (assíncrono)
- ✅ **Redução de queries**: 80-90% menos queries ao banco

---

## 🎯 Próximos Passos

1. **Monitorar em produção**: Use Sentry para tracking de erros
2. **Configurar PostgreSQL**: Melhor performance que SQLite
3. **Configurar CDN**: Para servir arquivos estáticos
4. **Implementar rate limiting**: Prevenir abuso de API
5. **Configurar backup automático**: Redis + Database

---

## 📞 Suporte

Para dúvidas ou problemas:

1. Verifique os logs em `logs/pilates.log`
2. Consulte a documentação oficial:
   - [Django Cache](https://docs.djangoproject.com/en/stable/topics/cache/)
   - [Celery](https://docs.celeryq.dev/)
   - [Redis](https://redis.io/documentation)

---

**Desenvolvido com ❤️ para alta performance e escalabilidade**

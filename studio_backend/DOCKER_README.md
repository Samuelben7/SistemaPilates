# 🐳 Pilates Backend - Docker Setup

Sistema completo com **Django**, **Redis**, **Celery** e **Flower** rodando em containers Docker.

## 🚀 Início Rápido (3 comandos)

```bash
# 1. Build das imagens
docker-compose build

# 2. Iniciar todos os serviços
docker-compose up

# 3. Acessar aplicação
# Django API: http://localhost:8000
# Flower: http://localhost:5555 (user: admin, pass: admin123)
```

**Pronto!** Tudo funcionando com UM ÚNICO COMANDO! 🎉

---

## 📋 Serviços Incluídos

| Serviço | Porta | Descrição |
|---------|-------|-----------|
| **Django Web** | 8000 | API Backend |
| **Redis** | 6379 | Cache + Message Broker |
| **Celery Worker** | - | Processamento assíncrono |
| **Celery Beat** | - | Tarefas agendadas |
| **Flower** | 5555 | Monitoramento Celery |

---

## 🔧 Instalação

### Pré-requisitos

- Docker: `sudo apt-get install docker.io`
- Docker Compose: `sudo apt-get install docker-compose`

### Verificar instalação

```bash
docker --version
docker-compose --version
```

---

## 📦 Comandos Principais

### Iniciar Tudo

```bash
# Modo normal (com logs no terminal)
docker-compose up

# Modo background (libera o terminal)
docker-compose up -d

# Ver logs em tempo real
docker-compose logs -f

# Ver logs de um serviço específico
docker-compose logs -f web
docker-compose logs -f celery_worker
```

### Parar Tudo

```bash
# Parar containers (mantém volumes)
docker-compose stop

# Parar e remover containers
docker-compose down

# Parar e remover TUDO (incluindo volumes - cuidado!)
docker-compose down -v
```

### Reconstruir

```bash
# Rebuild após mudanças no código
docker-compose build

# Rebuild e reiniciar
docker-compose up --build

# Rebuild forçado (sem cache)
docker-compose build --no-cache
```

---

## 🔍 Comandos Úteis

### Executar Comandos Django

```bash
# Criar superuser
docker-compose exec web python manage.py createsuperuser

# Migrations
docker-compose exec web python manage.py makemigrations
docker-compose exec web python manage.py migrate

# Collect static
docker-compose exec web python manage.py collectstatic

# Django shell
docker-compose exec web python manage.py shell

# Executar testes
docker-compose exec web python manage.py test
```

### Acessar Bash dos Containers

```bash
# Bash no container Django
docker-compose exec web bash

# Bash no Celery Worker
docker-compose exec celery_worker bash

# Redis CLI
docker-compose exec redis redis-cli
```

### Verificar Status

```bash
# Ver containers rodando
docker-compose ps

# Ver logs de todos os serviços
docker-compose logs

# Ver uso de recursos
docker stats
```

---

## 🗄️ Banco de Dados

### SQLite (Padrão)

Por padrão, o sistema usa SQLite. O arquivo `db.sqlite3` fica no volume persistente.

### PostgreSQL (Opcional - Recomendado para Produção)

Para usar PostgreSQL, descomente no `docker-compose.yml`:

```yaml
# Descomentar serviço 'db'
db:
  image: postgres:16-alpine
  ...

# Descomentar em 'web', 'celery_worker', 'celery_beat'
depends_on:
  db:
    condition: service_healthy
```

E adicione no `settings.py`:

```python
import os

if os.environ.get('DATABASE_URL'):
    import dj_database_url
    DATABASES = {
        'default': dj_database_url.parse(os.environ['DATABASE_URL'])
    }
```

---

## 🔥 Problemas Comuns

### 1. Porta 8000 já em uso

```bash
# Parar processo usando a porta
sudo lsof -ti:8000 | xargs kill -9

# Ou mudar porta no docker-compose.yml
ports:
  - "8080:8000"  # Acesse em localhost:8080
```

### 2. Erro de permissão

```bash
# Adicionar usuário ao grupo docker
sudo usermod -aG docker $USER

# Reiniciar sessão
newgrp docker
```

### 3. Redis não conecta

```bash
# Ver logs do Redis
docker-compose logs redis

# Reiniciar apenas Redis
docker-compose restart redis
```

### 4. Celery não processa tasks

```bash
# Ver logs do worker
docker-compose logs -f celery_worker

# Reiniciar worker
docker-compose restart celery_worker

# Limpar fila de tasks
docker-compose exec celery_worker celery -A pilates purge
```

### 5. Rebuild não aplica mudanças

```bash
# Rebuild completo sem cache
docker-compose down
docker-compose build --no-cache
docker-compose up
```

---

## 📊 Monitoramento

### Flower (Interface Web)

Acesse: `http://localhost:5555`

**Login:**
- Usuário: `admin`
- Senha: `admin123`

**Funcionalidades:**
- ✅ Ver tasks em execução
- ✅ Ver tasks completadas
- ✅ Ver erros
- ✅ Monitorar workers
- ✅ Gráficos de performance

### Logs em Tempo Real

```bash
# Todos os serviços
docker-compose logs -f

# Apenas Django
docker-compose logs -f web

# Apenas Celery
docker-compose logs -f celery_worker celery_beat
```

---

## 🚀 Deploy em Produção

### 1. Usar PostgreSQL

Descomente o serviço `db` no `docker-compose.yml`

### 2. Usar Gunicorn ao invés de runserver

No `docker-entrypoint.sh`, troque:

```bash
# Desenvolvimento
exec python manage.py runserver 0.0.0.0:8000

# Produção
exec gunicorn pilates.wsgi:application --bind 0.0.0.0:8000 --workers 4
```

E adicione `gunicorn` no `requirements.txt`:

```
gunicorn>=21.0.0
```

### 3. Configurar variáveis de ambiente

Crie `.env` na raiz:

```env
DEBUG=False
SECRET_KEY=sua-chave-super-secreta
ALLOWED_HOSTS=seudominio.com,www.seudominio.com
DATABASE_URL=postgresql://user:pass@db:5432/pilates
```

E atualize `docker-compose.yml`:

```yaml
services:
  web:
    env_file:
      - .env
```

### 4. Usar volumes externos para dados

```yaml
volumes:
  postgres_data:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /var/lib/pilates/postgres
```

---

## 🔒 Segurança

### Alterar senha do Flower

No `docker-entrypoint.sh`:

```bash
--basic_auth=seu_usuario:sua_senha_forte
```

### Não expor Redis

Remova a porta do Redis no `docker-compose.yml`:

```yaml
redis:
  # Remova isso em produção:
  # ports:
  #   - "6379:6379"
```

---

## 🎯 Comandos de Desenvolvimento

### Executar comando único

```bash
# Criar superuser
docker-compose run --rm web python manage.py createsuperuser

# Rodar testes
docker-compose run --rm web python manage.py test

# Django shell
docker-compose run --rm web python manage.py shell
```

### Hot Reload

O código é montado como volume, então **mudanças no código são aplicadas automaticamente**!

Apenas edite os arquivos `.py` e o Django reinicia sozinho.

---

## 📈 Performance

### Ajustar workers do Celery

No `docker-compose.yml` ou `docker-entrypoint.sh`:

```bash
# Mais workers = mais processamento paralelo
--concurrency=8  # Padrão: 4
```

### Ajustar memória do Redis

No `docker-compose.yml`:

```yaml
redis:
  command: redis-server --maxmemory 1gb --maxmemory-policy allkeys-lru
```

---

## 🧹 Limpeza

```bash
# Parar e remover containers
docker-compose down

# Remover volumes (cuidado - perde dados!)
docker-compose down -v

# Limpar imagens não usadas
docker system prune -a

# Limpar tudo (extremo cuidado!)
docker system prune -a --volumes
```

---

## ✅ Checklist de Início

- [ ] Docker e Docker Compose instalados
- [ ] Clonar/baixar código
- [ ] Executar `docker-compose build`
- [ ] Executar `docker-compose up`
- [ ] Acessar http://localhost:8000
- [ ] Criar superuser: `docker-compose exec web python manage.py createsuperuser`
- [ ] Acessar admin: http://localhost:8000/admin
- [ ] Verificar Flower: http://localhost:5555

---

## 📞 Suporte

**Comandos de debug:**

```bash
# Ver configuração completa
docker-compose config

# Ver logs com timestamps
docker-compose logs -f --timestamps

# Ver status detalhado
docker-compose ps -a

# Inspecionar container
docker inspect pilates_web
```

---

**Desenvolvido com ❤️ para alta performance e escalabilidade**

🐳 **Um único comando. Tudo funcionando.** 🚀

# 🗄️ Opções de Banco de Dados

Você tem 3 opções para rodar o backend. Escolha a melhor para seu caso!

---

## ✅ **OPÇÃO 1: SQLite (PADRÃO - Mais Fácil)**

**Recomendado para:** Desenvolvimento local, testes rápidos

**Vantagens:**
- ✅ Zero configuração
- ✅ Funciona imediatamente
- ✅ Não precisa PostgreSQL
- ✅ Perfeito para desenvolvimento

**Como usar:**

```bash
# Simplesmente rodar
docker-compose up

# Ou sem Docker
python manage.py runserver
```

**Banco de dados:** Arquivo `db.sqlite3` (criado automaticamente)

---

## 🐘 **OPÇÃO 2: PostgreSQL no Docker (RECOMENDADO para produção)**

**Recomendado para:** Ambiente mais próximo da produção

**Vantagens:**
- ✅ PostgreSQL roda DENTRO do Docker (não precisa instalar na máquina!)
- ✅ Mesma configuração do desenvolvimento para produção
- ✅ Melhor performance com múltiplos acessos
- ✅ Mais robusto

**Como usar:**

```bash
# Usar arquivo alternativo do docker-compose
docker-compose -f docker-compose.postgres.yml up

# Ou criar alias
alias dc-postgres='docker-compose -f docker-compose.postgres.yml'
dc-postgres up
```

**Banco de dados:** PostgreSQL 16 rodando no container `pilates_db`

**Credenciais padrão:**
- Database: `pilates`
- User: `pilates`
- Password: `pilates123`
- Host: `localhost` (de fora do Docker) ou `db` (dentro do Docker)
- Port: `5432`

---

## 🖥️ **OPÇÃO 3: PostgreSQL da Máquina Local (NÃO RECOMENDADO)**

**Recomendado para:** Apenas se você já tem PostgreSQL instalado e configurado

**Desvantagens:**
- ❌ Precisa instalar PostgreSQL na máquina
- ❌ Mais complexo
- ❌ Docker não consegue acessar facilmente
- ❌ Quebra portabilidade

**Como usar (se realmente quiser):**

1. Instalar PostgreSQL:
```bash
sudo apt-get install postgresql postgresql-contrib
```

2. Criar banco:
```bash
sudo -u postgres psql
CREATE DATABASE pilates;
CREATE USER pilates WITH PASSWORD 'pilates123';
GRANT ALL PRIVILEGES ON DATABASE pilates TO pilates;
\q
```

3. Configurar variáveis de ambiente:
```bash
export USE_POSTGRES=true
export POSTGRES_HOST=localhost
export POSTGRES_DB=pilates
export POSTGRES_USER=pilates
export POSTGRES_PASSWORD=pilates123
```

4. Rodar sem Docker:
```bash
python manage.py migrate
python manage.py runserver
```

---

## 🎯 **Minha Recomendação:**

### Para Desenvolvimento:
```bash
# Use SQLite (mais fácil)
docker-compose up
```

### Para Staging/Produção:
```bash
# Use PostgreSQL no Docker
docker-compose -f docker-compose.postgres.yml up
```

---

## 🔄 **Como Trocar entre SQLite e PostgreSQL**

### De SQLite para PostgreSQL:

```bash
# 1. Parar containers
docker-compose down

# 2. Subir com PostgreSQL
docker-compose -f docker-compose.postgres.yml up -d

# 3. Fazer migrations
docker-compose -f docker-compose.postgres.yml exec web python manage.py migrate

# 4. (Opcional) Criar superuser
docker-compose -f docker-compose.postgres.yml exec web python manage.py createsuperuser
```

### De PostgreSQL para SQLite:

```bash
# 1. Parar containers PostgreSQL
docker-compose -f docker-compose.postgres.yml down

# 2. Subir com SQLite
docker-compose up -d

# 3. Fazer migrations
docker-compose exec web python manage.py migrate
```

---

## 📊 **Comparação Rápida**

| Aspecto | SQLite | PostgreSQL Docker | PostgreSQL Local |
|---------|--------|-------------------|------------------|
| **Instalação** | ✅ Zero | ✅ Automática | ❌ Manual |
| **Performance** | ⚠️ Bom | ✅ Excelente | ✅ Excelente |
| **Portabilidade** | ✅ Total | ✅ Total | ❌ Baixa |
| **Produção** | ❌ Não | ✅ Sim | ✅ Sim |
| **Facilidade** | ✅ Muito fácil | ✅ Fácil | ❌ Complexo |
| **Acessos simultâneos** | ⚠️ Limitado | ✅ Muitos | ✅ Muitos |

---

## 🚀 **Qual usar AGORA?**

**Se você está começando:** Use SQLite (padrão)
```bash
docker-compose up
```

**Se vai colocar em produção em breve:** Use PostgreSQL no Docker
```bash
docker-compose -f docker-compose.postgres.yml up
```

**Qual você NÃO deve usar:** PostgreSQL da máquina local (só complica)

---

## 📱 **Para React Native acessar:**

**Ambas as opções funcionam IGUAL para o React Native!**

```javascript
// No seu React Native
const API_URL = 'http://192.168.1.100:8000'; // Seu IP local
```

O Docker expõe a porta `8000` para sua rede local, independente do banco!

---

**Dúvidas?** Comece com SQLite e depois migre para PostgreSQL quando precisar! 😊

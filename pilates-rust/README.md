# Pilates Rust — Backend

Substituição 100% async do backend Django em Rust. Compatibilidade 1:1 com o JSON da API existente para preservar o frontend React Native intacto.

## Stack

| Componente | Crate | Versão |
|---|---|---|
| HTTP | axum | 0.7 |
| ORM | sqlx | 0.8 (Postgres) |
| Runtime | tokio | 1.x |
| Auth | jsonwebtoken + argon2 + Redis blacklist | 9 / 0.5 |
| Tasks | apalis (Redis) | 0.5 |
| Cache | redis | 0.27 |
| Decimal | rust_decimal | 1.x |
| Logs | tracing | 0.1 |

## Estrutura

```
pilates-rust/
├── Cargo.toml              # workspace
├── migrations/             # sqlx-cli (*.sql)
├── scripts/                # install, seed, compat_check
├── tests/                  # integration/, fixtures/, load/
├── media/                  # upload destino
└── crates/
    ├── core/               # tipos de domínio (zero I/O)
    ├── db/                 # sqlx pool + repos
    ├── auth/               # jwt + password + blacklist
    ├── cache/              # redis wrapper
    ├── services/           # regras de negócio
    ├── http/               # axum handlers + extractors
    ├── tasks/              # apalis workers + beat
    └── bin/
        ├── pilates-api/    # HTTP server (porta 8000)
        ├── pilates-worker/ # processador de filas apalis
        └── pilates-beat/   # scheduler cron apalis
```

## Pré-requisitos

- Rust stable (≥ 1.83)
- PostgreSQL 16 nativo
- Redis 7 nativo
- `sqlx-cli`: `cargo install sqlx-cli --features rustls,postgres`

## Setup local (dev)

```bash
# 1. Copiar .env
cp .env.example .env
# editar DATABASE_URL, REDIS_URL, JWT_SECRET, etc

# 2. Criar DB (uma vez)
createdb pilates
psql -c "CREATE USER pilates WITH PASSWORD 'pilates';"
psql -c "GRANT ALL ON DATABASE pilates TO pilates;"

# 3. Rodar migrations
sqlx migrate run

# 4. Subir API
cargo run -p pilates-api
# 5. Subir worker (terminal separado)
cargo run -p pilates-worker
# 6. Subir beat (terminal separado)
cargo run -p pilates-beat
```

## Build release (binário estático ~10–15MB)

```bash
# Instalar target musl
rustup target add x86_64-unknown-linux-musl

# Build
cargo build --release --target x86_64-unknown-linux-musl
strip target/x86_64-unknown-linux-musl/release/pilates-api
strip target/x86_64-unknown-linux-musl/release/pilates-worker
strip target/x86_64-unknown-linux-musl/release/pilates-beat

ls -lh target/x86_64-unknown-linux-musl/release/pilates-*
```

## Verificação de compatibilidade 1:1

```bash
./scripts/compat_check.sh
# Sobe Django em :8001 e Rust em :8000, compara todos os endpoints
```

## Deploy

```bash
# 1. Build em container (cross-compile)
docker build -t pilates-builder .
docker create --name builder pilates-builder
docker cp builder:/workspace/target/x86_64-unknown-linux-musl/release/pilates-api /opt/pilates/
docker cp builder:/workspace/target/x86_64-unknown-linux-musl/release/pilates-worker /opt/pilates/
docker cp builder:/workspace/target/x86_64-unknown-linux-musl/release/pilates-beat /opt/pilates/
docker cp builder:/workspace/migrations /opt/pilates/
docker rm builder

# 2. systemd
sudo cp scripts/systemd/pilates-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pilates-api pilates-worker pilates-beat
```

## Variáveis de ambiente

| Var | Default | Descrição |
|---|---|---|
| `DATABASE_URL` | `postgres://pilates:pilates@localhost/pilates` | Conexão Postgres |
| `REDIS_URL` | `redis://localhost:6379` | Redis (cache + fila) |
| `JWT_SECRET` | (obrigatório) | Chave HS256 (≥ 32 bytes) |
| `JWT_ACCESS_TTL` | `900` (15min) | TTL access token (segundos) |
| `JWT_REFRESH_TTL` | `604800` (7d) | TTL refresh token (segundos) |
| `MEDIA_ROOT` | `./media` | Diretório de uploads |
| `MEDIA_URL` | `/media` | Path público de mídia |
| `BASE_URL` | `http://localhost:8000` | URL absoluta para `build_absolute_uri` |
| `RUST_LOG` | `info,pilates=debug` | Filtro de log |
| `BIND_ADDR` | `0.0.0.0:8000` | Endereço de bind HTTP |
| `ALLOWED_ORIGINS` | `*` | CORS (separado por vírgula) |
| `SMTP_*` | — | Configuração de email (opcional) |

## Comandos úteis

```bash
# Compilar tudo (dev, debug, host)
cargo build --workspace

# Lint
cargo clippy --workspace --all-targets -- -D warnings

# Formatar
cargo fmt --all

# Tests unitários
cargo test --workspace --lib

# Tests de integração
cargo test --workspace --test integration

# Gerar sqlx prepare (commit em .sqlx/)
cargo sqlx prepare --workspace

# Compilar binário em modo release-musl
cargo build --release --target x86_64-unknown-linux-musl

# Smoke test
./scripts/smoke.sh
```

## Roadmap

Ver `/home/samuel-benjamim/.claude/plans/rustling-gliding-fox.md` para o plano completo de refatoração.

## License

MIT

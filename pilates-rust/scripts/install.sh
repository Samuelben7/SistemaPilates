#!/usr/bin/env bash
# =====================================================
# Pilates Rust — script de instalação
# Roda após o cross-compile (Docker) ou após `cargo build --release`
# =====================================================
set -euo pipefail

# Configurações
PILATES_HOME="${PILATES_HOME:-/opt/pilates}"
SERVICE_USER="${SERVICE_USER:-pilates}"
PG_USER="${PG_USER:-pilates}"
PG_PASSWORD="${PG_PASSWORD:-CHANGE_ME_STRONG_PASSWORD}"
PG_DB="${PG_DB:-pilates}"
REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"

echo "==> Instalando em $PILATES_HOME"

# 1. Cria user se não existe
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    echo "==> Criando usuário $SERVICE_USER"
    sudo useradd --system --home "$PILATES_HOME" --shell /bin/false "$SERVICE_USER"
fi

# 2. Cria diretórios
sudo mkdir -p "$PILATES_HOME"/{bin,media,logs,migrations,config}
sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$PILATES_HOME"

# 3. Copia binários (assumindo que já foram compilados)
if [[ -f target/x86_64-unknown-linux-musl/release/pilates-api ]]; then
    echo "==> Copiando binários (musl static)"
    sudo cp target/x86_64-unknown-linux-musl/release/pilates-{api,worker,beat} "$PILATES_HOME/bin/"
elif [[ -f target/release/pilates-api ]]; then
    echo "==> Copiando binários (host dynamic)"
    sudo cp target/release/pilates-{api,worker,beat} "$PILATES_HOME/bin/"
else
    echo "ERRO: binários não encontrados. Rode 'cargo build --release' ou 'docker build' primeiro." >&2
    exit 1
fi
sudo chmod +x "$PILATES_HOME/bin/"*

# 4. Copia migrations
sudo cp -r migrations/* "$PILATES_HOME/migrations/"

# 5. Cria arquivo .env se não existe
if [[ ! -f "$PILATES_HOME/config/.env" ]]; then
    echo "==> Criando .env"
    cat <<EOF | sudo tee "$PILATES_HOME/config/.env" >/dev/null
DATABASE_URL=postgres://$PG_USER:$PG_PASSWORD@localhost:5432/$PG_DB
REDIS_URL=$REDIS_URL
JWT_SECRET=$JWT_SECRET
JWT_ACCESS_TTL=900
JWT_REFRESH_TTL=604800
BIND_ADDR=0.0.0.0:8000
ALLOWED_ORIGINS=*
MEDIA_ROOT=$PILATES_HOME/media
MEDIA_URL=/media
BASE_URL=http://localhost:8000
RUST_LOG=info,pilates=debug
EOF
    sudo chown "$SERVICE_USER:$SERVICE_USER" "$PILATES_HOME/config/.env"
    sudo chmod 600 "$PILATES_HOME/config/.env"
fi

# 6. Cria user no Postgres se não existe
if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$PG_USER'" 2>/dev/null | grep -q 1; then
    echo "==> Role $PG_USER já existe"
else
    echo "==> Criando role $PG_USER no Postgres"
    sudo -u postgres psql -c "CREATE USER $PG_USER WITH PASSWORD '$PG_PASSWORD';"
fi

# 7. Cria database se não existe
if sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$PG_DB'" 2>/dev/null | grep -q 1; then
    echo "==> Database $PG_DB já existe"
else
    echo "==> Criando database $PG_DB"
    sudo -u postgres psql -c "CREATE DATABASE $PG_DB OWNER $PG_USER;"
fi

# 8. Roda migrations
echo "==> Rodando migrations"
DATABASE_URL="postgres://$PG_USER:$PG_PASSWORD@localhost:5432/$PG_DB" \
    sqlx migrate run --source "$PILATES_HOME/migrations" || {
    echo "AVISO: sqlx-cli não encontrado. Instale com: cargo install sqlx-cli --features rustls,postgres"
}

# 9. Systemd
echo "==> Instalando units systemd"
sudo cp scripts/systemd/pilates-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pilates-api pilates-worker pilates-beat

echo
echo "✅ Instalação concluída!"
echo
echo "  Status:    sudo systemctl status pilates-{api,worker,beat}"
echo "  Logs:      sudo journalctl -u pilates-api -f"
echo "  Health:    curl http://localhost:8000/api/health"
echo "  Remover:   sudo systemctl disable --now pilates-{api,worker,beat} && sudo rm /etc/systemd/system/pilates-*.service"

#!/usr/bin/env bash
set -Eeuo pipefail

DOMAIN="${DOMAIN:-mova.yoursystem.dev.br}"
BASE_DIR="/opt/pilates"

[[ "$(id -u)" -eq 0 ]] || {
    echo "Execute o bootstrap como root" >&2
    exit 1
}
[[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || {
    echo "Domínio inválido" >&2
    exit 1
}

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends redis-server ca-certificates curl openssl

if ! id pilates >/dev/null 2>&1; then
    useradd --system --home-dir "${BASE_DIR}" --shell /usr/sbin/nologin pilates
fi

install -d -o root -g pilates -m 0750 \
    "${BASE_DIR}" \
    "${BASE_DIR}/config" \
    "${BASE_DIR}/releases" \
    "${BASE_DIR}/slots" \
    "${BASE_DIR}/worker" \
    "${BASE_DIR}/state"
install -d -o pilates -g pilates -m 0750 "${BASE_DIR}/media" "${BASE_DIR}/logs"

ENV_FILE="${BASE_DIR}/config/common.env"
if [[ ! -f "${ENV_FILE}" ]]; then
    DB_PASSWORD="$(openssl rand -hex 24)"
    REDIS_PASSWORD="$(openssl rand -hex 24)"
    JWT_SECRET="$(openssl rand -hex 48)"
    ASAAS_ENCRYPTION_KEY="$(openssl rand -hex 32)"
    ASAAS_WEBHOOK_TOKEN="$(openssl rand -hex 32)"

    if runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='pilates'" | grep -qx 1; then
        runuser -u postgres -- psql -v ON_ERROR_STOP=1 \
            -c "ALTER ROLE pilates WITH LOGIN PASSWORD '${DB_PASSWORD}'"
    else
        runuser -u postgres -- psql -v ON_ERROR_STOP=1 \
            -c "CREATE ROLE pilates WITH LOGIN PASSWORD '${DB_PASSWORD}'"
    fi
    if ! runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname='pilates'" | grep -qx 1; then
        runuser -u postgres -- createdb --owner=pilates pilates
    fi

    if grep -Eq '^[[:space:]]*#?[[:space:]]*requirepass[[:space:]]+' /etc/redis/redis.conf; then
        sed -ri "s|^[[:space:]]*#?[[:space:]]*requirepass[[:space:]]+.*|requirepass ${REDIS_PASSWORD}|" /etc/redis/redis.conf
    else
        printf '\nrequirepass %s\n' "${REDIS_PASSWORD}" >>/etc/redis/redis.conf
    fi
    sed -ri 's|^[[:space:]]*bind[[:space:]].*|bind 127.0.0.1 ::1|' /etc/redis/redis.conf
    sed -ri 's|^[[:space:]]*protected-mode[[:space:]].*|protected-mode yes|' /etc/redis/redis.conf

    umask 0027
    cat >"${ENV_FILE}" <<EOF
DATABASE_URL=postgres://pilates:${DB_PASSWORD}@127.0.0.1:5432/pilates
DATABASE_MAX_CONNECTIONS=20
DATABASE_MIN_CONNECTIONS=2
DATABASE_ACQUIRE_TIMEOUT=5
REDIS_URL=redis://:${REDIS_PASSWORD}@127.0.0.1:6379
JWT_SECRET=${JWT_SECRET}
JWT_ACCESS_TTL=900
JWT_REFRESH_TTL=604800
ASAAS_ENCRYPTION_KEY=${ASAAS_ENCRYPTION_KEY}
ASAAS_WEBHOOK_TOKEN=${ASAAS_WEBHOOK_TOKEN}
BIND_ADDR=127.0.0.1:8101
ALLOWED_ORIGINS=https://${DOMAIN}
ENABLE_DEBUG_ROUTES=false
MEDIA_ROOT=${BASE_DIR}/media
MEDIA_URL=/media
BASE_URL=https://${DOMAIN}
RUST_LOG=info,pilates=info,tower_http=warn
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM_EMAIL=
SMTP_FROM_NAME=mova
EOF
    chown root:pilates "${ENV_FILE}"
    chmod 0640 "${ENV_FILE}"
fi

cat >"${BASE_DIR}/config/blue.env" <<'EOF'
BIND_ADDR=127.0.0.1:8101
EOF
cat >"${BASE_DIR}/config/green.env" <<'EOF'
BIND_ADDR=127.0.0.1:8102
EOF
chown root:pilates "${BASE_DIR}/config/blue.env" "${BASE_DIR}/config/green.env"
chmod 0640 "${BASE_DIR}/config/blue.env" "${BASE_DIR}/config/green.env"

cat >/etc/systemd/system/pilates-api@.service <<'EOF'
[Unit]
Description=mova Pilates API (%i slot)
After=network-online.target postgresql.service redis-server.service
Wants=network-online.target
Requires=postgresql.service redis-server.service

[Service]
Type=simple
User=pilates
Group=pilates
WorkingDirectory=/opt/pilates
EnvironmentFile=/opt/pilates/config/common.env
EnvironmentFile=/opt/pilates/config/%i.env
ExecStart=/opt/pilates/slots/%i/pilates-api
Restart=always
RestartSec=3
TimeoutStartSec=75
TimeoutStopSec=30
KillSignal=SIGTERM
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
ProtectProc=invisible
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
ReadWritePaths=/opt/pilates/media /opt/pilates/logs

[Install]
WantedBy=multi-user.target
EOF

cat >/etc/systemd/system/pilates-worker.service <<'EOF'
[Unit]
Description=mova Pilates background worker
After=network-online.target postgresql.service redis-server.service
Wants=network-online.target
Requires=postgresql.service redis-server.service

[Service]
Type=simple
User=pilates
Group=pilates
WorkingDirectory=/opt/pilates
EnvironmentFile=/opt/pilates/config/common.env
ExecStart=/opt/pilates/worker/current/pilates-worker
Restart=always
RestartSec=3
TimeoutStartSec=45
TimeoutStopSec=30
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
ProtectProc=invisible
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable redis-server.service
systemctl restart redis-server.service
systemctl enable pilates-worker.service

cat >/etc/nginx/conf.d/mova-limits.conf <<'EOF'
limit_req_zone $binary_remote_addr zone=mova_general:10m rate=30r/s;
limit_req_zone $binary_remote_addr zone=mova_auth:10m rate=5r/m;
limit_conn_zone $binary_remote_addr zone=mova_conn:10m;
EOF

if [[ ! -f /etc/nginx/conf.d/mova-upstream.conf ]]; then
    cat >/etc/nginx/conf.d/mova-upstream.conf <<'EOF'
upstream mova_backend {
    server 127.0.0.1:8101;
    keepalive 32;
}
EOF
fi

cat >/etc/nginx/snippets/mova-proxy.conf <<'EOF'
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Connection "";
proxy_connect_timeout 5s;
proxy_send_timeout 60s;
proxy_read_timeout 60s;
proxy_pass http://mova_backend;
EOF

SITE_FILE="/etc/nginx/sites-available/mova"
cat >"${SITE_FILE}" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        return 503;
    }
}
EOF
ln -sfn "${SITE_FILE}" /etc/nginx/sites-enabled/mova
mkdir -p /var/www/html/.well-known/acme-challenge
nginx -t
systemctl reload nginx

if [[ ! -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]]; then
    certbot certonly --webroot -w /var/www/html \
        -d "${DOMAIN}" \
        --non-interactive \
        --agree-tos \
        --register-unsafely-without-email
fi

cat >"${SITE_FILE}" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${DOMAIN};
    server_tokens off;

    ssl_certificate /etc/letsencrypt/live/${DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:MOVA_SSL:10m;
    ssl_session_timeout 1d;

    client_max_body_size 10m;
    limit_conn mova_conn 30;
    limit_req_status 429;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header Content-Security-Policy "default-src 'none'; frame-ancestors 'none'" always;

    location ~ ^/api/(login|register|refresh)/?\$ {
        limit_req zone=mova_auth burst=10 nodelay;
        include /etc/nginx/snippets/mova-proxy.conf;
    }

    location /api/ {
        limit_req zone=mova_general burst=60 nodelay;
        include /etc/nginx/snippets/mova-proxy.conf;
    }

    location ^~ /media/ {
        limit_req zone=mova_general burst=60 nodelay;
        include /etc/nginx/snippets/mova-proxy.conf;
    }

    location / {
        return 404;
    }
}
EOF

nginx -t
systemctl reload nginx
systemctl enable --now certbot.timer 2>/dev/null || true

echo "Bootstrap concluído para ${DOMAIN}; pronto para o primeiro deploy blue/green"

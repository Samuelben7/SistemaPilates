#!/usr/bin/env bash
set -Eeuo pipefail

ARCHIVE="${1:?arquivo de release ausente}"
RELEASE_ID="${2:?release id ausente}"
EXPECTED_SHA="${3:?sha256 ausente}"
DOMAIN="${4:-mova.yoursystem.dev.br}"
BASE_DIR="/opt/pilates"
UPSTREAM_FILE="/etc/nginx/conf.d/mova-upstream.conf"
DRAIN_SECONDS="${DRAIN_SECONDS:-10}"

[[ "$(id -u)" -eq 0 ]] || {
    echo "O ativador remoto precisa executar como root" >&2
    exit 1
}
[[ "${RELEASE_ID}" =~ ^[A-Za-z0-9._-]+$ ]] || {
    echo "RELEASE_ID inválido" >&2
    exit 1
}
[[ -f "${ARCHIVE}" ]] || {
    echo "Arquivo de release não encontrado: ${ARCHIVE}" >&2
    exit 1
}

exec 9>/var/lock/pilates-deploy.lock
flock -n 9 || {
    echo "Já existe outro deploy do Pilates em andamento" >&2
    exit 1
}

ACTUAL_SHA="$(sha256sum "${ARCHIVE}" | awk '{print $1}')"
[[ "${ACTUAL_SHA}" == "${EXPECTED_SHA}" ]] || {
    echo "SHA-256 do artefato não confere" >&2
    exit 1
}

RELEASE_DIR="${BASE_DIR}/releases/${RELEASE_ID}"
TEMP_RELEASE="${BASE_DIR}/releases/.${RELEASE_ID}.tmp"
[[ ! -e "${RELEASE_DIR}" ]] || {
    echo "A release ${RELEASE_ID} já existe" >&2
    exit 1
}

mkdir -p "${BASE_DIR}/releases" "${BASE_DIR}/slots" "${BASE_DIR}/worker"
rm -rf -- "${TEMP_RELEASE}"
mkdir -p "${TEMP_RELEASE}"
tar -xzf "${ARCHIVE}" -C "${TEMP_RELEASE}" --no-same-owner
[[ -x "${TEMP_RELEASE}/bin/pilates-api" ]] || {
    echo "pilates-api ausente no artefato" >&2
    exit 1
}
[[ -x "${TEMP_RELEASE}/bin/pilates-worker" ]] || {
    echo "pilates-worker ausente no artefato" >&2
    exit 1
}
[[ -d "${TEMP_RELEASE}/migrations" ]] || {
    echo "migrations ausentes no artefato" >&2
    exit 1
}
chown -R root:pilates "${TEMP_RELEASE}"
find "${TEMP_RELEASE}" -type d -exec chmod 0750 {} +
find "${TEMP_RELEASE}" -type f -exec chmod 0640 {} +
chmod 0750 "${TEMP_RELEASE}/bin/pilates-api" "${TEMP_RELEASE}/bin/pilates-worker"
mv "${TEMP_RELEASE}" "${RELEASE_DIR}"

CURRENT_SLOT="$(cat "${BASE_DIR}/state/active-slot" 2>/dev/null || true)"
case "${CURRENT_SLOT}" in
    blue) NEW_SLOT="green"; NEW_PORT="8102" ;;
    green) NEW_SLOT="blue"; NEW_PORT="8101" ;;
    *) NEW_SLOT="blue"; NEW_PORT="8101"; CURRENT_SLOT="" ;;
esac

SLOT_LINK="${BASE_DIR}/slots/${NEW_SLOT}"
PREVIOUS_SLOT_TARGET="$(readlink "${SLOT_LINK}" 2>/dev/null || true)"
WORKER_LINK="${BASE_DIR}/worker/current"
PREVIOUS_WORKER_TARGET="$(readlink "${WORKER_LINK}" 2>/dev/null || true)"
UPSTREAM_BACKUP="/tmp/mova-upstream-${RELEASE_ID}.backup"
if [[ -f "${UPSTREAM_FILE}" ]]; then
    cp -a "${UPSTREAM_FILE}" "${UPSTREAM_BACKUP}"
fi

rollback_new_slot() {
    systemctl stop "pilates-api@${NEW_SLOT}.service" >/dev/null 2>&1 || true
    if [[ -n "${PREVIOUS_SLOT_TARGET}" ]]; then
        ln -sfn "${PREVIOUS_SLOT_TARGET}" "${SLOT_LINK}"
    else
        rm -f -- "${SLOT_LINK}"
    fi
}

ln -sfn "${RELEASE_DIR}/bin" "${SLOT_LINK}"
systemctl daemon-reload
systemctl restart "pilates-api@${NEW_SLOT}.service"

HEALTH_URL="http://127.0.0.1:${NEW_PORT}/api/health"
HEALTHY=0
for _ in $(seq 1 60); do
    if curl --fail --silent --max-time 2 "${HEALTH_URL}" | grep -q '"status":"ok"'; then
        HEALTHY=1
        break
    fi
    sleep 1
done
if [[ "${HEALTHY}" -ne 1 ]]; then
    journalctl -u "pilates-api@${NEW_SLOT}.service" -n 120 --no-pager >&2 || true
    rollback_new_slot
    exit 1
fi

UPSTREAM_NEXT="/tmp/mova-upstream-${RELEASE_ID}.conf"
cat >"${UPSTREAM_NEXT}" <<EOF
upstream mova_backend {
    server 127.0.0.1:${NEW_PORT};
    keepalive 32;
}
EOF
install -o root -g root -m 0644 "${UPSTREAM_NEXT}" "${UPSTREAM_FILE}"
if ! nginx -t; then
    if [[ -f "${UPSTREAM_BACKUP}" ]]; then
        install -o root -g root -m 0644 "${UPSTREAM_BACKUP}" "${UPSTREAM_FILE}"
    fi
    rollback_new_slot
    exit 1
fi
systemctl reload nginx

if ! curl --fail --silent --max-time 10 \
    --resolve "${DOMAIN}:443:127.0.0.1" \
    "https://${DOMAIN}/api/health" | grep -q '"status":"ok"'; then
    if [[ -f "${UPSTREAM_BACKUP}" ]]; then
        install -o root -g root -m 0644 "${UPSTREAM_BACKUP}" "${UPSTREAM_FILE}"
        nginx -t && systemctl reload nginx
    fi
    rollback_new_slot
    exit 1
fi

ln -sfn "${RELEASE_DIR}/bin" "${WORKER_LINK}"
if ! systemctl restart pilates-worker.service; then
    if [[ -n "${PREVIOUS_WORKER_TARGET}" ]]; then
        ln -sfn "${PREVIOUS_WORKER_TARGET}" "${WORKER_LINK}"
        systemctl restart pilates-worker.service || true
    fi
    if [[ -f "${UPSTREAM_BACKUP}" ]]; then
        install -o root -g root -m 0644 "${UPSTREAM_BACKUP}" "${UPSTREAM_FILE}"
        nginx -t && systemctl reload nginx
    fi
    rollback_new_slot
    exit 1
fi

mkdir -p "${BASE_DIR}/state"
printf '%s\n' "${NEW_SLOT}" >"${BASE_DIR}/state/active-slot"
printf '%s\n' "${RELEASE_ID}" >"${BASE_DIR}/state/active-release"
ln -sfn "${RELEASE_DIR}" "${BASE_DIR}/current"

if [[ -n "${CURRENT_SLOT}" ]]; then
    sleep "${DRAIN_SECONDS}"
    systemctl stop "pilates-api@${CURRENT_SLOT}.service" || true
fi

rm -f -- "${ARCHIVE}" "${UPSTREAM_NEXT}" "${UPSTREAM_BACKUP}" "$0"
echo "Release ${RELEASE_ID} ativa no slot ${NEW_SLOT} (${NEW_PORT})"

#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

DEPLOY_HOST="${DEPLOY_HOST:-mova.yoursystem.dev.br}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_DOMAIN="${DEPLOY_DOMAIN:-mova.yoursystem.dev.br}"
BUILDER_IMAGE="${BUILDER_IMAGE:-mova-pilates-builder}"
SKIP_TESTS="${SKIP_TESTS:-0}"
CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-${PROJECT_ROOT}/target}"
RELEASE_ID="${RELEASE_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$(git -C "${PROJECT_ROOT}" rev-parse --short HEAD 2>/dev/null || echo worktree)}"

[[ "${RELEASE_ID}" =~ ^[A-Za-z0-9._-]+$ ]] || {
    echo "RELEASE_ID inválido" >&2
    exit 1
}

for command_name in cargo curl docker objdump scp sha256sum ssh tar; do
    command -v "${command_name}" >/dev/null || {
        echo "Dependência ausente: ${command_name}" >&2
        exit 1
    }
done

SSH=(ssh -o StrictHostKeyChecking=accept-new)
SCP=(scp -o StrictHostKeyChecking=accept-new)
if [[ -n "${SSHPASS:-}" ]]; then
    command -v sshpass >/dev/null || {
        echo "SSHPASS foi definido, mas sshpass não está instalado" >&2
        exit 1
    }
    SSH=(sshpass -e "${SSH[@]}")
    SCP=(sshpass -e "${SCP[@]}")
fi

if [[ "${SKIP_TESTS}" != "1" ]]; then
    CARGO_TARGET_DIR="${CARGO_TARGET_DIR}" cargo test --workspace --all-targets --locked
fi

TMP_DIR="$(mktemp -d)"
BUILDER_CONTAINER=""
cleanup() {
    if [[ -n "${BUILDER_CONTAINER}" ]]; then
        docker rm -f "${BUILDER_CONTAINER}" >/dev/null 2>&1 || true
    fi
    rm -rf -- "${TMP_DIR}"
}
trap cleanup EXIT

docker build -f "${PROJECT_ROOT}/Dockerfile.build" \
    -t "${BUILDER_IMAGE}" "${PROJECT_ROOT}"
BUILDER_CONTAINER="$(docker create "${BUILDER_IMAGE}")"
mkdir -p "${TMP_DIR}/built"
docker cp "${BUILDER_CONTAINER}:/build/target/release/pilates-api" \
    "${TMP_DIR}/built/pilates-api"
docker cp "${BUILDER_CONTAINER}:/build/target/release/pilates-worker" \
    "${TMP_DIR}/built/pilates-worker"
docker rm "${BUILDER_CONTAINER}" >/dev/null
BUILDER_CONTAINER=""

API_BINARY="${TMP_DIR}/built/pilates-api"
WORKER_BINARY="${TMP_DIR}/built/pilates-worker"
chmod 0755 "${API_BINARY}" "${WORKER_BINARY}"

for binary in "${API_BINARY}" "${WORKER_BINARY}"; do
    max_glibc="$(objdump -T "${binary}" 2>/dev/null \
        | grep -oE 'GLIBC_[0-9]+\.[0-9]+' \
        | sed 's/GLIBC_//' \
        | sort -V \
        | tail -1)"
    [[ -n "${max_glibc}" ]] || {
        echo "Não foi possível detectar a GLIBC de ${binary}" >&2
        exit 1
    }
    if [[ "$(printf '%s\n' "${max_glibc}" '2.35' | sort -V | tail -1)" != "2.35" ]]; then
        echo "${binary} exige GLIBC ${max_glibc}; a VPS oferece 2.35" >&2
        exit 1
    fi
    echo "$(basename "${binary}"): GLIBC máxima ${max_glibc}"
done

mkdir -p "${TMP_DIR}/payload/bin" "${TMP_DIR}/payload/migrations"
install -m 0755 "${API_BINARY}" "${TMP_DIR}/payload/bin/pilates-api"
install -m 0755 "${WORKER_BINARY}" "${TMP_DIR}/payload/bin/pilates-worker"
cp -a "${PROJECT_ROOT}/migrations/." "${TMP_DIR}/payload/migrations/"

ARCHIVE="${TMP_DIR}/mova-${RELEASE_ID}.tar.gz"
tar -C "${TMP_DIR}/payload" -czf "${ARCHIVE}" .
ARCHIVE_SHA="$(sha256sum "${ARCHIVE}" | awk '{print $1}')"
REMOTE_ARCHIVE="/tmp/mova-${RELEASE_ID}.tar.gz"
REMOTE_ACTIVATOR="/tmp/mova-activate-${RELEASE_ID}.sh"
SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"

"${SCP[@]}" "${ARCHIVE}" "${SSH_TARGET}:${REMOTE_ARCHIVE}"
"${SCP[@]}" "${SCRIPT_DIR}/remote-activate.sh" "${SSH_TARGET}:${REMOTE_ACTIVATOR}"
"${SSH[@]}" "${SSH_TARGET}" \
    "bash '${REMOTE_ACTIVATOR}' '${REMOTE_ARCHIVE}' '${RELEASE_ID}' '${ARCHIVE_SHA}' '${DEPLOY_DOMAIN}'"

curl --fail --silent --show-error --max-time 15 \
    "https://${DEPLOY_DOMAIN}/api/health"
echo
echo "Deploy ${RELEASE_ID} concluído em https://${DEPLOY_DOMAIN}"

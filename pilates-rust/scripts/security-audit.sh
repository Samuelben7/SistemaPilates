#!/usr/bin/env bash
set -Eeuo pipefail

BASE_URL="${BASE_URL:-https://mova.yoursystem.dev.br}"
AUDIT_HOST="${AUDIT_HOST:-mova.yoursystem.dev.br}"
EXPECTED_ORIGIN="${EXPECTED_ORIGIN:-https://mova.yoursystem.dev.br}"

for command_name in curl dd grep openssl timeout; do
    command -v "${command_name}" >/dev/null || {
        echo "Dependência ausente: ${command_name}" >&2
        exit 2
    }
done

TMP_DIR="$(mktemp -d)"
trap 'rm -rf -- "${TMP_DIR}"' EXIT
HEADERS="${TMP_DIR}/headers"
BODY="${TMP_DIR}/body"
PASS_COUNT=0
FAIL_COUNT=0
LAST_STATUS=""

pass() {
    PASS_COUNT=$((PASS_COUNT + 1))
    printf 'PASS  %s\n' "$1"
}

fail() {
    FAIL_COUNT=$((FAIL_COUNT + 1))
    printf 'FAIL  %s\n' "$1" >&2
}

request() {
    local method="$1"
    local path="$2"
    shift 2
    : >"${HEADERS}"
    : >"${BODY}"
    LAST_STATUS="$(curl --silent --show-error --max-time 15 \
        --request "${method}" \
        --dump-header "${HEADERS}" \
        --output "${BODY}" \
        --write-out '%{http_code}' \
        "$@" "${BASE_URL}${path}" || true)"
}

expect_status() {
    local name="$1"
    local expected="$2"
    shift 2
    request "$@"
    if [[ "${LAST_STATUS}" == "${expected}" ]]; then
        pass "${name} (${LAST_STATUS})"
    else
        fail "${name}: esperado ${expected}, recebido ${LAST_STATUS}"
    fi
}

expect_header() {
    local name="$1"
    local pattern="$2"
    if grep -Eiq "${pattern}" "${HEADERS}"; then
        pass "${name}"
    else
        fail "${name}: header ausente"
    fi
}

expect_status "health público" 200 GET /api/health
if grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' "${BODY}"; then
    pass "health body"
else
    fail "health body inválido"
fi
expect_header "HSTS" '^strict-transport-security: max-age=31536000; includeSubDomains'
expect_header "anti-MIME sniffing" '^x-content-type-options: nosniff'
expect_header "anti-clickjacking" '^x-frame-options: DENY'
expect_header "referrer policy" '^referrer-policy: no-referrer'
expect_header "permissions policy" '^permissions-policy:'
expect_header "CSP restritiva" "^content-security-policy: default-src 'none'; frame-ancestors 'none'"
if grep -Eiq '^server: nginx/[0-9]' "${HEADERS}"; then
    fail "versão do Nginx exposta"
else
    pass "versão do Nginx oculta"
fi
if grep -Eiq '^x-powered-by:' "${HEADERS}"; then
    fail "X-Powered-By exposto"
else
    pass "X-Powered-By ausente"
fi

HTTP_STATUS="$(curl --silent --show-error --max-time 15 --output /dev/null \
    --write-out '%{http_code} %{redirect_url}' "http://${AUDIT_HOST}/api/health" || true)"
if [[ "${HTTP_STATUS}" == "301 ${BASE_URL}/api/health" ]]; then
    pass "HTTP redireciona para HTTPS"
else
    fail "redirecionamento HTTP inesperado: ${HTTP_STATUS}"
fi

request GET /api/test/1
if [[ "${LAST_STATUS}" != "200" ]] && ! grep -q "test_path" "${BODY}"; then
    pass "rota de debug desabilitada (${LAST_STATUS})"
else
    fail "rota de debug respondeu conteúdo de debug"
fi

request OPTIONS /api/health \
    -H 'Origin: https://evil.invalid' \
    -H 'Access-Control-Request-Method: GET'
if grep -Eiq '^access-control-allow-origin:' "${HEADERS}"; then
    fail "CORS aceitou origem hostil"
else
    pass "CORS rejeita origem hostil"
fi

request OPTIONS /api/health \
    -H "Origin: ${EXPECTED_ORIGIN}" \
    -H 'Access-Control-Request-Method: GET'
if grep -Eiq "^access-control-allow-origin: ${EXPECTED_ORIGIN}[[:space:]]*$" "${HEADERS}"; then
    pass "CORS aceita somente origem esperada"
else
    fail "CORS não confirmou a origem esperada"
fi

for endpoint in \
    /api/estudios \
    /api/estudios/1 \
    /api/alunos \
    /api/alunos/1 \
    /api/instrutoras \
    /api/instrutoras/1 \
    /api/planos \
    /api/matriculas_plano/1 \
    /api/aulas_ministradas \
    /api/evolucoes \
    /api/financeiro/meu-resumo \
    /api/pagamentos_instrutoras; do
    expect_status "autorização obrigatória em ${endpoint}" 401 GET "${endpoint}"
done

expect_status "JWT malformado rejeitado" 401 GET /api/estudios \
    -H 'Authorization: Bearer not-a-jwt'
expect_status "JWT alg=none rejeitado" 401 GET /api/estudios \
    -H 'Authorization: Bearer eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOjEsImtpbmQiOiJhY2Nlc3MifQ.'

expect_status "webhook sem token rejeitado" 401 POST /api/admin/subscriptions/webhook \
    -H "Content-Type: application/json" \
    --data-binary "{\"event\":\"AUDIT\"}"
expect_status "webhook com token forjado rejeitado" 401 POST /api/admin/subscriptions/webhook \
    -H "Content-Type: application/json" \
    -H "asaas-access-token: forged" \
    --data-binary "{\"event\":\"AUDIT\"}"
expect_status "email inválido rejeitado no cadastro" 400 POST /api/register \
    -H "Content-Type: application/json" \
    --data-binary "{\"email\":\"not-an-email\",\"password\":\"long-enough-123\",\"tipo\":\"aluno\"}"
expect_status "senha fraca rejeitada no cadastro" 400 POST /api/register \
    -H "Content-Type: application/json" \
    --data-binary "{\"email\":\"weak-password-audit@invalid.example\",\"password\":\"x\",\"tipo\":\"aluno\"}"

expect_status "SQLi não burla login" 401 POST /api/login \
    -H 'Content-Type: application/json' \
    --data-binary '{"email":"\u0027 OR 1=1--","password":"x"}'
expect_status "payload XSS não executa/burla login" 401 POST /api/login \
    -H 'Content-Type: application/json' \
    --data-binary '{"email":"<script>alert(1)</script>","password":"x"}'
expect_status "JSON malformado rejeitado" 400 POST /api/login \
    -H 'Content-Type: application/json' \
    --data-binary '{invalid-json'

request TRACE /api/health
if [[ "${LAST_STATUS}" == "401" || "${LAST_STATUS}" == "405" ]]; then
    pass "TRACE rejeitado (${LAST_STATUS})"
else
    fail "TRACE deveria retornar 401 ou 405 (recebeu ${LAST_STATUS})"
fi
request GET '/media/%2e%2e/%2e%2e/etc/passwd' --path-as-is
if [[ "${LAST_STATUS}" == "400" || "${LAST_STATUS}" == "404" ]]; then
    pass "path traversal bloqueado (${LAST_STATUS})"
else
    fail "path traversal retornou ${LAST_STATUS}"
fi

dd if=/dev/zero of="${TMP_DIR}/oversize" bs=10600000 count=1 status=none
expect_status "body acima de 10 MiB rejeitado" 413 POST /api/login \
    -H 'Content-Type: application/json' \
    --data-binary "@${TMP_DIR}/oversize"

if timeout 10 openssl s_client -connect "${AUDIT_HOST}:443" -servername "${AUDIT_HOST}" \
    -tls1 </dev/null >/dev/null 2>&1; then
    fail "TLS 1.0 aceito"
else
    pass "TLS 1.0 rejeitado"
fi
if timeout 10 openssl s_client -connect "${AUDIT_HOST}:443" -servername "${AUDIT_HOST}" \
    -tls1_1 </dev/null >/dev/null 2>&1; then
    fail "TLS 1.1 aceito"
else
    pass "TLS 1.1 rejeitado"
fi
if timeout 10 openssl s_client -connect "${AUDIT_HOST}:443" -servername "${AUDIT_HOST}" \
    -tls1_2 </dev/null >/dev/null 2>&1; then
    pass "TLS 1.2 aceito"
else
    fail "TLS 1.2 não negociou"
fi

RATE_LIMIT_HIT=0
for _ in $(seq 1 14); do
    request POST /api/login \
        -H 'Content-Type: application/json' \
        --data-binary '{"email":"rate-limit-audit@invalid.example","password":"invalid"}'
    if [[ "${LAST_STATUS}" == "429" ]]; then
        RATE_LIMIT_HIT=1
        break
    fi
done
if [[ "${RATE_LIMIT_HIT}" -eq 1 ]]; then
    pass "rate limit de autenticação responde 429"
else
    fail "rate limit de autenticação não bloqueou 14 tentativas"
fi

printf '\nResultado: %d PASS, %d FAIL\n' "${PASS_COUNT}" "${FAIL_COUNT}"
[[ "${FAIL_COUNT}" -eq 0 ]]

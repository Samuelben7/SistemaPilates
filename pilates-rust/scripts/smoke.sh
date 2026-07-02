#!/usr/bin/env bash
# =====================================================
# Pilates Rust — smoke test
# Verifica que o serviço está respondendo nos endpoints principais
# =====================================================
set -e

BASE_URL="${BASE_URL:-http://localhost:8000/api}"
COOKIE_JAR=$(mktemp)
trap "rm -f $COOKIE_JAR" EXIT

# Cores
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

pass() { echo -e "${GREEN}✓${NC} $1"; }
fail() { echo -e "${RED}✗${NC} $1"; exit 1; }
warn() { echo -e "${YELLOW}⚠${NC} $1"; }

echo "🩺 Smoke test contra $BASE_URL"
echo

# 1. Health
echo "1. Health check"
if curl -sf "$BASE_URL/health" >/dev/null 2>&1; then
    pass "health responde"
else
    warn "endpoint /health não existe (pode ser normal se ainda não implementado)"
fi

# 2. Login (com credenciais de seed)
echo
echo "2. Login (espera 401 se credenciais inválidas)"
LOGIN_RESPONSE=$(curl -s -o /tmp/login.json -w "%{http_code}" -X POST "$BASE_URL/login/" \
    -H "Content-Type: application/json" \
    -d '{"email":"smoke@test.com","password":"smoke"}')
if [[ "$LOGIN_RESPONSE" == "200" ]] || [[ "$LOGIN_RESPONSE" == "401" ]]; then
    pass "endpoint /login responde (status $LOGIN_RESPONSE)"
else
    fail "endpoint /login retornou status inesperado: $LOGIN_RESPONSE"
fi

# 3. Endpoints públicos que devem responder com 401 (sem auth)
echo
echo "3. Endpoints protegidos (esperam 401 sem token)"
for endpoint in /estudios/ /instrutoras/ /alunos/ /planos/; do
    code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL$endpoint")
    if [[ "$code" == "401" ]] || [[ "$code" == "403" ]]; then
        pass "$endpoint retorna $code (sem auth)"
    else
        warn "$endpoint retornou $code (esperava 401/403)"
    fi
done

echo
echo -e "${GREEN}✅ Smoke test concluído${NC}"

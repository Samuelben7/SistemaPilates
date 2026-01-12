#!/bin/bash
# ==========================================
# DOCKER ENTRYPOINT - PILATES BACKEND
# Gerencia inicialização de diferentes serviços
# ==========================================

set -e

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║  🚀 Pilates Backend - Docker          ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
echo ""

# Função para aguardar serviços
wait_for_service() {
    local host=$1
    local port=$2
    local service=$3

    echo -e "${YELLOW}⏳ Aguardando $service...${NC}"

    while ! nc -z $host $port 2>/dev/null; do
        sleep 1
    done

    echo -e "${GREEN}✅ $service está pronto!${NC}"
}

# Aguardar Redis se não for o próprio Redis
if [ "$1" != "redis" ]; then
    if [ -n "$REDIS_URL" ]; then
        wait_for_service redis 6379 "Redis"
    fi
fi

# Aguardar PostgreSQL se configurado
if [ -n "$DATABASE_URL" ]; then
    wait_for_service db 5432 "PostgreSQL"
fi

# Executar migrations apenas no serviço web
if [ "$1" = "web" ]; then
    echo -e "${YELLOW}📦 Aplicando migrations...${NC}"
    python manage.py makemigrations --noinput || true
    python manage.py migrate --noinput || true

    echo -e "${YELLOW}📁 Coletando arquivos estáticos...${NC}"
    python manage.py collectstatic --noinput || true

    echo -e "${GREEN}✅ Setup concluído!${NC}"
    echo ""
fi

# Decidir qual comando executar
case "$1" in
    web)
        echo -e "${GREEN}🌐 Iniciando Django Web Server...${NC}"
        echo -e "${BLUE}📍 Rodando em: http://0.0.0.0:8000${NC}"
        echo ""
        exec python manage.py runserver 0.0.0.0:8000
        ;;

    celery_worker)
        echo -e "${GREEN}⚙️  Iniciando Celery Worker...${NC}"
        echo -e "${BLUE}📍 Concurrency: 4 workers${NC}"
        echo ""
        exec python -m celery -A pilates worker \
            --loglevel=info \
            --concurrency=4 \
            --max-tasks-per-child=1000
        ;;

    celery_beat)
        echo -e "${GREEN}⏰ Iniciando Celery Beat...${NC}"
        echo -e "${BLUE}📍 Tarefas agendadas ativas${NC}"
        echo ""
        # Remover arquivo de lock antigo se existir
        rm -f /app/celerybeat-schedule.db

        exec python -m celery -A pilates beat \
            --loglevel=info \
            --scheduler django_celery_beat.schedulers:DatabaseScheduler
        ;;

    flower)
        echo -e "${GREEN}📊 Iniciando Flower...${NC}"
        echo -e "${BLUE}📍 Interface: http://0.0.0.0:5555${NC}"
        echo ""
        exec python -m celery -A pilates flower \
            --port=5555 \
            --basic_auth=admin:admin123
        ;;

    test)
        echo -e "${GREEN}🧪 Executando testes...${NC}"
        echo ""
        exec python manage.py test
        ;;

    shell)
        echo -e "${GREEN}🐚 Abrindo Django Shell...${NC}"
        echo ""
        exec python manage.py shell
        ;;

    bash)
        echo -e "${GREEN}🐚 Abrindo Bash...${NC}"
        echo ""
        exec /bin/bash
        ;;

    *)
        echo -e "${YELLOW}Comando não reconhecido: $1${NC}"
        echo -e "${YELLOW}Comandos disponíveis:${NC}"
        echo -e "  - web           (Django web server)"
        echo -e "  - celery_worker (Celery worker)"
        echo -e "  - celery_beat   (Celery beat)"
        echo -e "  - flower        (Flower monitoring)"
        echo -e "  - test          (Run tests)"
        echo -e "  - shell         (Django shell)"
        echo -e "  - bash          (Bash shell)"
        echo ""
        exec "$@"
        ;;
esac

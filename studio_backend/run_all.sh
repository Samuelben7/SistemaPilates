#!/bin/bash
# Script para rodar Django + Celery + Redis em background usando tmux
# Uso: ./run_all.sh [start|stop|status|logs]

SESSION_NAME="pilates"

# Cores
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Função para verificar se tmux está instalado
check_tmux() {
    if ! command -v tmux &> /dev/null; then
        echo -e "${RED}❌ tmux não está instalado${NC}"
        echo -e "${YELLOW}Instale com: sudo apt-get install tmux${NC}"
        exit 1
    fi
}

# Função para verificar se Redis está rodando
check_redis() {
    if ! redis-cli ping &> /dev/null; then
        echo -e "${YELLOW}⚠️  Redis não está rodando. Iniciando...${NC}"
        sudo systemctl start redis-server
        sleep 2

        if redis-cli ping &> /dev/null; then
            echo -e "${GREEN}✅ Redis iniciado${NC}"
        else
            echo -e "${RED}❌ Erro ao iniciar Redis${NC}"
            exit 1
        fi
    else
        echo -e "${GREEN}✅ Redis já está rodando${NC}"
    fi
}

# Função para iniciar tudo
start() {
    echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║  🚀 Iniciando Pilates Backend         ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
    echo ""

    check_tmux
    check_redis

    # Verificar se já existe uma sessão rodando
    if tmux has-session -t $SESSION_NAME 2>/dev/null; then
        echo -e "${YELLOW}⚠️  Sessão '$SESSION_NAME' já existe${NC}"
        echo -e "${YELLOW}Execute './run_all.sh stop' primeiro${NC}"
        exit 1
    fi

    # Criar nova sessão tmux
    echo -e "${GREEN}📦 Criando sessão tmux...${NC}"
    tmux new-session -d -s $SESSION_NAME -n "django"

    # Janela 1: Django
    echo -e "${GREEN}🌐 Iniciando Django...${NC}"
    tmux send-keys -t $SESSION_NAME:django "cd $(pwd) && source venv/bin/activate && python manage.py runserver" C-m

    # Janela 2: Celery Worker
    echo -e "${GREEN}⚙️  Iniciando Celery Worker...${NC}"
    tmux new-window -t $SESSION_NAME -n "celery-worker"
    tmux send-keys -t $SESSION_NAME:celery-worker "cd $(pwd) && source venv/bin/activate && celery -A pilates worker --loglevel=info --concurrency=4" C-m

    # Janela 3: Celery Beat
    echo -e "${GREEN}⏰ Iniciando Celery Beat...${NC}"
    tmux new-window -t $SESSION_NAME -n "celery-beat"
    tmux send-keys -t $SESSION_NAME:celery-beat "cd $(pwd) && source venv/bin/activate && celery -A pilates beat --loglevel=info" C-m

    # Janela 4: Flower (opcional)
    echo -e "${GREEN}📊 Iniciando Flower...${NC}"
    tmux new-window -t $SESSION_NAME -n "flower"
    tmux send-keys -t $SESSION_NAME:flower "cd $(pwd) && source venv/bin/activate && celery -A pilates flower --port=5555" C-m

    sleep 3

    echo ""
    echo -e "${GREEN}╔════════════════════════════════════════╗${NC}"
    echo -e "${GREEN}║  ✅ Todos os serviços iniciados!      ║${NC}"
    echo -e "${GREEN}╚════════════════════════════════════════╝${NC}"
    echo ""
    echo -e "${BLUE}📋 Serviços rodando:${NC}"
    echo -e "   🌐 Django:        http://localhost:8000"
    echo -e "   📊 Flower:        http://localhost:5555"
    echo -e "   ⚙️  Celery Worker: Rodando em background"
    echo -e "   ⏰ Celery Beat:   Rodando em background"
    echo ""
    echo -e "${YELLOW}📖 Comandos úteis:${NC}"
    echo -e "   ${GREEN}./run_all.sh status${NC}     - Ver status dos serviços"
    echo -e "   ${GREEN}./run_all.sh logs${NC}       - Ver logs em tempo real"
    echo -e "   ${GREEN}./run_all.sh stop${NC}       - Parar todos os serviços"
    echo -e "   ${GREEN}tmux attach -t pilates${NC} - Conectar à sessão tmux"
    echo ""
}

# Função para parar tudo
stop() {
    echo -e "${YELLOW}⏹️  Parando todos os serviços...${NC}"

    if tmux has-session -t $SESSION_NAME 2>/dev/null; then
        tmux kill-session -t $SESSION_NAME
        echo -e "${GREEN}✅ Sessão '$SESSION_NAME' encerrada${NC}"
    else
        echo -e "${YELLOW}⚠️  Nenhuma sessão '$SESSION_NAME' rodando${NC}"
    fi
}

# Função para verificar status
status() {
    echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║  📊 Status do Pilates Backend         ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
    echo ""

    # Redis
    if redis-cli ping &> /dev/null; then
        echo -e "${GREEN}✅ Redis:         Rodando${NC}"
    else
        echo -e "${RED}❌ Redis:         Parado${NC}"
    fi

    # Tmux session
    if tmux has-session -t $SESSION_NAME 2>/dev/null; then
        echo -e "${GREEN}✅ Tmux Session:  Ativa${NC}"
        echo ""
        echo -e "${BLUE}📋 Janelas ativas:${NC}"
        tmux list-windows -t $SESSION_NAME | while read line; do
            echo -e "   ${GREEN}•${NC} $line"
        done

        echo ""
        echo -e "${YELLOW}💡 Para ver os logs, execute: ./run_all.sh logs${NC}"
        echo -e "${YELLOW}💡 Para conectar, execute: tmux attach -t pilates${NC}"
    else
        echo -e "${RED}❌ Tmux Session:  Inativa${NC}"
        echo ""
        echo -e "${YELLOW}Execute './run_all.sh start' para iniciar${NC}"
    fi

    echo ""
}

# Função para ver logs
logs() {
    if tmux has-session -t $SESSION_NAME 2>/dev/null; then
        echo -e "${GREEN}🔍 Conectando à sessão tmux...${NC}"
        echo -e "${YELLOW}💡 Navegue entre janelas: Ctrl+B depois número (0-3)${NC}"
        echo -e "${YELLOW}💡 Para sair: Ctrl+B depois 'd'${NC}"
        echo ""
        sleep 2
        tmux attach -t $SESSION_NAME
    else
        echo -e "${RED}❌ Nenhuma sessão rodando${NC}"
        echo -e "${YELLOW}Execute './run_all.sh start' primeiro${NC}"
    fi
}

# Menu principal
case "${1:-}" in
    start)
        start
        ;;
    stop)
        stop
        ;;
    status)
        status
        ;;
    logs)
        logs
        ;;
    restart)
        stop
        sleep 2
        start
        ;;
    *)
        echo -e "${BLUE}╔════════════════════════════════════════╗${NC}"
        echo -e "${BLUE}║  🚀 Pilates Backend - Gerenciador     ║${NC}"
        echo -e "${BLUE}╚════════════════════════════════════════╝${NC}"
        echo ""
        echo -e "${YELLOW}Uso: ./run_all.sh [comando]${NC}"
        echo ""
        echo -e "${GREEN}Comandos disponíveis:${NC}"
        echo -e "  ${GREEN}start${NC}     - Iniciar todos os serviços"
        echo -e "  ${GREEN}stop${NC}      - Parar todos os serviços"
        echo -e "  ${GREEN}restart${NC}   - Reiniciar todos os serviços"
        echo -e "  ${GREEN}status${NC}    - Ver status dos serviços"
        echo -e "  ${GREEN}logs${NC}      - Ver logs em tempo real"
        echo ""
        echo -e "${YELLOW}Exemplo: ./run_all.sh start${NC}"
        echo ""
        exit 1
        ;;
esac

#!/bin/bash
# Script de inicialização rápida para desenvolvimento
# Inicia Django, Celery Worker e Celery Beat em terminais separados

echo "🚀 Iniciando Pilates Backend em modo desenvolvimento..."
echo ""

# Verificar se Redis está rodando
if ! redis-cli ping > /dev/null 2>&1; then
    echo "⚠️  Redis não está rodando!"
    echo "Iniciando Redis..."
    sudo systemctl start redis-server
    sleep 2
fi

if redis-cli ping > /dev/null 2>&1; then
    echo "✅ Redis está funcionando"
else
    echo "❌ Erro: Redis não pôde ser iniciado"
    echo "Execute manualmente: sudo systemctl start redis-server"
    exit 1
fi

echo ""
echo "📋 Para executar o sistema completo, abra 4 terminais:"
echo ""
echo "Terminal 1 - Django Server:"
echo "  python manage.py runserver"
echo ""
echo "Terminal 2 - Celery Worker:"
echo "  celery -A pilates worker --loglevel=info --concurrency=4"
echo ""
echo "Terminal 3 - Celery Beat (tarefas agendadas):"
echo "  celery -A pilates beat --loglevel=info"
echo ""
echo "Terminal 4 - Flower (monitoramento - opcional):"
echo "  celery -A pilates flower --port=5555"
echo "  Acesse: http://localhost:5555"
echo ""
echo "Ou execute tudo em background com tmux/screen"
echo ""

"""
Configuração do Celery para alta performance
Otimizado para processamento assíncrono de tarefas pesadas
"""
import os
from celery import Celery
from celery.schedules import crontab

# Define o módulo de settings padrão do Django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'pilates.settings')

app = Celery('pilates')

# Carrega configurações do Django settings.py com namespace CELERY_
app.config_from_object('django.conf:settings', namespace='CELERY')

# Auto-descobre tasks em todos os apps instalados (tasks.py)
app.autodiscover_tasks()

# Configurações de otimização
app.conf.update(
    # Otimizações de performance
    task_acks_late=True,  # Ack somente após conclusão
    worker_prefetch_multiplier=1,  # Previne sobrecarga de memória
    task_compression='gzip',  # Comprime mensagens grandes
    result_compression='gzip',

    # Timeouts
    task_soft_time_limit=300,  # 5 minutos soft limit
    task_time_limit=600,  # 10 minutos hard limit

    # Serialização
    task_serializer='json',
    result_serializer='json',
    accept_content=['json'],
    timezone='America/Sao_Paulo',
    enable_utc=True,

    # Result backend otimizado
    result_backend_transport_options={
        'master_name': 'mymaster',
        'visibility_timeout': 3600,
        'retry_policy': {
            'timeout': 5.0
        }
    },
)

# Tarefas agendadas (Celery Beat)
app.conf.beat_schedule = {
    # Limpar cache expirado a cada hora
    'limpar-cache-expirado': {
        'task': 'app.tasks.limpar_cache_expirado',
        'schedule': crontab(minute=0),  # A cada hora
    },

    # Gerar pagamentos mensais (dia 1 de cada mês às 3h da manhã)
    'gerar-pagamentos-mensais': {
        'task': 'app.tasks.gerar_pagamentos_mensais_automatico',
        'schedule': crontab(day_of_month=1, hour=3, minute=0),
    },

    # Atualizar estatísticas em cache (a cada 15 minutos)
    'atualizar-estatisticas-cache': {
        'task': 'app.tasks.atualizar_estatisticas_cache',
        'schedule': crontab(minute='*/15'),
    },

    # Enviar lembretes de aniversário (diariamente às 8h)
    'enviar-lembretes-aniversario': {
        'task': 'app.tasks.enviar_lembretes_aniversario',
        'schedule': crontab(hour=8, minute=0),
    },
}

@app.task(bind=True, ignore_result=True)
def debug_task(self):
    """Task de debug para testar configuração"""
    print(f'Request: {self.request!r}')

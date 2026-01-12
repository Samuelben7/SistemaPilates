"""
Tasks assíncronas com Celery para alta performance
Processa tarefas pesadas em background
"""
from celery import shared_task
from django.core.mail import EmailMessage
from django.template.loader import render_to_string
from django.utils import timezone
from django.db.models import Sum, Count, Q
from decimal import Decimal
import logging
from .models import (
    Usuario, Estudio, AulaMinistrada, MatriculaPlano,
    PagamentoInstrutora, ContratoInstrutora
)
from .cache import invalidate_cache_pattern, get_cache_key

logger = logging.getLogger(__name__)


# ==========================================
# TAREFAS DE EMAIL
# ==========================================

@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def enviar_email_ativacao(self, user_email, user_id, uid, token, domain):
    """
    Envia email de ativação de conta de forma assíncrona
    Retry automático em caso de falha
    """
    try:
        from .models import Usuario
        user = Usuario.objects.get(pk=user_id)

        mail_subject = "Ative sua conta - Seu Pilates"
        message = render_to_string("account/activation_email.html", {
            "user": user,
            "domain": domain,
            "uid": uid,
            "token": token,
        })

        email_message = EmailMessage(
            subject=mail_subject,
            body=message,
            to=[user_email]
        )
        email_message.content_subtype = "html"
        email_message.send()

        logger.info(f"Email de ativação enviado para {user_email}")
        return {"status": "success", "email": user_email}

    except Exception as exc:
        logger.error(f"Erro ao enviar email para {user_email}: {str(exc)}")
        raise self.retry(exc=exc)


@shared_task
def enviar_lembretes_aniversario():
    """
    Envia lembretes diários de aniversariantes
    Executado via Celery Beat
    """
    from django.core.mail import send_mass_mail

    hoje = timezone.now().date()
    dia_hoje = hoje.day
    mes_hoje = hoje.month

    # Buscar todos os estúdios
    estudios = Estudio.objects.all()

    emails_enviados = 0

    for estudio in estudios:
        # Buscar aniversariantes do estúdio
        aniversariantes = Usuario.objects.filter(
            Q(tipo='aluno', estudio=estudio) |
            Q(id__in=estudio.instrutoras.values_list('instrutora_id', flat=True)) |
            Q(id=estudio.owner_id)
        ).filter(
            data_nascimento__day=dia_hoje,
            data_nascimento__month=mes_hoje
        ).distinct()

        if aniversariantes.exists():
            # Enviar email para o owner do estúdio
            if estudio.owner.email:
                subject = f"Aniversariantes de hoje - {estudio.nome}"
                message = f"Aniversariantes de hoje:\n\n"
                for pessoa in aniversariantes:
                    idade = hoje.year - pessoa.data_nascimento.year
                    message += f"- {pessoa.first_name} {pessoa.last_name} ({idade} anos)\n"

                send_mass_mail([
                    (subject, message, 'noreply@seupilates.com', [estudio.owner.email])
                ])
                emails_enviados += 1

    logger.info(f"Lembretes de aniversário enviados: {emails_enviados}")
    return {"emails_enviados": emails_enviados}


# ==========================================
# TAREFAS DE CÁLCULO E PROCESSAMENTO
# ==========================================

@shared_task
def recalcular_valores_aulas(estudio_id=None):
    """
    Recalcula valores de todas as aulas em massa
    Útil após mudanças em contratos
    """
    aulas_query = AulaMinistrada.objects.filter(aula_dada=True)

    if estudio_id:
        aulas_query = aulas_query.filter(
            matricula_plano__plano__estudio_id=estudio_id
        )

    total_recalculadas = 0
    for aula in aulas_query.select_related('instrutora', 'matricula_plano__plano'):
        valor_antigo = aula.valor_instrutora
        aula.calcular_valores()
        aula.save(update_fields=[
            'valor_aula', 'valor_base_aula_plano',
            'valor_instrutora', 'percentual_aplicado'
        ])
        if aula.valor_instrutora != valor_antigo:
            total_recalculadas += 1

    logger.info(f"Recalculadas {total_recalculadas} aulas")

    # Invalidar cache do dashboard financeiro
    if estudio_id:
        invalidate_cache_pattern(f'dashboard_financeiro_{estudio_id}_*')

    return {"total_recalculadas": total_recalculadas}


@shared_task
def gerar_pagamentos_mensais_automatico():
    """
    Gera pagamentos mensais para todas as instrutoras
    Executado automaticamente via Celery Beat
    """
    hoje = timezone.now().date()
    mes_anterior = hoje.month - 1 if hoje.month > 1 else 12
    ano_anterior = hoje.year if hoje.month > 1 else hoje.year - 1

    # Buscar todas as instrutoras ativas
    estudios = Estudio.objects.all()
    total_pagamentos = 0

    for estudio in estudios:
        instrutoras_ids = estudio.instrutoras.values_list('instrutora_id', flat=True)

        for instrutora_id in instrutoras_ids:
            pagamento, created = PagamentoInstrutora.objects.get_or_create(
                instrutora_id=instrutora_id,
                mes=mes_anterior,
                ano=ano_anterior
            )

            pagamento.calcular_total()
            total_pagamentos += 1

    logger.info(f"Gerados {total_pagamentos} pagamentos mensais")
    return {"total_pagamentos": total_pagamentos}


@shared_task
def gerar_relatorio_mensal_pdf(instrutora_id, mes, ano):
    """
    Gera relatório mensal em PDF de forma assíncrona
    Pode ser expandido para usar ReportLab ou WeasyPrint
    """
    from django.core.cache import cache

    # Por enquanto, apenas cacheia os dados processados
    aulas = AulaMinistrada.objects.filter(
        instrutora_id=instrutora_id,
        data_aula__year=ano,
        data_aula__month=mes,
        aula_dada=True
    ).select_related(
        'matricula_plano__aluno',
        'matricula_plano__plano'
    ).order_by('data_aula', 'horario_inicio')

    total_valor = aulas.aggregate(total=Sum('valor_instrutora'))['total'] or Decimal('0.00')

    relatorio_data = {
        'total_aulas': aulas.count(),
        'total_valor': float(total_valor),
        'gerado_em': timezone.now().isoformat(),
    }

    # Cacheia por 24 horas
    cache_key = f'relatorio_pdf_{instrutora_id}_{ano}_{mes}'
    cache.set(cache_key, relatorio_data, timeout=86400)

    logger.info(f"Relatório gerado para instrutora {instrutora_id} - {mes}/{ano}")
    return relatorio_data


# ==========================================
# TAREFAS DE CACHE E MANUTENÇÃO
# ==========================================

@shared_task
def atualizar_estatisticas_cache():
    """
    Atualiza estatísticas pré-calculadas em cache
    Executado periodicamente via Celery Beat
    """
    from django.core.cache import cache

    estudios = Estudio.objects.all()
    total_atualizado = 0

    for estudio in estudios:
        hoje = timezone.now().date()

        # Estatísticas de hoje
        aulas_hoje = AulaMinistrada.objects.filter(
            matricula_plano__plano__estudio=estudio,
            data_aula=hoje,
            status='finalizada'
        ).count()

        # Últimos 7 dias
        inicio_7_dias = hoje - timezone.timedelta(days=6)
        aulas_7_dias = AulaMinistrada.objects.filter(
            matricula_plano__plano__estudio=estudio,
            data_aula__gte=inicio_7_dias,
            data_aula__lte=hoje,
            status='finalizada'
        ).count()

        # Últimos 30 dias
        inicio_30_dias = hoje - timezone.timedelta(days=29)
        aulas_30_dias = AulaMinistrada.objects.filter(
            matricula_plano__plano__estudio=estudio,
            data_aula__gte=inicio_30_dias,
            data_aula__lte=hoje,
            status='finalizada'
        ).count()

        cache_data = {
            'hoje': aulas_hoje,
            'semana': aulas_7_dias,
            'mes': aulas_30_dias,
            'atualizado_em': timezone.now().isoformat(),
        }

        cache_key = f'estatisticas_atendimentos_{estudio.id}'
        cache.set(cache_key, cache_data, timeout=900)  # 15 minutos
        total_atualizado += 1

    logger.info(f"Estatísticas atualizadas para {total_atualizado} estúdios")
    return {"estudios_atualizados": total_atualizado}


@shared_task
def limpar_cache_expirado():
    """
    Limpa cache expirado e otimiza memória
    Executado a cada hora via Celery Beat
    """
    from django.core.cache import cache

    # Django cache já gerencia expiração automaticamente
    # Esta task pode ser usada para limpeza manual se necessário
    logger.info("Limpeza de cache executada")
    return {"status": "success"}


@shared_task
def pre_aquecer_cache_dashboard(estudio_id, mes=None, ano=None):
    """
    Pré-aquece o cache do dashboard financeiro
    Útil após grandes atualizações de dados
    """
    from django.core.cache import cache
    from decimal import Decimal

    if not mes:
        mes = timezone.now().month
    if not ano:
        ano = timezone.now().year

    # Buscar dados do dashboard
    aulas_mes = AulaMinistrada.objects.filter(
        matricula_plano__plano__estudio_id=estudio_id,
        data_aula__year=ano,
        data_aula__month=mes,
        aula_dada=True
    )

    total_aulas = aulas_mes.count()
    valor_total = aulas_mes.aggregate(total=Sum('valor_aula'))['total'] or Decimal('0.00')
    valor_instrutoras = aulas_mes.aggregate(total=Sum('valor_instrutora'))['total'] or Decimal('0.00')

    dashboard_data = {
        'total_aulas': total_aulas,
        'valor_total': float(valor_total),
        'valor_instrutoras': float(valor_instrutoras),
        'lucro': float(valor_total - valor_instrutoras),
        'atualizado_em': timezone.now().isoformat(),
    }

    cache_key = f'dashboard_financeiro_{estudio_id}_{ano}_{mes}'
    cache.set(cache_key, dashboard_data, timeout=3600)  # 1 hora

    logger.info(f"Cache do dashboard pré-aquecido para estúdio {estudio_id}")
    return dashboard_data


# ==========================================
# TAREFAS DE LIMPEZA E MANUTENÇÃO
# ==========================================

@shared_task
def limpar_sessoes_expiradas():
    """
    Limpa sessões expiradas do banco de dados
    Executado diariamente
    """
    from django.core.management import call_command
    call_command('clearsessions')
    logger.info("Sessões expiradas limpas")
    return {"status": "success"}


@shared_task
def consolidar_metricas_mensais():
    """
    Consolida métricas mensais para análise de tendências
    Pode ser expandido para criar snapshots de dados
    """
    hoje = timezone.now().date()
    mes = hoje.month
    ano = hoje.year

    estudios = Estudio.objects.all()

    for estudio in estudios:
        aulas_mes = AulaMinistrada.objects.filter(
            matricula_plano__plano__estudio=estudio,
            data_aula__year=ano,
            data_aula__month=mes,
            aula_dada=True
        )

        metricas = {
            'estudio_id': estudio.id,
            'mes': mes,
            'ano': ano,
            'total_aulas': aulas_mes.count(),
            'total_alunos': aulas_mes.values('matricula_plano__aluno').distinct().count(),
            'total_receita': float(aulas_mes.aggregate(total=Sum('valor_aula'))['total'] or 0),
        }

        # Aqui você pode salvar em uma tabela de métricas históricas
        logger.info(f"Métricas consolidadas: {metricas}")

    return {"status": "success"}

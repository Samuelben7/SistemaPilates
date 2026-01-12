from django.db.models.signals import pre_save, post_save, post_delete
from django.dispatch import receiver
from .models import (
    Usuario, Estudio, AulaMinistrada, MatriculaPlano,
    PagamentoInstrutora, ContratoInstrutora, Matricula,
    AtribuicaoInstrutora
)
from .cache import (
    invalidate_dashboard_cache,
    invalidate_agenda_cache,
    invalidate_cache_pattern
)
import os
import logging

logger = logging.getLogger(__name__)


@receiver(pre_save, sender=Usuario)
def deletar_foto_perfil_antiga(sender, instance, **kwargs):
    """
    Ao atualizar a foto de perfil, deleta a foto antiga do sistema de arquivos.
    Mantém apenas a foto mais recente para cada usuário.
    """
    if not instance.pk:
        # Novo usuário, não tem foto antiga
        return

    try:
        usuario_antigo = Usuario.objects.get(pk=instance.pk)
    except Usuario.DoesNotExist:
        return

    # Verifica se tinha foto antiga e se é diferente da nova
    if usuario_antigo.foto_perfil and usuario_antigo.foto_perfil != instance.foto_perfil:
        # Deleta o arquivo físico da foto antiga
        if os.path.isfile(usuario_antigo.foto_perfil.path):
            os.remove(usuario_antigo.foto_perfil.path)


@receiver(post_delete, sender=Usuario)
def deletar_foto_perfil_ao_excluir(sender, instance, **kwargs):
    """
    Ao excluir um usuário, deleta a foto de perfil do sistema de arquivos.
    """
    if instance.foto_perfil:
        if os.path.isfile(instance.foto_perfil.path):
            os.remove(instance.foto_perfil.path)


@receiver(pre_save, sender=Estudio)
def deletar_logo_antiga(sender, instance, **kwargs):
    """
    Ao atualizar o logo do estúdio, deleta o logo antigo do sistema de arquivos.
    Mantém apenas o logo mais recente para cada estúdio.
    """
    if not instance.pk:
        # Novo estúdio, não tem logo antigo
        return

    try:
        estudio_antigo = Estudio.objects.get(pk=instance.pk)
    except Estudio.DoesNotExist:
        return

    # Verifica se tinha logo antigo e se é diferente do novo
    if estudio_antigo.logo and estudio_antigo.logo != instance.logo:
        # Deleta o arquivo físico do logo antigo
        if os.path.isfile(estudio_antigo.logo.path):
            os.remove(estudio_antigo.logo.path)


@receiver(post_delete, sender=Estudio)
def deletar_logo_ao_excluir(sender, instance, **kwargs):
    """
    Ao excluir um estúdio, deleta o logo do sistema de arquivos.
    """
    if instance.logo:
        if os.path.isfile(instance.logo.path):
            os.remove(instance.logo.path)


# ==========================================
# SIGNALS DE INVALIDAÇÃO DE CACHE
# ==========================================

@receiver(post_save, sender=AulaMinistrada)
@receiver(post_delete, sender=AulaMinistrada)
def invalidar_cache_aula_ministrada(sender, instance, **kwargs):
    """
    Invalida cache quando uma aula é criada, atualizada ou deletada
    - Dashboard financeiro do estúdio
    - Relatório da instrutora
    - Estatísticas de atendimentos
    """
    try:
        estudio_id = instance.matricula_plano.plano.estudio_id
        instrutora_id = instance.instrutora_id
        mes = instance.data_aula.month
        ano = instance.data_aula.year

        # Invalidar dashboard financeiro
        invalidate_dashboard_cache(estudio_id, mes, ano)

        # Invalidar estatísticas de atendimentos
        invalidate_cache_pattern(f'estatisticas_atendimentos_{estudio_id}')

        # Invalidar relatório da instrutora
        invalidate_cache_pattern(f'relatorio_instrutora_{instrutora_id}_{ano}_{mes}')

        logger.debug(f"Cache invalidado para aula ministrada: estúdio {estudio_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de aula ministrada: {str(e)}")


@receiver(post_save, sender=MatriculaPlano)
@receiver(post_delete, sender=MatriculaPlano)
def invalidar_cache_matricula_plano(sender, instance, **kwargs):
    """
    Invalida cache quando uma matrícula é criada, atualizada ou deletada
    - Dashboard financeiro
    - Agenda da instrutora (através das matrículas de horário)
    """
    try:
        estudio_id = instance.plano.estudio_id
        aluno_id = instance.aluno_id

        # Invalidar dashboard financeiro
        invalidate_dashboard_cache(estudio_id)

        # Invalidar estatísticas
        invalidate_cache_pattern(f'estatisticas_atendimentos_{estudio_id}')

        logger.debug(f"Cache invalidado para matrícula plano: estúdio {estudio_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de matrícula plano: {str(e)}")


@receiver(post_save, sender=Matricula)
@receiver(post_delete, sender=Matricula)
def invalidar_cache_matricula(sender, instance, **kwargs):
    """
    Invalida cache quando uma matrícula de horário é criada ou deletada
    - Agenda da instrutora
    """
    try:
        instrutora_id = instance.atribuicao.instrutora_id

        # Invalidar agenda da instrutora
        invalidate_agenda_cache(instrutora_id)

        logger.debug(f"Cache invalidado para matrícula: instrutora {instrutora_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de matrícula: {str(e)}")


@receiver(post_save, sender=AtribuicaoInstrutora)
@receiver(post_delete, sender=AtribuicaoInstrutora)
def invalidar_cache_atribuicao(sender, instance, **kwargs):
    """
    Invalida cache quando uma atribuição é criada ou deletada
    - Agenda da instrutora
    """
    try:
        instrutora_id = instance.instrutora_id

        # Invalidar agenda da instrutora
        invalidate_agenda_cache(instrutora_id)

        logger.debug(f"Cache invalidado para atribuição: instrutora {instrutora_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de atribuição: {str(e)}")


@receiver(post_save, sender=ContratoInstrutora)
@receiver(post_delete, sender=ContratoInstrutora)
def invalidar_cache_contrato(sender, instance, **kwargs):
    """
    Invalida cache quando um contrato é alterado
    - Dashboard financeiro
    - Relatórios da instrutora

    Importante: Mudanças em contratos podem afetar valores já calculados
    """
    try:
        estudio_id = instance.estudio_id
        instrutora_id = instance.instrutora_id

        # Invalidar dashboard financeiro
        invalidate_dashboard_cache(estudio_id)

        # Invalidar todos os relatórios da instrutora
        invalidate_cache_pattern(f'relatorio_instrutora_{instrutora_id}_')

        logger.debug(f"Cache invalidado para contrato: instrutora {instrutora_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de contrato: {str(e)}")


@receiver(post_save, sender=PagamentoInstrutora)
@receiver(post_delete, sender=PagamentoInstrutora)
def invalidar_cache_pagamento(sender, instance, **kwargs):
    """
    Invalida cache quando um pagamento é registrado ou alterado
    """
    try:
        instrutora_id = instance.instrutora_id
        mes = instance.mes
        ano = instance.ano

        # Invalidar relatório da instrutora
        invalidate_cache_pattern(f'relatorio_instrutora_{instrutora_id}_{ano}_{mes}')

        logger.debug(f"Cache invalidado para pagamento: instrutora {instrutora_id}")

    except Exception as e:
        logger.error(f"Erro ao invalidar cache de pagamento: {str(e)}")

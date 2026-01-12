"""
Sistema de cache inteligente com Redis
Otimizado para alta performance e invalidação automática
"""
from django.core.cache import cache
from functools import wraps
import hashlib
import json
import logging
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)


# ==========================================
# FUNÇÕES AUXILIARES DE CACHE
# ==========================================

def get_cache_key(*args, prefix='', **kwargs) -> str:
    """
    Gera uma chave de cache única baseada nos argumentos
    """
    key_parts = [prefix] if prefix else []
    key_parts.extend(str(arg) for arg in args)
    key_parts.extend(f"{k}={v}" for k, v in sorted(kwargs.items()))

    key_string = ':'.join(key_parts)

    # Se a chave for muito longa, usa hash
    if len(key_string) > 200:
        key_hash = hashlib.md5(key_string.encode()).hexdigest()
        return f"{prefix}:{key_hash}" if prefix else key_hash

    return key_string


def invalidate_cache_pattern(pattern: str):
    """
    Invalida todas as chaves de cache que correspondem ao padrão
    Útil para limpar cache relacionado
    """
    try:
        from django_redis import get_redis_connection
        redis_conn = get_redis_connection("default")

        # Buscar todas as chaves que correspondem ao padrão
        keys = redis_conn.keys(f"*{pattern}*")

        if keys:
            redis_conn.delete(*keys)
            logger.info(f"Invalidadas {len(keys)} chaves de cache com padrão: {pattern}")
            return len(keys)
        return 0
    except Exception as e:
        logger.error(f"Erro ao invalidar cache com padrão {pattern}: {str(e)}")
        return 0


def invalidate_multiple_keys(*keys):
    """
    Invalida múltiplas chaves de cache de uma vez
    """
    deleted = 0
    for key in keys:
        if cache.delete(key):
            deleted += 1

    if deleted:
        logger.info(f"Invalidadas {deleted} chaves de cache")
    return deleted


# ==========================================
# DECORADORES DE CACHE
# ==========================================

def cached_view(timeout: int = 300, key_prefix: str = ''):
    """
    Decorator para cachear resultados de views

    Args:
        timeout: Tempo de expiração em segundos (padrão: 5 minutos)
        key_prefix: Prefixo personalizado para a chave de cache
    """
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrapper(*args, **kwargs):
            # Gerar chave de cache baseada nos argumentos
            cache_key = get_cache_key(
                func.__name__,
                *args,
                prefix=key_prefix,
                **kwargs
            )

            # Tentar obter do cache
            result = cache.get(cache_key)

            if result is not None:
                logger.debug(f"Cache HIT: {cache_key}")
                return result

            # Se não estiver em cache, executar função
            logger.debug(f"Cache MISS: {cache_key}")
            result = func(*args, **kwargs)

            # Salvar no cache
            cache.set(cache_key, result, timeout=timeout)

            return result

        return wrapper
    return decorator


def cached_queryset(timeout: int = 300, key_prefix: str = ''):
    """
    Decorator para cachear querysets
    Converte queryset para lista antes de cachear
    """
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrapper(*args, **kwargs):
            cache_key = get_cache_key(
                func.__name__,
                *args,
                prefix=key_prefix,
                **kwargs
            )

            result = cache.get(cache_key)

            if result is not None:
                logger.debug(f"Queryset cache HIT: {cache_key}")
                return result

            logger.debug(f"Queryset cache MISS: {cache_key}")
            result = func(*args, **kwargs)

            # Se for um queryset, converter para lista
            if hasattr(result, 'model'):
                result = list(result)

            cache.set(cache_key, result, timeout=timeout)

            return result

        return wrapper
    return decorator


def cached_property_method(timeout: int = 300):
    """
    Decorator para cachear métodos de propriedade em modelos
    """
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrapper(self, *args, **kwargs):
            cache_key = get_cache_key(
                self.__class__.__name__,
                self.pk,
                func.__name__,
                *args,
                **kwargs
            )

            result = cache.get(cache_key)

            if result is not None:
                return result

            result = func(self, *args, **kwargs)
            cache.set(cache_key, result, timeout=timeout)

            return result

        return wrapper
    return decorator


# ==========================================
# FUNÇÕES ESPECÍFICAS DE CACHE
# ==========================================

def cache_dashboard_financeiro(estudio_id: int, mes: int, ano: int, data: dict, timeout: int = 3600):
    """
    Cacheia dados do dashboard financeiro
    Timeout padrão: 1 hora
    """
    cache_key = f'dashboard_financeiro_{estudio_id}_{ano}_{mes}'
    cache.set(cache_key, data, timeout=timeout)
    logger.info(f"Dashboard financeiro cacheado: {cache_key}")
    return cache_key


def get_dashboard_financeiro_cache(estudio_id: int, mes: int, ano: int) -> Optional[dict]:
    """
    Recupera dados do dashboard financeiro do cache
    """
    cache_key = f'dashboard_financeiro_{estudio_id}_{ano}_{mes}'
    data = cache.get(cache_key)

    if data:
        logger.debug(f"Dashboard cache HIT: {cache_key}")
    else:
        logger.debug(f"Dashboard cache MISS: {cache_key}")

    return data


def invalidate_dashboard_cache(estudio_id: int, mes: int = None, ano: int = None):
    """
    Invalida cache do dashboard financeiro
    Se mes e ano não forem especificados, invalida todos os dashboards do estúdio
    """
    if mes and ano:
        cache_key = f'dashboard_financeiro_{estudio_id}_{ano}_{mes}'
        cache.delete(cache_key)
        logger.info(f"Cache do dashboard invalidado: {cache_key}")
    else:
        # Invalidar todos os dashboards do estúdio
        invalidate_cache_pattern(f'dashboard_financeiro_{estudio_id}_')


def cache_estatisticas_atendimentos(estudio_id: int, data: dict, timeout: int = 900):
    """
    Cacheia estatísticas de atendimentos
    Timeout padrão: 15 minutos
    """
    cache_key = f'estatisticas_atendimentos_{estudio_id}'
    cache.set(cache_key, data, timeout=timeout)
    return cache_key


def get_estatisticas_atendimentos_cache(estudio_id: int) -> Optional[dict]:
    """
    Recupera estatísticas de atendimentos do cache
    """
    cache_key = f'estatisticas_atendimentos_{estudio_id}'
    return cache.get(cache_key)


def cache_relatorio_instrutora(instrutora_id: int, mes: int, ano: int, data: dict, timeout: int = 7200):
    """
    Cacheia relatório mensal da instrutora
    Timeout padrão: 2 horas
    """
    cache_key = f'relatorio_instrutora_{instrutora_id}_{ano}_{mes}'
    cache.set(cache_key, data, timeout=timeout)
    return cache_key


def get_relatorio_instrutora_cache(instrutora_id: int, mes: int, ano: int) -> Optional[dict]:
    """
    Recupera relatório da instrutora do cache
    """
    cache_key = f'relatorio_instrutora_{instrutora_id}_{ano}_{mes}'
    return cache.get(cache_key)


def cache_aniversarios(estudio_id: int, data: dict, timeout: int = 3600):
    """
    Cacheia lista de aniversariantes
    Timeout padrão: 1 hora
    """
    from django.utils import timezone
    hoje = timezone.now().date()
    cache_key = f'aniversarios_{estudio_id}_{hoje.strftime("%Y%m%d")}'
    cache.set(cache_key, data, timeout=timeout)
    return cache_key


def get_aniversarios_cache(estudio_id: int) -> Optional[dict]:
    """
    Recupera lista de aniversariantes do cache
    """
    from django.utils import timezone
    hoje = timezone.now().date()
    cache_key = f'aniversarios_{estudio_id}_{hoje.strftime("%Y%m%d")}'
    return cache.get(cache_key)


def cache_agenda_instrutora(instrutora_id: int, data: dict, timeout: int = 1800):
    """
    Cacheia agenda completa da instrutora
    Timeout padrão: 30 minutos
    """
    cache_key = f'agenda_instrutora_{instrutora_id}'
    cache.set(cache_key, data, timeout=timeout)
    return cache_key


def get_agenda_instrutora_cache(instrutora_id: int) -> Optional[dict]:
    """
    Recupera agenda da instrutora do cache
    """
    cache_key = f'agenda_instrutora_{instrutora_id}'
    return cache.get(cache_key)


def invalidate_agenda_cache(instrutora_id: int):
    """
    Invalida cache da agenda da instrutora
    """
    cache_key = f'agenda_instrutora_{instrutora_id}'
    cache.delete(cache_key)
    logger.info(f"Cache da agenda invalidado: {cache_key}")


# ==========================================
# FUNÇÕES DE WARMING (PRÉ-AQUECIMENTO)
# ==========================================

def warm_cache_for_estudio(estudio_id: int):
    """
    Pré-aquece o cache para um estúdio específico
    Chama tasks assíncronas para gerar cache
    """
    from .tasks import pre_aquecer_cache_dashboard, atualizar_estatisticas_cache

    # Disparar tasks assíncronas
    pre_aquecer_cache_dashboard.delay(estudio_id)
    atualizar_estatisticas_cache.delay()

    logger.info(f"Cache warming iniciado para estúdio {estudio_id}")


# ==========================================
# CONTEXT MANAGER PARA CACHE
# ==========================================

class CacheContext:
    """
    Context manager para controle fino de cache

    Uso:
        with CacheContext('minha_chave', timeout=600) as cache_ctx:
            if cache_ctx.value is None:
                # Computar valor
                cache_ctx.value = computar_dados()
            return cache_ctx.value
    """
    def __init__(self, key: str, timeout: int = 300):
        self.key = key
        self.timeout = timeout
        self.value = None

    def __enter__(self):
        self.value = cache.get(self.key)
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.value is not None and exc_type is None:
            cache.set(self.key, self.value, timeout=self.timeout)

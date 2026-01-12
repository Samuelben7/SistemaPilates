#!/usr/bin/env python
"""
Script de teste para verificar configuração do sistema
Testa: Django, Redis, Celery, Cache
"""
import os
import sys
import django

# Configurar Django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'pilates.settings')
django.setup()

from django.core.cache import cache
from django.conf import settings
from celery import Celery

def test_django():
    """Testa se Django está configurado corretamente"""
    print("=" * 60)
    print("🔍 TESTANDO DJANGO")
    print("=" * 60)

    print(f"✅ Django Version: {django.get_version()}")
    print(f"✅ Debug Mode: {settings.DEBUG}")
    print(f"✅ Database: {settings.DATABASES['default']['ENGINE']}")
    print(f"✅ Installed Apps: {len(settings.INSTALLED_APPS)} apps")
    print()

def test_redis():
    """Testa conexão com Redis"""
    print("=" * 60)
    print("🔍 TESTANDO REDIS E CACHE")
    print("=" * 60)

    try:
        # Testar set/get no cache
        test_key = 'test_redis_connection'
        test_value = 'Hello Redis from Pilates!'

        cache.set(test_key, test_value, timeout=60)
        retrieved = cache.get(test_key)

        if retrieved == test_value:
            print("✅ Redis está funcionando!")
            print(f"✅ Cache backend: {settings.CACHES['default']['BACKEND']}")
            print(f"✅ Redis location: {settings.CACHES['default']['LOCATION']}")
            print(f"✅ Teste de escrita/leitura: OK")

            # Limpar teste
            cache.delete(test_key)
        else:
            print("❌ Erro: Valor recuperado não corresponde ao valor salvo")

    except Exception as e:
        print(f"❌ Erro ao conectar ao Redis: {str(e)}")
        print("⚠️  Verifique se o Redis está rodando: redis-cli ping")
    print()

def test_celery():
    """Testa configuração do Celery"""
    print("=" * 60)
    print("🔍 TESTANDO CELERY")
    print("=" * 60)

    try:
        from pilates.celery import app as celery_app

        print("✅ Celery app configurado")
        print(f"✅ Broker: {settings.CELERY_BROKER_URL}")
        print(f"✅ Result backend: {settings.CELERY_RESULT_BACKEND}")
        print(f"✅ Timezone: {settings.CELERY_TIMEZONE}")

        # Listar tasks registradas
        registered_tasks = list(celery_app.tasks.keys())
        app_tasks = [t for t in registered_tasks if not t.startswith('celery.')]

        print(f"✅ Tasks registradas: {len(app_tasks)}")
        if app_tasks:
            print("\n📋 Tasks disponíveis:")
            for task in sorted(app_tasks)[:10]:  # Mostrar até 10 tasks
                print(f"   - {task}")

    except Exception as e:
        print(f"❌ Erro ao configurar Celery: {str(e)}")
    print()

def test_imports():
    """Testa imports essenciais"""
    print("=" * 60)
    print("🔍 TESTANDO IMPORTS ESSENCIAIS")
    print("=" * 60)

    try:
        from app.cache import cache_dashboard_financeiro, get_cache_key
        print("✅ app.cache importado com sucesso")
    except Exception as e:
        print(f"❌ Erro ao importar app.cache: {str(e)}")

    try:
        from app.tasks import enviar_email_ativacao
        print("✅ app.tasks importado com sucesso")
    except Exception as e:
        print(f"❌ Erro ao importar app.tasks: {str(e)}")

    try:
        from app.models import Usuario, Estudio
        print("✅ app.models importado com sucesso")
    except Exception as e:
        print(f"❌ Erro ao importar app.models: {str(e)}")

    print()

def test_cache_performance():
    """Testa performance do cache"""
    print("=" * 60)
    print("🔍 TESTANDO PERFORMANCE DO CACHE")
    print("=" * 60)

    import time

    try:
        # Teste de escrita
        start = time.time()
        for i in range(100):
            cache.set(f'perf_test_{i}', f'value_{i}', timeout=60)
        write_time = time.time() - start

        # Teste de leitura
        start = time.time()
        for i in range(100):
            cache.get(f'perf_test_{i}')
        read_time = time.time() - start

        # Limpeza
        for i in range(100):
            cache.delete(f'perf_test_{i}')

        print(f"✅ 100 escritas em: {write_time*1000:.2f}ms ({write_time*10:.2f}ms por escrita)")
        print(f"✅ 100 leituras em: {read_time*1000:.2f}ms ({read_time*10:.2f}ms por leitura)")

        if write_time < 1 and read_time < 1:
            print("✅ Performance excelente! Cache está otimizado.")
        else:
            print("⚠️  Performance pode ser melhorada. Verifique configuração do Redis.")

    except Exception as e:
        print(f"❌ Erro no teste de performance: {str(e)}")
    print()

def main():
    """Executa todos os testes"""
    print("\n")
    print("╔" + "=" * 58 + "╗")
    print("║" + " " * 58 + "║")
    print("║" + "  🚀 PILATES BACKEND - TESTE DE CONFIGURAÇÃO  ".center(58) + "║")
    print("║" + " " * 58 + "║")
    print("╚" + "=" * 58 + "╝")
    print("\n")

    test_django()
    test_redis()
    test_celery()
    test_imports()
    test_cache_performance()

    print("=" * 60)
    print("✅ TESTES CONCLUÍDOS!")
    print("=" * 60)
    print()
    print("📖 Próximos passos:")
    print("   1. Iniciar Django: python manage.py runserver")
    print("   2. Iniciar Celery Worker: celery -A pilates worker --loglevel=info")
    print("   3. Iniciar Celery Beat: celery -A pilates beat --loglevel=info")
    print("   4. Monitorar com Flower: celery -A pilates flower --port=5555")
    print()

if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print("\n\n⚠️  Teste interrompido pelo usuário")
        sys.exit(0)
    except Exception as e:
        print(f"\n❌ Erro inesperado: {str(e)}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

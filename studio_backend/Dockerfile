# ==========================================
# DOCKERFILE OTIMIZADO - PILATES BACKEND
# Multi-stage build para imagem pequena e rápida
# ==========================================

FROM python:3.12-slim as builder

# Variáveis de ambiente para otimização
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Instalar dependências do sistema necessárias para compilação
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Criar diretório de trabalho
WORKDIR /app

# Copiar requirements e instalar dependências Python
COPY requirements.txt .
RUN pip install --user --no-warn-script-location -r requirements.txt


# ==========================================
# IMAGEM FINAL (menor e mais rápida)
# ==========================================

FROM python:3.12-slim

# Variáveis de ambiente
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH=/home/pilates/.local/bin:/root/.local/bin:$PATH

# Instalar apenas runtime dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    postgresql-client \
    netcat-openbsd \
    && rm -rf /var/lib/apt/lists/*

# Criar usuário não-root para segurança
RUN useradd -m -u 1000 pilates && \
    mkdir -p /app /app/logs /app/media /app/staticfiles && \
    chown -R pilates:pilates /app

# Copiar dependências Python do builder para o usuário pilates
# Usar --chown no COPY é MUITO mais rápido que chown -R depois!
COPY --from=builder --chown=pilates:pilates /root/.local /home/pilates/.local

# Definir diretório de trabalho
WORKDIR /app

# Copiar código da aplicação
COPY --chown=pilates:pilates . .

# Criar diretórios necessários
RUN mkdir -p logs media staticfiles

# Mudar para usuário não-root
USER pilates

# Expor porta do Django
EXPOSE 8000

# Script de inicialização
COPY --chown=pilates:pilates docker-entrypoint.sh /app/
RUN chmod +x /app/docker-entrypoint.sh

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["web"]

# =====================================================
# Pilates Rust — multi-stage Dockerfile
# APENAS para cross-compile. O deploy final é via binário
# estático extraído para /opt/pilates + systemd unit.
# =====================================================

# Stage 1: build
FROM rust:1.83-alpine AS builder

RUN apk add --no-cache \
    musl-dev \
    pkgconfig \
    openssl-dev \
    openssl-libs-static

WORKDIR /app

# Cache de dependências (rebuild mais rápido)
COPY Cargo.toml Cargo.lock ./
COPY crates/core/Cargo.toml crates/core/
COPY crates/db/Cargo.toml crates/db/
COPY crates/auth/Cargo.toml crates/auth/
COPY crates/cache/Cargo.toml crates/cache/
COPY crates/services/Cargo.toml crates/services/
COPY crates/http/Cargo.toml crates/http/
COPY crates/tasks/Cargo.toml crates/tasks/
COPY crates/bin/pilates-api/Cargo.toml crates/bin/pilates-api/
COPY crates/bin/pilates-worker/Cargo.toml crates/bin/pilates-worker/
COPY crates/bin/pilates-beat/Cargo.toml crates/bin/pilates-beat/

# Pre-fetch deps (camada de cache do docker)
RUN mkdir -p \
        crates/core/src crates/db/src crates/auth/src crates/cache/src \
        crates/services/src crates/http/src crates/tasks/src \
        crates/bin/pilates-api/src crates/bin/pilates-worker/src \
        crates/bin/pilates-beat/src && \
    echo "fn main() {}" > crates/core/src/main.rs && \
    for c in db auth cache services http tasks; do \
        echo "// stub" > crates/$c/src/lib.rs; \
    done && \
    for b in pilates-api pilates-worker pilates-beat; do \
        echo "fn main() {}" > crates/bin/$b/src/main.rs; \
    done && \
    cargo build --release --target x86_64-unknown-linux-musl 2>/dev/null || true

# Build real
COPY crates crates/
COPY migrations migrations/

ENV SQLX_OFFLINE=false
RUN cargo build --release --target x86_64-unknown-linux-musl \
    --bin pilates-api \
    --bin pilates-worker \
    --bin pilates-beat

# Strip
RUN strip target/x86_64-unknown-linux-musl/release/pilates-api && \
    strip target/x86_64-unknown-linux-musl/release/pilates-worker && \
    strip target/x86_64-unknown-linux-musl/release/pilates-beat

# Stage 2: scratch
FROM scratch
LABEL maintainer="Pilates Studio <dev@pilates.com>"

# Binários estáticos
COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/pilates-api /
COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/pilates-worker /
COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/pilates-beat /

# Migrations
COPY --from=builder /app/migrations /migrations

# Timezone data (musl usa glibc; OK)

EXPOSE 8000
ENTRYPOINT ["/pilates-api"]

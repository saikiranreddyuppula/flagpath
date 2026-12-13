# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS dashboard
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY frontend/index.html frontend/*.config.js ./
COPY frontend/src/ src/
RUN npm run build

FROM rust:1.95-bookworm@sha256:6258907abe69656e41cd992e0b705cdcfabcbbe3db374f92ed2d47121282d4a1 AS server
WORKDIR /build/backend
COPY backend/Cargo.toml backend/Cargo.lock backend/build.rs ./
COPY backend/src/ src/
COPY backend/migrations/ migrations/
COPY docs/openapi.json /build/docs/openapi.json
COPY --from=dashboard /build/frontend/dist ../frontend/dist
# The HTTP server evaluates in Rust. Only the separate SDK builds need WASM.
ARG TARGETARCH
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,id=flagpath-target-${TARGETARCH},target=/build/backend/target \
    CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=8 \
    cargo build --release --locked --no-default-features && \
    install -m 0755 target/release/flagpath /flagpath

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && \
    rm -rf /var/lib/apt/lists/* && install -d -o 10001 -g 10001 -m 0700 /data
COPY --from=server /flagpath /usr/local/bin/flagpath
USER 10001:10001
WORKDIR /data
ENV BOOTSTRAP_PASSWORD_FILE=/data/bootstrap-password
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD ["curl", "--noproxy", "*", "-fsS", "--max-time", "4", "http://127.0.0.1:8080/api/v1/_health"]
ENTRYPOINT ["/usr/local/bin/flagpath"]

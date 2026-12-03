FROM rust:1 AS builder
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main(){}' > src/main.rs && echo '' > src/lib.rs && cargo build --release || true
COPY src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home --shell /usr/sbin/nologin media \
    && mkdir -p /data/uploads && chown -R media:media /data
COPY --from=builder /src/target/release/media-service /usr/local/bin/media-service
USER media
ENV PORT=3001 UPLOAD_ROOT=/data/uploads RUST_LOG=info
VOLUME /data/uploads
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s CMD ["bash","-c","exec 3<>/dev/tcp/127.0.0.1/${PORT} && printf 'GET /healthz HTTP/1.0\\r\\n\\r\\n' >&3 && grep -q 200 <&3"]
ENTRYPOINT ["media-service"]

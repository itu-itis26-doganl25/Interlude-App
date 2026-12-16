# Owner: B (Lara Doğan). Media server container deployment (WBS-11.2).

FROM golang:1.27.1-bookworm AS builder

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN mkdir -p /out && \
    CGO_ENABLED=0 go build -trimpath -o /out/interlude-media .

FROM debian:bookworm-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 10001 media && \
    useradd --uid 10001 --gid 10001 --create-home media

WORKDIR /app

COPY --from=builder /out/interlude-media /usr/local/bin/interlude-media

RUN chown media:media /app

USER media

EXPOSE 8080/tcp
EXPOSE 40000-40199/udp

ENTRYPOINT ["interlude-media"]

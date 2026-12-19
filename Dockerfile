# syntax=docker/dockerfile:1

# Stage 1: Build the Go binary
FROM golang:1.24-alpine AS builder

WORKDIR /app

# Copy dependency manifests
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY cmd/ ./cmd/
COPY internal/ ./internal/

# Build static binary
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /cage-jam ./cmd/server

# Stage 2: Minimal runtime image
FROM alpine:3.20

WORKDIR /app

# Copy binary from builder
COPY --from=builder /cage-jam /app/cage-jam

# Copy required runtime directories (config & static web assets)
COPY config/ /app/config/
COPY web/ /app/web/

# Expose port and set env
EXPOSE 8080
ENV PORT=8080

CMD ["/app/cage-jam"]

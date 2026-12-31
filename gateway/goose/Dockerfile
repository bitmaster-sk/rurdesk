FROM golang:1.27.3-alpine AS gateway-builder
WORKDIR /build
COPY . ./
RUN CGO_ENABLED=0 GOOS=linux go build -o /gateway ./cmd/gateway/

FROM node:22-slim
# procps gives the implement-stage agent standard process inspection (pgrep, ps)
# that several git/gh flows shell out to. ripgrep is the preferred code-search
# backend; installing it gives the agent fast search in large worktrees.
# bzip2: the Goose release tarball is .tar.bz2; node:22-slim lacks bzip2, so
# `tar` extraction fails without it.
# zip and unzip: agents pack and unpack task attachments; poppler-utils: pdftotext reads PDF ones.
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates procps ripgrep bzip2 tini zip unzip poppler-utils && rm -rf /var/lib/apt/lists/*

# Pin the Goose CLI version so a surprise upstream release can't flip flags or
# the stream-json schema under us. GOOSE_VERSION pins the binary and the two
# checksums pin the release assets; bump all three together, after re-checking
# flags, events and exit codes against the new release. The official install
# script is not used: it falls back to the latest release when the pinned
# download fails.
ARG GOOSE_VERSION=v1.61.0
ARG GOOSE_SHA256_AMD64=493c41b6544817b4c2669c3ba465d9d7161185cacfb9088e83dc26566d36f36d
ARG GOOSE_SHA256_ARM64=535f240b1193525290045a0a10f93f42986a2999fb6e8183baecdfe17eddc1bb
RUN case "$(dpkg --print-architecture)" in \
      amd64) goose_arch=x86_64; goose_sha256="${GOOSE_SHA256_AMD64}" ;; \
      arm64) goose_arch=aarch64; goose_sha256="${GOOSE_SHA256_ARM64}" ;; \
      *) echo "unsupported architecture: $(dpkg --print-architecture)" >&2; exit 1 ;; \
    esac \
 && curl -fsSL -o /tmp/goose.tar.bz2 "https://github.com/aaif-goose/goose/releases/download/${GOOSE_VERSION}/goose-${goose_arch}-unknown-linux-gnu.tar.bz2" \
 && echo "${goose_sha256}  /tmp/goose.tar.bz2" | sha256sum -c - \
 && tar -xjf /tmp/goose.tar.bz2 -C /usr/local/bin ./goose \
 && rm /tmp/goose.tar.bz2 \
 && goose --version

# mise installs the tools and runs the databases an operator declares in agent-environment.toml.
# Pinned with its checksums: its daemons are experimental, so re-check them before a bump, together
# with pitchforkVersion in common/environment.go.
ARG MISE_VERSION=v2026.12.20
ARG MISE_SHA256_AMD64=2c3a843e47389f2556cd09751e5f4b863f1e4c8ddfe8b50f83852853cfc6b200
ARG MISE_SHA256_ARM64=69ce9f96697c82258e71e89d68c0b09a3714d775c94b832e7dd9ddf2225103cc
RUN case "$(dpkg --print-architecture)" in \
      amd64) mise_arch=x64; mise_sha256="${MISE_SHA256_AMD64}" ;; \
      arm64) mise_arch=arm64; mise_sha256="${MISE_SHA256_ARM64}" ;; \
      *) echo "unsupported architecture: $(dpkg --print-architecture)" >&2; exit 1 ;; \
    esac \
 && curl -fsSL -o /tmp/mise.tar.gz "https://github.com/jdx/mise/releases/download/${MISE_VERSION}/mise-${MISE_VERSION}-linux-${mise_arch}.tar.gz" \
 && echo "${mise_sha256}  /tmp/mise.tar.gz" | sha256sum -c - \
 && mkdir -p /usr/local/share/rurdesk \
 && tar -xzf /tmp/mise.tar.gz -C /usr/local/bin --strip-components=2 mise/bin/mise \
 && tar -xzf /tmp/mise.tar.gz -C /usr/local/share/rurdesk --strip-components=1 --transform='s/LICENSE$/mise-LICENSE/' mise/LICENSE \
 && rm /tmp/mise.tar.gz \
 && mise --version
COPY common/profile.d/rurdesk-tools.sh /etc/profile.d/rurdesk-tools.sh

COPY common/plugins/rurdesk-guard /root/.agents/plugins/rurdesk-guard

COPY --from=gateway-builder /gateway /usr/local/bin/gateway
COPY common/git-hooks/pre-push /etc/git-hooks/pre-push
COPY goose/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Copy the notice file with error handling. [t] is a workaround for Dockerfile syntax to make the COPY optional.
ARG REQUIRE_NOTICES=0
COPY THIRD_PARTY_NOTICES.tx[t] /tmp/notices/
RUN if [ -f /tmp/notices/THIRD_PARTY_NOTICES.txt ]; then \
        mkdir -p /usr/local/share/rurdesk && mv /tmp/notices/THIRD_PARTY_NOTICES.txt /usr/local/share/rurdesk/; \
    elif [ "$REQUIRE_NOTICES" = "1" ]; then \
        echo "ERROR: THIRD_PARTY_NOTICES.txt is missing — run script/licenses.sh before building this image" >&2; \
        exit 1; \
    else \
        mkdir -p /usr/local/share/rurdesk && \
        echo "Built without third-party notices. Not fit for distribution." > /usr/local/share/rurdesk/THIRD_PARTY_NOTICES.txt; \
    fi \
 && rm -rf /tmp/notices
RUN chmod +x /etc/git-hooks/pre-push /usr/local/bin/docker-entrypoint.sh

# GIT_PAGER=cat: implement-stage agent runs `git log` / `git diff` — without
# this they block on the pager and the run hangs.
# GOOSE_DISABLE_KEYRING=1: headless container has no OS keyring; read config and
# provider keys from env + the seeded config.yaml instead.
ENV GIT_PAGER=cat \
    GOOSE_DISABLE_KEYRING=1

# No OAuth creds volume — the goose adapter authenticates with a per-token API
# key (BYOK) passed via env (ANTHROPIC_API_KEY / GOOGLE_API_KEY / OLLAMA_HOST).
# /worktrees holds per-run git worktrees; /var/lib/gateway holds runtime state.
VOLUME ["/worktrees", "/var/lib/gateway"]

EXPOSE 9090
HEALTHCHECK --interval=30s --timeout=5s CMD curl -f http://localhost:${LISTEN_PORT:-9090}/health || exit 1

# The entrypoint seeds ~/.config/goose/config.yaml (tracker MCP extension) then
# execs the gateway in goose mode.
# tini must stay PID 1: the gateway does not reap orphaned agent children (esbuild, vitest), so without it they pile up as zombies.
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]

FROM golang:1.27.3-alpine AS gateway-builder
WORKDIR /build
COPY . ./
RUN CGO_ENABLED=0 GOOS=linux go build -o /gateway ./cmd/gateway/

FROM node:22-slim
# procps gives the implement-stage agent standard process inspection (pgrep, ps)
# that several git/gh flows shell out to. ripgrep is Claude Code's preferred code
# search backend; installing it gives the agent fast search in large worktrees.
# zip and unzip: agents pack and unpack task attachments; poppler-utils: pdftotext reads PDF ones.
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates procps ripgrep tini zip unzip poppler-utils && rm -rf /var/lib/apt/lists/*

# Pin the claude CLI version so a surprise upstream release can't flip flags
# under us. Bump deliberately after testing the new release locally, including the flags live
# thinking depends on (--include-partial-messages, --thinking-display summarized) and the chat
# restrictions (--tools Read,Bash,WebSearch,WebFetch, --no-session-persistence; the CLI offers no
# Grep and Glob next to Bash), which built-in tools a stage gets (ToolVocabClaudeCode), the
# attribution setting, and the submission guard: --plugin-dir, the Stop and PostToolUse hooks,
# CLAUDE_CODE_STOP_HOOK_BLOCK_CAP, and is_error in the tool_result of a rejected MCP call.
RUN npm install -g @anthropic-ai/claude-code@2.1.332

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

COPY common/plugins/rurdesk-guard /usr/local/share/rurdesk/plugins/rurdesk-guard

COPY --from=gateway-builder /gateway /usr/local/bin/gateway
COPY common/git-hooks/pre-push /etc/git-hooks/pre-push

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
RUN chmod +x /etc/git-hooks/pre-push

# GIT_PAGER=cat: implement-stage agent runs `git log` / `git diff` — without
# this they block on the pager and the run hangs.
ENV GIT_PAGER=cat

# Claude Code ends a Bash command after 2 min by default and caps a requested
# timeout at 10 min, too short for full builds and test suites. 30 min matches
# Goose's GOOSE_DEFAULT_EXTENSION_TIMEOUT; override either in the service env.
ENV BASH_DEFAULT_TIMEOUT_MS=1800000 \
    BASH_MAX_TIMEOUT_MS=1800000

# /root/.claude holds the Claude Console login when CLAUDE_CODE_OAUTH_TOKEN is
# not supplied — seed it once with an interactive `claude` login into the
# mounted named volume, otherwise the CLI refuses to start.
# CLAUDE_CONFIG_DIR moves the CLI state file (.claude.json) from /root into the
# same volume, so a recreated container keeps it instead of warning it is missing.
# /worktrees holds per-run git worktrees; /var/lib/gateway holds runtime state.
ENV CLAUDE_CONFIG_DIR=/root/.claude
VOLUME ["/worktrees", "/var/lib/gateway", "/root/.claude"]

EXPOSE 9090
HEALTHCHECK --interval=30s --timeout=5s CMD curl -f http://localhost:${LISTEN_PORT:-9090}/health || exit 1
# tini must stay PID 1: the gateway does not reap orphaned agent children (esbuild, vitest), so without it they pile up as zombies.
ENTRYPOINT ["/usr/bin/tini", "--", "gateway", "--adapter=claude-code"]

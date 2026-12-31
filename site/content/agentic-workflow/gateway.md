---
title: Agent Gateway
description: Deploy and configure the agent gateway — Goose (local-first or bring your own key) or Claude Code (Claude Console account or your own Claude subscription).
---

# Agent Gateway

The gateway is a **stateless executor**. It receives `stage_execute` webhook
events from the API, drives an LLM coding agent against a per-run **git
worktree**, pushes a branch, and reports back. The **API** opens the PR/MR (via
the project's git integration) — the gateway only pushes. The API owns
scheduling and crash recovery; the gateway is a thin per-stage runner.

Each gateway runs **one stage at a time**. Further tasks for the same agent wait
in the tracker's queue. To work on more tasks in parallel, add another agent
with its own gateway.

You only need a gateway if you want the **AI Agent workflow** (tasks that agents
implement end-to-end). The in-API AI features (quality, kickstart, split) do
**not** use it.

This page first covers what both agents share, then everything specific to
[Goose](#goose) and to [Claude Code](#claude-code).

## Choosing the agent

There are two gateway images. Each drives a different coding agent; the
tracker, the stages and the webhook protocol are the same for both. Pick one per
agent — different agents can use different images.

| Image                                          | Agent                       | Models and billing                                                           |
| ---------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------- |
| `ghcr.io/bitmaster-sk/rurdesk/gateway-goose`  | [Goose](#goose)             | Local Ollama (no key), or your own key for Ollama Cloud / Anthropic / Gemini |
| `ghcr.io/bitmaster-sk/rurdesk/gateway-claude` | [Claude Code](#claude-code) | Claude models on a Claude Console API key, or on your own Claude subscription |

Pick **Goose** to run everything on your own hardware or to mix providers.
Pick **Claude Code** for Claude models driven by Anthropic's own coding agent.
A Claude subscription is only for an agent that you alone use, see
[Claude subscription](#claude-subscription).

## Required environment variables

The gateway refuses to start without all four:

| Var                        | Purpose                                                                                                                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRACKER_URL`              | Base URL of the tracker, e.g. `http://rurdesk:1000`. The fixed paths are appended in code: `/mcp/http` for the agent's MCP client (non-implementation stages get the restricted `/mcp/plan/http` subset automatically), `/mcp/chat/http` for chat stages, `/mcp/report/http` for report stages, and `/api/private` for REST calls (status, heartbeats, recovery). The agent reaches the tracker at this URL, so it must work from inside the gateway container. |
| `GATEWAY_TO_TRACKER_TOKEN` | The agent's API token, sent as Bearer on the gateway's own tracker requests (status, heartbeats, stats). The agent process never gets it: its MCP client uses a [run token](#the-run-token). **Issued from the tracker admin UI** (agent credentials).                                                                                                                       |
| `TRACKER_TO_GATEWAY_TOKEN` | Hex-encoded 32-byte HMAC token shared with the tracker. Verifies the `X-Tracker-Signature` on incoming `POST /event`. **Shown once when you register the agent's gateway** (see [Agents](./agents.md)).                                                                                |
| `MODELS`                   | The models this gateway allows, separated by commas. See [Models](#models).                                                                                                                                                                                                            |

The agent also needs its credentials: provider keys for
[Goose](#connection-options), a [Console API key](#claude-code-api-key) or your own
[Claude subscription](#claude-subscription) for Claude Code.

## Models

`MODELS` lists the models this gateway allows, separated by commas, and
`MODEL_DEFAULT` picks the one a stage runs when the tracker names none (the
first entry otherwise). An admin can choose another default from the list in
the agent's edit dialog. The format of an entry depends on the agent: see
[Goose models](#goose-models) and [Claude Code models](#claude-code-models).

At startup the gateway reports this list to the tracker, which offers exactly
these models when a task is assigned to the agent (see
[Choosing the model](./agents.md#choosing-the-model)). Every `stage_execute`
names the model to run, and the gateway **refuses a model outside the list**: the
stage fails with `model_not_allowed` and the agent never starts. A tampered or
stale choice can therefore never run a model the gateway's operator did not
allow, such as an expensive one.

The credentials stay in the gateway's environment, so the tracker never sees
them. Changing `MODELS` takes effect on the next gateway restart, which also
reports the new list. A task assigned to a model that is no longer listed runs
on the default instead, and its timeline says so.

The gateway refuses to start when `MODELS` is empty, an entry does not fit the
agent's format, or `MODEL_DEFAULT` is not in the list.

### Thinking effort

The tracker sends the thinking effort of a stage (`low`, `medium`, `high` or
`max`) in `stage_execute`, see [Thinking effort](./agents.md#thinking-effort).
The gateway hands it to the agent; when the tracker sends none, the gateway sets
nothing and the model uses its own default. Any other value fails the stage with
`effort_not_allowed` before the agent starts.

The tracker sends the effort of an [agent chat](./agent-chat.md#thinking-effort)
the same way. For Claude Code the default is `medium`. To run higher, set the
effort in the agent.

At startup the gateway also tells the tracker which of its `MODELS` think, so
the tracker offers an effort only for those. How each agent finds out is in
[Goose models](#goose-models) and [Claude Code models](#claude-code-models).

## Repositories

The tracker sends the repository with the work for the agent: the clone URL,
the base branch and the access token of the project's
[git integration](../using-the-tracker/git-integration.md). One gateway therefore
works for every project, whatever its git host, and nothing in its environment
changes when you add a project. Writing
[release notes](../using-the-tracker/releases.md#letting-an-agent-write-the-release-notes)
needs no repository.

- **Clone.** The gateway clones a repository the first time a run needs it, into
  `<WORKSPACE_BASE>/<host>/<repository path>`, e.g.
  `/worktrees/github.com/your-org/your-repo`. Every run gets its own worktree in
  that clone, branched from the freshly fetched base branch.
- **Worktree lifetime.** A run keeps its worktree when a stage fails or is
  cancelled, so **Continue**, or assigning an agent to the task again, resumes the
  unfinished work, a cancelled revision included: uncommitted changes and
  commits that were never pushed, or a rebase the agent stopped in the middle of.
  **Restart** removes the old run's worktree as soon as the gateway is not running
  another stage. Otherwise the gateway removes a worktree once nothing has used it for
  `WORKTREE_RETENTION_DAYS`. It then deletes the local branch too: right away when
  all its commits are on the git host, after `UNPUSHED_BRANCH_RETENTION_DAYS`
  when some never were.
- **Unusable worktree.** If a run's worktree has no branch checked out, because a
  newer run of the issue took over its pull request branch, or is no longer a git
  worktree, the stage fails with `worktree_unusable`. When the worktree holds
  nothing that could be lost, the gateway replaces it on its own instead. To
  recover, remove the directory named in the error on the gateway host (this
  needs shell access to it), then press **Continue**.
- **Base branch.** The tracker picks it when the run starts: the **Base branch**
  of the git integration, or the repository's default branch when it is empty.
  An empty repository gets `main`, and the gateway pushes an initial commit to it.
  Every stage of the run and its pull request use that same branch.
- **Token.** The token is never written to disk. The clone's git config holds a
  credential helper that reads the token from the environment of the git
  process, and the agent gets only the token of the run it works on.
- **Agent environment.** `GATEWAY_TO_TRACKER_TOKEN`, `TRACKER_TO_GATEWAY_TOKEN`
  and `RURDESK_GIT_TOKEN` are removed from the agent's environment in every stage;
  an issue stage gets the git token of its own run explicitly. Credential helpers
  already in the clone's config are reset, so the gateway's helper is the only one.
- **Commit author.** Commits carry the agent's name and email from the tracker,
  as author and committer. They come before any git identity configured on the
  gateway or in the clone.
- **Chat.** [Agent chat](./agent-chat.md) uses the same clone for a detached,
  read-only worktree, see [The chat stage](#the-chat-stage).
- **Masking.** The gateway replaces the token with `***` in everything it sends
  to the tracker itself: the live thinking stream and error details. In the
  thinking stream it also masks the value of every variable in its own
  environment whose name ends in `_TOKEN`, `_KEY`, `_SECRET` or `_PASSWORD`
  (8 characters or longer), before a long tool call is cut. Only the literal
  value is found — not a base64 or URL-encoded form, a value split across
  strings, or a secret that is in no variable. Text the agent posts through its
  own MCP tools does not pass through the gateway and is not masked.
- **Long commands.** One shell command of the agent may run for up to 30
  minutes by default, enough for a full test suite, and is stopped after that.
  The variables that change it are in [Goose settings](#goose-settings) and
  [Claude Code settings](#claude-code-settings).
- **Only its worktree.** The agent may commit and push only in the run's
  worktree. The pre-push hook refuses a push from anywhere else, such as the
  clone around it. If the agent changed the clone anyway, the gateway discards
  those changes before the next run on that repository and logs a warning;
  commits stay on their branch.

The token needs to both open pull requests and push branches. See
[token scopes](../using-the-tracker/git-integration.md#token-scopes).

## Securing the tracker → gateway link

The webhook that starts a stage carries the git token of the run encrypted with
AES-GCM. The key is derived from `TRACKER_TO_GATEWAY_TOKEN`, which only the
tracker and that gateway know, so the token cannot be read on the way even over
plain HTTP. The HMAC signature proves the event came from the tracker.

The rest of the event is not encrypted: the task, the approved design and plan,
the comments and the wiki pages the agent gets. When that must not be readable
on the network, run the link over HTTPS or over a network nobody else can read
(the same compose network, a private VPN).

The gateway itself serves plain HTTP. For HTTPS put a reverse proxy in front of
it, for example Caddy, which also gets the certificate:

```yaml
services:
    gateway-proxy:
        image: caddy:2
        restart: unless-stopped
        command: caddy reverse-proxy --from gateway.example.com --to gateway-goose:9090
        ports:
            - "443:443"
        networks:
            rurdesk_network:
```

Then register the gateway in the tracker as `https://gateway.example.com`. A proxy that
lets through only some paths must allow both `/event` and `/health`.
If the certificate comes from an internal CA, point the tracker at it with
`SSL_CERT_FILE=/path/to/ca.pem` (or `SSL_CERT_DIR`) in the tracker's environment.

## Optional environment variables

These apply to both agents. The variables of one agent are in
[Goose settings](#goose-settings) and [Claude Code settings](#claude-code-settings).

<!-- stack-table -->

| Var                               | Default           | Notes                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MODEL_DEFAULT`                   | first of `MODELS` | The model a stage runs when the tracker names none. Must be listed in `MODELS`.                                                                                                                                                                                                                                         |
| `MAX_TURNS_LIMIT`                 | _no limit_        | Highest turn limit a stage may run with. The gateway reports it to the tracker, which caps every limit it sends at this value; a stage that still asks for more fails with `max_turns_over_limit` and the agent never starts. The limits themselves are set in the tracker, see [Turn limits](./agents.md#turn-limits). |
| `LISTEN_PORT`                     | `9090`            | Webhook receiver (`POST /event`) and healthcheck (`GET /health`).                                                                                                                                                                                                                                                       |
| `MAX_OUTPUT_LINE_MB`              | `4`               | Longest single line of agent output the gateway reads, in MB. A longer line is skipped and logged as a warning, and the stage keeps running.                                                                                                                                                                            |
| `LOG_LEVEL`                       | `info`            | `debug` \| `info` \| `warn` \| `error` (JSON output).                                                                                                                                                                                                                                                                   |
| `WORKSPACE_BASE`                  | `/worktrees`      | Root for the clones and their per-run worktrees; must match the workspace volume mount.                                                                                                                                                                                                                                 |
| `WORKTREE_RETENTION_DAYS`         | `7`               | Days a run worktree may stay unused before the gateway removes it. A failed or cancelled run keeps its worktree for Continue until then. Must be a whole number of at least 1. |
| `UNPUSHED_BRANCH_RETENTION_DAYS`  | `30`              | Days a local branch with commits that never reached the git host outlives its worktree. Branches whose commits are all on the host go together with the worktree. Must be a whole number of at least 1. |
| `THINKING_COMMAND_MAX_KB`         | `16`              | Longest shell command shown in the thinking stream, in KB; a longer one is cut and ends in `…`. Whole number from 1 to 10240. Every command counts against the stage's thinking budget (`agent.thinking_max_kb` in the tracker). |
| `THINKING_BATCH_MAX_KB`           | `256`             | Largest batch of thinking the gateway sends to the tracker at once, in KB. The tracker stores a batch whole or not at all, so keep it well under `agent.thinking_max_kb`. Whole number from 1 to 10240, not below `THINKING_COMMAND_MAX_KB`. |

## Deploying with Docker Compose

Each agent has its own compose snippet:
[Goose](#goose-compose-snippet) and [Claude Code](#claude-code-compose-snippet).
Add it to the compose file from
[Installation](../getting-started/installation.md) — or run it as its own
compose file on a different host, see the first note below. Both need a volume
for the worktrees (`/worktrees`) and one for runtime state (`/var/lib/gateway`).

> No `ports:` mapping is needed when the gateway shares the tracker's compose
> network — the tracker posts events to `http://gateway-goose:9090/event`
> internally. Publish `9090` only if the gateway runs **separately** from the
> tracker (own compose file, own host, or next to a GPU box for local Ollama);
> then `TRACKER_URL` must point at the tracker's reachable URL and the gateway
> record in the app at the gateway's reachable base URL, without `/event`.

> Never commit real tokens — fill the `CHANGE ME` values from the admin UI or an
> `.env` file kept out of version control.

## Agent tools and test databases

The gateway images carry the agent, Git, Node.js and a few utilities. When a
project needs more to build and test itself, for example Go, Python, a browser
or PostgreSQL, declare it in one file. The gateway installs it when it starts,
and the agent finds it ready in the implementation stage. Nothing is added to
the project's repository. Without the file the gateway works as before.

### The declaration file

Put `agent-environment.toml` into the gateway's state volume, at
`/var/lib/gateway/agent-environment.toml`. The format is the configuration of
[mise](https://mise.jdx.dev/configuration.html):

```toml
[tools]
go = "1.27.3"
node = "24.22.2"
golangci-lint = "2.15.0"
"npm:playwright" = "1.60.0"

# Debian packages
[bootstrap.packages]
"apt:gcc" = "latest"
"apt:libc6-dev" = "latest"
# Libraries Chromium needs
"apt:libasound2" = "latest"
"apt:libatk1.0-0" = "latest"
"apt:libatspi2.0-0" = "latest"
"apt:libdbus-1-3" = "latest"
"apt:libgbm1" = "latest"
"apt:libglib2.0-0" = "latest"
"apt:libnspr4" = "latest"
"apt:libnss3" = "latest"
"apt:libxcomposite1" = "latest"
"apt:libxdamage1" = "latest"
"apt:libxext6" = "latest"
"apt:libxfixes3" = "latest"
"apt:libxkbcommon0" = "latest"
"apt:libxrandr2" = "latest"

# Variables the agent gets
[env]
TEST_DATABASE_HOST = "127.0.0.1"
PLAYWRIGHT_BROWSERS_PATH = "/opt/rurdesk-tools/playwright"

# Databases, running only during an implementation stage
[daemons]
redis = "8"

[daemons.postgres]
preset = "postgres"
version = "17"
options.database = "app_test"

# Optional: runs once after the install
[tasks.agent-install]
run = "playwright install chromium"

# Optional: runs in every implementation stage, after the databases start
[tasks.agent-setup]
run = "createuser --superuser app"
```

Copy it in and restart the gateway:

```bash
docker cp agent-environment.toml gateway-goose:/var/lib/gateway/
docker restart gateway-goose
docker logs -f gateway-goose    # wait for "agent environment installed"
```

You can also bind-mount the file at the same path.

- **Tools** and Debian packages live in the container. A restart keeps them and
  downloads nothing again; a recreated container, for example after an upgrade,
  installs them again and needs internet access for it.
- **Databases** start empty for each implementation stage, listen on
  `127.0.0.1` and are deleted when it ends. mise has presets for the common
  ones. Declare any other server under `[daemons]` with its own `run` command.
- **Variables** never override one the gateway already has. Names starting with
  `MISE_`, `RURDESK_`, `GATEWAY_`, `TRACKER_`, `ANTHROPIC_`, `CLAUDE_`,
  `GOOSE_`, `GOOGLE_`, `OPENAI_` or `OLLAMA_` are not passed on.
- **Tasks** run as the user `node`, not as root. What they should keep has to go
  under `/opt/rurdesk-tools`.
- **Planning stages** get neither the tools nor the databases, but the agent is
  told what the implementation will have, so it can plan the tests. The chat and
  the release notes get nothing.

> Do not put real secrets into the file: the agent can read it. Use throwaway
> values for the test databases. The gateway masks the values of `*_PASSWORD`,
> `*_TOKEN`, `*_KEY` and `*_SECRET` variables of at least 8 characters
> everywhere in the agent's output, so avoid common words as passwords.

### Different projects on one gateway

`agent-environment.toml` applies to every repository. For a repository that
needs something else, add `agent-environment.<repository>.toml` next to it, for
example `agent-environment.flask.toml` for `pallets/flask`. It extends the
common file and wins where both set the same thing. Without a common file it
applies alone, and other repositories get no environment.

The name is the last part of the repository path in lower case, with every
character other than `a`–`z`, `0`–`9`, `_` and `-` replaced by `-`
(`My.App` becomes `my-app`). Repositories with the same name in different groups
share the file. A repository named `local` cannot have its own.

### When something goes wrong

A stage that needs an environment waits for the install. If the install or a
database fails, the stage ends with an error that names the failed step and
shows its output. Fix the file and press **Continue**. The gateway installs
again and needs no restart.

- The install may take up to 20 minutes for each file, the start of the
  databases 5 minutes. The gateway runs one stage at a time, so a slow or
  repeatedly failing install delays every task of that agent.
- Packages the agent installs globally, such as `npm install -g`, stay for later
  stages of every project on the gateway.
- Damaged tools, or old versions left after you changed the file? Recreate the
  container while no stage runs. The file stays in the state volume and
  everything is installed again from scratch:

  ```bash
  docker compose up -d --no-deps --force-recreate gateway-goose
  ```

### Your own image

When the file is not enough, or the gateway has no access to the internet, build
an image on top of the published one:

```dockerfile
FROM ghcr.io/bitmaster-sk/rurdesk/gateway-goose:latest
RUN apt-get update \
 && apt-get install -y --no-install-recommends graphviz \
 && rm -rf /var/lib/apt/lists/*
```

You then rebuild it for every gateway release. Such an image has no databases
that start and stop with the stage; both ways can be combined.

## Wiring it to the tracker

The tracker side needs the agent's **gateway record** pointing at this container,
with the **matching `TRACKER_TO_GATEWAY_TOKEN` and `GATEWAY_TO_TRACKER_TOKEN`**.
The **Gateway URL** is the base URL of the gateway, e.g. `http://gateway-goose:9090`.
The tracker adds the path itself: it posts events to `/event` and asks `/health` every
30 seconds. After three failed checks in a row the agent shows as
[Offline](./agents-overview.md#offline-agents).

Register it from the agent's credentials dialog in the admin UI — see
[Agents](./agents.md). The `TRACKER_TO_GATEWAY_TOKEN` is shown **once** at
creation time; copy it into the gateway's env (regenerate it if lost).

## Live thinking

The gateway sends the agent's thinking and tool calls to the tracker while a
stage runs, so the task's activity feed (or an [agent chat](./agent-chat.md))
can show them live (see
[Watching the agent think](./agents.md#watching-the-agent-think)). It batches
them about once a second, and the whole channel is best-effort: if the tracker
rejects the batches — an older tracker, for instance — the gateway logs one
warning, stops relaying for that stage, and the run continues untouched.

A tool call carries its whole shell command up to `THINKING_COMMAND_MAX_KB`, and
any other detail up to 400 bytes. Secrets are masked first (see **Masking** under
[Repositories](#repositories)), then a long detail is cut and ends in `…`. A
batch holds at most `THINKING_BATCH_MAX_KB`; a backlog goes out in several.

Both agents stream their thinking. Claude Code has a setting for it, see
[Claude Code settings](#claude-code-settings).

## The run token

The agent's MCP client does not use the agent's API token. The tracker makes a
short-lived **run token** (`rdr_…`) for every stage attempt and sends it with
`stage_execute`; the gateway writes it into the agent's MCP config. Nothing has
to be configured.

- **Lifetime.** The token works while its attempt runs. It stops working as soon
  as the attempt completes, fails, is cancelled or is interrupted, when the agent's
  API token is regenerated or revoked, and after **24 hours** at the latest. A revision, an answer or **Continue** starts a new
  attempt with a new token, however long the run waited.
- **Permissions.** In an issue or release notes run the agent reaches with it what
  it reaches with its API token. Chat and report turns are limited, see
  [The chat stage](#the-chat-stage) and [The report stage](#the-report-stage). A run token completes only tasks of its own
  run, cannot manage API keys and cannot open the WebSocket. Neither token can
  approve a stage or use the other run actions
  [reserved for people](./agents.md#approving-a-stage).
- **After the attempt.** Further MCP calls are refused with a message that tells
  the agent to stop.
- **Missing token.** A stage that arrives without one fails with
  `tracker_missing_run_token`. **Update the tracker before its gateways**: a new
  gateway does not work with a tracker that sends no run token, while an older
  gateway runs the stages it knows. It refuses new ones, such as the
  [report stage](#the-report-stage), until you update it.
- **Limits.** Apart from those run actions, the token limits how long leaked
  credentials work, not what the agent may do while it runs. The agent runs as the
  same system user as the gateway, so an agent with a shell can still reach the
  gateway's own secrets. Do not keep a person's API token there: with it the agent
  could approve its own work.

## Attachments and the stage temp directory

Every stage process, chat included, gets its own `TMPDIR`, a fresh directory
under the container's `/tmp` that is removed when the stage ends. Agents
download [task attachments](../using-the-tracker/features.md#mcp-server)
there with `curl` and prepare files to upload there, so neither lands in the
worktree. The prompt allows this download and upload even in stages that
otherwise forbid file writes and shell commands, and tells the agent to unpack
and pack archives there too. Brainstorming, the chat and the report stage only download;
brainstorming submits a fixed message when nothing is unclear, so it has no
place for an upload link. If the gateway is killed
mid-stage, the directory stays until the container is recreated.

Cancelling a stage stops the agent with `SIGTERM` and, once it exits or after a
10-second grace period, also kills every process it started: its children and
anything still running with the stage's `TMPDIR`, such as a server or a watcher
the agent left in the background. This works on Linux, so in the gateway
images, not when the gateway runs directly on macOS.

Both images carry `zip`, `unzip` and `tar` to pack and unpack attachments, and
`pdftotext` (poppler-utils) to read PDF ones.

The tracker's MCP answers carry a link as a `url` and a `path`. The `url` holds
the tracker's public address ([`PUBLIC_BASE_URL`](../getting-started/configuration.md#public-url)
when set), which may not resolve inside the gateway's network, so the prompt has
the agent join `TRACKER_URL` with the `path`: the address the gateway already
uses for the tracker.

## The chat stage

An [agent chat](./agent-chat.md) message arrives as a `stage_execute` for the
`chat` stage. It differs from an issue stage:

- **Endpoint and token.** The agent's MCP client uses `/mcp/chat/http`. Its
  [run token](#the-run-token) is scoped to one
  conversation and can only read (a fixed GET allowlist, no writes, no code and no
  global lists such as `get_my_issues` or `list_track_records`).
- **Agent tools.** Which tools the agent keeps in chat, and whether it leaves a
  transcript, depends on the agent: see [Goose in chat](#goose-in-chat) and
  [Claude Code in chat](#claude-code-in-chat).
- **Environment.** The agent process is started without
  `GATEWAY_TO_TRACKER_TOKEN`, `TRACKER_TO_GATEWAY_TOKEN` and `RURDESK_GIT_TOKEN`.
  This applies to every stage; issue stages get the git token explicitly for
  their own run, chat gets none. Credential helpers found in the clone's git
  config are reset to the gateway's own. This is not a boundary against the
  chat's shell, which runs as the same OS user and can read the gateway
  process's environment; see [Agent chat → For administrators](./agent-chat.md#for-administrators).
- **Worktree.** With a project, a **detached** worktree is reused from turn to
  turn without a fetch and reset to the head recorded after the previous turn
  (`reset --hard`, `clean`, with hooks and fsmonitor off for the gateway's git
  calls). When the default branch moved on, it is recreated at the current
  commit and the conversation gets a "code refreshed" note. The gateway reports
  `headCommit` in the stage's stats. Without a project, or for an empty
  origin, the agent gets a scratch directory and nothing is cloned or pushed.
- **Retention.** Chat worktrees are removed after `WORKTREE_RETENTION_DAYS`
  like others.
- **Attachments.** The chat can download the attachments of the tasks and
  projects in its scope, not upload.
- **Scheduling.** The tracker runs a chat turn after the stage that is active
  and before queued issue runs, and re-queues it when the gateway restarts, up to 3
  attempts per message. Steady chat traffic on a shared agent therefore delays
  its queued issue runs.

## The report stage

When somebody [builds a report with an agent](../using-the-tracker/reports.md#building-a-report-with-an-agent),
each of their messages arrives as a `stage_execute` for the `report` stage. It runs
like [the chat stage](#the-chat-stage), with these differences:

- **Endpoint and token.** The agent's MCP client uses `/mcp/report/http`, which has the
  reading tools of a chat and a guide to report definitions. The
  [run token](#the-run-token) can only read, in the project of the report; it reaches
  the list of what a report may contain, but no saved reports.
- **Result.** The agent hands in a question or a whole report. The tracker checks the
  report and returns every error to the agent, which corrects it in the same turn.
- **Worktree.** None. The agent works in a scratch directory and nothing is cloned.

A gateway older than the tracker does not know this stage, so the message ends with an
error. Update the gateway and click **Retry**.

## Healthcheck & verifying a deploy

```text
GET /health → {"ok":true}
```

1. `docker compose up -d gateway-goose` (or `gateway-claude`)
2. `docker compose logs -f gateway-goose` — expect `gateway starting` /
   `gateway listening`. An early `gateway recovery report failed` is fine if the
   API hasn't fully come up yet.
3. Trigger a `stage_execute` event (assign a task to the agent — see
   [Agents](./agents.md)). The log lines that show the agent at work are in
   [Checking Goose](#checking-goose) and
   [Checking Claude Code](#checking-claude-code).
4. An authentication error means the agent's credential is missing or wrong;
   what to check is in the same sections.

## Goose

The Goose gateway drives [Goose](https://github.com/aaif-goose/goose) — an open-source
coding agent. It is **provider-agnostic**: each entry of the `MODELS` list
names the provider it runs on. The same gateway image serves all four
[connection options](#connection-options), and one gateway can offer models
from several of them at once; you only change environment variables.

> **Local-first.** Point the gateway at a local **Ollama** and the whole agent
> workflow runs on your own hardware — no cloud, no API keys, nothing leaves the
> machine. The cloud options (Ollama Cloud, Anthropic, Gemini) are **bring-your-
> own-key** (BYOK): you set a provider key and billing is per-token against it.
> Either way there is no silent fallback — bad or missing credentials fail the
> run rather than degrading.

### Goose models

Each `MODELS` entry is `provider/model`: the provider is the part before the
first `/`; everything after it is the model id, so `ollama/qwen3-coder:30b`
keeps its tag. An entry without a provider stops the gateway at startup.

```bash
MODELS=openai/kimi-k2.7-code,ollama/qwen3-coder:30b
MODEL_DEFAULT=openai/kimi-k2.7-code   # optional; the first entry otherwise
```

Goose gets the [thinking effort](#thinking-effort) as `GOOSE_THINKING_EFFORT`
and maps it to what the provider understands. Goose maps it only for some
providers, such as OpenAI reasoning models and xAI.

For `openai/*` models on **Ollama Cloud** (the host is exactly `ollama.com`) the
gateway sends the effort itself. For such a run it writes a Goose provider
definition, `custom_providers/rurdesk_ollama_cloud.json`, that adds
`reasoning_effort` to each request. The API key is not in the file. The effort is
**not** sent, and the gateway logs it, when:

- the tracker does not know the levels of the model;
- `OPENAI_CUSTOM_HEADERS`, `OPENAI_ORGANIZATION` or `OPENAI_PROJECT` is set.

On other servers compatible with OpenAI, the effort of models such as glm, kimi
or mistral has no effect, although the tracker offers it.

To report which models think, Goose asks Ollama (`OLLAMA_HOST`,
`http://localhost:11434` when unset) which of its `ollama/*` models have no
thinking, so the tracker does not offer an effort for them. Other providers are
left to the models.dev list the tracker ships. This is the only call besides the
model itself, and it stays on your own Ollama. It does not delay the gateway's
start. If Ollama is not up yet, the gateway keeps asking for a few minutes. A
model Ollama never answers for keeps what the tracker knew about it from the
previous start; a model it has never answered for is unknown, and the tracker
still offers the effort for it.

### Connection options

Each `MODELS` entry starts with its provider. Set the variables of every
provider you list.

#### Ollama (local) — zero cloud keys

Run Ollama on your own host, pull a model, and the agent never touches a cloud
service. No API key at all.

```bash
MODELS=ollama/qwen3-coder:30b                    # must be pulled on the host
OLLAMA_HOST=http://host.docker.internal:11434   # or http://gpu-box:11434
```

Pull the model first: `ollama pull qwen3-coder:30b`. This is the recommended
setup if you want everything self-contained — tickets, code, credentials, **and**
the model all stay on your infrastructure.

**Pick the model to fit the box.** `qwen3-coder:30b` is a mixture-of-experts
model — ~30B total but only a few billion active per token, so it answers fast
while staying far sharper than a dense 7B. It is the recommended starting point;
scale up if the machine allows.

| Machine                                   | Suggested model    | Rough footprint |
| ----------------------------------------- | ------------------ | --------------- |
| 32 GB RAM / Mac with 32 GB unified memory | `qwen3-coder:30b`  | ~20 GB          |
| Mac Studio / workstation, 96–128 GB       | `gpt-oss:120b`     | ~65 GB          |
| Mac Studio 512 GB, big GPU box            | `qwen3-coder:480b` | ~270 GB         |

Footprints are the default 4-bit quantisations and are approximate — check
`ollama list` after pulling. Leave headroom above the model size for context.

> The gateway is a **harder** workload than the in-API AI features: the agent
> runs a long tool-calling loop (read files, edit, run commands) and a model that
> drops or malforms tool calls burns its whole turn budget without
> finishing. Anything below the 30B row is unlikely to complete an
> implementation stage — prefer stepping up a row, or use a cloud provider.

#### Ollama Cloud — hosted models, your key

[Ollama Cloud](https://ollama.com) hosts larger models than most local boxes can
run. Goose's native `ollama` provider **cannot authenticate** against it (it
sends no auth header and the host returns `401`), so Ollama Cloud is driven
through Goose's **OpenAI-compatible** provider instead:

```bash
MODELS=openai/kimi-k2.7-code
OPENAI_HOST=https://ollama.com
OPENAI_BASE_PATH=v1/chat/completions
OPENAI_API_KEY=<your-ollama-cloud-key>
```

> `kimi-k2.7-code` is the recommended model here — it handles the agent's
> tool-calling loop reliably. Model availability depends on your Ollama Cloud
> plan; other options include `qwen3-coder:480b`, `gpt-oss:120b`, and
> `gpt-oss:20b`. A `403 … requires a subscription` at run time means the chosen
> model is not on your plan.

#### Anthropic — Claude models, your key

```bash
MODELS=anthropic/claude-sonnet-4-6
ANTHROPIC_API_KEY=sk-ant-...
```

Billing is per-token against your Anthropic API key (Console pay-per-token).

#### Gemini — Google models, your key

Goose reaches Gemini through its **`google`** provider:

```bash
MODELS=google/gemini-2.0-flash
GOOGLE_API_KEY=...
```

Billing is per-token against your Google AI API key.

### Goose authentication

Goose needs **no interactive auth and no credentials volume** — it is
bring-your-own-key. List the models in `MODELS` and set the matching variables
from [Connection options](#connection-options) in the gateway's environment and
the key authenticates every run. For local Ollama there is no key at all.

There is nothing to seed once: the gateway rewrites the tracker MCP config
before every run (the endpoint is stage-scoped, so it differs per stage), and the
provider credentials are read straight from the environment.

### Goose settings

| Var                               | Default | Notes                                                                                                                                       |
| --------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOSE_DEFAULT_EXTENSION_TIMEOUT` | `1800`  | Seconds one shell command of the agent may run before Goose stops it.                                                                       |
| `GOOSE_STOP_HOOK_BLOCK_CAP`       | `3`     | How many times an agent that tries to stop without submitting its result is sent back to submit it. Each reminder uses a turn.              |

### Goose in chat

In the [chat stage](#the-chat-stage) Goose keeps its tools, including the shell;
see [Agent chat → For administrators](./agent-chat.md#for-administrators). It runs every stage
with `--no-session`, so it leaves no transcript.

### Goose compose snippet

```yaml
services:
    gateway-goose:
        image: ghcr.io/bitmaster-sk/rurdesk/gateway-goose:latest
        restart: unless-stopped
        environment:
            TRACKER_URL: http://rurdesk:1000
            GATEWAY_TO_TRACKER_TOKEN: "" # CHANGE ME (Admin → agent user → Agent credentials)
            TRACKER_TO_GATEWAY_TOKEN: "" # CHANGE ME (… → Register gateway)
            LISTEN_PORT: "9090"
            LOG_LEVEL: info
            # --- models: list the ones this gateway allows, see "Goose models" ---
            MODELS: ollama/qwen3-coder:30b
            # MODELS: ollama/qwen3-coder:30b,openai/kimi-k2.7-code,anthropic/claude-sonnet-4-6
            # MAX_TURNS_LIMIT: "1000"
            # --- provider credentials: set those of every provider in MODELS ---
            # Ollama local (zero cloud keys):
            OLLAMA_HOST: http://host.docker.internal:11434
            # Ollama Cloud:
            # OPENAI_HOST: https://ollama.com
            # OPENAI_BASE_PATH: v1/chat/completions
            # OPENAI_API_KEY: ""
            # Anthropic:
            # ANTHROPIC_API_KEY: ""
            # Gemini:
            # GOOGLE_API_KEY: ""
        volumes:
            - gateway-goose-workspace:/worktrees
            - gateway-goose-state:/var/lib/gateway
        depends_on:
            - rurdesk
        networks:
            rurdesk_network:

volumes:
    gateway-goose-workspace:
    gateway-goose-state:
```

### Checking Goose

- A stage logs `starting goose` followed by structured `goose stream` records.
- An authentication error means a provider credential is missing or wrong.
  Check that the provider of the model matches the variables you set:
  `OLLAMA_HOST` for local Ollama, `OPENAI_*` for Ollama Cloud,
  `ANTHROPIC_API_KEY` / `GOOGLE_API_KEY` for Anthropic / Gemini.

## Claude Code

The Claude Code gateway drives Anthropic's
[Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI, unmodified. It
runs only Claude models, on one of two accounts:

| Account                                                            | Use it for                                    | Billing                          |
| ------------------------------------------------------------------ | --------------------------------------------- | -------------------------------- |
| [Claude Console API key](#claude-code-api-key) (recommended)       | Any agent, and every agent that people share  | Per token, to the Console organization |
| [Your own Claude subscription](#claude-subscription)               | An agent that only you use                    | Counts against your plan's limits |

The runs count against the rate limits of that account; when one is hit, the
stage fails with `provider_rate_limited`.

The image pins the CLI version, so an upstream release cannot change the
agent's behaviour under you.

### Claude Code models

Each `MODELS` entry is a model name as the CLI accepts it, without a provider:
an alias such as `sonnet`, `opus` or `haiku`, or a full model id such as
`claude-sonnet-5-5`.

An alias follows the CLI in the image, so a CLI bump can move it to a newer
model. With CLI 2.1.332, `sonnet` is `claude-sonnet-5-5` and `opus` is
`claude-opus-5-5`. A full model id pins the model. Agents, stages and chats
store the name from `MODELS`, so if you swap an alias for a full id, every saved
choice of the alias falls back to `MODEL_DEFAULT`.

```bash
MODELS=sonnet,opus,haiku
MODEL_DEFAULT=sonnet   # optional; the first entry otherwise
```

Claude Code gets the [thinking effort](#thinking-effort) as `--effort`, and the
gateway reports all its models as thinking.

### Claude Code API key

Create an API key for the gateway in the
[Claude Console](https://platform.claude.com) under **API Keys**. Choose how
long it stays valid and the workspace it belongs to, so the agent's usage and
limits are kept apart from the rest of the organization. A key that belongs to
no workspace fails every stage with
`400 This API key is not scoped to a workspace`. The Console organization pays
for every token the agent uses.

Put the key into the gateway's environment under this name:

```bash
CLAUDE_CODE_OAUTH_TOKEN=<api key>
```

Do not set `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`: the gateway removes
them before the agent starts, so the key above is the only credential the
agent sees.

Without the variable, the CLI uses a login stored in the
[credentials volume](#claude-code-credentials-volume). To store one, open the
CLI in the gateway container once and run `/login`:

```bash
docker compose exec -it gateway-claude claude
```

Sign in with your Console account. With neither a key nor a login, every stage
fails with an authentication error. When the key expires,
the stages fail the same way until you set a new one.

> Treat the key and the volume like a password: whoever has them runs Claude
> at your Console organization's expense. Revoke a leaked key in the Console.

### Claude subscription

If you alone use the agent, the gateway can run on your own paid Claude
subscription (Pro, Max or Ultra) instead of an API key.

> **Anthropic's terms apply, and following them is your responsibility.** Your use
> of a Claude subscription is governed by your agreement with Anthropic, not by
> RuRdesk. Read these before you set it up, they can change at any time:
>
> - [Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
> - [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms)
> - [Usage Policy](https://www.anthropic.com/legal/aup)
>
> RuRdesk is not affiliated with Anthropic and this page is not legal advice. The
> authors of RuRdesk accept no liability for use that breaks Anthropic's terms or
> for its consequences, such as a suspended account, lost access or charges. If you
> are not sure that your use is allowed, use a
> [Console API key](#claude-code-api-key).

**Only for yourself.** Anthropic does not allow requests of other people to run on
your subscription, nor sharing your account. Everybody who can assign a task to the
agent, continue its run or chat with it uses your subscription. RuRdesk does not check
this. As soon as anybody else uses the agent, switch it to a Console API key.

To set it up, create a token on your own computer with Claude Code installed, and
sign in with your subscription when the browser opens:

```bash
claude setup-token
```

Put the token into the gateway's environment and recreate the container
(`docker compose up -d gateway-claude`; a plain `restart` does not read the new value):

```bash
CLAUDE_CODE_OAUTH_TOKEN=<token from claude setup-token>
```

Keep in mind:

- **Limits.** The agent uses the same plan limits as your own work with Claude.
  Anthropic sets them for ordinary, individual use, so an agent that runs all
  day may exhaust them.
- **Cost.** The cost shown in the tracker is the price of the same tokens on an
  API key, not what you pay for the subscription.
- **The token.** It is valid for one year and the agent's shell can read it. Treat
  it like a password and never commit it.

### Claude Code credentials volume

The Claude Code gateway needs a third volume, mounted at **`/root/.claude`**.
The CLI keeps its state there: the stored login, its settings and the
transcript of every stage. Without the volume a recreated container loses
them, and a gateway that signs in with `/login` has to sign in again. Chat
turns leave no transcript there, see [Claude Code in chat](#claude-code-in-chat).

### Claude Code settings

| Var                       | Default      | Notes                                                                                                   |
| ------------------------- | ------------ | ------------------------------------------------------------------------------------------------------- |
| `BASH_DEFAULT_TIMEOUT_MS` | `1800000`    | Milliseconds one shell command of the agent may run when the agent sets no timeout of its own.          |
| `BASH_MAX_TIMEOUT_MS`     | `1800000`    | Longest timeout, in milliseconds, the agent may set for one shell command.                              |
| `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` | `3` | How many times an agent that tries to stop without submitting its result is sent back to submit it. Each reminder uses a turn. |
| `CLAUDE_THINKING_DISPLAY` | `summarized` | How the agent's thinking is streamed to [Live thinking](#live-thinking), see below.                     |

The agent runs with `--include-partial-messages` and
`--thinking-display summarized`, so it streams thinking fragments; the text is
the API's **summarised** thinking, not the raw chain of thought.
`CLAUDE_THINKING_DISPLAY` sets the display value: unset means `summarized`;
`summarized` or `omitted` is passed as is; **empty** omits the flag, for
example when a Claude Code version rejects it. Any other value stops the
gateway at startup with an error. These flags are re-tested on every bump of
the pinned CLI version.

Claude Code adds no `Co-Authored-By` line to commits: the gateway passes empty
`attribution` settings, which come before the settings files of the repository
and the user.

While the agent has `Bash`, Claude Code offers no `Grep` and `Glob`, so in the
stages the agent searches with `rg`, which the image holds.

### Claude Code in chat

In the [chat stage](#the-chat-stage) the agent is read-only **by instruction
only**, as with Goose:

- It runs with `--tools Read,Bash,WebSearch,WebFetch`, an allow-list of built-in
  tools, so no built-in that edits files or starts subagents is offered;
  `--disallowedTools Write,Edit,NotebookEdit,Task` denies them again. MCP tools
  are not built-ins and stay callable.
- `Bash` is there so the agent can download [task attachments](../using-the-tracker/features.md#mcp-server)
  with `curl`; it also searches the code with `rg`, since the CLI offers no
  `Grep` and `Glob` next to `Bash`. The prompt forbids mutating commands, but
  nothing enforces it: the agent has a shell on the gateway host.
- The web tools and `curl` can carry data out, and a page the agent fetches can
  carry instructions. The shell also reaches the gateway's environment, and
  files it writes outside the worktree (hooks, settings) stay for later stages.
- `Read` and the shell can read any file the gateway process can read, not
  only the worktree. See [Agent chat → For administrators](./agent-chat.md#for-administrators).
- It runs with `--no-session-persistence`, so the CLI writes no session file
  under `~/.claude/projects`.

### Claude Code compose snippet

```yaml
services:
    gateway-claude:
        image: ghcr.io/bitmaster-sk/rurdesk/gateway-claude:latest
        restart: unless-stopped
        environment:
            TRACKER_URL: http://rurdesk:1000
            GATEWAY_TO_TRACKER_TOKEN: "" # CHANGE ME (Admin → agent user → Agent credentials)
            TRACKER_TO_GATEWAY_TOKEN: "" # CHANGE ME (… → Register gateway)
            LISTEN_PORT: "9090"
            LOG_LEVEL: info
            MODELS: sonnet,opus,haiku
            # MAX_TURNS_LIMIT: "1000"
            CLAUDE_CODE_OAUTH_TOKEN: "" # CHANGE ME (Console API key, or your own subscription token)
        volumes:
            - gateway-claude-workspace:/worktrees
            - gateway-claude-state:/var/lib/gateway
            - gateway-claude-creds:/root/.claude
        depends_on:
            - rurdesk
        networks:
            rurdesk_network:

volumes:
    gateway-claude-workspace:
    gateway-claude-state:
    gateway-claude-creds:
```

To sign in with `/login` instead of the key, leave `CLAUDE_CODE_OAUTH_TOKEN`
out, see [Claude Code API key](#claude-code-api-key).

### Checking Claude Code

- A stage logs `starting claude code` followed by `agent event` records.
- An authentication error means the key is missing, expired or revoked. Check
  `CLAUDE_CODE_OAUTH_TOKEN`, or the stored login if you signed in with
  `/login`; an expired or revoked key needs a new one from the Console, a
  subscription token a new one from `claude setup-token`.
- `400 This API key is not scoped to a workspace` means the key belongs to no
  workspace; create one in a workspace.

---
title: Upgrading
description: What to change when you move to a new release, version by version.
---

# Upgrading

Most releases need nothing beyond pulling the new images, see
[Updating](./installation.md#updating). This page lists the releases that need
more. Go through every section between your current version and the one you
move to, oldest first.

Update the tracker first, then every gateway. A gateway older than the tracker does
not know the work added in the new release.

## Upgrading to 1.10.0

This release closes a security hole present in all versions up to 1.9.0: without an
account it was possible to list the names and e-mail addresses of all users.
Session tokens and API keys have a new format and the old ones stop working.
Everybody signs in again, and every gateway and MCP client needs a new key.

1. Let running agent work finish, or cancel it, and stop every gateway. Unlike in
   other releases, a run in progress does not survive this tracker update: the
   gateway could not hand over its result with the old token.
2. Update the tracker.
3. Recommended: before anybody signs in, empty the tracker's Redis database with
   `FLUSHDB`, run only against the database set in `CACHE_DB`. It holds only
   short-lived data (sessions, caches, rate limits, sign-ins in progress), and older
   versions could leave raw tokens there without an expiry.
4. For every agent, open its credentials in **Admin → Users**, click **Regenerate
   token**, set the new value as the gateway's `GATEWAY_TO_TRACKER_TOKEN` and start
   the gateway.
5. Every user clicks **Regenerate** on their [API keys](../using-the-tracker/api-keys.md)
   in **User settings** and puts the new values into their MCP clients.

Update every gateway too. An older one cannot
[build reports with an agent](../using-the-tracker/reports.md#building-a-report-with-an-agent):
the message in the report ends with an error. Its other work runs as before.

New API keys start with `rak_`. A client that still gets `401` after the update has
a key without that prefix.

The tracker now asks every gateway at `/health` and shows an agent whose gateway does
not answer as [Offline](../agentic-workflow/agents-overview.md#offline-agents). Every
released gateway has that endpoint. When a proxy in front of a gateway lets through only
`/event`, allow `/health` too, otherwise a working agent shows as offline.

The tracker now records when the work on a task started and when the task was closed, for
[reports](../using-the-tracker/reports.md#closed-tasks-and-how-long-they-take). The update
fills in the older times from the history of tasks. On a large installation it takes longer, so
do it outside busy hours.

Open the project settings and check the default state, the default severity and the automatic
state changes of the agent. In older versions they lost their value when you edited one of the
built-in states or severities. Pick the missing ones again; the update cannot restore them.

### Returning to 1.9.0 and updating again

Version 1.9.0 does not record when tasks start and close. If you return to it and later update
again, those times would be missing or wrong. Let the tracker fill them in from the history once
more: with the new image in place, and before the new tracker starts, run

```bash
docker compose stop rurdesk
docker compose run --rm rurdesk sh -c 'goose -dir /app/migrations postgres "host=$DATABASE_HOST user=$DATABASE_USER password=$DATABASE_PASSWORD dbname=$DATABASE_NAME sslmode=disable" down-to 20261230120000'
docker compose up -d
```

Only the recorded times are deleted, and the start of the tracker fills them in again. Times that
the history does not prove are lost.

## Upgrading to 1.9.0

The agent's MCP client no longer signs in with the agent's API token. The tracker
makes a [run token](../agentic-workflow/gateway.md#the-run-token) for every stage
attempt and sends it to the gateway. Update the tracker first, then every
gateway. A 1.9.0 gateway fails every stage of an older tracker with
`tracker_missing_run_token`, because that tracker sends no run token.

Comments on a task no longer start the agent. People send them with **Send to
agent** in the bar above the comment editor, and the agent gets only the
comments its last attempt has not seen.

The **Move** button of a wiki page and its dialog are gone. Pick the parent in
the editor, or drag the page in the tree.

## Upgrading to 1.8.0

E-mail addresses are now stored in lower case and compared without regard to
case. The upgrade converts the existing addresses. When two accounts differ only
in the case of their address (`Jan@example.com` and `jan@example.com`), both stay
unchanged and each signs in only with its exact address. Give one of them another
address in **Admin → Users**.

`MCP_PUBLIC_BASE_URL` is renamed to `PUBLIC_BASE_URL`. The old name keeps
working, so nothing breaks; rename it when convenient. Unlike the old name, the
new one must be an address without a path, otherwise the tracker does not start.
See [Public URL](./configuration.md#public-url).

## Upgrading to 1.7.0

An agent can write the release notes of a version. That needs a gateway of the
same version: an older gateway refuses it with the error `tracker_missing_repo`.
Update the tracker and every gateway together. Development work runs on either
gateway.

A `#123` typed in a wiki page is no longer turned into a link to a task. Task
links are now picked with `#` and stored as Markdown links that carry their
project, see [task references](../using-the-tracker/features.md#task-references).
The text of older pages stays as it was, so to make an old `#123` clickable
again, delete it and pick the task from the `#` suggestions.

## Upgrading to 1.6.0

The gateway now takes the repository, the base branch and the git token of a
run from the project's [git integration](../using-the-tracker/git-integration.md),
not from its own environment. It also needs the list of models it allows, which
replaces the single provider and model.

Update the tracker and every gateway together. A 1.6.0 gateway fails every stage
of an older tracker with `tracker_missing_repo`, because that tracker does not
send the repository.

1. Add a git integration to every project the agent works on, and give its token
   the [scopes](../using-the-tracker/git-integration.md#token-scopes) for both
   pull requests and pushing. To keep branching from something other than the
   default branch, set **Base branch** to the value of `REPO_BRANCH_BASE`.
2. Remove `REPO_URL`, `GIT_ACCESS_TOKEN` and `REPO_BRANCH_BASE` from the
   gateway's environment. The gateway ignores them and logs a warning while they
   are set.
3. Replace `GOOSE_PROVIDER` and `GOOSE_MODEL` with
   [`MODELS`](../agentic-workflow/gateway.md#models), written as
   `provider/model`. A gateway that ran `GOOSE_PROVIDER=ollama` with
   `GOOSE_MODEL=qwen3-coder:30b` now sets `MODELS=ollama/qwen3-coder:30b`. List
   more entries to offer more models, and set `MODEL_DEFAULT` when the first one
   should not be the default. The gateway refuses to start without `MODELS`.
4. Start the gateway. It deletes the old clone (`/worktrees/<repository>`), whose
   git config held the token. Open runs continue on their branch on the remote.

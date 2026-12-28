---
title: User Management
description: Accounts, the global admin role, agents, agent credentials, teams, and project roles.
---

# User Management

Two permission layers exist side by side:

| Layer            | Scope          | Values                        |
| ---------------- | -------------- | ----------------------------- |
| **Global admin** | Whole instance | `admin` flag on a user        |
| **Project role** | One project    | `viewer` · `member` · `owner` |

## Accounts & first run

Public registration at **`/register`** is a **one-time bootstrap**: the first
ever account created on the instance **automatically becomes the global
admin**, and the endpoint closes permanently afterwards. Every further account
— human or agent — is created by an admin from the UI. Opening `/register` on an
already-bootstrapped instance shows a "Registration is closed" notice — ask
your admin for an account instead.

Users log in at **`/login`** with their e-mail, in any mix of upper and lower
case. A session lasts **24 hours** by default; ticking
**Stay signed in for 30 days** on the login form issues a session that lasts
**30 days** instead. Either way the session ends immediately on logout, on a
password change (all other sessions), and on an admin-flag change, when the
account is disabled, or when it is deleted.

Avatars are generated from the user's initials on a colour they pick in their
profile — nothing is fetched from a third party. An administrator can override
the initials (up to 2 characters, shown uppercase) when creating or editing a
user; when left empty, the initials are derived from the name.

![Login screen](../../site/assets/img/login.png)

## The admin area

Admins get an **Administration** page (**Users** in the Administration group of
the user menu at the bottom of the left menu, `/admin/users`) with two panels: a **Users** list of every account on the
instance — humans and agents — and a **Teams** panel (see [Teams](#teams)).

![Admin user list](../../site/assets/img/admin-users.png)

From the Users panel an admin can:

- **Create human users** — name, e-mail, password, optional **admin** flag,
  and optionally assign them straight to a project with a role.
- **Create agents** — see below.
- **Set a new password** for a human user in the edit dialog — the user is
  signed out everywhere and signs in with the new password.
- **Promote / demote admins** — the **last admin can never be demoted or
  deleted** (guarded server-side), and **agents can never be admins**.
- **Mark a break-glass account** — an active admin with a password and no SSO
  identity keeps signing in with the password while
  [single sign-on is enforced](./sso.md#enforcing-sso). The **Break-glass** label
  marks it in the list. Demoting or disabling the account clears the flag.
- **Disable / enable users and agents** — see [Disabling accounts](#disabling-accounts).
- **Delete users** — refused while the user has agent activity (runs,
  provenance records) or has created or edited tasks, so history stays
  attributable. Disable such accounts instead. [Agent chat](../agentic-workflow/agent-chat.md)
  conversations do not count as agent activity: they are private to their owner
  and are deleted together with the user, runs and all.

> Changing a user's admin flag, disabling or deleting a user **invalidates their
> active sessions** immediately — no stale privileges survive.

### Disabling accounts

Disabling keeps the account and all its history but takes it out of use:

- A disabled user **cannot sign in**, and a disabled agent's **API tokens stop
  working**.
- Disabling an agent **cancels its unfinished runs**, and it can no longer be
  assigned to a task.
- A disabled account **cannot be assigned** a task (in the UI, the API or over
  MCP), is not suggested for **@mentions**, and is not offered when adding
  participants, project members or team members. Tasks already assigned to
  it keep the assignment until someone changes it.
- It **receives no notifications**, and new direct messages to it are refused.
  The existing conversation stays readable.
- Its comments, messages and avatars stay, shown greyed out and marked
  **Disabled** wherever the account appears. In the user list the row is muted
  with a **Disabled** label.

An admin cannot disable their own account, the last active admin, or the last
active owner of a project (the error names the project — give someone else the
owner role first). **Enabling** the account again restores sign-in and API
tokens; cancelled runs are not restarted.

![Create user dialog](../../site/assets/img/create-user-dialog.png)

## Agents

An **agent** is a non-human account that an [agent gateway](./gateway.md) acts
as. Agents are created from the same dialog with the **Agent** toggle:

- The e-mail is synthesized (`agent-<name>@agents.local`, domain configurable via
  `AGENT_EMAIL_DOMAIN`) and the password is random and discarded — **an agent can
  never log in interactively**.
- A **default API token is minted on creation** and shown **once** — copy it
  right away; it becomes the gateway's `GATEWAY_TO_TRACKER_TOKEN`.
- The **Tracker → Gateway token** (`TRACKER_TO_GATEWAY_TOKEN`, the secret the
  tracker presents when it calls the gateway) is likewise displayed **only at
  the moment it is created or regenerated** — copy it then; it can never be read
  back, only replaced.
- Agents can be project members or viewers, but **never project owners** and
  never admins.

### Agent credentials

API tokens are **agent-only**. The admin user list has a credentials dialog per
agent (Gateway → Tracker tokens and the Tracker → Gateway token):

- **List** keys (name, created date — never the raw key)
- **Create** a named key when the agent has none — raw value shown once
- **Revoke** keys immediately

Both directions are **shown once, at creation time only** — the Gateway →
Tracker key when it is created or regenerated, the Tracker → Gateway token when
the gateway is registered or its token regenerated. Neither can be read back
later; a lost value must be regenerated, which invalidates the old one.

Rotation:

- **Gateway → Tracker**: an agent has one token, and regenerating it ends the old
  one immediately. Let running work finish, click **Regenerate token**, set the new
  value as the gateway's `GATEWAY_TO_TRACKER_TOKEN` and restart the gateway.
- **Tracker → Gateway**: regenerating replaces the token immediately, so update
  the gateway's `TRACKER_TO_GATEWAY_TOKEN` and restart it right after —
  webhook calls fail signature verification in between.

![Agent credentials dialog](../../site/assets/img/agent-keys.png)

## Teams

A **team** is an instance-wide group of users, managed **only by admins** in the
**Teams** panel of the admin page. There are no invitations or self-service team
creation — an admin owns the whole lifecycle:

- **Create / edit / delete** a team (name + color).
- **Add members** by dragging users from the Users panel onto a team (or via the
  team's add-member control); **remove members** from the team's roster.

Teams exist to grant several users the same project role in one step: an owner
attaches a team to a project (see below) and every member inherits that role.
**Deleting a team removes the project access it granted** to its members.

![Admin teams panel](../../site/assets/img/admin-teams.png)

## Project roles

Membership is managed per project in **Project settings → Members** by a
project **owner**. The owner adds **individual users** or attaches an
**existing team** (created by an admin), each with a role. A user's effective
role is the **highest** of their direct assignment and any team they belong to.
Owners manage a project's membership — they do **not** create or edit the teams
themselves; that stays in the [admin Teams panel](#teams).

| Capability                               | viewer | member | owner |
| ---------------------------------------- | :----: | :----: | :---: |
| See the project, tasks, views            |   ✔    |   ✔    |   ✔   |
| Create / edit tasks, log time, relations |        |   ✔    |   ✔   |
| Read git integrations, MR diffs          |        |   ✔    |   ✔   |
| Manage project members & team access     |        |        |   ✔   |
| Manage git integrations                  |        |        |   ✔   |
| Manage agent gateways & agent settings   |        |        |   ✔   |

> **Time entries.** A time entry can be edited or removed only by its author, or
> by a project **owner** (who may correct or clean up any member's entries). A
> **viewer cannot edit even their own entries** — logging or changing time
> requires project write access.

![Project members](../../site/assets/img/project-members.png)

## Next steps

- [Agents](./agents.md) — wire an agent to a gateway and run the agent workflow
- [Git integration](./git-integration.md) — connect repositories to a project

# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Breaking changes

- **Everybody signs in again** — sessions from before the update are not accepted.
- **Old API keys stop working** — regenerate the token of every agent and set it as the
  gateway's `GATEWAY_TO_TRACKER_TOKEN`, and regenerate personal API keys used by MCP
  clients. Finish running agent work and stop the gateways before you update the tracker.
  The steps are in [Upgrading](https://rurdesk.com/docs/upgrading.html).

### Added

- **Relations in the task detail** — a panel lists the parent, children, scheduling and
  other relations, and adds and removes them. A related task can be created right there.
  The path of parent tasks is above the title.
- **Relations in the history** — an added or removed relation is an entry on both tasks.
- **Project settings on a phone** — an overview of sections with a summary each, and every
  section on its own screen and address (`/project/:id/settings/tags`). Tables become lists,
  so editing, deleting and reordering are no longer cut off.
- **Agent tools and test databases** — declare tools, Debian packages, variables and
  databases in `agent-environment.toml` in the gateway's state volume. The gateway installs
  them when it starts, runs the databases during the implementation stage, and the agent
  finds them ready. A repository can have its own file. Without a file nothing changes.
- **Agents page** — Agents in the menu lists the agents of all your projects with their
  state (Failed, Needs you, Working, Queued, Idle), current work with its run time, and the
  number of queued runs. Failed and waiting tasks tell the reason and what to do about it;
  more of them are behind "+n more". The list can be filtered by state. The state counts
  all work of the agent; work you may not see is only marked as private, and an agent that
  waits for somebody else shows Needs others.
- **Live agents** — the Agents page follows changes without a reload, and Agents in the menu
  shows on every page how many of them failed or need you, with details in a tooltip. Your own
  agent chat is listed with its name and a link while the agent answers.
- **Offline agents** — the tracker checks every gateway each 30 seconds. An agent whose gateway
  fails three checks in a row shows as Offline, with a message above the list that tells since
  when, and counts in the number in the menu. A proxy in front of a gateway must let `/health`
  through.
- **Agent activity** — Activity on the Agents page opens a panel with the latest events of
  the agents from all your projects: started and finished stages, waiting, failures, steps
  of people and pull requests. New events appear by themselves, and the list can be filtered
  by agent.
- **Agent runs** — Runs next to the Agents page lists the active and finished runs of all your
  projects with their state, stage, time and cost, and follows changes by itself. Filters by
  agent, project, state and kind are in the address, so a link opens the same list. J and K
  move between the runs and Enter opens one.
- **Thinking effort in Agent chat** — pick it when you start a conversation or later in the
  header. Its default comes from the agent, and the form shows which one applies.
- **Default effort of an agent** — one effort for everything the agent does, with optional
  different ones per stage, for release notes and for chat. It is set in the agent's edit
  dialog after its gateway signs in, no longer when the agent is created.
- **Default model in Rurdesk** — choose the model an agent runs on when nobody picks one, in
  the agent's edit dialog, without changing `MODEL_DEFAULT` and restarting the gateway.
- **`admin sync-models`** — refreshes the list of AI models and their thinking efforts from
  models.dev, or from a downloaded file, without an update of Rurdesk.
- **Reports** — Reports in the project menu show tasks and tracked time as numbers, charts
  and tables that the server computes each time. Start with an empty report or with common
  content, filter it, save the filters, share it with the project, and print it or save it
  as a PDF. The filters are in the address, so a link opens the same data.
- **Report editor** — add, change, move and delete the blocks of a report and choose its
  filters. The settings of a block show a preview of its data. A report shared by somebody
  else can be saved as your own copy, and a change made by two people at once is never
  overwritten without asking.
- **Reports with an agent** — tell an agent in a panel beside the report what it should
  show. The agent asks when something is not clear and puts a draft with its data into the
  editor; you change it, take it back or save it. Only you see the dialogue. It needs
  gateways of this version.
- **Closed tasks, lead time and cycle time in reports** — count tasks by the week they were
  closed and see how long they took as an average, a median or the time of 85% of tasks. Older
  times are filled in from the history of tasks; a note below the block tells how many closed
  tasks are counted. Before you return to an older version and update again, read
  [Upgrading](https://rurdesk.com/docs/upgrading.html).

### Changed

- **Claude subscription in the Claude Code gateway** — the documentation describes how to run
  an agent that only you use on your own Claude subscription, and which Anthropic terms
  apply. Agents that people share still need a Claude Console API key.
- **Only the efforts a model has** — stages, release notes and chat offer the levels of the
  chosen model. A level set in the agent or the run that the model does not have is no
  longer sent; the model decides and the form says so. This affects **Max** on models
  without it, such as `gpt-5.5` or `gemini-3.7-flash`, which Goose used to run on their
  highest level. `anthropic/claude-opus-4-5` with **Max** now runs in Goose without
  thinking. Check the efforts of your agents after the update.
- **Efforts apply on Ollama Cloud** — Goose ignored the effort of models such as glm or
  deepseek there. After you update the gateway, efforts you have already set take effect
  and change the length, cost and quality of the runs. Update the tracker first.
- **Default efforts belong to the agent** — **Admin → Settings → Agents and AI** has turn
  limits only, because agents differ in their models and efforts. The update deletes the
  efforts set there; set them in the agents.
- **Failed agent stage** — the banner shows what the error means and what to do about it
  together with the raw message, not just the message.
- **New task in a dialog** — a new or cloned task opens in a dialog instead of its own
  page, and you stay where you were after creating it. `/project/:id/issue/0` still works
  and opens the dialog.
- **Live relations** — the table, the Gantt and the task detail follow relations that others
  add or remove.
- **Whole tool calls in thinking** — a shell command shows whole, every line of it, up to
  16 KB (`THINKING_COMMAND_MAX_KB`); `WebFetch` shows its URL, `WebSearch` its query and
  MCP tools their arguments, in both agents. The gateway masks the values of its
  `*_TOKEN`, `*_KEY`, `*_SECRET` and `*_PASSWORD` variables before it cuts a long call,
  and sends thinking in batches of at most 256 KB (`THINKING_BATCH_MAX_KB`).
- **Unsubmitted results in Claude Code** — when the tracker refuses the agent's result, or the
  agent stops without submitting one, the Claude Code gateway sends it back up to three times
  (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`) and then fails the stage at once, as the Goose gateway
  does. Until now such a stage could wait for the inactivity check.
- **Stop in Agent chat** — also takes back a message that still waits in the queue.
- **Arrow keys in open selects** — keys pressed in an open select no longer move the selection
  in the task list or on the board.
- **Icon of Agent chat** — it is now a chat bubble; the robot belongs to the new Agents page.

### Removed

- **`GET /api/private/project/:idProject/agent/runs`** — returns 404. Use
  `GET /api/private/agent/runs?idProject=…&view=active` or `view=finished`, which returns
  pages (`items`, `nextCursor`).

### Fixed

- **Editing a built-in state or severity** — the project lost its default state or severity and the
  agent its automatic state changes. They now follow the edit. What an earlier edit has already
  lost is not restored: pick it again in the project settings.
- **Automatic state changes that failed to load** — the panel of the project settings broke
  the page. It now stays empty next to the error message.
- **Going from task to task** — the activity feed and the quality panel kept the content of
  the previous task when a link led from one task to another in the same project.
- **Own comments from elsewhere** — a comment you add to a task over MCP, on another device
  or in another tab shows in the open task at once, and so does the comment left by
  rejecting a wiki proposal. A comment that arrives while the task loads no longer shows
  twice.
- **Task comments in a direct chat** — a comment of the other person on a task no longer
  shows up in your open direct chat with them.
- **Time entries with a time zone offset** — an entry added or edited over the API or MCP
  with an offset such as `+02:00` was stored shifted by that offset. Times are now converted
  to UTC. Entries stored before the update are not corrected.

### Security

- **Signing in without an account** — the API accepted the name of a Redis record in place
  of a session token. Without an account it was possible to list the names and e-mail
  addresses of all users. All versions up to 1.9.0 are affected, so update. A token is now
  recognised only by its prefix: `rat_` for a session, `rak_` for an API key and `rdr_` for
  an agent run.
- **Session tokens are not stored** — Redis holds only their hash.
- **Only a person can approve a stage** — the API accepted an agent's API token or run
  token on the requests that control a run. It now answers 403 to an agent that tries to
  approve, cancel, continue or restart a run, send feedback to it, change its stage
  settings or workflow length, or call `assign-agent`. A script that does this with an
  agent's token needs a person's API token instead. An agent with the member role can
  still change a task's assignee, which stops the current stage or continues a failed or
  cancelled run, and delete a task together with its run.
- **Run history names the agent** — a run continued by an agent that assigned the task is
  recorded as continued by an agent, not by a person.

### Database

| Migration                         | Purpose                                         |
| --------------------------------- | ----------------------------------------------- |
| `20261230120000_agent_report.sql` | dialogues with an agent about a report, drafts  |

Applied automatically on startup. Rolling back requires `goose down`, which deletes the
dialogues about reports; the saved reports stay. Removing the image is not enough.

## [1.9.0] - 2026-12-03

Chat with an agent outside the task workflow, a new side menu, the tracker on phones and
tablets, reply threads on any part of a comment, and comments sent to the agent on
request.

### Highlights

- **Agent chat** — pick an agent, start or pin a conversation, scope it to projects and
  choose the model and effort for it. The agent answers as soon as its gateway takes the
  turn and streams its thinking live; an answer can become a task draft in a project. A
  chat turn reads the conversation's projects through a read-only MCP subset, gets no
  git token and keeps no transcript. Conversations stay private to their owner.
- **Side menu** — the top bar is gone. The side menu holds the project picker
  (<kbd>P</kbd>), the search, notifications, Messages, Agent chat, the timer and the user
  menu, and folds into an icon rail with <kbd>[</kbd>. Wiki, Messages and Agent chat
  share one side panel, and every signed-in page, admin and user settings included, gets
  the menu.
- **Phones and tablets** — phones get a top bar, a bottom bar and the side menu as a
  bottom sheet. Menus, popovers, selects and date pickers open from the bottom, Wiki,
  Messages and Agent chat show either the list or the detail, and the task table becomes
  a list. Tablets get the icon rail, and touch targets are 44px.
- **Reply threads** — select any text of a comment to reply to it. The thread appears
  inline under the referenced line with its own unread count, survives edits to the
  parent and is marked outdated when its text is gone. Agents see and write threads over
  MCP.
- **Send to agent** — comments no longer start the agent. A bar above the comment editor
  shows what the agent waits for and how many comments it has not seen, and offers
  **Send to agent**, **Approve** or **Approve anyway**. The agent gets the unseen comments
  marked `[NEW]`.
- **Assigning an agent continues its run** — a failed or cancelled run continues where
  it stopped instead of starting over, and a run stopped while it waited for a person
  waits again.
- **A run token for every agent run** — the agent's MCP client signs in with a token made
  for each stage attempt and valid at most 24 hours, in issue, release notes and chat
  runs. No agent process inherits the gateway's tokens.
- **Move wiki pages by dragging** — drop a page before, after or into another one, or
  below the tree for the top level. The parent is also picked in the editor and saved
  with the page.

### Breaking changes

- **Comments do not start the agent.** People send them with **Send to agent** in the bar
  above the comment editor.
- **The agent's MCP client signs in with a run token instead of the agent key.** Update
  the tracker before its gateways; a 1.9.0 gateway needs a 1.9.0 tracker.
- **The wiki Move button and its dialog are gone.** Pick the parent in the editor or
  drag the page in the tree.

### Added

- Agent chat at `/agent/conversation` in the private API, its page and its row in the
  side menu, and the read-only `/mcp/chat/http` MCP subset for chat turns.
- `CLAUDE_THINKING_DISPLAY` (`summarized` or `omitted`) on the Claude Code gateway, which
  now streams summarised thinking and tool calls live.
- Anchored reply threads with selected quotes and per-reader read state of tasks. The MCP
  message tools return `anchorText`, `quote` and `idThreadMessage`, and `post_message`
  takes `anchor_quote` and `thread_message_id`.
- The feedback bar above the comment editor and `POST /agent/run/:idRun/feedback`.
- The icon rail of the side menu, remembered apart on desktops and tablets, and the
  project picker with recent projects, search and **New project**.
- Saving a wiki page can change its parent in the same transaction; other users' trees
  reload after a move.
- The image position and total in the attachment lightbox.
- Field validation messages on the login form.
- Tooltips with structured content.

### Changed

- The gateway runs Goose 1.61 and Claude Code 2.1.332. A turn limit reached under Goose
  1.61 is still reported as `turn_limit_exhausted`, and a stage submitted before the
  limit still succeeds.
- Agents sign their commits with their name and e-mail in the tracker, without a
  `Co-Authored-By` line.
- Shell commands of a Claude Code agent may run for 30 minutes, like with Goose.
- Claude Code costs are no longer marked `≈` as an estimate.
- The agent cannot push from outside its run's worktree, and the gateway resets the main
  clone to a clean detached HEAD before each run.
- Cancelling a run stops only the attempts it cancelled, so a newer attempt dispatched
  right after keeps running.
- Messages and Agent chat open as pages, and `/message` opens the chat used last.
- Toasts show at the bottom centre.
- Tablets are touch screens up to 1199px; a narrow window on a notebook keeps the desktop
  layout.

### Fixed

- A time record in the activity feed showed _Unknown_ when its author was not a project
  member.
- Kanban, table and wiki kept showing the previous project after another one was opened.
- Project settings were missing from the menu on pages outside a project.
- Repeated clicks on **Sign in** sent the login request more than once.
- A tooltip stayed behind when its button moved or changed its label.
- Inline code in chat messages filled the whole line.
- Thinking lines of an agent run showed twice when the stored copy raced the stream.
- An API error of Claude Code was reported as success.

### Database

Three migrations, applied automatically on startup:

| Migration                                    | Purpose                                                  |
| -------------------------------------------- | -------------------------------------------------------- |
| `20261116120000_agent_conversation.sql`      | agent chat conversations and the run token of agent runs |
| `20261123120000_anchored_replies.sql`        | anchored reply threads and the read state of tasks       |
| `20261124120000_agent_task_message_seen.sql` | the last comment each agent attempt has seen             |

Rolling back to 1.8.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Update the tracker first, then every gateway. See
[Upgrading](https://rurdesk.com/docs/upgrading.html) for the details.

[1.9.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.8.0...v1.9.0

## [1.8.0] - 2026-11-15

Single sign-on for the commercial build, the change history of every task, bulk edit,
summary tasks in the Gantt, and a thinking effort for each agent stage.

### Highlights

- **Single sign-on** — the commercial image signs people in with their company account
  over OpenID Connect or SAML 2.0 and keeps users in sync over SCIM 2.0. IdP groups map
  to teams and the admin role. Once SSO is enforced, break-glass admin accounts keep a
  password as the way back in. The license key is verified against a public key built
  into the release image.
- **Change history** — the activity feed records every change to the state, severity,
  type, assignee, title, description, estimate, date, points and tags of a task, with
  its author and the old and new value. The **History** chip shows only these entries.
- **Bulk edit** — select tasks in the table or on the Kanban board with the mouse or the
  keyboard and change the state, severity, type, assignee and tags of up to 100 of them
  at once. A review step lists the changes, and every task changes or none does.
- **Summary tasks in the Gantt** — a task with scheduled subtasks takes its dates and
  progress from them, and dragging it moves the whole group. The WBS panel shows the
  tree numbered and indented; rows can be folded, indented, outdented and dragged.
- **Thinking effort** — pick **Low**, **Medium**, **High** or **Max** for each stage, for
  the whole run, on the agent or in the app settings. The gateway passes it to Goose and
  Claude Code. Models without thinking are not offered a choice.
- **Continue keeps the agent's work** — a stage that fails or is cancelled, for example
  on a rate limit, keeps its worktree, so **Continue** resumes the uncommitted changes
  and unpushed commits instead of starting over. **Restart** removes the old run's
  worktree. The agent is told whether it continues an interrupted attempt or revises
  the stage after feedback.
- **Agent run cost** — the run summary and every stage show the cost in USD and the
  tokens split into input, output, cache read and cache write.

### Breaking changes

- **E-mail addresses are stored in lower case** and compared without regard to case.
  The upgrade converts existing addresses. Two accounts that differ only in the case of
  their address stay unchanged and each signs in only with its exact address; give one
  of them another address in **Admin → Users**.
- **The wiki token budget is one setting for the whole instance.** It moved from
  **Project settings → Wiki** to **Admin → Settings → Agents and AI**, and
  `PUT /project/:idProject/wiki/settings` is gone. The upgrade keeps the largest budget
  any project had.
- **Turn limits are set per stage.** `maxTurnsPlan` and `maxTurnsImplement` of an agent
  and the app settings `agent.max_turns_plan` and `agent.max_turns_implement` are
  replaced by a limit for each stage (`agent.max_turns.<stage>`). The upgrade copies the
  planning limit to every stage but implementation.
- **The dates and estimate of a summary task are computed.** `update_issue` and
  `bulk_update_issues` refuse to change them with `SUMMARY_COMPUTED`.
- **The released commercial image ignores `LICENSE_PUBLIC_KEY`** and verifies the key
  against its built-in public key.
- **`stage_execute` no longer carries `previousFailedAttempt`.** It sends `resumedAfter`
  and `isRevision` instead, and Restart sends the new `run_discarded` event.

### Added

- Single sign-on over OpenID Connect and SAML 2.0, SCIM 2.0 provisioning, group mapping
  to teams and the admin role, enforced SSO with break-glass accounts, company sign-in
  on the login page, and SSO details on users and teams. Commercial image only.
- `PUBLIC_BASE_URL`, the address people open in the browser. SSO and SCIM need it.
- `SSO_ENCRYPTION_KEY`, which encrypts the SSO client secret and the SAML certificate
  key. Commercial image only.
- A tool that signs customer license keys.
- **Set a new password** for a user in **Admin → Users**, which signs the user out
  everywhere.
- The change history of a task in the activity feed and at
  `GET /project/:idProject/issue/:idIssuePublic/history`.
- Bulk edit in the table and on the Kanban board, with the shortcuts <kbd>x</kbd>,
  <kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Shift</kbd>+<kbd>X</kbd> and
  <kbd>e</kbd>. The issue batch endpoint can now unassign tasks, refuses agents as
  assignees and notifies people as a single edit does.
- Keyboard navigation on the Kanban board: <kbd>j</kbd>/<kbd>k</kbd>,
  <kbd>h</kbd>/<kbd>l</kbd> and the arrow keys.
- Summary tasks, the WBS outline and `PUT /project/:idProject/issue/:idIssuePublic/parent`.
- Thinking effort per stage, per run, per agent and in the app settings. A gateway with
  Ollama models reports which of them do not think.
- The cost and token breakdown of agent runs. Claude Code costs are marked `≈` as an
  estimate; local models show `—`.
- The `WORKTREE_RETENTION_DAYS` (7) and `UNPUSHED_BRANCH_RETENTION_DAYS` (30) gateway
  settings, and the `worktree_unusable` stage error.
- A copy button on code blocks in every rendered Markdown and in plain wiki code blocks.
- A **Text / Preview** switch in the admin skill editor.
- A **Filter** toggle with **Show archived** in the custom field settings.
- A show/hide toggle on the password field of the login form.

### Changed

- **Admin → Settings** is split into tabs: **General**, **Agents and AI** and **SSO**.
- `MCP_PUBLIC_BASE_URL` is renamed to `PUBLIC_BASE_URL`. The old name still works when
  the new one is unset.
- A failed or cancelled stage keeps its worktree until Restart or retention removes it;
  retention counts from the last stage that used the worktree and also deletes unused
  local agent branches.
- The wiki tree opens over the page on tablets and phones, the wiki editor switches
  between **Write**, **Preview** and **Settings** on narrow screens, and the linked tasks
  panel moves under the article.
- The login page, the profile and password forms and the API key form fit narrow and
  short screens; the API key table scrolls on its own.
- The docs show keyboard shortcuts for Windows/Linux and Mac side by side.

### Fixed

- A task without tracked time showed a bare `0h` next to a hidden _Tracked_ label.
- Saving an unchanged comment edit left the editor open. Task comment edits now show
  **Save** and **Cancel** like chat edits.

### Database

Six migrations, applied automatically on startup:

| Migration                                    | Purpose                                                         |
| -------------------------------------------- | --------------------------------------------------------------- |
| `20261104120000_agent_task_cost.sql`         | token breakdown and cost of agent tasks                         |
| `20261104130000_wiki_global_token_limit.sql` | the wiki token budget as one app setting                        |
| `20261105120000_issue_summary_rollup.sql`    | summary tasks and the values rolled up from their subtasks      |
| `20261107120000_agent_thinking_effort.sql`   | thinking effort, per-stage defaults and models without thinking |
| `20261110120000_sso.sql`                     | SSO, SCIM, break-glass accounts and lower-case e-mail addresses |
| `20261114120000_issue_history.sql`           | the change history of tasks                                     |

Rolling back to 1.7.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Upgrade the tracker and every gateway together. See
[Upgrading](https://rurdesk.com/docs/upgrading.html) for the details.

[1.8.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.7.0...v1.8.0

## [1.7.0] - 2026-11-03

Tags and releases for tasks, task links that work across projects, and users and agents
you can switch off without losing their history.

### Highlights

- **Tags** — project owners manage tags in the project settings. Members put them on
  tasks from the detail, see them in the table and on Kanban cards, filter by them and
  use them over MCP.
- **Releases** — a release turns a tag into a version. A draft collects the closed tasks
  of the tag, the release notes are written by hand or by an agent, and releasing renames
  the tag and moves the open tasks to a new one. The notes live on the release, and the
  Releases page keeps the history.
- **Task links across projects** — typing `#` opens a picker over every project you can
  see. The picked task is stored as a Markdown link, so it works in chats, comments,
  descriptions, wiki pages and release notes. Links to closed tasks are struck through,
  and resting the mouse on a link shows the task.
- **Disable a user or an agent** — an account that has written anything can now be
  disabled instead of deleted. It cannot sign in, its API keys stop working, an agent gets
  no new runs and its running ones are cancelled. Its comments and history stay, shown
  muted. Enabling it again restores everything.
- **Goose 1.56** — the gateway runs Goose v1.56.0, sends an agent that tries to stop
  without submitting its result back to submit it, and reports a rejected provider key
  as `provider_auth_failed`.

### Breaking changes

- **A typed `#123` is no longer a link.** In wiki pages and messages a task link is now
  picked with `#` and stored as a Markdown link with its project. The text of older wiki
  pages stays as it was, so an old `#123` is plain text until it is picked again.
- **Release notes by an agent need a 1.7.0 gateway.** An older gateway refuses the stage
  with `tracker_missing_repo`. Development work runs on either gateway, but update the
  tracker and every gateway together.

### Added

- Per-project task tags with a color, on the task detail, the table, Kanban cards, the
  filters and the MCP tools.
- Releases: the Releases page, release drafts in three steps, a _Release notes_ agent
  stage with the builtin **Release notes style** skill, and _Release a version_ in the
  command palette.
- A task picker on `#` in the wiki editor, comments, descriptions and every chat,
  including chats without a project, and a hover card on task links.
- A **Disable** and **Enable** action in the admin users table, and `isActive` on
  `PATCH /admin/user/:idUser`. Disabling yourself or the last active admin is refused.
- Avatar initials an admin can set when creating or editing a user, shown on every
  avatar.
- The `GOOSE_DEFAULT_EXTENSION_TIMEOUT` (one shell command of the agent, 30 minutes by
  default) and `GOOSE_STOP_HOOK_BLOCK_CAP` gateway settings.

### Changed

- Disabled users are left out of assignee, mention and member pickers, and get no
  notifications or messages.
- The last-owner checks count only active owners, so a disabled owner can be removed or
  demoted while another active owner remains.
- The client runs on Angular 22 without zone.js, and the backend and gateway build with
  Go 1.27.3.

### Fixed

- After logging out and in as another user in the same tab, notices of the previous user
  kept arriving and your own comments showed twice until a reload.
- Editing a task whose assignee has no access to the project failed with 403.
- The confirm popup next to a button at the edge of the screen was cut off.
- The state badge in the task table broke into two lines when the assignee wrapped.
- Screen readers announced the clear button of selects as `UI.CLEAR`.

### Database

Four migrations, applied automatically on startup:

| Migration                            | Purpose                                                     |
| ------------------------------------ | ----------------------------------------------------------- |
| `20261023120000_tag.sql`             | project tags and the tags of each task                      |
| `20261026120000_avatar_initials.sql` | avatar initials of users and of the actor of a notification |
| `20261027120000_release.sql`         | releases, and agent runs that write release notes           |
| `20261029120000_user_is_active.sql`  | the active flag of users                                    |

Rolling back to 1.6.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Upgrade the tracker and every gateway together. See
[Upgrading](https://rurdesk.com/docs/upgrading.html) for the details.

[1.7.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.6.0...v1.7.0

## [1.6.0] - 2026-10-23

One gateway for every project, a model of your choice for every stage, and time entries
you can put on the right day.

### Highlights

- **One gateway for every project** — the tracker sends the repository, the base branch
  and the git token of the project's git integration with every stage. A gateway is no
  longer tied to one repository, and adding a project needs no change in its environment.
- **Model and turn limit per run and stage** — the agent dialog offers the models the
  gateway allows. The run, and each stage on its own, can use a different model and turn
  limit, and a stage can still be changed on the run card until it starts.
- **Stage cards** — the run card shows a summary with the run totals and one card per
  stage, with the tokens, tool calls and duration of all its attempts, the model it ran
  with and its wiki reads.
- **Time entries on the right day** — the manual time entry has a day picker with Today
  and Yesterday, an entry can move to another day from the task activity, and the tracked
  time chart on My page opens its entries to edit or delete them.
- **PlantUML** — ` ```plantuml ` blocks render wherever mermaid diagrams do, through a
  PlantUML server you run next to the tracker.

### Breaking changes

- **The gateway takes the repository from the project's git integration.** `REPO_URL`,
  `GIT_ACCESS_TOKEN` and `REPO_BRANCH_BASE` are ignored and only log a warning. Every
  project the agent works on needs a git integration whose token can open pull requests
  and push branches. A 1.6.0 gateway fails every stage of an older tracker with
  `tracker_missing_repo`, so update the tracker and every gateway together.
- **The gateway needs `MODELS`.** `GOOSE_PROVIDER` and `GOOSE_MODEL` are replaced by
  `MODELS`, a comma-separated list of `provider/model` entries, with an optional
  `MODEL_DEFAULT`. The gateway refuses to start without it and fails a stage that asks
  for a model outside the list with `model_not_allowed`.
- **A project can have only one git integration.**

### Added

- A model and a turn limit for the run and for each stage in the agent dialog and on the
  run card. Turn limits fall back to the agent's planning and implementation limits, then
  to the app settings.
- `MODELS`, `MODEL_DEFAULT` and `MAX_TURNS_LIMIT` gateway settings, reported to the
  tracker at startup.
- A **Base branch** field on the git integration.
- A timeline of the stages of an agent run with a wiki summary, showing the models its
  stages ran with.
- The `plantuml.server_url` app setting and PlantUML rendering in wiki pages, the editor
  preview, task descriptions, comments, replies and chat. Rendered diagrams are cached
  for 7 days.
- Syntax highlighting in the diff viewer.
- A day picker for the manual time entry and a way to move a time entry to another day.
- The tracked time chart on My page draws one row per day with the task number, title and
  day total, and opens its entries to edit or delete them.

### Changed

- Each stage of an agent run is its own card on the run card.
- The tracked total sits next to the Time tracker label instead of in its own field.
- Admin settings and agent skills scroll when they do not fit.
- Wiki page actions wrap below the title on narrow screens.

### Removed

- The `GOOSE_PROVIDER`, `GOOSE_MODEL`, `REPO_URL`, `GIT_ACCESS_TOKEN` and
  `REPO_BRANCH_BASE` gateway settings.

### Fixed

- A run resumed with Continue kept the finish time of its first failure, so the wiki
  tools refused it with 403.
- `complete_stage` with a message but no valid kind failed with 500 after the pull
  request was already open. It now returns 400 with the allowed kinds.
- A time entry ignored the sent `startAt`. A `startAt` in the future is now rejected.
- Admin settings stayed stale in the app until a reload after saving.
- A wiki page title shrank to nothing on narrow screens.

### Database

Two migrations, applied automatically on startup:

| Migration                                            | Purpose                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| `20261017120000_agent_model_selection.sql`           | gateway models and turn limits, the model and turn limit of each task      |
| `20261021120000_git_integration_one_per_project.sql` | one git integration per project and a base branch on integrations and runs |

Rolling back to 1.5.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Upgrade the tracker and every gateway together. Before
starting a gateway, add a git integration to every project its agent works on, replace
`GOOSE_PROVIDER` and `GOOSE_MODEL` with `MODELS`, and remove `REPO_URL`,
`GIT_ACCESS_TOKEN` and `REPO_BRANCH_BASE`. See
[Upgrading](https://rurdesk.com/docs/upgrading.html) for the details.

[1.6.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.5.0...v1.6.0

## [1.5.0] - 2026-10-17

Agents that keep running when something goes wrong, a short workflow for small tasks,
and working Gitea and GitLab pull requests.

### Highlights

- **Short workflow** — a switch in the agent dialog and on the run card skips the design
  and implementation plan stages. The agent brainstorms and goes straight to the pull
  request.
- **Paused runs** — taking a task away from its agent now shows the run as Paused, with
  the reason in a tooltip and an Assign back action. Assigning the agent again resumes
  the run with the dialog's skills and workflow for the stages not yet started.
- **Agents survive restarts and long output** — an API restart no longer fails running
  tasks, a very long output line no longer blocks the gateway, and a `pkill -f` in a task
  no longer kills the agent itself.
- **Gitea and GitLab** — Gitea pull requests show their diff and CI status, and a GitLab
  merge request counts as approved only when a person approved it.

### Breaking changes

- **The `Authorization` header must use the `Bearer` scheme.** The API, MCP, the web app
  and the gateway all send and expect `Authorization: Bearer <token>`. A bare token is
  rejected with 401. Update scripts and MCP clients that send the token without the
  prefix, and deploy the gateway and the API together.
- **`MAX_CONCURRENT` is gone.** Every gateway runs one stage at a time and other tasks
  wait in the tracker's queue. The tracker already sent an agent one task at a time, and
  a value above 1 let goose runs overwrite each other's config. For more throughput, add
  another agent with its own gateway.

### Added

- A short workflow switch in the agent dialog and on the run card.
- Paused agent runs with an Assign back action, resumed from the agent dialog, which is
  prefilled from the run. Paused runs no longer count in the agent's queue.
- A personal API key can suggest wiki changes outside an agent run. The proposal goes
  through the same review and `issue_id` attaches it to a task. Agents still propose only
  from their own implementation run.
- A button in the diff viewer that expands the whole file and collapses back to the
  changes.
- The git integration form fills in the cloud URL for the chosen host and checks that the
  token can reach the repository and open pull requests. Save runs the same check and
  offers Save anyway when it fails.
- `MAX_OUTPUT_LINE_MB` gateway setting (default 4). A longer line of agent output is
  skipped and logged, and the stage keeps running.

### Changed

- The agent prompt is passed on stdin instead of the command line.
- A heartbeat answered with 409 stops the agent, unless it already called
  `complete_stage`.
- Retries of one gateway delivery keep the same `X-Tracker-Event-Id`, so the gateway
  drops repeated deliveries.
- The docs give `https://github.com` as the GitHub base URL.

### Removed

- The `MAX_CONCURRENT` gateway setting.
- The unused `max_concurrent` and `config_json` gateway columns and the unused
  `agent.webhook_event_dedup` table.

### Fixed

- An API restart failed every active agent task. A gateway that still sends heartbeats
  now keeps its task, and the heartbeat sweep still fails tasks whose gateway went quiet.
- An agent output line over the read limit blocked the agent on a full pipe and held the
  gateway slot forever.
- Cancelling an agent could block forever and hold the gateway slot.
- A `pkill -f` with any word from the task also killed the agent.
- An edit to the stage plan could race the scheduler picking the next stage.
- Gitea pull requests showed every file without changes and had no CI label. A warning
  now counts as passed.
- A GitLab merge request showed as approved from the start when no approvals were
  required.
- Picking the agent's name while its run dock was open dropped the chosen skills and
  short workflow.
- The select list shrank when a dock opened.
- The save button on a new task stayed disabled until the title field lost focus.
- The hunk heading in a diff stayed after lines above it were revealed.

### Database

Three migrations, applied automatically on startup:

| Migration                                                    | Purpose                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------- |
| `20261015120000_wiki_proposal_without_run.sql`               | wiki change proposals without an agent run                          |
| `20261015130000_drop_webhook_event_dedup.sql`                | drops the unused `agent.webhook_event_dedup` table                  |
| `20261016120000_drop_gateway_max_concurrent_config_json.sql` | drops the unused gateway `max_concurrent` and `config_json` columns |

Rolling back to 1.4.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Upgrade the API and every gateway together, because older
gateways send a bare token. Remove `MAX_CONCURRENT` from the gateway environment, and
make sure every script or MCP client sends `Authorization: Bearer <token>`.

[1.5.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.4.0...v1.5.0

## [1.4.0] - 2026-10-11

A wiki your agents read and help keep up to date, your own fields on every task, and
images and files wherever you write.

### Highlights

- **Wiki** — Markdown pages for each project plus a shared space, with versions, merged
  concurrent edits, trash, search and a home page. Tasks link pages from the description
  or by hand, and `[[links]]` work in descriptions and comments.
- **Agents read and propose wiki changes** — every stage prompt gets the pages that are
  always read and the ones linked to the task, plus an index of the rest. Agents search
  and open pages over MCP, and the run card lists what they read. During implementation
  an agent can propose creating, editing, moving or deleting a page. Nothing is written
  until a person approves it, and the change is published when the pull request merges.
- **Custom fields** — typed fields you define per project. Every task carries them, and
  the API and the agent tools read and write them.
- **Images and files** — paste, drop or pick files in task comments, chat messages, task
  descriptions and wiki pages. Images show as thumbnails that open in a lightbox, PDFs
  open in a new tab and other files download.

### Added

- Project and shared wiki: page tree, versions with restore, trash and purge, search,
  per-page agent access, a home page per space, and the tasks and pages linked to a page,
  loaded in batches of 20.
- Agent wiki reads logged per run and summed up in one line per stage on the run card.
- Agent wiki change proposals with approve, reject and conflict resolution, published on
  merge.
- Custom fields in project settings, on the task, in bulk edit and in the MCP tools, with
  five types, defaults and required fields.
- Attachments stored in PostgreSQL, with a **Maximum attachment size (MB)** admin setting
  (default 25 MB). Files that are uploaded but never used are removed after 24 hours.
- Mermaid diagrams in the wiki and in messages. Wide diagrams scroll.
- Expand more context in a pull request diff, loaded from the git host on demand.
- The issue list remembers its filter and position per project and view, so going back
  from a task restores the table, board, calendar or gantt where you left it.
- Delete a task from its detail page. You land back on the list view you came from.
- Clone a task and start a new task from the task detail menu, which now has icons.
- Documentation for the wiki, agent wiki proposals, custom fields and attachments.

### Changed

- **Send a message with Ctrl+Enter (Cmd+Enter on macOS).** Enter and Shift+Enter now both
  insert a new line. The send button shows the shortcut.
- Live CI status reaches the task detail while an agent's pull request is open, not only
  after it merges or closes.
- When an agent tries again, it keeps pushing to the branch of the task's open pull
  request instead of opening a duplicate one.
- The gateway runs under `tini`, so orphaned agent processes are reaped and signals reach
  the agent.
- Mentions render as part of the Markdown, so tables and lists that contain mentions or
  inline code no longer fall apart.
- Quick actions are more compact, with Track and Split in the footer row.
- Confirmations open in a modal.
- Notification panel headers line up, and the "team joined" card names the team.

### Removed

- The `quality_scored` notification type, which nothing sent.

### Fixed

- A duplicated tab or a fresh deploy could show a blank page. Missing static files now
  return 404, `index.html` is never cached, and a stale chunk reloads the page once.
- The description preview opened the editor after a drag or a double click.
- The quick actions popover closed when a right click was released.
- Editing a message dropped its kind from the response.
- Project settings panels changed the project they were given instead of a copy.
- The issue filter store failed when no filter was set yet.
- The thinking comment in the activity feed scrolled wrong and had no empty state.
- Notification links lost their hover underline.
- The task ID and clock in the timer used different fonts.

### Database

Seven migrations, applied automatically on startup:

| Migration                                  | Purpose                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| `20260917120000_custom_field.sql`          | custom field definitions and their values on tasks           |
| `20261002120000_wiki.sql`                  | wiki spaces, pages, versions and links to tasks              |
| `20261003120000_wiki_home.sql`             | a home page per wiki space                                   |
| `20261007120000_agent_run_wiki_read.sql`   | the log of wiki pages an agent read during a run             |
| `20261008120000_wiki_change_proposal.sql`  | agent wiki change proposals                                  |
| `20261009120000_attachment.sql`            | attachments, their content and links to messages             |
| `20261010120000_attachment_wiki_issue.sql` | attachments in a wiki space, and links to pages and tasks    |

Rolling back to 1.3.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. If a reverse proxy sits in front of rurdesk, raise its upload
limit to at least the maximum attachment size. For nginx, `client_max_body_size 100m;`
is enough. The nginx default of 1 MB refuses almost every upload. Attachments live in
the database, so plan disk space and backup retention for it.

[1.4.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.3.0...v1.4.0

## [1.3.0] - 2026-09-09

Watch an agent think while it works, answer its review comments without sending it back
to code, and track your time from anywhere in the app.

### Highlights

- **Live agent thinking** — the agent's reasoning and tool calls appear in the task's
  activity feed as they happen, not after the stage ends. The thinking of a running stage
  survives a reload, and an instance admin decides whether it is kept afterwards and how
  much of it.
- **Reply to a review comment** — an agent can answer a question about its work without
  pushing new code. It also reads the whole review thread and the whole task thread, so a
  later instruction now beats the plan you approved earlier.
- **Personal API keys** — every user can create, list, regenerate and revoke their own API
  keys in user settings, separate from the keys that belong to agents. An instance admin
  caps how many keys a user may hold.
- **Time tracking from anywhere** — start a timer from the task detail, quick actions or
  the command palette. Only one runs at a time, it shows in the page header with today's
  total, it syncs across browser tabs, and you can pause, resume and add a note when you
  submit it.
- **Agents are called agents** — the word "bot" is gone from the UI, the API, the gateway
  and the documentation. See [Breaking changes](#breaking-changes).

### Added

- Agent thinking stored, served over REST and pushed over WebSocket, with a live row in
  the activity feed, readable tool call details, a notice when events are missing, and
  `agentThinkingMaxKb` plus `isAgentThinkingPersisted` as instance settings.
- `review_reply` message kind and its rendering in the activity feed.
- Live pull request status in the task detail: the pill updates as CI and the merge state
  change, without a reload.
- Personal API keys: `GET`/`POST`/`DELETE` under `/user/api-key`, a section in user
  settings, an instance setting for the maximum per user, and documentation.
- Tracker pause, resume and submit-with-note in the API, a running-timer control in the
  header with a day chart, a dialog when you start a second timer, tracker entries in the
  command palette, and editable track records that refresh in place.
- Emoji picker in the message composer — a curated grid, no new dependencies. ASCII
  smileys still convert as you type.
- Shared form validators for "not blank" and "future date".
- End-to-end coverage for agent thinking (against a stub gateway, no LLM), the workflow
  event to state transitions, personal API keys and the timer lifecycle.

### Changed

- **The bot vocabulary is now the agent vocabulary** across database columns, JSON
  fields, gateway configuration and every user-facing string. See
  [Breaking changes](#breaking-changes).
- The implementation stage is marked "PR opened" only when the run really has a pull
  request, and output submitted without a branch is rejected until it does.
- An agent run branches from a freshly fetched origin base, detected from the remote when
  `REPO_BRANCH_BASE` is unset.
- The merge poll interval is documented and its default lives in one place.
- The task table shows a loading state and an empty state instead of an endless spinner.
- The MR link picker preselects the git integration when there is only one.
- Documentation covers agent thinking, reviewing an open pull request through task
  comments, and personal API keys.

### Fixed

- A markdown pipeline could corrupt code blocks while converting emoji; the conversion now
  happens in the composer as you type instead.
- The task table kept spinning forever when its first fetch failed.
- A disabled button passed its click through to the element behind it.
- The calendar followed the app language and no longer throws on an unsupported locale.
- Notifications loaded only after the top menu had rendered.
- The user settings content scrolls instead of overflowing the page.
- Task type badges render in the dropdown, and the type field matches the height of the
  fields around it.
- The task filter debounces only the title, not the whole form.
- Various type errors that CI never saw — spec files are now type-checked in CI, and
  `skipLibCheck` is off.

### Breaking changes

**"Bot" was renamed to "agent" throughout.**

JSON fields change: `isBot` → `isAgent`, `idUserBot` → `idUserAgent`, `idBotGateway` →
`idGateway`. The gateway's `bot` configuration field is now `agent`. Database columns and
tables are migrated for you (`agent.bot_gateway` becomes `agent.gateway`). Direct API
callers and any gateway configuration file need updating; the UI is updated.

### Database

Five migrations, applied automatically on startup:

| Migration                                                   | Purpose                                              |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| `20260829120000_user_api_key.sql`                           | personal API keys, split from agent keys             |
| `20260831120000_agent_task_thinking_and_result_message.sql` | stored agent thinking and stage result messages      |
| `20260904120000_message_kind_review_reply.sql`              | the `review_reply` message kind                      |
| `20260907120000_rename_bot_to_agent.sql`                    | renames the bot columns, tables and indexes to agent |
| `20260908120000_tracker_pause_and_track_note.sql`           | timer pause state and a note on a track record       |

Rolling back to 1.2.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Before upgrading, check whether you call the API with `isBot`,
`idUserBot` or `idBotGateway`, and update your gateway configuration — see
[Breaking changes](#breaking-changes).

[1.3.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.2.0...v1.3.0

## [1.2.0] - 2026-08-29

Task types, agent skills and real CI status from every git host — plus a pass over the
whole app so it can be driven from the keyboard.

### Highlights

- **Task types** — Bug, Feature and Task out of the box, editable per project like states
  and severities. Filter by them in every view, set them in bulk, pick a default for new
  tasks, and find the tasks that have none.
- **Agent skills** — reusable instruction blocks you curate once and attach to a project
  and a workflow stage. The agent gets them in its prompt. Four skills ship with the app
  and stay up to date on upgrade unless you have edited them; you can also change which
  skills a run uses right up until its stage starts.
- **Real CI status on pull requests** — GitHub, GitLab and Gitea now show what the
  pipeline actually did, including canceled and skipped runs, and read approvals from the
  host. Previously these were placeholder values.
- **Link an existing pull request yourself** — no agent run needed. A manually linked PR
  gets the same status pill, diff, merge tracking and automatic state change as one the
  agent opened.

### Added

- Task type as a per-project field: manage the list in project settings, choose a default
  for new tasks, filter by type (including "no type set"), change it on many tasks at
  once, and use it from the agent tools.
- Skill catalog under admin, a per-project skill matrix in project settings, and the
  skills of a running task shown and editable on its run card.
- Skills and workload dock in the assignee dropdown, so you can see what each agent is
  already working on before you assign.
- Assign an agent directly from a task, choosing its skills as you do.
- Resizable split on the task detail: drag the divider, collapse either side, and the
  position is remembered. The task info fields reflow to fit the width you leave them.
- "Stay logged in" on the login form — the session lasts 30 days instead of a day.
- The whole app is now operable from the keyboard, with a visible focus ring that follows
  the brand colour: notification cards, team rows, sprint tabs, pins, activity filters,
  relation badges, diff file headers, participants and panel headers all respond to Enter
  and Space. The command palette announces itself properly to screen readers, and the
  multiselect selects everything with Ctrl+A.
- The browser tab shows the open task, and quick actions can open a task in a new tab.
- Documentation for agent skills, task types, automatic state changes, manual PR linking
  and what each CI status label means.

### Changed

- **"Agent phase → state map" is now "Workflow event → state map"** in the UI and in the
  API. See [Breaking changes](#breaking-changes-1).
- **Editing a task through the API no longer clears the fields you did not send.** See
  [Breaking changes](#breaking-changes-1).
- Agents get a far higher turn limit (250 for planning, 500 for implementation, up from
  50/100), and running out of turns now says so and offers Continue instead of looking
  like the agent simply never submitted its work.
- Descriptions and comments render better: line breaks behave the way they do on GitHub,
  and headings, inline code, code blocks, quotes and tables match the rest of the app.
- When an agent retries a stage, the task shows the result of the newest attempt.

### Fixed

- Agents and project members got "access denied" when reading project context.
- The command palette found no tasks when opened before the project had finished loading.
- On the gantt chart the date tooltip could be hidden behind task bars while dragging,
  dependency arrows stole keyboard focus and wore the browser's own focus ring, arrow
  colours drifted apart during highlighting, and clicking elsewhere did not deselect.
- Enter did nothing on a select's clear button, and row actions could not be reached from
  the keyboard.
- The focus ring was cut off inside panels and cards.
- Copying a freshly revealed bot token failed over plain HTTP; the dialog is now wider and
  the token can be selected by hand.
- Text with accented characters could be cut mid-character in notifications and agent
  error messages.
- Filtering out closed tasks failed on the server.
- A failed instance-settings save could leave some values written and others not.
- Table group headings were styled wrong, and a few labels sat in the wrong section.

### Security

- The app no longer sends your session token anywhere but its own backend. It used to
  attach the `Authorization` header to any request, including ones to third-party URLs,
  and sent an empty header when you were logged out.

### Breaking changes

**The agent phase → state map was renamed.**

`GET`/`PUT` on `/project/:idProject/agent-phase-state-map` are now
`/project/:idProject/workflow-event-state-map`, and each mapping's `phase` field is now
`event`. Existing configuration is migrated for you. Only direct API callers are
affected; the UI is updated.

**Editing a task through the API is now a partial update.**

A `PATCH` used to be applied as a full replacement: any field left out of the body was
written back as empty, so a small edit could silently wipe the title, description or
assignee. Only the fields you send now change, and sending an explicit `null` clears one.
If you relied on omission to clear a field, send it explicitly.

**`mrID` is now `idMr`.** Update any direct API calls that pass the old name.

### Database

Three migrations, applied automatically on startup:

| Migration                                     | Purpose                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `20260821120000_issue_type.sql`               | task types, with Bug/Feature/Task seeded for every project                                 |
| `20260823120000_workflow_event_state_map.sql` | renames the phase→state map to the workflow event→state map and records a PR's merge state |
| `20260824120000_agent_skill.sql`              | skill catalog and its per-project, per-stage mapping                                       |

Rolling back to 1.1.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Before upgrading, check whether you call the phase→state map
endpoints or edit tasks over the API directly — see [Breaking changes](#breaking-changes-1).

[1.2.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.1.0...v1.2.0

## [1.1.0] - 2026-08-18

Saved views, cycle analytics, and relative date filters — plus TypeScript `strict`
and ESLint across the client.

### Highlights

- **Saved views** — store a filter, sort and layout as a named view and reopen it in one
  click across all four issue views (table, kanban, calendar, gantt). Shareable per
  project or kept private, each with its own URL, and reachable from the command palette.
- **Cycle analytics** — a health strip above the kanban board showing progress, pace,
  forecast and verdict, with a Charts toggle for burndown and velocity. A daily
  background snapshot keeps the charts cheap to render.
- **Relative date filters** — filter issues by rolling windows such as "last 7 days" on
  both creation and last-update time. The window is resolved server-side against a
  reference time held in the cursor, so results don't shift while you page through them.

### Added

- Saved view CRUD API with config validation, plus store, converter and command palette
  entries; saved views apply, save and deep-link across all four issue views.
- Sprint health strip above the kanban board: progress, pace, forecast and verdict, with
  a points/tasks toggle that follows the UTC day rollover.
- Burndown and velocity charts, served from a daily sprint snapshot recorded by a new
  generic interval scheduler.
- `sprints.velocity_limit` app setting so an instance admin can choose how many recent
  cycles the velocity average covers.
- Relative `created_within` and `updated_within` filters, exposed on the MCP `list_issues`
  tool as well as the UI.
- `ui-date-range-select` component combining rolling presets with a fixed range;
  `uiDatepicker` can now render inline in any mode, range included.
- Duration parser accepting unit combinations such as `1d8h6m`.
- Delete dialog for states and severities that asks what should happen to the issues
  still using them.
- Dependency licence checking in CI; third-party notices are generated at release time
  and shipped inside the container images.
- End-to-end coverage for the issue lifecycle through a reload, the command palette in a
  real project, the sprint health strip and the charts band. Failed runs now keep their
  trace, video and screenshot.

### Changed

- **Deleting a state or severity that is still in use now returns `409`** and requires an
  explicit `migrateTo` parameter. See [Breaking changes](#breaking-changes-2).
- An empty team list serializes as `[]` instead of `null`.
- TypeScript `strict` is enabled across the client, including `strictTemplates`, and CI
  now type-checks the frontend — previously a `strict` violation merged green and only
  surfaced in the nightly end-to-end run a day later.
- ESLint is enforced in CI (ESLint 10, `typescript-eslint` 8, `angular-eslint` 21) with
  42 rules. Bringing the code in line moved constructor injection to `inject()`, renamed
  component outputs that collided with DOM event names, made translation lookups return
  `string` instead of `any`, and removed redundant type assertions throughout.
- Fonts are served locally as woff2 instead of from `fonts.googleapis.com`, so neither
  the landing page nor the documentation calls a third party.
- Global list hotkeys no longer fire while an overlay is open.
- The gantt chart frame no longer includes the filter panel above it.
- Table sort headers can be driven by a consumer, not only by clicks.

### Fixed

- Multi-value ID filters were silently dropped because the array parameters were not sent
  in a form the server understood.
- Closing a window with the ✕ corrupted Angular's view state.
- Dropping an issue onto the calendar when it has no scheduled date now reverts instead
  of leaving an inconsistent state.
- An instance admin could not see projects the ACL already granted them.
- Resizing the calendar threw when the FullCalendar API was not ready yet.
- `ui-select` and `ui-multiselect` tolerate `null` entries in their option lists.
- The filter panel now hydrates from the live filter when it mounts late.
- CDK accessibility styles are loaded, so live announcements stay visually hidden.

### Security

- Concurrent first-user registration returned `500` and could bootstrap an instance with
  two instance admins. The existence check and the insert are now a single atomic step
  guarded by a transaction-scoped advisory lock; the losing request gets `403`.

### Breaking changes

**Deleting a state or severity that is still in use requires explicit intent.**

`DELETE` on a state or severity now returns `409` with code `STATE_IN_USE` or
`SEVERITY_IN_USE` when the item is still referenced — by issues, as a project default, or
in an agent phase mapping. The caller must say what should happen:

- `migrateTo=<id>` — move the affected issues to another state or severity
- `migrateTo=null` — clear the value on the affected issues

Deleting an unused state or severity is unchanged and needs no parameter.

In 1.0.0 this was a plain `DELETE` with no check: it either failed on a foreign key or
left dangling references behind. If you call the API directly, update those calls before
upgrading. The web UI handles this for you with a dialog.

**`idsTeams` is never `null`.** The project member response returns an empty array
instead. Clients that treated `null` and `[]` differently need to be adjusted.

### Database

Three additive migrations, applied automatically on startup:

| Migration                                | Purpose                                         |
| ---------------------------------------- | ----------------------------------------------- |
| `20260803120000_saved_view.sql`          | saved views table                               |
| `20260811120000_issue_backlog_index.sql` | partial index for the backlog aggregate         |
| `20260812120000_sprint_snapshot.sql`     | daily cycle snapshots for burndown and velocity |

Rolling back to 1.0.0 requires `goose down`; removing the image is not enough.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup. Before upgrading, check whether you call `DELETE` on states or
severities directly through the API — see [Breaking changes](#breaking-changes-2).

[1.1.0]: https://github.com/bitmaster-sk/rurdesk/compare/v1.0.0...v1.1.0

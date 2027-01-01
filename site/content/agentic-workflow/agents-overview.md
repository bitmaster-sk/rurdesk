---
title: Agents overview
description: See which agents work, which wait for you and what they work on, across all your projects.
---

# Agents overview

The **Agents** page lists the [agents](./agents.md) of all your projects with
their state and current work. Open it from **Agents** in the left menu; on a
phone it is under **More**. **Runs** under the heading opens the list of all
[runs](./agent-runs.md), also the finished ones.

You see the active agents that are members of at least one project you can see,
directly or through a team. An instance admin sees the agents of every project.
The page follows changes by itself, usually within a second or two. The filter and
the tasks you expanded stay as they are.

![The Agents page: every agent with its state, current work and number of queued runs, the ones that need attention first](../../site/assets/img/agents-overview.png)

The heading sums up all agents, for example *5 agents · 3 running · 5 queued*.
**running** counts every agent that runs something right now, also one that
needs you or has a failed task. **queued** counts the runs that wait for an agent.

## Counts in the menu

**Agents** in the left menu shows on every page how many agents are **Offline**,
**Failed** or **Needs you**. The number is red when at least one of them is offline or
failed, otherwise amber. A zero is not shown and more than 99 shows as *99+*. The
collapsed menu shows the number on the icon.

The tooltip tells how many agents are offline, how many failed, how many need you and how
many are running something right now. These are numbers of agents, not of tasks. An agent that needs you
and works on something else counts as running too.

## States

An agent has one state. It counts all work of the agent, also
[private work](#private-work). When more states fit, the first one in this table wins:

| State         | Meaning                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| **Offline**   | RuRdesk cannot reach the gateway of the agent, see [Offline agents](#offline-agents).     |
| **Failed**    | The latest run of at least one task or release notes of the agent failed.                 |
| **Needs you** | At least one task waits for a person, see [What to do](#what-to-do).                      |
| **Needs others** | Work you may not see waits for somebody else. There is nothing for you to do.          |
| **Working**   | The agent is running something right now.                                                 |
| **Queued**    | The agent runs nothing yet and has work ready to start. This usually takes about a second. |
| **Idle**      | None of these.                                                                            |

The list has the same order for everybody: agents that need you and agents that need
others are sorted together by name. The filter above the list shows the agents of one
state; its numbers and the heading always count all agents. **Offline** and **Needs
others** are in the filter only when there is such an agent.

An open pull request makes the agent **Needs you** only when the agent runs
nothing and has nothing queued. Otherwise the agent is **Working** or **Queued**
and the pull request stays in its row with a grey *Waiting for merge*.

## Offline agents

RuRdesk checks the gateway of every active agent each 30 seconds. After three failed
checks in a row, usually within a minute and a half, the agent is **Offline**. One
successful check brings its previous state back. An agent without a gateway is never
offline.

A message above the filter names each offline agent and tells since when its gateway
does not answer. Everybody who sees the agent sees the message. You can dismiss it for
the rest of the day; it shows again when the gateway goes down another time. The number
in the menu stays while the agent is offline. After a restart of RuRdesk the checks
start over, so an outage that still lasts gets a later time and a new message.

An offline agent keeps its tasks in its row. New runs are not held for later: they fail
when RuRdesk cannot deliver them. Leave the tasks unassigned until the gateway is back,
or select **Continue** or **Restart** in the failed ones afterwards.

To bring the agent back, the administrator of the server checks that:

1. the gateway container is running and healthy, see
   [Verifying a deploy](./gateway.md#healthcheck-verifying-a-deploy),
2. the **Gateway URL** of the agent is right and RuRdesk can reach it, including
   `/health` when a proxy stands in between.

Deactivating the agent also removes it from the page and from the number, but it
cancels all its unfinished runs, also those that wait for an approval or a merge. Do it
only with an agent you no longer want to use.

## Current work

A task shows its number, title, project, stage and time, and links to the task.
Release notes show the name of the release and link to it. Your own
[agent chat](./agent-chat.md) shows its name while the agent answers, and links to
the conversation. A [report you build with an agent](../using-the-tracker/reports.md#building-a-report-with-an-agent)
shows the name of the report and links to it. When the agent also works on a task or
release notes, the row shows that instead.

The time counts only the work of the agent, including failed and cancelled
attempts, not the wait for a person. It ticks while the agent works.

A row starts with the running work, then shows the first failed task and the first
task that waits for a person. Each has its own state. When there are more, **+2 more**
opens the rest and **Show less** hides them again.

**Not responding** marks running work that has not reported for more than
5 minutes. If the silence goes on, RuRdesk ends the attempt as failed after about
10 minutes.

The **Queued** column counts the runs that wait until the agent is free, also
while it works on something else. It also counts the tasks and releases of projects
you cannot see.

## Activity

**Activity** at the top of the page opens a panel with the latest events of the agents
from all projects you can see, the newest first. The page beside the panel stays usable;
on a phone the panel covers the screen.

![The Activity panel beside the list of agents: each event with its time, agent, task and project](../../site/assets/img/agents-activity.png)

An event tells when it happened, which agent it belongs to and what happened, with a link
to the task or release and the name of the project:

- **work of the agent** – it started from the queue, finished a stage, waits for an answer
  or an approval, completed the work or failed,
- **steps of people** – somebody approved a stage, sent feedback, resumed or cancelled a run;
  the event names who it was,
- **pull requests** – ready, merged or closed without merge.

New events appear by themselves. When you have scrolled down, the rows you are reading stay
in place. After a lost connection the panel loads what it missed.

Pick an agent above the list to see only its events. The filter offers the agents of the
page. An event stays with the agent that did the work, also when another agent takes the
task over later. **Load more** adds older events.

The panel leaves out:

- all [agent chats](./agent-chat.md) and dialogues about reports, also your own,
- events of projects you cannot see,
- the text of an error; open the task to read it,
- the start of a stage that follows right after another one. The end of the previous stage
  or its approval is in the list instead.

## What to do

Every failed or waiting task shows the reason. The info icon next to it tells what
to do:

| Reason                      | What to do                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Run failed**              | Open the task and follow the steps shown with the error. For release notes, open the release and start the agent again.                  |
| **Waiting for your answer** | Open the task, answer in a comment, then select **Send to** the agent.                                                                   |
| **Waiting for approval**    | Open the task and approve the result or choose a mockup, or write a comment and select **Send to** the agent.                            |
| **PR closed without merge** | Close the task or unassign the agent. To go on with the same pull request, reopen it and select **Continue** in the task.                |
| **Waiting for merge**       | Review the pull request and merge it, or write a comment in the task and select **Send to** the agent.                                   |

A failed task does not disappear with time. It counts until you select
**Continue** or **Restart** in the task, unassign the agent or move the task to a
final state. A task that already has a pull request can only be continued, not
restarted. Failed release notes count until the agent starts again or the release
is published or deleted.

## Private work

**Private work** with a lock stands for work you may not see the detail of. You see
only whether it is running, failed or needs others:

- a task or a release of a project you cannot see,
- an [agent chat](./agent-chat.md) of somebody else. Conversations are private, so
  only their owner sees the name and the link,
- a dialogue of somebody else about a report, even if the report is shared.

The number in the menu leaves out agents that need others, but counts every agent that
is offline or failed, also on private work.

## What does not count

These make an agent neither **Failed** nor **Needs you**:

- An agent chat or a dialogue about a report that waits for your next message.
- A task that is no longer assigned to the agent. Its run is among the [runs](./agent-runs.md)
  as **Paused**, or as **Waiting for merge** when its pull request is open.
- A task in a final state, even if its run failed or was never approved or
  cancelled. If a project maps a waiting phase or the failed phase to a final state
  in **Automatic state changes**, its tasks therefore never show as **Needs you**
  or **Failed**.

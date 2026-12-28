---
title: Agents overview
description: See which agents work, which wait for you and what they work on, across all your projects.
---

# Agents overview

The **Agents** page lists the [agents](./agents.md) of all your projects with
their state and current work. Open it from **Agents** in the left menu; on a
phone it is under **More**.

You see the active agents that are members of at least one project you can see,
directly or through a team. An instance admin sees the agents of every project.
The page loads its data when you open it; reload it to see later changes.

![The Agents page: every agent with its state, current work and number of queued runs, the ones that need attention first](../../site/assets/img/agents-overview.png)

The heading sums up all agents, for example *5 agents · 3 running · 5 queued*.
**running** counts every agent that runs something right now, also one that
needs you or has a failed task. **queued** counts the runs that wait for an agent.

## States

An agent has one state. When more of them fit, the first one in this table wins:

| State         | Meaning                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| **Failed**    | The latest run of at least one task or release notes of the agent failed.                 |
| **Needs you** | At least one task waits for a person, see [What to do](#what-to-do).                      |
| **Working**   | The agent is running something right now.                                                 |
| **Queued**    | The agent runs nothing yet and has work ready to start. This usually takes about a second. |
| **Idle**      | None of these.                                                                            |

The list has the same order. The filter above it shows the agents of one state;
its numbers and the heading always count all agents.

An open pull request makes the agent **Needs you** only when the agent runs
nothing and has nothing queued. Otherwise the agent is **Working** or **Queued**
and the pull request stays in its row with the reason *Waiting for merge*.

## Current work

A task shows its number, title, project, stage and time, and links to the task.
Release notes show the name of the release and link to it.

The time counts only the work of the agent, including failed and cancelled
attempts, not the wait for a person. It ticks while the agent works.

A row shows the first failed task and the first task that waits for a person.
When there are more, **+2 more** opens the rest and **Show less** hides them
again. Work that runs at the same time stays visible in the row.

**Not responding** marks running work that has not reported for more than
5 minutes. If the silence goes on, RuRdesk ends the attempt as failed after about
10 minutes.

The **Queued** column counts the runs that wait until the agent is free, also
while it works on something else. It counts only tasks and releases of projects
you can see, so two people can see a different number, and sometimes a different
state, for the same agent.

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

**Private work** with a lock means that the agent works on something you may not
see the detail of:

- a task or a release of a project you cannot see,
- an [agent chat](./agent-chat.md). Conversations are private, so nobody sees the
  detail here, not even their owner.

## What does not count

These make an agent neither **Failed** nor **Needs you**:

- An agent chat that waits for your next message.
- A task that is no longer assigned to the agent.
- A task in a final state, even if its run failed or was never approved or
  cancelled. If a project maps a waiting phase or the failed phase to a final state
  in **Automatic state changes**, its tasks therefore never show as **Needs you**
  or **Failed**.

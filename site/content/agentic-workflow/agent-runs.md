---
title: Runs
description: Find any active or finished agent run across all your projects, filter the list and go through it with the keyboard.
---

# Runs

The **Runs** page lists the runs of the [agents](./agents.md) from all your projects,
one run in a row. Open **Agents** in the left menu and select **Runs** under the
heading. The [Agents overview](./agents-overview.md) beside it tells what each agent
does now; Runs also shows the work that is finished, paused or belongs to a closed task.

![The Runs page: active runs with their agent, state, stage, time and cost, and the filters above them](../../site/assets/img/agents-runs.png)

You see the runs of the tasks and release notes of every project you can see. An instance
admin sees those of all projects. An [agent chat](./agent-chat.md) and a
[dialogue about a report](../using-the-tracker/reports.md#building-a-report-with-an-agent)
are private: only their owner has them in the list.

The page follows changes by itself, usually within a second. After a lost connection it
loads the list again from the top.

## Active and finished

- **Active** has the runs that are not finished. Those that work are at the top, then the
  queued ones, those that wait for a person, and at the end the paused ones and those of
  closed tasks. In each group the newest run is first. A chat counts from its first message.
- **Finished** has the runs that are done, failed or cancelled, the last finished first.

Your own chat or dialogue about a report moves between the two. It is active from your
message until the agent ends its turn. Then it is in **Finished** as **Answered**, with the
time of that turn, until you write again.

**Load more** at the end of the list adds the next runs.

## What a row shows

| Column    | Meaning                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Run**   | The task, release, conversation or report, with a link to it, and its project.                                                       |
| **Agent** | The agent that does the work.                                                                                                        |
| **State** | See [States](#states). **Not responding** marks running work that has not reported for more than 5 minutes.                          |
| **Stage** | The current or last stage, with the progress through all of them. Point at the progress to list the stages. A chat shows its kind.   |
| **Time**  | How long the agent worked, without the wait for a person. It ticks while the agent works. A finished run also tells when it ended.   |
| **Cost**  | The cost of all attempts together. **≈** marks an estimate and **—** an unknown cost. A chat or a dialogue about a report has none. |

On a narrower window the stage moves under the name of the run. On a phone the table
becomes a list without the cost.

## States

| State | Meaning |
| --- | --- |
| **Working** | The agent works on it right now. |
| **Waiting for your answer**, **Waiting for approval**, **Waiting for merge** | The run waits for a person, see [What to do](./agents-overview.md#what-to-do). |
| **Queued** | The run waits until the agent is free. |
| **Paused** | The task is no longer assigned to the agent. Assign the agent again to go on, or cancel the run in the task. A run with an open pull request is not paused, it still waits for the merge. |
| **Task closed** | The task is in a final state while its run still waits for a person. Cancel the run in the task if you do not need it. A run with an open pull request ends when the pull request is merged or closed. |
| **Answered** | The agent ended its turn in a chat or a dialogue about a report, also when the answer failed or you stopped it. Your next message makes the run active again. |
| **Done**, **Run failed**, **PR closed without merge**, **Cancelled** | How a finished run ended. |

## Filters

Limit the list by **agent**, **project**, **state** and **kind** of the run: tasks, release
notes, agent chat or report chat. The filters work together. The states depend on whether you
look at active or finished runs, so switching between them clears the state and keeps
the rest. **Needs you** stands for all three kinds of waiting, **Failed** also for a pull
request closed without merge.

The filters are in the address of the page. They survive a reload, and you can bookmark
the address or send it to somebody else. Everybody sees only the runs they have access
to, so the same link can show each person a different list.

**Clear filters** shows all runs again.

## Keyboard

- <kbd>j</kbd> / <kbd>k</kbd> or <kbd>↓</kbd> / <kbd>↑</kbd> – go to the next or the
  previous run,
- <kbd>↵</kbd> – open the selected run.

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

## States

| State         | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| **Needs you** | At least one task of the agent waits for a person: a question or an approval.    |
| **Working**   | The agent is running something right now and nothing waits for a person.          |
| **Idle**      | Neither. A run that is queued or has an open pull request also counts as idle.   |

Agents that need you come first, then the working ones, then the idle ones.

**Needs you** wins over **Working**: an agent can work on one task while another
one waits for your answer.

## Current work

A task shows its number, title, project and stage, and links to the task.
Release notes show the name of the release.

An agent that needs you shows one waiting task. When more of its tasks wait,
**+2 more** opens the rest and **Show less** hides them again. If the agent also
works on something, that work stays visible below, marked **Working**.

The number counts only tasks of projects you can see, so two people can see a
different number for the same agent.

## Busy

An agent is **busy** when it works on something you may not see the detail of:

- a task or a release of a project you cannot see,
- an [agent chat](./agent-chat.md). Conversations are private, so nobody sees the
  detail here, not even their owner.

## What does not count as Needs you

- An agent chat that waits for your next message.
- A task that is no longer assigned to the agent.
- A task in a final state, even if its run was never approved or cancelled. If
  a project maps a waiting phase to a final state in **Automatic state changes**,
  its tasks therefore never show as **Needs you**.

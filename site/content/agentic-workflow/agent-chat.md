---
title: Agent chat
description: Ask an agent about your projects, read-only, and turn an answer into a task.
---

# Agent chat

Agent chat is a private conversation between you and one of your
[agents](./agents.md). You ask about a project, its tasks, its wiki or its code,
and the agent answers. The agent only **reads**: it does not change tasks, the
wiki or the code. When an answer is worth acting on, you turn it into a task
yourself, see [Create task](#create-task).

![Agent chat: the conversation list and an answer about the current sprint](../../site/assets/img/agent-chat-overview.png)

Open it from **Agent chat** in the left menu. Its count shows how many
conversations have an answer you have not read yet.

The panel next to the conversation lists all your conversations: the pinned
ones first, then those of the current project under its name, then the other
projects. A dot on the icon marks an unread answer, and the date of the last
change is on the right. Search the list by title with the field on top, start a
new conversation with **+**, and hide the panel when you want the conversation
alone (see [Navigation](../using-the-tracker/features.md#navigation)). On a phone
the list and the conversation take turns, and the arrow in the conversation goes
back to the list.

## Starting a conversation

**New conversation** asks for:

- **Projects**, optional. The first one is the **main project**: the agent reads
  its code, tasks and wiki. Further projects are **context**: the agent reads
  their tasks and wiki, but not their code. Without any project the agent
  answers from its own knowledge only.
- **Agent**. You get the agents that are members of the main project. The agent
  cannot be changed later; to ask another one, start a new conversation.
- **Model**. The [agent's default](./agents.md#choosing-the-model) unless you pick another one. You can change
  it later in the header, except while the agent is answering.
- **Thinking effort**. How much the model thinks before it answers. You can
  change it later in the header, like the model.

![New conversation form](../../site/assets/img/agent-chat-new.png)

After the first message the main project is fixed. Context projects can still be
added and removed in the header. The agent reads only what **both you and the
agent** may read in those projects.

### Thinking effort

You are offered only the levels the chosen model has. When you pick none, the
conversation uses the first of these that is set:

1. the agent's effort for chat;
2. the agent's default effort.

The same applies to a [report you build with an agent](../using-the-tracker/reports.md#building-a-report-with-an-agent).

An admin sets them in the agent's edit dialog in **Admin → Users**. If
none is set, the model decides. The **?** next to **Thinking effort** says which
level applies and where it comes from.

A level the model does not have is not replaced by a similar one: the model
decides, and the form tells you so. A model without levels to choose from has no
choice at all. If you switch to a model that does not have the level you picked,
your pick is dropped and the default applies.

See [Thinking effort](./agents.md#thinking-effort) for what the levels mean.

## Asking

- Your message waits behind the step the agent is working on, but **ahead of
  its queued task runs**, so you do not wait for its whole backlog. While it
  waits, the conversation shows its position in the queue, and **Stop** takes it
  back.
- While the agent answers, you see its **thinking** and tool calls live. Later,
  the **Thinking** pill on the answer shows them again.
- **Stop**, under the live thinking, ends the answer at once: the agent and the
  commands it started stop, and the conversation shows that you stopped it. You
  can write the next message right away; a message you sent while it was
  answering gets its answer next.
- A failed answer ends with an error line and a **Retry** button.
- A stopped or failed answer keeps its **Thinking** pill, so you can see how far
  the agent got.
- The header shows the agent, its state, the tokens and the cost of the
  conversation, the model, the thinking effort and the projects. On a phone it shows the agent and its
  state; the rest is in **Conversation settings** in the **⋮** menu, with pin and
  delete beside it.

![The agent answering, with its thinking live](../../site/assets/img/agent-chat-live-thinking.png)

## Create task

Every answer has **Create task**. The agent turns that answer into a task draft
and shows it as a card in the conversation.

![A task draft in the conversation](../../site/assets/img/agent-chat-task-draft.png)

**Edit and save** opens the draft with its title, description and project.
Saving creates an ordinary task with the project's defaults and a link back to
the conversation. No agent starts working on it; you decide who does and when.

![Saving the task draft](../../site/assets/img/agent-chat-task-dialog.png)

## Pinning and deleting

The **⋮** button on a conversation in the list offers **Pin to top** and
**Delete**. A pinned conversation stays at the top of the list. **Delete**
removes it for good; an answer in progress is cancelled.

## Privacy

- Your conversations, their thinking and their cost are visible to **you only**,
  not to project members and not to administrators.
- Chats do not appear in a project's run lists. On the
  [Agents](./agents-overview.md) page you see your own chat while the agent answers;
  everybody else sees only **Private work**.
- Tokens spent in chats still count in the agent's 7-day total.

## For administrators

Chat needs no extra setup: every agent with a gateway can chat, with Claude Code
or Goose. Per answer the agent gets a short-lived token that can only read the
conversation's projects. How the gateway runs a chat (tools, worktree,
environment) is in [Gateway → The chat stage](./gateway.md#the-chat-stage).

The agent keeps a shell on the gateway to download attachments, so it stays
read-only by instruction, not by enforcement. The shell runs as the gateway's
user and can read every file and credential the gateway holds, including clones
of other projects and the agent's own API key. Therefore:

- allow chat with an agent only to people you would trust with its gateway,
- give one gateway only projects whose users may see each other's code.

A message lets an agent spend tokens before the next task run starts. On an
agent that many people chat with, steady chat traffic delays its queued task
runs.

## Known limitations

- **Attachments.** A chat reads the attachments of the tasks and projects in its
  scope only, not wiki, team or direct ones, and cannot upload files.
- **Instance wiki.** A chat on a project can also read the instance wiki.
- **Required custom fields.** A draft for a project with required custom fields
  cannot be saved from the dialog; create the task in the project instead.
- **Failed draft.** When a draft fails, Retry answers normally instead of drafting;
  press **Create task** again.

---
title: Features
description: Day-to-day operation — tasks, views, relations, tracker, and AI features.
---

# Features

How to use the platform day to day. For the agent workflow see
[Agents](./agents.md).

## Navigation

Every page shares one menu on the left. There is no top bar. Phones and tablets
have [their own navigation](#on-a-phone).

![The left menu: project picker and project links on top, the timer, then the global pages and the user at the bottom](../../site/assets/img/navigation.png)

From top to bottom:

- **Search** opens the [command palette](#command-palette-keyboard-shortcuts).
- The **project picker** shows the current project. It opens a list with search,
  your recent projects, all projects and **New project**. Press <kbd>p</kbd> to
  open it from anywhere.
- The **project links**: Overview, Project settings (project owners only), Wiki,
  Releases, [Reports](reports.md) and the task views Table, Board, Calendar and
  Gantt.
- The **running timer**, while one runs (see [The running timer](#the-running-timer)).
- **Notifications**, **Messages**, [**Agents**](../agentic-workflow/agents-overview.md)
  and **Agent chat**. They do not depend on the current project. Agents shows how
  many agents are offline, failed or need you, the others an unread count.
- **You**: your name opens a menu with My page, User settings, Keyboard
  shortcuts, the Administration group (administrators only) and Log out.

Picking another project keeps you in the same section: from the Board of one
project you land on the Board of the next one. Anywhere else, Messages,
Agents and Agent chat included, you land on the project's Overview.

**Collapse menu** in the menu header, or <kbd>[</kbd>, folds the menu into a
rail of icons for more room. Each icon names itself in a tooltip on hover and
on keyboard focus. The unread counts and the number of agents that failed or need
you stay on the icons. The browser
remembers your choice.

![The menu folded into a rail of icons, with a tooltip on the Board icon](../../site/assets/img/navigation-rail.png)

**Wiki**, **Messages** and **Agent chat** add a second panel next to the menu:
the page tree, the list of chats, the list of conversations. Its
**Hide panel** button gives the content the whole width; the button that brings
it back sits at the top left of the content. The choice applies to all three
and the browser remembers it.

### On a phone

In a window up to 768 px wide the menu gives way to two bars:

- The **top bar** holds the project picker, the name of the section and, while
  a timer runs, its pulsing icon. Tap the icon for the time. In an open chat the
  header of the chat takes the place of the top bar; the timer is then under
  **More**. An open task has [a bar of its own](#the-task-on-a-phone), which
  keeps the timer.
- The **bottom bar** holds **Tasks**, **Wiki**, **Messages**, **Agent chat** and
  **More**, and stays on every page. Tasks opens the view you used last in the
  project: Table, Board, Calendar or Gantt. A dot on More means unread
  notifications.

![The wiki list, a project chat and the More menu on a phone](../../site/assets/img/navigation-phone.png)

**More** opens the whole left menu from the bottom of the screen, with search on
top. Close it with a tap outside, by dragging it down or with <kbd>Esc</kbd>.
Other menus and popovers open from the bottom as well, and so do the options of
a drop-down and the calendar of a date field; notifications fill the screen.

Wiki, Messages and Agent chat show either the list or what you opened. The arrow
at the top left goes back to the list. The filter of the list is at the bottom,
with the **+** button beside it.

**Project settings** opens as a list of sections, each with a short summary such
as the number of states. Tap a section to open it alone; the arrow at the top left
and the back of the phone both return to the list. Every section has an address of
its own, for example `/project/1/settings/tags`; on a computer it opens the whole
page at that panel. Tables become lists there: drag a row by its handle to reorder
it.

![The sections of the project settings, the states and the members on a phone](../../site/assets/img/project-settings-phone.png)

### On a tablet

On a touch screen 769 to 1199 px wide the menu starts folded into the rail of
icons. Unfold it with **Expand menu**; the tablet remembers this separately from
wider windows. The wiki tree and the lists of chats stay beside the content.
A window of the same width on a computer with a mouse or a touchpad keeps the
menu as it is.

![The rail of icons and the wiki tree beside a page on a tablet](../../site/assets/img/navigation-tablet.png)

## Project overview

Opening a project lands on its **overview dashboard** — a read-at-a-glance
summary of where the project stands:

- **Tasks by state** and **Tasks by severity** — how the backlog is
  distributed
- **Estimated vs Tracked** — planned effort against logged time
- **Workload by Assignee** — open (non-final) tasks per person, each row with
  the assignee's avatar, name, a proportional bar, and the open-task count
  (unassigned tasks are grouped last)
- **Pinned tasks** — quick links to the tasks you pinned to the project

![Project overview dashboard](../../site/assets/img/project-overview.png)

## Tasks

Tasks are the core unit of work. Create, edit, assign, and move them through
states. Each task has a state, severity, type, [tags](tags.md), and a tracker,
and can carry [relations](#relations-in-the-task-detail) to other tasks.

A new task opens in a dialog over the page you are on: the description on the
left, the properties on the right, and the whole screen on a phone. After
**Create** you stay where you were and a message offers to **Open** the task.
Closing the dialog asks first when you have written something.

![Task detail panel](../../site/assets/img/issue-detail.png)

### Resizing the detail panes

The task detail is split into task info on the left and activity on the right.
Drag the separator between them to give one side more room — the form reflows to
fewer columns as its pane narrows, and neither side can be dragged below a
readable minimum.

Hovering the separator reveals three controls. The two arrows collapse a pane
entirely, so you can read a long description or a long discussion full width;
the opposite arrow brings it back. The button between them resets to the even
50/50 split and dims once you are already there — so there is always a visible
way back, whatever you dragged or collapsed. Hovering any of the three explains
what it does, including why it is currently inactive.

![The task info pane collapsed, activity filling the width, with the three separator controls showing at the edge](../../site/assets/img/split-collapsed.png)

Double-clicking the separator resets it too. With the separator focused, the
arrow keys move it (hold Shift for a finer step), Home/End collapse a side, and
Enter resets.

Your split is remembered in the browser and applies to every task you open.

### Change history

The activity feed also records every change to a task's fields: state,
severity, type, assignee, title, description, estimate, date, points and tags.
An added or removed relation is an entry on both tasks, with a link to the other
one.
Each entry shows who made the change, when, and the old → new value. Fields
changed in one save share one entry. A description change only says that the
description changed, without the text.

Changes made through MCP or by an agent appear under that user like any other
edit, and so do tag moves made when a release is published or deleted. An
entry keeps showing its author after they leave the project; an author whose
account was deleted shows as **Deleted user**. Values the tracker computes itself, such as the dates and estimate of a
[summary task](#summary-tasks-and-the-outline) recalculated from its subtasks, or a state set
automatically by an agent's workflow, appear as **system** entries. Repeated
recalculations of the same field within 15 minutes merge into one entry, so
logging time on subtasks does not flood the feed. An entry that ends up back at
its old value disappears.

Switch the feed to the **History** chip to see only these entries. The history
starts on the day the feature was deployed and is deleted together with the task.

### Participants & notifications

Every task keeps a list of **participants**. You become one automatically when
you create the task, are assigned to it (agents included), comment on it, or are
@mentioned. You can also add any project member manually. Participants are never
removed.

Comment notifications go **only to participants** (not to every project member).
Each participant can silence a single task for themselves with the 🔕 toggle —
this only affects your own notifications, never anyone else's. The participant
list updates live over WebSocket.

![Participants card in the task detail](../../site/assets/img/participants-panel.png)

### Mentions

Type `@` in a task comment or any chat message to open a mention picker — it
lists project members (in task comments), team members (in team chat), or the
peer (in direct messages). Click to insert a mention as a structured token
`@[Name](user:<id>)`.

![Mention picker autocomplete in the comment composer](../../site/assets/img/mention-picker.png)

- **In task comments:** mentioning a user **adds them as a participant** (if not
  already) and sends them a **Mention notification**
- **In team/project chat and DMs:** mentions render as **visual chips** (styled
  links) for reference, with no additional notification

![A posted comment with a rendered mention chip](../../site/assets/img/mention-chip.png)

Mentions are reliably detected by user ID — no false positives from similar names,
case sensitivity, or word boundaries.

### Replying to part of a message

Select text in any task comment, and a **Reply** button appears above the
selection. On a phone, select with a long press; **Reply** then appears under
the selection, because the phone shows its own menu above it. Click **Reply** to
write a reply under that text. The selected text stays highlighted, and a thread
row under it shows who replied, how many replies there are, the latest one, and
how many are new since you last opened the task. Click the row or the highlight
to open the thread and reply in it.

![Inline reply threads under highlighted text in a task comment](../../site/assets/img/message-threads.png)

Every reply also shows in the activity feed, in time order, as a card with the
quoted text. Click the card to jump to its thread; **Back** returns you to the
card.

When the message is edited, a thread stays with its text even if lines above it
moved. If the text itself changed or was removed, the thread moves to **To an
older version of this message** at the end of the message, with the original
text struck through, and its feed cards say **older version**.

A selection maps to whole blocks: selecting part of a paragraph or of a list item
anchors the reply to that paragraph or item. Diagrams, diffs and mockups cannot
be selected for a reply.

### Task references

Type `#` anywhere you write Markdown to link a task: task descriptions, task
comments, every chat (project, team and direct messages), wiki pages and
release notes. A picker opens with the tasks of every project you can see.
Each row shows the task number, its title and its project, and the tasks of
the project you are in come first. Keep typing to narrow the list by number or
by title.

The picked task is inserted as a chip that shows only `#123`. It is stored as
an ordinary Markdown link, `[#123](/project/7/issue/123)`, so it always points
to the right project, wherever it is written or read. Backspace removes the
whole link at once. A `#123` you type yourself without picking a task stays
plain text.

When the link is shown:

- a link to a closed task (one in a final state) is greyed out and struck
  through, and it changes as soon as someone closes or reopens the task
- resting the mouse on the link shows a card with the task's title, project,
  state, type and assignee
- a reader who cannot see the task gets a plain link without a card, and a 404
  when they open it

Project chat messages also support wiki links: `[[Page title]]` becomes a link
to that page, with the same `[[` picker as in the
[wiki editor](wiki.md#writing). The wiki link syntax, including shared pages
(`[[shared:Page title]]`) and headings (`[[Page title#Heading]]`), works the
same way as in the wiki.

### Attachments

Task descriptions, task comments, chat messages (team, project and direct) and
[wiki pages](wiki.md#images-and-files) accept images and other files. Add a file
in any of three ways:

- **Paste** an image or file from the clipboard into the composer
- **Drag and drop** a file onto the composer
- Click the **paperclip** button in the composer toolbar

The file uploads immediately and appears in the composer as a chip. Click the
left or right half of a chip to put the cursor in front of or behind it.
Attachments on the same line show side by side; put each on its own line to
show them one under another. While a file
is still uploading, the message cannot be sent and a new task cannot be saved.

Allowed types are images (PNG, JPEG, GIF, WebP), PDF, plain text and ZIP, among
others. SVG is not allowed. The type is checked from the file content, not its
extension. A file over the size limit is rejected; admins set the limit in
**Admin → Settings → General** (default 25 MB).

In a posted message, images show as uniform thumbnails. Click one to open it
enlarged, move between the images of that message with the arrow keys or buttons,
and press `Esc` to close. The enlarged view shows where you are in the set, e.g.
`3 / 8`. Zoom with the mouse wheel, the zoom buttons or the `+`
and `-` keys, drag the zoomed image to move around, and double-click or press `0`
to fit it back to the screen. Other files show as a card with the name and size;
click the card to download the file. PDFs open in a new tab instead. Only people who can read the task or
conversation can open its attachments. Files uploaded but never sent or saved
are deleted after 24 hours; removing a file from a description or message makes
it count as never sent.

To find a file shared on a task, switch the activity feed to the **Attachments**
chip. It shows only the comments that carry an attachment. The **History** chip
likewise narrows the feed to [field changes](#change-history).

### Emoji shortcuts

The composer turns common ASCII smileys into emoji as you type: write `:)`, `:D`,
`;)`, `:(`, `:P`, `:O`, `>:)` or `<3`, then press space, and the shortcut becomes
the emoji character. Undo ({{keys: Mod+Z}}) brings the shortcut back.

For anything beyond these shortcuts, open the emoji picker in the composer
toolbar, or use your operating system's picker (<kbd>⌃</kbd><kbd>⌘</kbd><kbd>Space</kbd> on macOS,
<kbd>Win</kbd>+<kbd>.</kbd> on Windows) — the composer accepts any emoji character you type.

![The emoji picker open from the composer toolbar, grouped into reactions, people, objects and symbols](../../site/assets/img/emoji-picker.png)

### Views

The same tasks can be viewed four ways — switch views from the project toolbar:

#### Filters

The filter bar is the same in every view — table, Kanban, Calendar, and Gantt —
so a filter you set carries over when you switch views.

**Created** and **Last update** filter by date: pick a rolling window (_Last 7 /
30 / 90 days_) or a **Custom range** of two fixed dates. A rolling window keeps
rolling — set to _Last 30 days_, it still means the last 30 days next month.

**Tags** keeps the tasks carrying at least one of the selected
[tags](tags.md).

#### Quick actions (right-click)

Right-clicking a task opens the same **quick-actions menu** in every view — table,
Kanban, Calendar, and Gantt — so you can edit without leaving the view or opening
the task:

- **State**, **severity**, **type**, and **assignee** — inline selectors
- **Reschedule** — previous/next day, today, remove the date, or pick one from a
  calendar
- An action row along the bottom: start **tracking** time on the task, **split**
  it with AI (see [Task Split](#task-split)), **open** it, **copy its ID**, or
  **delete** it. In the table and on the Kanban board the row also has **Select**,
  which adds the task to the selection for [bulk edit](#bulk-edit).

On the Kanban board the reschedule section is hidden — drag the card instead.

![Quick-actions menu opened on a task in the table](../../site/assets/img/quick-actions.png)

#### Task table

A fast, filterable grid. Sort and filter across task fields.

![Task table with filters](../../site/assets/img/view-table.png)

On a phone the table becomes a list. Each task takes three lines: its number,
type, state, severity and the date of the last change; the title; up to two tags
and the assignee. Tap a task to open it, or **⋮** for its quick actions. The bar
above the list holds **Views**, **Filter**, **Sort**, **Select tasks** and **+**
for a new task. A number on Filter counts the conditions you set; hiding closed
tasks, which the list does by default, is not one of them.

- **Filter** opens the filter from the bottom of the screen, one field per row.
  Changes apply at once; **Reset** goes back to the default filter and leaves
  a saved view.
- **Sort** offers the direction on top, named after the field (_Newest first_,
  _A → Z_), and the field below. Every tap applies.
- **Select tasks**, or holding a task, switches the list to selection mode: a tap
  adds or removes a task, the bar shows how many are selected, **Select all** and
  **Bulk edit**. The cross leaves selection mode. The selection stays when the
  phone turns to a wider layout.

Relation mode is only on a computer; on a phone add relations in the
[task detail](#relations-in-the-task-detail), under **Details → Related**.

![The task list, its filter and selection mode on a phone](../../site/assets/img/table-phone.png)

#### The task on a phone

On a phone an open task reads like a chat: the activity fills the screen and the
comment box stays at the bottom. The properties, the description, the pull
request with the agent run, and the related items are in **Details**.

- A tap on the type, state, severity or assignee in the header opens the
  properties; a tap on the agent run in the bar opens the pull request and the
  run.
- The description is edited only with **Edit description**, so a tap on the
  text scrolls it instead.
- A task with no pull request links one from **⋯**.
- Changes save by themselves, as on a computer.

![A task on a phone, its Details and the Development part](../../site/assets/img/issue-detail-phone.png)

#### Bulk edit

In the table and on the Kanban board you can change many tasks at once.

- **Select tasks**: {{keys: Mod+click}} a row or card to add or remove
  it, <kbd>Shift</kbd>+click to select everything between it and the last one you
  picked (on the board, within one column), or use **Select** in the right-click menu.
  With the keyboard, <kbd>x</kbd> selects the highlighted row or card and
  <kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> extends the selection (on the board, within
  one column). In the table <kbd>Shift</kbd>+<kbd>X</kbd> selects all loaded rows.
  Clicking a task title still opens it, and {{keys: Mod+click}} on the title still opens
  it in a new tab.
- **Edit**: while tasks are selected, the toolbar shows a **Bulk edit (N)** button.
  It (or <kbd>e</kbd>) opens one dialog with the **state**, **severity**, **type** and
  **assignee** dropdowns from the task detail, plus **tags**. Every field starts at
  _No change_, and × puts a field back to _No change_. To unassign the tasks, pick
  **Unassigned** at the top of the assignee list. Agents are not offered: each agent
  run is started on its own task, so assign agents one task at a time. Each tag shows
  how many of the selected tasks have it; click it to cycle between leaving it as it
  is, adding it to all, and removing it from all.
- **Review**: before anything is written, a review step lists the changes. **Apply**
  writes all tasks in one transaction: either every task changes or none does. People
  get the same notifications as for a single edit (assigned, state and severity
  changes), one per task.
- You can edit up to **100 tasks** at once. Loading more rows keeps the selection;
  changing the filter, the sprint, or the view clears it, and so does <kbd>esc</kbd>.

![Bulk edit dialog for three selected tasks: a new state picked, one tag added, the other fields at No change](../../site/assets/img/bulk-edit.png)

#### Kanban

A drag-and-drop board grouped by state. Move a card between columns to change its
state.

![Kanban board](../../site/assets/img/view-kanban.png)

#### Calendar

Tasks placed on a calendar by their schedule (FullCalendar). Drag to
reschedule.

- **Keyboard**: <kbd>t</kbd> or <kbd>Home</kbd> jumps to today,
  <kbd>←</kbd>/<kbd>→</kbd> step to the previous/next period, and
  <kbd>+</kbd>/<kbd>-</kbd> change granularity (month → week → day)

![Calendar view](../../site/assets/img/view-calendar.png)

#### Gantt

A full project timeline:

- Task bars on a zoomable timeline
- **Dependency arrows** between related tasks, drawn by dragging the
  **connection handle** on one bar's edge onto another bar
- **Drag** a bar to move it or **resize** its edge to change duration —
  dependent dates **cascade** to stay valid
- **Schedule** a backlog item by dragging it from the WBS side panel onto the
  timeline
- **Reorder rows** by dragging a scheduled task up or down in the WBS side
  panel — the manual order is saved and persists across reloads. Dependency
  arrows are independent of row order.
- **Critical path** highlighting
- **Minimap** and a **WBS** (work-breakdown) side panel
- **Keyboard**: <kbd>t</kbd> or <kbd>Home</kbd> jumps to today (also a **Today**
  toolbar button), <kbd>+</kbd>/<kbd>-</kbd> zoom, <kbd>←</kbd>/<kbd>→</kbd> pan

##### Summary tasks and the outline

A task with at least one scheduled subtask (a Parent / Child relation) is a
**summary task**:

- Its **start and end are computed** from its subtasks: the earliest start and
  the latest end below it. They are stored on the task, so the detail, calendar,
  table and the API all show the same dates. They are read-only everywhere and
  marked **Computed from subtasks**.
- Its **progress** is the time tracked on all its subtasks plus its own, against
  the estimate of its leaf subtasks (a subtask without an estimate counts as one
  hour). The bar stops at 100 % and shows how far it is over.
- On the timeline it is a thin dark bar with pointed ends and no resize handle.
  **Dragging it moves every scheduled subtask** by the same amount, and the
  usual cascade then moves whatever depends on them. It will not move earlier
  than a subtask's own predecessor outside the group allows.
- A **dependency on a summary** applies to its whole group.
- A parent whose subtasks are all in the backlog stays a normal task. When some
  subtasks are still unscheduled, the row shows **+N in backlog**.
- Before a task with its own estimate becomes a summary, the drag hint warns
  about it and a dialog asks whether to **move the estimate to a new subtask**,
  drop it, or cancel the move.

The WBS panel shows the tree:

- Rows are **indented** and **numbered** (1, 1.1, 1.2.1). The chevron collapses
  a group and shows how many rows it hides. **1 / 2 / 3 / All** in the panel
  header fold the whole plan to that level; once you fold rows by hand, none of
  them is highlighted. What you collapse is remembered per project.
- **Indent** the selected task under the row above it with <kbd>Tab</kbd> or
  {{keys: Alt+Shift+→}},
  **outdent** it with <kbd>Shift</kbd>+<kbd>Tab</kbd> or
  {{keys: Alt+Shift+←}}. An outdented task
  moves right after its old parent's group; the rows below it stay where they were.
- **Drag a row**: drop it on the top or bottom edge of another row to place it
  before or after, or on the middle of a row to make that row its parent. A
  hint under the dragged row says what the drop will do. Dragging a row sideways by
  about two characters indents or outdents it. A group moves with its parent,
  and a task cannot be dropped into its own group.
- When a filter hides a task's parent, the parent is still shown as a greyed
  **context row** above it.

![Gantt timeline with dependency arrows](../../site/assets/img/view-gantt.png)

![Dragging a subtask before its sibling in the WBS panel](../../site/assets/img/gantt-reorder.webm)

### States, severities & task types

Project settings let you add, rename, reorder, and delete the states,
severities, and task types tasks move through. Deleting one that's still in use
doesn't silently orphan data:

- If the state, severity, or type is **unused** — no tasks reference it, it
  isn't the project default, and (for states) no workflow event maps to it —
  it's removed immediately after a plain confirmation.
- If it's **in use**, a dialog shows how many tasks are affected (plus
  whether it's the project default or mapped to a workflow event) and asks you
  to either **migrate** everything to another state/severity/type or explicitly
  **unassign** it. Nothing is deleted until you choose.
- If it's the **last** one of its kind in the project, there's nothing to
  migrate to, so the dialog only offers unassign.

#### Task types

A task's **type** says what kind of work it is — new projects start with
**Bug**, **Feature**, and **Task**, and you can add your own (Spike, Chore,
Support, whatever fits). The type is **optional**: a new project has no default
type, so tasks stay untyped until you pick one. Set a default in project
settings if you'd rather every new task start with one.

![Task types in project settings: the three starter types, drag handles to reorder them, and the default-type picker](../../site/assets/img/project-task-types.png)

Types are deliberately monochrome. Colour on a task already means two things —
the state badge and the severity dot — so a third colour would make all three
harder to read at a glance. The type renders as a plain outlined label instead.

You'll see the type in the **task table** (its own sortable column, ordered the
way you arranged the types in settings), on **Kanban cards**, in the **task
detail**, and in the **quick-actions** popover. It is deliberately left out of
the Calendar and Gantt views, where an event or a short bar has no room for it
without pushing the task title out.

Filter by type in the filter panel — including a **"tasks with unset types"**
toggle — and save that filter into a view like any other.

### Automatic state changes

**Project settings → Automatic state changes** (project owner only) maps
**workflow events** to task states: when an event fires, the task's state
updates to whatever you mapped it to; leave an event unmapped to skip it. The
events are grouped by what can trigger them:

![The Automatic state changes panel, with each workflow event on the left and the task state it maps to on the right](../../site/assets/img/workflow-state-map.png)

- **Any linked pull request** — **Done** and **Failed**, because they fire for
  **both** an agent-opened PR and a **manually linked** one. A background check
  runs every **60 seconds** (configurable with `MERGE_POLL_INTERVAL`): once a
  linked PR/MR is merged the task picks up the state mapped to **Done**, and
  once one is **closed without merging** it picks up the state mapped to
  **Failed**. For **manually linked PRs**, a task already in a **final** state
  is left alone — the PR status pill still updates, but the task's state does
  not change. **Agent runs apply the mapping regardless of the task's current
  state.**
- **Agent runs only** — the other six events fire **only** for
  [agent runs](../agentic-workflow/agents.md). Linking an already-open PR to a
  task does **not** fire **Waiting for merge** — that stays an agent-only
  signal, so manually linking a PR never jumps the state to whatever you mapped
  it to.

| Event | Fires when |
| --- | --- |
| **Queued** | A run is queued: when it starts, when you press Continue or assign an agent to a failed or cancelled run, or when you send it your comments |
| **In progress** | The agent starts working on a step, including right after you approve one |
| **Awaiting input** | The agent asks a question and waits for your answer |
| **Awaiting approval** | The agent's output waits for your review |
| **Waiting for merge** | The agent opens a pull request |
| **Done** | The pull request is merged, whether the agent opened it or you linked it |
| **Failed** | A step errors, the run is lost, or its pull request is closed without merging |
| **Cancelled** | The run is cancelled, including when you restart it |

Mapping several events to the same state is fine — the task simply stays put.
If a mapped state is later deleted, the mapping is dropped and the event
becomes a no-op rather than failing the run.

## Relations & scheduling

Link tasks to express how work connects:

| Relation       | Meaning                                                           |
| -------------- | ----------------------------------------------------------------- |
| **Hierarchy**  | Parent / child breakdown; the parent becomes a summary task       |
| **Schedule**   | One task must come before another (drives Gantt arrows & cascade) |
| **Duplicate**  | Marks duplicates                                                  |
| **Relates-to** | Loose association                                                 |

Create schedule relations in the Gantt view by dragging the **connection
handle** on a task bar onto another bar (the side you connect — start vs.
finish — picks the sub-type: finish-to-start, start-to-start, etc.). While
dragging, the target handle lights up and the line snaps onto it — that's the
"release here to connect" cue; dropping anywhere on the bar connects to its
nearer side. Cycles are rejected, including ones that go through a parent and its
subtasks: a schedule relation and the parent / child tree may not form a loop.
A schedule relation between a summary and one of its own subtasks is refused too.
Relation validity is also enforced at the database level.

![Dragging to create a relation](../../site/assets/img/relation-drag.webm)

### Relations in the task detail

The **Relations** panel under the description is closed until you click it, and then
stays open while you go from task to task. Its head shows the number of relations.
The relations are grouped by kind: **Parent**, **Children**, **Scheduled by**,
**Schedules**, **Duplicates** and **Relates to**. Each row has the state and the
assignee of the other task and opens it. Above the title is the path of parent tasks;
on a phone only the direct parent.

The **+** in the head of the panel offers two ways to add a relation:

- **Create new task** creates a task and links it at once, as a child unless you
  choose another relation. When the first scheduled subtask would turn a task with
  its own estimate into a summary task, you choose whether the estimate moves to a
  new subtask or is dropped.
- **Add existing task** links a task found by its number or title.

Schedule relations take a link type and a lag such as `2d 4h` or `-1d`, where a day
is 24 hours.

The cross removes a relation. A task has one parent; to change it, remove the
relation and add the new parent.

Adding and removing relations needs the right to edit the task, and creating a
linked task the right to create one. Relations changed by others show up without a
reload in the detail, the table and the Gantt.

## Tracker — time tracking

Log time against a task and each entry lands in its **activity feed** — filter
the feed to the **🕐 Time** chip to see just the tracked time, per contributor.

![Tracked time in the task activity feed, filtered to the Time chip](../../site/assets/img/tracker.png)

Time can also be entered by hand in the task's **Tracker** field: type the
length and use the field's **day button** to log it to **Today**, **Yesterday**
or an earlier day picked from its calendar. Future days cannot be logged.

### The running timer

Start a timer from a task's detail, from the **Time** section of the quick
actions popup, or from the command palette. Only one timer runs at a time — if
one is already running on another task, you are asked whether to submit it and
switch.

![The switch dialog: the timer running now above, the task about to start below, and the Submit and switch action](../../site/assets/img/timer-switch.png)

While a timer runs it appears in the left menu, above Notifications, as a small
control:

- the **stopwatch and clock** open a panel with the task (a link to it), today's
  total, a chart of when the work happened, and the confirm, pause and discard
  actions;
- the button next to it **pauses and resumes** the timer.

![The timer in the left menu with its panel open: elapsed time, today's total, the day chart, a note field and the confirm, pause and discard actions](../../site/assets/img/running-timer.png)

In the folded menu only the clock stays; its tooltip adds the task number, and
pausing moves into the panel. There is nothing in the menu when no timer runs. A running timer keeps
counting on its own: reload the page, close the tab, or sign in on another
device and it is still running, with the time it should have. Have the app open
in several tabs and they all show the same timer — start, pause or stop it in
one and the others follow immediately.

When you confirm a timer you can attach a **note** describing what you did.
Entries in the activity feed can be edited or deleted afterwards by whoever
logged them (project owners can correct anyone's), including the note.

Your **My page** charts the week's tracked time in its **Statistics** section.
Clicking a segment of that chart opens the entries of the same task logged on
that day. A segment with a single entry opens its edit form straight away, one
with several entries opens a list first. Every entry can be edited there (the
day, the length, the note) or deleted, and the chart redraws immediately.

A single entry is capped at **24 hours**, so a timer left running overnight
cannot distort a task's totals. The control turns amber and warns you once a
timer has been running for more than eight hours.

## AI features

> These run **inside the API** using the provider configured in
> [Configuration](./configuration.md) (`AI_PROVIDER` & friends). They need an AI
> key — or a local **Ollama** for no cloud keys. They are independent of the
> [agent gateway](./gateway.md).

### Agent skills

Named Markdown instructions injected into an agent run's prompt, per stage —
how your project runs its tests, what conventions bind, what "done" means. An
admin manages the catalog, each project picks which skills apply to which stage,
and either can be overridden for a single run. See
[Agent skills](./agent-skills.md).

### Quality Check

When creating or editing a task, the AI scores its quality inline and suggests
improvements (missing context, weak acceptance criteria, etc.). Apply a
suggestion or ignore it — **you approve**. The quality badge is visible to every
user.

![Quality check — low score with suggestions](../../site/assets/img/quality-low.png)

![Quality check — high score after improvements](../../site/assets/img/quality-high.png)

### Project Kickstarter

Describe a project in a few sentences and the AI generates a **staged backlog**:
titles, descriptions, estimates, and schedule relations. Review it in a
**staging view**, then **accept** to save everything in one click. Input length
is capped by `PROJECT_BUILDER_DESCRIPTION_MAX_LENGTH`.

![Project Kickstarter — description to backlog](../../site/assets/img/kickstart.webm)

### Task Split

Click **split** on any task to break it into child tasks. The split happens in
two steps:

1. **Guide the split (optional).** A dialog opens where you can add suggestions
   for _how_ the task should be broken down — e.g. "split per UI screen" or
   "one task per endpoint". Leaving it empty lets the AI decide on its own. Then
   click **Generate**.

    ![Split dialog — optional suggestions before generating](../../site/assets/img/split-dialog-before-generate.png)

2. **Review and accept.** The AI returns the proposed child tasks. Review them
   and **accept** to create them — nothing is saved until you confirm.

    ![Split dialog — generated child tasks awaiting acceptance](../../site/assets/img/split-dialog-after-generate.png)

### MCP server

The API exposes its operations as **MCP tools** (`create_issue`, `list_issues`,
`update_issue`, `add_relation`, …), so MCP-capable clients (Claude Code, Cursor)
can drive the backlog natively.

The MCP `create_issue` tool fills an omitted `state_id`, `severity_id` or
`issue_type_id` with the project's default state, severity and type (the ones
configured in project settings); without a default the field stays empty. REST
and the UI fill no defaults — a task created without a state stays stateless
there, which is deliberate.

The dates and estimate of a summary task are computed, so `update_issue` and
`bulk_update_issues` refuse to change them with `SUMMARY_COMPUTED`. Move the
subtasks instead, and leave summary tasks out of a bulk date change.

Tags have their own tools (`list_tags`, `create_tag`, `update_tag`,
`delete_tag`) and a `tag_ids` argument on the issue tools — see
[Tags](tags.md#api-and-agents).

`list_issues` accepts `updated_within` and `created_within` as rolling windows —
`"2h"`, `"30d"`, `"1d8h6m"` (units: `d` = 24h, `h`, `m`, `s`). Prefer them over
computing dates: the server resolves the window, so an agent never has to know
today's date. A value that cannot be parsed is rejected with **422**.

- Full endpoint: `http://<host>/mcp/sse`
- Restricted planning subset: `http://<host>/mcp/plan/sse`
- Authenticate with an agent/user API key (Bearer)

#### Attachments over MCP

Files never travel through MCP. `get_attachment` and `upload_attachment` hand
out a **one-time link** that the client uses with `curl`; each link is valid for
**5 minutes** and is spent by its first use, even if the transfer fails. A used
or expired link answers **404**. Using a link checks access again, as any
download or upload does: if the issuer lost access to the task since, it answers
**403**. Like in the tracker, the uploader of a file can still download it. `list_attachments` and `upload_attachment` take
the task's internal `issue_id` (the `idIssue` field), not its `#` number.
A link comes as a `url` on the tracker's public address and as a `path` without
it, for a client that reaches the tracker at another address; the gateway joins
the `path` to its `TRACKER_URL`.

- `list_attachments(issue_id)` lists the files a task links from its description
  (`idMessage` is null) and from its comments. A file linked from both appears
  twice.
- `get_attachment(attachment_id)` takes the UUID of an `attachment:` link and
  returns the file's metadata, a `url`, a `path` and a `localName`, a file name that is
  safe in a shell command. Download it with
  `curl -fSL -o "${TMPDIR:-/tmp}/<localName>" "<url>"`. The file always arrives
  as a download, never as a preview.
- `upload_attachment(issue_id, file_name)` returns a `url` and a `path`. Send the file with
  `curl --fail-with-body -sS -T <local file> "<url>"`; the answer holds the
  `idAttachment` and a markdown link. Put that link into a comment, the task
  description or the message of `complete_stage`: like any upload, a file whose
  link appears nowhere is deleted after 24 hours.

The upload checks the same types and size limit as the composer (see
[Attachments](#attachments); no SVG, no HTML). A refused upload answers
**413 `ATTACHMENT_TOO_LARGE`**, **415 `ATTACHMENT_TYPE_NOT_ALLOWED`** or
**411 `CONTENT_LENGTH_REQUIRED`**; an empty file answers **400**. The upload must
state its size: `curl -T <file>` does, `curl -T -` (from stdin) does not. A 411
or 413 is refused before the link is read, so the link stays usable; after any
other refusal ask for a new link.

Access is checked when the link is handed out, as the user of the MCP
connection. `upload_attachment` is the one write tool of the planning endpoint,
so every stage can hand over a file it prepared. The chat endpoint has no
`upload_attachment`, and a chat reads only the attachments of the tasks and
projects in its scope, not wiki, team or direct ones.

## Command palette & keyboard shortcuts

Press {{keys: Mod+K}} anywhere to open the
**command palette** — one keyboard-driven entry point for navigation, task actions,
and search. Start typing to fuzzy-match; use <kbd>↑</kbd>/<kbd>↓</kbd> to move,
<kbd>↵</kbd> to run, {{keys: Mod+Enter}} to run without closing, <kbd>⇥</kbd> to
complete the highlighted item into the input, and <kbd>esc</kbd> to clear or close.

Type a **prefix** to scope the search, or jump straight in with a dedicated shortcut:

- <kbd>&gt;</kbd> — **commands** on the open task (set state, set severity, assign, clone)
- <kbd>@</kbd> — **people** in the current project (on a task, picking someone assigns them to it)
- <kbd>#</kbd> — **tasks** (type the number to jump straight to `#428`)
- <kbd>/</kbd> — **navigation** (Overview, Tasks, Board, Calendar, Gantt, Settings,
  switch project) — press bare <kbd>/</kbd> to open the palette already in navigation
- <kbd>?</kbd> — open the **keyboard-shortcuts** help sheet

Searching in the _all_ scope with no results offers a **Create task “…”** action that
files a new task titled with what you typed and drops you on its detail to flesh it out.
Actions that change data respect your project role — a viewer sees navigation and search
but not create/edit commands. In the task list and on the Kanban board,
<kbd>j</kbd>/<kbd>k</kbd> (or <kbd>↓</kbd>/<kbd>↑</kbd>) move the highlight and <kbd>↵</kbd>
opens the highlighted task; the same keys go through the [agent runs](../agentic-workflow/agent-runs.md#keyboard). On the board <kbd>h</kbd>/<kbd>l</kbd> (or <kbd>←</kbd>/<kbd>→</kbd>)
move between columns, and in swimlanes <kbd>↓</kbd>/<kbd>↑</kbd> continue into the next lane;
<kbd>x</kbd>,
<kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Shift</kbd>+<kbd>X</kbd>, <kbd>e</kbd> and
<kbd>esc</kbd> drive the [bulk edit](#bulk-edit) selection. The Gantt and the Calendar share
the same bindings: <kbd>t</kbd> (or <kbd>Home</kbd>) jumps to today,
<kbd>+</kbd>/<kbd>-</kbd> change zoom/granularity and <kbd>←</kbd>/<kbd>→</kbd> pan the
timeline or step between periods. Shortcuts never fire while you are typing in a text
field.

![Command palette open over the task list](../../site/assets/img/command-palette.png)

## Real-time collaboration

- **Messaging** — per-context chat
- **WebSocket notifications** — creating, editing (state, severity, assignment,
  schedule — including Gantt drag/resize cascades), and deleting a task propagates
  live to every connected client, and so do added and removed relations: every open view (table, Kanban, Calendar,
  Gantt) reloads and marks the changed task with a short **pulse**; a Kanban
  card that changed column glides there in real time. A new comment shows at once in
  the open task of every project member, also your own from another device or over
  MCP. Comment
  notifications go only to task participants (see
  [Participants & notifications](#participants--notifications)); participant
  list changes also broadcast over WebSocket so the UI updates without a reload

### HTML mockup previews (agent design output)

When a task asks for a UI to be sketched first — either in the **task
description** or in a **comment** ("create a mockup first", "I want to see some
mockups") — the agent attaches a working HTML mockup in its **Design** output
using a fenced ` ```mockup ` block. Instead of a wall of code, the design
comment in the **task activity feed** shows a compact **UI Mockup** card; click
it to open the mockup full-size, rendered live.

The mockup runs in a **sandboxed `<iframe>`** with no access to the app, your
session, or the API — its scripts and styles execute in an isolated origin behind
a strict content-security policy, so previewing an AI-proposed design is safe.

    ```mockup title="Login screen"
    <button style="padding:.5rem 1rem">Sign in</button>
    ```

The mockup card renders alongside the agent's design write-up, next to the same
` ```diff ` blocks the plan stage produces. The agent only attaches a mockup when
the task explicitly asks for one.

A fenced ` ```mermaid ` block in a comment renders as a diagram, with the same
syntax as in the [wiki](wiki.md). A fenced ` ```plantuml ` block works the same
way — rendered through the configured PlantUML server in comments, chat
messages and task descriptions alike. While no PlantUML server is configured,
the block stays a plain code block.

![UI mockup cards in a design comment — one chosen](../../site/assets/img/message-mockup.png)

## Single sign-on

People can sign in with their company account over OpenID Connect or SAML 2.0,
with users and groups kept in sync over SCIM. It is a paid feature of the
commercial image, see [Single sign-on](./sso.md).

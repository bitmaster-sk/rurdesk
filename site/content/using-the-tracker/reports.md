---
title: Reports
description: See the tasks and tracked time of a project as numbers, charts and tables. Build a report by hand or with an agent, filter it, share it with the project and print it.
---

# Reports

A **report** shows the tasks and tracked time of a project as numbers, charts
and tables. The server computes them each time you open the report, so the data
are always up to date. The time of the data is written below them.

Open **Reports** in the project menu, or run *Open reports* from the command
palette ({{keys: Mod+K}}). The list shows the reports shared in the project
first and your private ones after them.

## Creating a report

Click **New report** and choose what it starts with. All choices are also in the
command palette.

- **Empty report** has no content and opens for editing.
- **New report with AI** is also empty and opens with a panel where you
  [tell an agent](#building-a-report-with-an-agent) what the report should show.
- **Common numbers and charts** has the number of open tasks, the tracked time,
  the number of new tasks, open tasks by status and by severity, new tasks by
  week and tracked time by person.

A new report is private. Rename it and give it a description with **Rename** in
the menu next to **Print**. Anyone who can create tasks in the project can create
reports, at most 100 in one project.

## Editing the content

Click **Edit**. The button is there when you may manage the report. Nothing
changes for others until you click **Save**; **Cancel** returns to the saved
report. When you leave the page with unsaved changes, it asks you first.

![Report opened for editing](../../assets/img/report-editor.png)

A report consists of blocks, at most 24 of them:

- **Add block** adds a number, a pie, bar or line chart, a table or a text at the
  end of the report.
- The pencil opens the settings of a block.
- Drag a block by its handle to move it. On a phone, or with the keyboard, use
  **Move earlier** and **Move later** in the menu of the block.
- The menu also changes the width of the block and deletes it.

### Settings of a block

![Settings of a new block with its preview](../../assets/img/report-block-dialog.png)

- **Show as** is the kind of the block, and **Width** is the part of the row it
  takes.
- **Data** picks tasks or time entries, and **Value** what is counted from them,
  for example the number of tasks, their estimated time, the tracked time or
  [how long they took](#closed-tasks-and-how-long-they-take).
- **Split by** makes one group for each value, for example a status, a person or
  a week. Tables and some charts can be split once more with **Then by**.
- **Groups shown** limits their number, and **Order** says which come first.
- **Conditions** narrow down the data of this block only, for example to open
  tasks. The data must meet all of them.
- **Report filters** say how the block uses the filters above the report. A block
  can ignore a filter, or use it for another field.

The preview shows the data as the report will, with the filters that are chosen
now. **Apply** puts the block into the report, which still has to be saved.

### Choosing the filters

**Filters** next to **Add block** adds, removes and orders the filters above the
report, at most 8. For tasks and for time entries choose the field each filter
is used for, or **Not used**. The **Default value** is the one everybody starts
with.

### When somebody else changes the report

If the content was changed while you were editing it, saving asks what to do:

- **Overwrite** replaces their changes with yours,
- **Save as a copy** keeps their report and saves your work as a new one,
- **Keep editing** returns to your changes without saving them.

If the report was deleted or you can no longer open it, you can still save your
work as a copy.

## Closed tasks and how long they take

![Closed tasks by week and their median cycle time](../../assets/img/report-cycle-time.png)

A task is closed when it is in a *final* state, one with **End state** switched on in the
project settings. To see how many tasks were closed each week, pick tasks, split them by
**Closed** and choose **By week**. **Closed** can
also be a condition of a block and the field of a period filter. For time entries it picks
the time tracked on the tasks closed in the period.

Two values tell how long the work takes:

- **Lead time** runs from creating a task to closing it.
- **Cycle time** runs from starting the work on a task to closing it. The work starts when
  the task first moves to a state that is neither a start state nor a final one. A task that
  went straight to a final state has no cycle time.

Both are calendar time, nights and weekends included, and are shown in days and hours. Both
count only closed tasks. When a task is reopened, its time of closing is cleared, and the next
closing counts.

Each of them comes in three forms. The **median** is the middle one: half of the tasks took
less. **85% of tasks** is the time most tasks fit into, useful for a promise of a date. The
**average** is easily distorted by a single forgotten task. A week without a closed task has
no value, so a line has a gap there.

### How many tasks are counted

Below such a block there is a note, for example *12 of 14 closed tasks counted*. The remaining tasks are closed too, but the time the block needs is not known:

- The times of older tasks were filled in from their history. A task with no recorded change of
  its state, or with an incomplete history, stays without them.
- A task has no time of closing when its state was marked final only later, while the task was
  already in it.
- For cycle time, tasks without a start of the work are not counted either.

When you reopen an older task whose start is not known and work on it again, its cycle time is
measured from the reopening, so it is shorter than the whole work on the task.

When the block has a period, the total holds the tasks closed in it and those without a time
of closing that may belong to it: they were created before its end and last changed after its
start. So a change of an old closed task can raise the total.

## Building a report with an agent

Instead of adding blocks yourself, you can describe the report to an
[agent](../agentic-workflow/agents.md) and it builds the content for you. Open the
panel with:

- **New report with AI**,
- **Edit with AI** in the menu next to **Print** of an existing report,
- **AI** in the bar of a report that is open for editing.

![Dialogue with an agent beside the report it builds](../../assets/img/report-agent.png)

Pick one of the agents of the project, its model and thinking effort, and click
**Start**. Without an agent in the project the panel says so; an owner of the
project adds one in the project settings.

Write what the report should show, for example *open tasks by person and the time
tracked last month*. The agent sees the report as you have it in the editor, with
your unsaved changes. It answers in one of two ways:

- **It asks**, when something is not clear. The report stays as it was; answer in the
  panel.
- **It puts a draft into the report.** You see it with its data at once, but it is not
  saved. Go on by hand, write what to change, or click **Save**. **Undo** in the panel
  returns the content from before the draft, until you change something, save or send
  another message.

While the agent works, the content cannot be changed or saved; the filters work.
**Stop** ends its work and leaves the report as it is. After an error, **Retry**
sends the same message again with what is in the editor now.

You can close the panel to look at the report. The agent goes on, and a message you have
not sent yet is still there when you open the panel again.

The agent changes the blocks and the filters only. It cannot save the report, rename
it or share it, and it does not change tasks.

### Coming back to an unfinished draft

You can leave the page while the agent works. When you return before it finishes, the
report opens with the content you sent and waits for the draft. When it has finished
in the meantime, or somebody has saved the report since you sent the message, the
report opens as it is saved and offers the unfinished draft once it is ready:

- **Use draft** puts it into the editor,
- **Discard** forgets it and keeps the report as it is saved.

Until you choose, you cannot send another message. The offer also tells you when the
report has changed since. The same offer appears in another tab where you have the
report open; that tab is never overwritten by itself.

### Who sees the dialogue

Only you see it, even in a shared report. Everybody who may manage the report can have
their own dialogue. **Start over** deletes yours, so you can start again, also with
another agent; what is in the editor stays there. Deleting the report deletes all
dialogues about it.

## Copying a report

**Save as a copy** in the menu of the report creates your own private report with
the same content. Use it to change a report that somebody else shares. Anyone who
can open the report and create tasks in the project can copy it.

## Filters

The filters are above the data, and a change applies at once. Whoever manages the
report [chooses which filters it has](#choosing-the-filters).

A report that starts with common content has two:

- **Created / Tracked on** limits the period, the last 30 days in a new report. It counts new
  tasks by the day they were created and tracked time by the day it was tracked.
  Open tasks ignore it: the report shows all of them. Days follow the time zone
  of your browser.
- **Assignee / Person** picks people. It counts the tasks assigned to them and the time
  they tracked. People who left the project but still have tasks or tracked time
  in it are offered too.

The filters you choose are kept in the address of the page. They stay after a
reload, and a copied link opens the report with the same filters. They do not
change the report for anybody else.

**Save filters** makes the current filters the ones everybody starts with. The
button is there when they differ from the saved ones and you may manage the
report. When somebody else saved other filters in the meantime, only the filters
you changed are replaced and theirs stay.

## Sharing

**Share with the project** in the menu of the report lets every member of the
project open it, viewers included. **Stop sharing** makes it private again.

| Who | Private report | Shared report |
|---|---|---|
| Author | opens and manages | opens and manages |
| Project owners and admins | no access | open and manage |
| Other members | no access | open, filter, print and copy |
| Viewers | no access | open, filter and print |

Managing means to edit the content, rename, share, save filters and delete. When a project owner
stops sharing a report of somebody else, only its author can open it from then
on; the dialog warns about that. Deleting a user account also deletes the reports
of that user, the shared ones included.

## Printing

**Print** opens the print dialog of the browser, where you can also save a PDF.
Only the report is printed, without the menu and the buttons. The filters are
written above the data in words. Charts are not split between pages, and a long
table repeats its header on every page.

## When something does not show

- **Some groups are not shown**: a chart or a table shows a limited number of
  groups. Narrow the report down with the filters.
- **The block took too long** or **The report ran out of time**: the data are too
  large to compute in time. The other blocks are not affected. Choose a shorter
  period.
- **Reports are busy right now**: the server computes several reports at once.
  Click **Try again** in a moment.

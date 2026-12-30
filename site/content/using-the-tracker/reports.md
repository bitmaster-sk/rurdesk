---
title: Reports
description: See the tasks and tracked time of a project as numbers, charts and tables. Filter a report, share it with the project and print it.
---

# Reports

A **report** shows the tasks and tracked time of a project as numbers, charts
and tables. The server computes them each time you open the report, so the data
are always up to date. The time of the data is written below them.

Open **Reports** in the project menu, or run *Open reports* from the command
palette ({{keys: Mod+K}}). The list shows the reports shared in the project
first and your private ones after them.

## Creating a report

Click **New report** and choose what it starts with. Both choices are also in the
command palette.

- **Empty report** has no content and opens for editing.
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
  for example the number of tasks, their estimated time or the tracked time.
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

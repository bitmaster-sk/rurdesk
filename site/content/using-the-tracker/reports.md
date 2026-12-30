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

Click **New report**, or run *New report* from the command palette. Every report
starts with the same content:

- the number of open tasks, the tracked time and the number of new tasks,
- open tasks by status and by severity,
- new tasks by week,
- tracked time by person.

A new report is private. Rename it and give it a description with **Rename** in
the menu next to **Print**. Anyone who can create tasks in the project can create
reports, at most 100 in one project.

The content of a report cannot be changed in the app yet.

## Filters

The filters are above the data, and a change applies at once.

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
| Other members and viewers | no access | open, filter and print |

Managing means to rename, share, save filters and delete. When a project owner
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

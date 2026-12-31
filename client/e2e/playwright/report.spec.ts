import { APIRequestContext, Locator, Page, expect, test } from '@playwright/test';
import { createStubGatewayAgent } from './support/agent';
import { authHeaders } from './support/auth';
import { Interaction } from './support/interaction';
import { stateIdOf, tokenOf } from './support/sprint';
import { TestUser, createUser } from './support/user';

// The server computes the periods in the time zone of the browser from data built into it.
test.use({ timezoneId: 'Europe/Bratislava' });

const PRINT = { media: 'print' } as const;

const block = (page: Page, id: string): Locator => page.locator(`[data-block="${id}"]`);
const number = (page: Page, id: string): Locator => block(page, id).getByTestId('report-number');

async function openNewReport(page: Page): Promise<number> {
    await page.getByTestId('sidebar-link-report').click();
    await page.getByTestId('report-new').click();
    await page.getByRole('menuitem', { name: 'Common numbers and charts' }).click();
    await page.waitForURL(/\/report\/\d+$/);
    await expect(page.getByTestId('report-grid')).toBeVisible();
    return Number(page.url().match(/\/report\/(\d+)$/)![1]);
}

async function pickMenuItem(page: Page, name: string): Promise<void> {
    await page.getByTestId('report-menu').click();
    await page.getByRole('menuitem', { name }).click();
}

async function choose(page: Page, idInput: string, name: string): Promise<void> {
    await page.locator(`#${idInput}`).click();
    await page.getByRole('option', { name, exact: true }).click();
}

const blockIds = (page: Page): Promise<(string | null)[]> =>
    page
        .getByTestId('report-block')
        .evaluateAll(nodes => nodes.map(node => node.getAttribute('data-block')));

async function addMember(
    request: APIRequestContext,
    baseURL: string,
    token: string,
    idProject: number,
    user: TestUser
): Promise<number> {
    const idUser = await Interaction.currentUserId(
        request,
        baseURL,
        await Interaction.apiToken(request, baseURL, user)
    );
    const res = await request.post(`${baseURL}/api/private/project/${idProject}/member/user`, {
        headers: authHeaders(token),
        data: { idUser, role: 'member' }
    });
    expect(res.ok(), await res.text()).toBe(true);
    return idUser;
}

// Scenario:
// - create a user with a project and one open task
// - open Reports from the project menu, find the list empty and start a new report
// - assert the new report counts the task and the page needs one request for the data
// - lift the period, assert the address and the filter survive a reload
// - save the filters, assert the address is clean and the filter still lifted after a reload
// - rename and share the report, open it as another member who may only copy it
// - make it private again and assert the other member finds no such report
test('a report is created, filtered, saved and shared', async ({
    page,
    request,
    baseURL,
    browser
}) => {
    const user = await createUser(request, baseURL!, 'report-author');
    const colleague = await createUser(request, baseURL!, 'report-reader');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Report Project');
    const token = await Interaction.apiToken(request, baseURL!, user);
    await addMember(request, baseURL!, token, idProject, colleague);
    await Interaction.createIssue(page, idProject, {
        title: 'Counted task',
        description: 'Created by the report e2e test.',
        state: 'New',
        severity: 'Medium'
    });

    await page.getByTestId('sidebar-link-report').click();
    await expect(page.getByTestId('report-empty')).toBeVisible();
    const queries: string[] = [];
    page.on('request', sent => {
        if (sent.url().endsWith('/api/private/report/query')) {
            queries.push(sent.postData() ?? '');
        }
    });
    const idReport = await openNewReport(page);
    await expect(number(page, 'open')).toHaveText('1');
    await expect(number(page, 'new')).toHaveText('1');
    await expect(number(page, 'tracked')).toHaveText('0m');
    await expect(block(page, 'tracked-by-person').getByTestId('report-no-data')).toBeVisible();
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('"tz":"Europe/Bratislava"');

    const period = page.getByTestId('report-filter-period');
    await expect(period).toContainText('Last 30 days');
    await period.getByRole('button', { name: 'Clear' }).click();
    await expect(page).toHaveURL(/filters=/);
    await expect(period).toContainText('All');
    await page.reload();
    await expect(number(page, 'new')).toHaveText('1');
    await expect(period).toContainText('All');

    await page.getByTestId('report-save-filters').click();
    await expect(page).toHaveURL(new RegExp(`/report/${idReport}$`));
    await page.reload();
    await expect(number(page, 'new')).toHaveText('1');
    await expect(period).toContainText('All');

    await pickMenuItem(page, 'Rename');
    await page.getByTestId('report-name-input').fill('Weekly');
    await page.getByTestId('report-rename-save').click();
    await expect(page.getByTestId('report-name')).toHaveText('Weekly');

    const context = await browser.newContext({ timezoneId: 'Europe/Bratislava' });
    const other = await context.newPage();
    await Interaction.login(other, colleague);
    await other.goto(`/project/${idProject}/report/${idReport}`);
    await expect(other.getByTestId('report-missing')).toBeVisible();

    const shared = page.waitForResponse(
        res => res.request().method() === 'PATCH' && res.url().endsWith(`/report/${idReport}`)
    );
    await pickMenuItem(page, 'Share with the project');
    expect((await shared).ok()).toBe(true);
    await other.goto(`/project/${idProject}/report`);
    await expect(other.getByTestId('report-row')).toContainText('Shared');
    await other.getByTestId('report-open').click();
    await expect(number(other, 'open')).toHaveText('1');
    await expect(other.getByTestId('report-edit')).toHaveCount(0);
    await other.getByTestId('report-menu').click();
    await expect(other.getByRole('menuitem')).toHaveText(['Save as a copy']);
    await other.keyboard.press('Escape');

    const hidden = page.waitForResponse(
        res => res.request().method() === 'PATCH' && res.url().endsWith(`/report/${idReport}`)
    );
    await pickMenuItem(page, 'Stop sharing');
    expect((await hidden).ok()).toBe(true);
    await other.reload();
    await expect(other.getByTestId('report-missing')).toBeVisible();
    await context.close();

    await pickMenuItem(page, 'Delete');
    await page.getByTestId('report-confirm').click();
    await expect(page.getByTestId('report-empty')).toBeVisible();
});

// Scenario:
// - create a user with a project and a task with 60 tags over the API
// - save a report with a chart and a table that needs more than one sheet
// - open it and switch to the print styles
// - assert the menu, the filters and the actions are hidden and the filters are written in words
// - assert the chart is an image, nothing around the page cuts it and the header row repeats
// - assert the PDF has more pages
test('a long report prints whole', async ({ page, request, baseURL }) => {
    const user = await createUser(request, baseURL!, 'report-print');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Print Project');
    const token = await Interaction.apiToken(request, baseURL!, user);
    const headers = authHeaders(token);
    const idState = await stateIdOf(request, baseURL!, token, idProject, 'New');
    const tags = Array.from({ length: 60 }, (_, index) => `tag-${index}`);
    for (const tag of tags) {
        await Interaction.createTagViaApi(request, baseURL!, token, idProject, tag);
    }
    const listed = await request.get(`${baseURL}/api/private/tag?idProject=${idProject}`, {
        headers
    });
    const idsTag = ((await listed.json()) as { idTag: number }[]).map(({ idTag }) => idTag);
    const created = await request.post(`${baseURL}/api/private/project/${idProject}/issue`, {
        headers,
        data: { title: 'Tagged', idState, description: 'Printed.', idsTag }
    });
    expect(created.ok(), await created.text()).toBe(true);

    const count = { entity: 'issue', measure: { op: 'count' } };
    const saved = await request.post(`${baseURL}/api/private/report`, {
        headers,
        data: {
            idProject,
            name: 'Printed report',
            definition: {
                v: 1,
                filters: [
                    {
                        id: 'period',
                        control: 'dateRange',
                        targets: { issue: 'createdAt' },
                        default: { within: '30d' }
                    }
                ],
                blocks: [
                    {
                        id: 'chart',
                        type: 'bar',
                        title: 'By status',
                        w: 6,
                        query: { ...count, groupBy: [{ field: 'state' }] }
                    },
                    {
                        id: 'tags',
                        type: 'table',
                        title: 'By tag',
                        w: 12,
                        query: { ...count, groupBy: [{ field: 'tag' }], limit: 100 }
                    }
                ]
            }
        }
    });
    expect(saved.status(), await saved.text()).toBe(201);
    const { idReport } = (await saved.json()) as { idReport: number };

    await page.goto(`/project/${idProject}/report/${idReport}`);
    await expect(block(page, 'tags').locator('tbody tr')).toHaveCount(60);
    await expect(block(page, 'chart').locator('canvas')).toBeVisible();

    await page.emulateMedia(PRINT);
    await expect(page.locator('app-side-menu')).toBeHidden();
    await expect(page.getByTestId('report-filters')).toBeHidden();
    await expect(page.getByTestId('report-print')).toBeHidden();
    await expect(page.getByTestId('report-print-summary')).toHaveText(/Created:\s*Last 30 days/);
    await expect(page.getByTestId('report-loaded-at')).toBeVisible();
    await expect(block(page, 'chart').locator('canvas')).toBeHidden();
    await expect(block(page, 'chart').getByTestId('chart-image')).toBeVisible();

    const clipping = await block(page, 'tags')
        .locator('table')
        .evaluate(table => {
            const found: string[] = [];
            for (let node = table.parentElement; node; node = node.parentElement) {
                if (getComputedStyle(node).overflow !== 'visible') {
                    found.push(node.tagName);
                }
            }
            return found;
        });
    expect(clipping).toEqual([]);
    await expect(block(page, 'tags').locator('thead')).toHaveCSS('display', 'table-header-group');

    const pdf = (await page.pdf({ format: 'A4' })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)!.length).toBeGreaterThan(1);
});

// Scenario:
// - create a user with a project and one open task
// - start an empty report from the button at the end of the header; it opens to be edited
// - add a number and see the task in its preview before it is applied, then add columns
// - add a filter, move a block from its menu and by dragging, and assert the changes are marked
// - try to leave and stay, then save
// - reload and assert the same blocks in the same order with the same filter
// - save a copy as another member the report is shared with
test('a report is built by hand, saved and copied', async ({ page, request, baseURL, browser }) => {
    const user = await createUser(request, baseURL!, 'report-editor');
    const colleague = await createUser(request, baseURL!, 'report-copier');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Editor Project');
    const token = await Interaction.apiToken(request, baseURL!, user);
    await addMember(request, baseURL!, token, idProject, colleague);
    const idState = await stateIdOf(request, baseURL!, token, idProject, 'New');
    await Interaction.createIssuesViaApi(request, baseURL!, token, idProject, idState, ['Counted']);

    await page.getByTestId('sidebar-link-report').click();
    const create = (await page.getByTestId('report-new').boundingBox())!;
    const header = (await page.locator('.panel-head').boundingBox())!;
    expect(header.x + header.width - create.x - create.width).toBeLessThan(40);
    await page.getByTestId('report-new').click();
    await page.getByRole('menuitem', { name: 'Empty report' }).click();
    await page.waitForURL(/\/report\/\d+\?edit=true$/);
    const idReport = Number(page.url().match(/\/report\/(\d+)/)![1]);

    await page.getByTestId('report-empty-add').click();
    await choose(page, 'report-block-type', 'Number');
    await page.locator('#report-block-title').fill('All tasks');
    await expect(page.getByTestId('report-block-preview').getByTestId('report-number')).toHaveText(
        '1'
    );
    await page.getByTestId('report-block-apply').click();
    await expect(page.getByTestId('report-block').getByTestId('report-number')).toHaveText('1');

    await page.getByTestId('report-add-block').click();
    await page.locator('#report-block-title').fill('By status');
    await page.getByTestId('report-condition-add').click();
    await page.getByRole('menuitem', { name: 'Open or closed' }).click();
    await expect(page.getByTestId('report-block-preview').locator('canvas')).toBeVisible();
    await page.getByTestId('report-block-apply').click();
    await expect(page.getByTestId('report-block')).toHaveCount(2);

    await page.getByTestId('report-edit-filters').click();
    await page.getByTestId('report-filter-add').click();
    await page.getByRole('menuitem', { name: 'People' }).click();
    await page.getByTestId('report-filters-apply').click();
    await expect(page.getByTestId('report-filters')).toContainText('Assignee / Person');

    const [first, second] = await blockIds(page);
    await page.getByTestId('report-block-menu').first().click();
    await page.getByRole('menuitem', { name: 'Move later' }).click();
    await expect.poll(() => blockIds(page)).toEqual([second, first]);

    const handle = page.getByTestId('report-block-drag').first();
    const target = page.getByTestId('report-block').nth(1);
    await Interaction.waitForStableBox(target);
    const from = (await handle.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(from.x + 25, from.y + 15, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
    await page.mouse.up();
    await expect.poll(() => blockIds(page)).toEqual([first, second]);

    await expect(page.getByTestId('report-unsaved')).toBeVisible();
    await page.getByTestId('report-back').click();
    await page.getByTestId('report-leave-stay').click();
    await expect(page.getByTestId('report-unsaved')).toBeVisible();
    await page.getByTestId('report-save').click();
    await expect(page.getByTestId('report-edit')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/report/${idReport}$`));

    await page.reload();
    await expect(number(page, first!)).toHaveText('1');
    await expect.poll(() => blockIds(page)).toEqual([first, second]);
    await expect(page.getByTestId('report-filters')).toContainText('Assignee / Person');

    const shared = await request.patch(`${baseURL}/api/private/report/${idReport}`, {
        headers: authHeaders(token),
        data: { isShared: true }
    });
    expect(shared.ok(), await shared.text()).toBe(true);
    const context = await browser.newContext({ timezoneId: 'Europe/Bratislava' });
    const other = await context.newPage();
    await Interaction.login(other, colleague);
    await other.goto(`/project/${idProject}/report/${idReport}`);
    await pickMenuItem(other, 'Save as a copy');
    await other.getByTestId('report-copy-save').click();
    await expect(other.getByTestId('report-name')).toHaveText('Copy of New report');
    await expect(other.getByTestId('report-edit')).toBeVisible();
    await expect.poll(() => blockIds(other)).toEqual([first, second]);
    await context.close();
});

// Scenario:
// - save a report with one block over the API and open it to be edited
// - change its width, and change its content over the API in the meantime
// - save, assert the conflict and overwrite the other change
// - reload and assert the overwritten content
// - run into another change, cancel the edit and assert the page shows that change
test('a change of somebody else is overwritten only on request', async ({
    page,
    request,
    baseURL
}) => {
    const user = await createUser(request, baseURL!, 'report-conflict');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Conflict Project');
    const token = await Interaction.apiToken(request, baseURL!, user);
    const headers = authHeaders(token);
    const definition = (title: string): unknown => ({
        v: 1,
        filters: [],
        blocks: [
            {
                id: 'count',
                type: 'number',
                title,
                w: 4,
                query: { entity: 'issue', measure: { op: 'count' } }
            }
        ]
    });
    const created = await request.post(`${baseURL}/api/private/report`, {
        headers,
        data: { idProject, name: 'Contested', definition: definition('Mine') }
    });
    expect(created.status(), await created.text()).toBe(201);
    const { idReport, updateAt } = (await created.json()) as { idReport: number; updateAt: string };

    await page.goto(`/project/${idProject}/report/${idReport}?edit=true`);
    await page.getByTestId('report-block-menu').click();
    await page.getByRole('menuitemradio', { name: 'Full width' }).click();
    const theirs = await request.patch(`${baseURL}/api/private/report/${idReport}`, {
        headers,
        data: { definition: definition('Theirs'), updateAt }
    });
    expect(theirs.ok(), await theirs.text()).toBe(true);

    await page.getByTestId('report-save').click();
    await expect(page.getByTestId('report-conflict-text')).toBeVisible();
    await page.getByTestId('report-conflict-overwrite').click();
    await expect(page.getByTestId('report-edit')).toBeVisible();
    await page.reload();
    await expect(block(page, 'count')).toContainText('Mine');
    await expect(block(page, 'count')).toHaveCSS('grid-column-start', 'span 12');

    const current = await request.get(`${baseURL}/api/private/report/${idReport}`, { headers });
    const { updateAt: overwrittenAt } = (await current.json()) as { updateAt: string };
    await page.getByTestId('report-edit').click();
    await page.getByTestId('report-block-menu').click();
    await page.getByRole('menuitemradio', { name: 'Half width' }).click();
    const again = await request.patch(`${baseURL}/api/private/report/${idReport}`, {
        headers,
        data: { definition: definition('Newest'), updateAt: overwrittenAt }
    });
    expect(again.ok(), await again.text()).toBe(true);
    await page.getByTestId('report-save').click();
    await page.getByTestId('report-conflict-keep').click();
    await page.getByTestId('report-cancel').click();
    await page.getByTestId('report-leave-discard').click();
    await expect(page.getByTestId('report-edit')).toBeVisible();
    await expect(block(page, 'count')).toContainText('Newest');
});

// Scenario:
// - open a report with common content and assert its header is one row with a line under it
// - start an edit and assert no block grows because of its controls
// - open a block with a condition and assert all its fields are equally high
test('an edited report keeps the look of the application', async ({ page, request, baseURL }) => {
    const user = await createUser(request, baseURL!, 'report-look');
    await Interaction.login(page, user);
    await Interaction.createBlankProject(page, 'Look Project');
    await openNewReport(page);
    const heights = (selector: string): Promise<number[]> =>
        page
            .locator(selector)
            .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));

    const header = page.getByTestId('report-header');
    await expect(header).toHaveCSS('border-bottom-width', '1px');
    const back = (await page.getByTestId('report-back').boundingBox())!;
    const name = (await page.getByTestId('report-name').boundingBox())!;
    expect(back.y + back.height / 2).toBeCloseTo(name.y + name.height / 2, 0);

    await expect(page.getByTestId('report-number')).toHaveCount(3);
    const before = await heights('[data-testid="report-block"]');
    await page.getByTestId('report-edit').click();
    await expect(page.getByTestId('report-block-menu')).toHaveCount(before.length);
    expect(await heights('[data-testid="report-block"]')).toEqual(before);

    await page.getByTestId('report-block-edit').first().click();
    await expect(page.locator('#report-condition-isOpen')).toBeVisible();
    await page.getByTestId('report-condition-add').click();
    await page.getByRole('menuitem', { name: 'Severity' }).click();
    await page.getByTestId('report-condition-add').click();
    await page.getByRole('menuitem', { name: 'Created' }).click();
    const fields = await page
        .getByRole('dialog')
        .locator('ui-select, ui-multiselect, ui-date-range-select')
        .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
    expect(fields.length).toBeGreaterThan(6);
    expect(new Set(fields.map(Math.round)).size).toBe(1);
});

// Scenario:
// - start a new report with AI, pick the agent and ask something it answers with a question
// - instruct it, assert the report is locked during the turn and the draft shows its data unsaved
// - change the draft by hand, instruct again, take the second draft back and save
// - send another instruction, leave the page during the turn and use the draft after the return
test('a report is built in a dialogue with an agent', async ({ page, request, baseURL }) => {
    test.slow();
    const user = await createUser(request, baseURL!, 'report-ai');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'AI Report Project');
    await Interaction.createIssue(page, idProject, {
        title: 'Counted task',
        description: 'Created by the report e2e test.',
        state: 'New',
        severity: 'Medium'
    });
    const adminToken = await tokenOf(request, baseURL!, {
        name: 'E2E Admin',
        email: 'e2e-admin@example.com',
        password: 'Passw0rd!23'
    });
    const agent = await createStubGatewayAgent(request, baseURL!, adminToken, idProject, 'report');
    const TURN = { timeout: 60_000 };
    const panel = page.getByTestId('report-agent-panel');
    const locked = page.getByTestId('report-locked');
    const send = async (text: string): Promise<void> => {
        await panel.locator('[contenteditable="true"]').fill(text);
        await panel.getByTestId('message-editor-send').click();
        await expect(locked).toBeVisible();
    };

    await page.getByTestId('sidebar-link-report').click();
    await page.getByTestId('report-new').click();
    await page.getByRole('menuitem', { name: 'New report with AI' }).click();
    await page.waitForURL(/\/report\/\d+\?.*ai=true/);
    await expect(page.locator('#report-agent')).toContainText(agent.name);
    await page.getByTestId('report-agent-start').click();

    await send('Can you count tasks?');
    await expect(page.getByTestId('report-add-block').locator('button')).toBeDisabled();
    await expect(panel).toContainText('Stub question: which tasks should the report count?', TURN);
    await expect(locked).toHaveCount(0);
    await expect(page.getByTestId('report-unsaved')).toHaveCount(0);

    await send('Open tasks and tasks by status');
    await expect(number(page, 'open')).toHaveText('1', TURN);
    await expect(block(page, 'by-status')).toContainText('New');
    await expect(page.getByTestId('report-unsaved')).toBeVisible();
    await expect(page.getByTestId('report-agent-undo')).toBeVisible();

    // The panel takes its place beside the report.
    const report = (await page.getByTestId('report-grid').boundingBox())!;
    const beside = (await panel.boundingBox())!;
    expect(report.x + report.width).toBeLessThanOrEqual(beside.x);

    await block(page, 'open').getByTestId('report-block-menu').click();
    await page.getByRole('menuitemradio', { name: 'Full width' }).click();
    await expect(page.getByTestId('report-agent-undo')).toHaveCount(0);
    await send('Once more');
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 4', TURN);
    await page.getByTestId('report-agent-undo').locator('button').click();
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 12');
    await page.getByTestId('report-save').click();
    await expect(page.getByTestId('report-edit')).toBeVisible();
    await page.reload();
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 12');
    await expect(page.getByTestId('report-draft-offer')).toHaveCount(0);

    await send('And again');
    const address = page.url().replace(/\?.*/, '');
    await page.goto(`/project/${idProject}/issue/view/table`);
    const token = await tokenOf(request, baseURL!, user);
    const idReport = Number(address.match(/\/report\/(\d+)$/)![1]);
    const drafts = async (): Promise<number> => {
        const headers = authHeaders(token);
        const found = await request.get(`${baseURL}/api/private/report/${idReport}/conversation`, {
            headers
        });
        const { idConversation } = (await found.json()) as { idConversation: number };
        const messages = await request.get(
            `${baseURL}/api/private/agent/conversation/${idConversation}/message`,
            { headers }
        );
        const list = (await messages.json()) as { kind: string }[];
        return list.filter(({ kind }) => kind === 'report_draft').length;
    };
    await expect.poll(drafts, TURN).toBe(3);

    await page.goto(address);
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 12');
    await page.getByTestId('report-draft-use').click();
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 4');
    await page.getByTestId('report-save').click();
    await expect(page.getByTestId('report-edit')).toBeVisible();
    await page.reload();
    await expect(block(page, 'open')).toHaveCSS('grid-column-start', 'span 4');
    await expect(page.getByTestId('report-draft-offer')).toHaveCount(0);
});

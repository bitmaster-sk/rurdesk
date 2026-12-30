import { APIRequestContext, Locator, Page, expect, test } from '@playwright/test';
import { authHeaders } from './support/auth';
import { Interaction } from './support/interaction';
import { stateIdOf } from './support/sprint';
import { TestUser, createUser } from './support/user';

// The server computes the periods in the time zone of the browser from data built into it.
test.use({ timezoneId: 'Europe/Bratislava' });

const PRINT = { media: 'print' } as const;

const block = (page: Page, id: string): Locator => page.locator(`[data-block="${id}"]`);
const number = (page: Page, id: string): Locator => block(page, id).getByTestId('report-number');

async function openNewReport(page: Page): Promise<number> {
    await page.getByTestId('sidebar-link-report').click();
    await page.getByTestId('report-new').click();
    await page.waitForURL(/\/report\/\d+$/);
    await expect(page.getByTestId('report-grid')).toBeVisible();
    return Number(page.url().match(/\/report\/(\d+)$/)![1]);
}

async function pickMenuItem(page: Page, name: string): Promise<void> {
    await page.getByTestId('report-menu').click();
    await page.getByRole('menuitem', { name }).click();
}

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
// - rename and share the report, open it as another member who may not manage it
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
    await expect(other.getByTestId('report-menu')).toHaveCount(0);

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

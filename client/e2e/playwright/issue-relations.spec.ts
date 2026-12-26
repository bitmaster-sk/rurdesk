import { expect, Locator, Page, test } from '@playwright/test';
import { authHeaders } from './support/auth';
import { Interaction } from './support/interaction';
import { stateIdOf } from './support/sprint';
import { createUser } from './support/user';

function relationLink(page: Page, title: string): Locator {
    return page.getByTestId('relation-link').filter({ hasText: title });
}

async function openRelations(page: Page): Promise<void> {
    await page.getByTestId('relations-header').click();
}

async function addRelation(page: Page, item: string): Promise<void> {
    await page.getByTestId('relation-add').click();
    await page.getByRole('menuitem', { name: item }).click();
}

// Scenario:
// - create a dedicated user, log in, create a blank project and a task
// - assert the description of a new task takes the height of its properties
// - add a new subtask from the detail of the task and assert it is among its children
// - open the subtask, assert the path and the history show its parent and go back by it
// - remove the relation and assert the history shows the addition and the removal
test('a task gets a new subtask, leads to it and lets it go', async ({
    page,
    request,
    baseURL
}) => {
    const user = await createUser(request, baseURL!, 'issue-relations');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Relations Project');
    const idParent = await Interaction.createIssue(page, idProject, {
        title: 'Build the website',
        description: 'Created by an e2e test.',
        state: 'New',
        severity: 'Low'
    });

    await openRelations(page);
    await addRelation(page, 'Create new task');
    await Interaction.fillNewIssue(page, {
        title: 'Design the layout',
        description: 'Created by an e2e test.',
        state: 'New',
        severity: 'Low'
    });
    const dialog = Interaction.newIssueDialog(page);
    const editor = await dialog.locator('.editor-wrapper').boundingBox();
    const quality = await dialog.locator('.quality-panel').boundingBox();
    const lastField = await dialog.locator('#new-issue-scheduled-at').boundingBox();
    expect(editor!.height).toBeGreaterThan(250);
    expect(Math.abs(quality!.y + quality!.height - lastField!.y - lastField!.height)).toBeLessThan(
        2
    );
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/issue/${idParent}$`));
    await expect(page.getByTestId('relation-group')).toContainText('Children');

    await relationLink(page, 'Design the layout').click();
    await expect(relationLink(page, 'Build the website')).toBeVisible();
    await expect(
        page.getByTestId('history-row').filter({ hasText: 'Build the website' })
    ).toContainText('+ parent');
    const path = page.getByTestId('issue-breadcrumb');
    await expect(path).toContainText('Build the website');
    await path.getByRole('link').click();
    await page.waitForURL(new RegExp(`/issue/${idParent}$`));

    await expect(relationLink(page, 'Design the layout')).toBeVisible();
    await page.getByTestId('relation-remove').click();
    await expect(page.getByTestId('relation-link')).toHaveCount(0);
    const changes = page.getByTestId('history-row').filter({ hasText: 'Design the layout' });
    await expect(changes).toHaveCount(2);
    await expect(changes.nth(0)).toContainText('+ child');
    await expect(changes.nth(1)).toContainText('− child');
});

// Scenario:
// - create a dedicated user, log in, create a blank project and two scheduled tasks
// - open the gantt in a second tab and the table in a third one
// - link the tasks from the detail and assert the arrow and the counts in the table appear without a reload
// - remove the relation and assert the arrow and the counts are gone
test('the gantt and the table in other tabs follow relations changed in the detail', async ({
    page,
    request,
    baseURL
}) => {
    const user = await createUser(request, baseURL!, 'issue-relations-live');
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, 'Live Relations Project');
    const token = await Interaction.apiToken(request, baseURL!, user);
    const idState = await stateIdOf(request, baseURL!, token, idProject, 'New');
    const start = new Date();
    start.setUTCHours(8, 0, 0, 0);
    const ids: number[] = [];
    for (const [day, title] of ['Prepare the data', 'Import the data'].entries()) {
        const res = await request.post(`${baseURL}/api/private/project/${idProject}/issue`, {
            headers: authHeaders(token),
            data: {
                title,
                description: 'Created by an e2e test.',
                idState,
                scheduledAt: new Date(start.getTime() + day * 24 * 3600 * 1000).toISOString(),
                estimated: 8 * 3600
            }
        });
        expect(res.status(), await res.text()).toBe(200);
        ids.push(((await res.json()) as { idIssuePublic: number }).idIssuePublic);
    }

    const gantt = await page.context().newPage();
    const isListening = gantt.waitForEvent('websocket');
    await gantt.goto(`/project/${idProject}/issue/view/gantt`);
    await isListening;
    await expect(gantt.locator(`.wbs-row[data-task-id="${ids[1]}"]`)).toBeVisible();
    await expect(gantt.locator('g.gantt-arrow')).toHaveCount(0);

    const table = await page.context().newPage();
    await table.addInitScript(() => localStorage.setItem('issue-relation-mode', 'true'));
    const isTableListening = table.waitForEvent('websocket');
    await table.goto(`/project/${idProject}/issue/view/table`);
    await isTableListening;
    await expect(table.getByText('Import the data')).toBeVisible();
    const counts = table.locator('.relation-badge');
    await expect(counts).toHaveCount(0);

    await page.goto(`/project/${idProject}/issue/${ids[0]}`);
    await openRelations(page);
    await addRelation(page, 'Add existing task');
    await Interaction.pickOption(page, '#relation-kind', 'schedules');
    await page.locator('#relation-search').fill(`#${ids[1]}`);
    await page.getByTestId('relation-hit').filter({ hasText: 'Import the data' }).click();
    await page.getByTestId('relation-save').getByRole('button').click();
    await expect(relationLink(page, 'Import the data')).toBeVisible();
    await expect(gantt.locator('g.gantt-arrow')).toHaveCount(1);
    await expect(counts).toHaveText(['1', '1']);

    await page.getByTestId('relation-remove').click();
    await expect(page.getByTestId('relation-link')).toHaveCount(0);
    await expect(gantt.locator('g.gantt-arrow')).toHaveCount(0);
    await expect(counts).toHaveCount(0);
});

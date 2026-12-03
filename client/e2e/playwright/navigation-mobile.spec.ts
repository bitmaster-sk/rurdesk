import { APIRequestContext, devices, expect, Page, test } from '@playwright/test';
import { authHeaders } from './support/auth';
import { Interaction } from './support/interaction';
import { stateIdOf, tokenOf } from './support/sprint';
import { createUser, TestUser } from './support/user';

async function createProject(
    request: APIRequestContext,
    baseURL: string,
    token: string,
    name: string
): Promise<number> {
    const res = await request.post(`${baseURL}/api/private/project`, {
        headers: authHeaders(token),
        data: { name, color: '#123456' }
    });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { idProject: number }).idProject;
}

async function signIn(
    page: Page,
    request: APIRequestContext,
    baseURL: string,
    label: string,
    project: string
): Promise<{ user: TestUser; idProject: number }> {
    const user = await createUser(request, baseURL, label);
    await Interaction.login(page, user);
    return { user, idProject: await Interaction.createBlankProject(page, project) };
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('on a phone', () => {
    const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
    test.use({ ...phone, viewport: { width: 390, height: 844 } });

    // Scenario:
    // - create a dedicated user, log in and create a blank project
    // - assert the bars replace the side menu and nothing scrolls sideways
    // - open Tasks, then Board from More, and assert More closes
    // - leave for the wiki, reload and assert Tasks leads to the Board again
    test('Tasks remembers the view picked in More', async ({ page, request, baseURL }) => {
        const { idProject } = await signIn(page, request, baseURL!, 'mob-tasks', 'Phone Tasks');
        const menu = page.getByTestId('project-left-menu');
        await expect(page.getByTestId('mobile-top-bar')).toBeVisible();
        await expect(menu).toBeHidden();
        await expectNoHorizontalScroll(page);

        await page.getByTestId('tab-tasks').tap();
        await page.waitForURL(`**/project/${idProject}/issue/view/table`);

        await page.getByTestId('tab-more').tap();
        await expect(menu).toBeVisible();
        await expectNoHorizontalScroll(page);
        await page.getByTestId('sidebar-link-kanban').tap();
        await page.waitForURL(`**/project/${idProject}/issue/view/kanban`);
        await expect(menu).toBeHidden();
        await expect(page.getByTestId('tab-tasks')).toHaveAttribute('aria-current', 'page');

        await page.getByTestId('tab-wiki').tap();
        await page.waitForURL(/\/wiki$/);
        await page.reload();
        await page.getByTestId('tab-tasks').tap();
        await page.waitForURL(`**/project/${idProject}/issue/view/kanban`);
    });

    // Scenario:
    // - create a dedicated user, log in, create a blank project and a wiki page
    // - open the wiki and assert the list alone; open the page and assert it alone
    // - go back with the arrow and assert the list
    test('the wiki shows its list or a page', async ({ page, request, baseURL }) => {
        const { idProject } = await signIn(page, request, baseURL!, 'mob-wiki', 'Phone Wiki');
        await Interaction.createWikiPage(page, idProject, 'Deploy', 'How we deploy.');
        const list = page.getByTestId('wiki-nav');

        await page.getByTestId('tab-wiki').tap();
        await page.waitForURL(/\/wiki$/);
        await expect(list).toBeVisible();
        await expect(page.getByTestId('wiki-page')).toBeHidden();
        await expectNoHorizontalScroll(page);

        await page.getByTestId('wiki-tree-node').filter({ hasText: 'Deploy' }).tap();
        await expect(page.getByTestId('wiki-page-title')).toHaveText('Deploy');
        await expect(list).toBeHidden();
        await expectNoHorizontalScroll(page);

        await page.getByTestId('list-detail-back').tap();
        await expect(list).toBeVisible();
        await expect(page.getByTestId('wiki-page')).toBeHidden();
    });

    // Scenario:
    // - create a dedicated user, log in and create a blank project
    // - open Messages and assert the list, then the project chat with its name
    // - assert the header of the chat replaces the top bar and the bottom bar stays under the composer
    // - go back with the arrow and assert the list
    test('Messages shows its list or a chat above the bottom bar', async ({
        page,
        request,
        baseURL
    }) => {
        await signIn(page, request, baseURL!, 'mob-msg', 'Phone Messages');
        const chats = page.getByTestId('message-conversation');

        await page.getByTestId('tab-messages').tap();
        await page.waitForURL(/\/message\/list$/);
        await chats.filter({ hasText: 'Phone Messages' }).tap();
        await page.waitForURL(/\/message\/\d+\/\d+\/view$/);
        await expect(page.locator('.channel-header-name')).toHaveText('Phone Messages');
        await expect(chats.first()).toBeHidden();
        await expect(page.getByTestId('mobile-top-bar')).toBeHidden();
        await expectNoHorizontalScroll(page);

        const composer = (await page.locator('.message-editor').boundingBox())!;
        const bar = (await page.getByTestId('tab-messages').boundingBox())!;
        expect(composer.y + composer.height).toBeLessThanOrEqual(bar.y + 1);

        await page.getByTestId('list-detail-back').tap();
        await page.waitForURL(/\/message\/list$/);
        await expect(chats.first()).toBeVisible();
        await expect(page.getByTestId('mobile-top-bar')).toBeVisible();
    });

    // Scenario:
    // - create a dedicated user, log in, create a blank project and three tasks through the API
    // - open the task list and assert the rows replace the table without scrolling sideways
    // - filter the title by "Invoice" in the filter sheet and assert one task and one active condition
    // - open the task from its row and come back
    // - hold a row, assert selection mode, then leave it
    test('the task list filters, opens and selects tasks', async ({ page, request, baseURL }) => {
        const { user, idProject } = await signIn(page, request, baseURL!, 'mob-list', 'Phone List');
        const token = await tokenOf(request, baseURL!, user);
        const idNew = await stateIdOf(request, baseURL!, token, idProject, 'New');
        await Interaction.createIssuesViaApi(request, baseURL!, token, idProject, idNew, [
            'Invoice export is empty',
            'Login fails on Safari',
            'Dark mode for the wiki'
        ]);
        const rows = page.getByTestId('issue-phone-row');

        await page.goto(`/project/${idProject}/issue/view/table`);
        await expect(rows).toHaveCount(3);
        await expect(page.locator('table')).toHaveCount(0);
        await expectNoHorizontalScroll(page);

        await page.getByTestId('phone-filter').tap();
        await page.locator('#title-filter').fill('Invoice');
        await expect(rows).toHaveCount(1);
        await page.getByRole('button', { name: 'Done' }).tap();
        await expect(page.locator('.phone-toolbar__count')).toHaveText('1');

        await rows.first().getByRole('link').tap();
        await page.waitForURL(/\/issue\/\d+$/);
        await page.goBack();
        await expect(rows).toHaveCount(1);

        await rows.first().locator('.phone-row__title').dispatchEvent('pointerdown', {
            button: 0,
            pointerType: 'touch'
        });
        await expect(page.getByTestId('phone-select-bar')).toContainText('1 selected');
        await page.getByRole('button', { name: 'Clear the selection' }).tap();
        await expect(page.getByTestId('phone-select-bar')).toHaveCount(0);
    });

    // Scenario:
    // - create a dedicated user with two projects and open the board of the first one
    // - pick the second project in the top bar and assert its board opens
    // - open the notifications from More and assert they take the whole screen
    test('the top bar switches project and notifications fill the screen', async ({
        page,
        request,
        baseURL
    }) => {
        const { user, idProject } = await signIn(
            page,
            request,
            baseURL!,
            'mob-switch',
            'Phone First'
        );
        const token = await tokenOf(request, baseURL!, user);
        const idSecond = await createProject(request, baseURL!, token, 'Phone Second');

        await page.goto(`/project/${idProject}/issue/view/kanban`);
        const switcher = page.getByTestId('mobile-top-bar').getByTestId('project-switcher');
        await expect(switcher).toContainText('Phone First');
        await switcher.tap();
        await page.getByTestId('project-switcher-option').filter({ hasText: 'Phone Second' }).tap();
        await page.waitForURL(`**/project/${idSecond}/issue/view/kanban`);
        await expect(switcher).toContainText('Phone Second');

        await page.getByTestId('tab-more').tap();
        await page.getByTestId('sidebar-notifications').tap();
        const center = page.locator('.notif-overlay-panel').first();
        await expect(center).toBeVisible();
        await expect
            .poll(async () => {
                const box = (await center.boundingBox())!;
                return [box.x, box.y, box.width, box.height].map(Math.round);
            })
            .toEqual([0, 0, 390, 844]);
    });
});

for (const [width, height] of [
    [820, 1180],
    [1180, 820]
]) {
    test.describe(`on a tablet of ${width} x ${height}`, () => {
        test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

        // Scenario:
        // - create a dedicated user, log in, create a blank project and a wiki page
        // - assert the menu starts as a rail, without the bottom bar
        // - open the wiki page and assert the tree stands beside it
        // - unfold the menu, reload and assert it stays unfolded
        // - open the same browser at a desktop size and assert the menu is unfolded, then fold it
        // - return to the tablet size and assert the menu is still unfolded there
        test('the menu starts as a rail and remembers its own choice', async ({
            page,
            request,
            baseURL
        }) => {
            const label = `tab-rail-${width}`;
            const { idProject } = await signIn(page, request, baseURL!, label, 'Tablet Rail');
            const menu = page.getByTestId('project-left-menu');
            const menuWidth = async (): Promise<number> => (await menu.boundingBox())!.width;

            await expect(menu).toHaveClass(/home-left-menu--collapsed/);
            await expect(page.getByTestId('tab-more')).toBeHidden();
            const rail = await menuWidth();

            await Interaction.createWikiPage(page, idProject, 'Deploy', 'How we deploy.');
            await expectNoHorizontalScroll(page);
            const tree = (await page.getByTestId('wiki-nav').boundingBox())!;
            const text = (await page.getByTestId('wiki-page').boundingBox())!;
            expect(tree.x + tree.width).toBeLessThanOrEqual(text.x + 1);

            await page.getByTestId('side-menu-toggle').tap();
            await expect.poll(menuWidth).toBeGreaterThan(rail * 2);
            await expectNoHorizontalScroll(page);
            await page.reload();
            await expect(menu).toBeVisible();
            expect(await menuWidth()).toBeGreaterThan(rail * 2);

            await page.setViewportSize({ width: 1440, height: 900 });
            await expect(menu).not.toHaveClass(/home-left-menu--collapsed/);
            await page.keyboard.press('[');
            await expect(menu).toHaveClass(/home-left-menu--collapsed/);
            await page.setViewportSize({ width, height });
            await expect(menu).not.toHaveClass(/home-left-menu--collapsed/);
        });
    });
}

test.describe('with a mouse at 1024 px', () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    // Scenario:
    // - create a dedicated user, log in and create a blank project
    // - assert the menu stays unfolded and there is no bottom bar
    test('the menu does not fold by itself', async ({ page, request, baseURL }) => {
        await signIn(page, request, baseURL!, 'mouse-1024', 'Mouse Project');

        await expect(page.getByTestId('project-left-menu')).toBeVisible();
        await expect(page.getByTestId('project-left-menu')).not.toHaveClass(
            /home-left-menu--collapsed/
        );
        await expect(page.getByTestId('tab-more')).toBeHidden();
        await expectNoHorizontalScroll(page);
    });
});

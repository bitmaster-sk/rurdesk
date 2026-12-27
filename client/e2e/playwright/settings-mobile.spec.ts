import { devices, expect, Page, test } from '@playwright/test';
import { Interaction } from './support/interaction';
import { createUser } from './support/user';

async function expectNoSidewaysScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(() =>
        [
            document.documentElement,
            ...document.querySelectorAll('[data-testid="settings-scroller"], .ui-table-scroll')
        ].map(element => element.scrollWidth - element.clientWidth)
    );
    expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
}

test.describe('project settings on a phone', () => {
    const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
    test.use({ ...phone, viewport: { width: 390, height: 844 } });

    // Scenario:
    // - create a dedicated user, log in and create a blank project
    // - open Project settings from More and assert the overview
    // - open States, add a state, go back with the arrow and assert the higher count
    // - open Tags and return with the back of the system
    // - open Tags again, reload, go back with the arrow, then once more to the page before the settings
    test('the overview opens the sections and every way back returns to it', async ({
        page,
        request,
        baseURL
    }) => {
        const user = await createUser(request, baseURL!, 'mob-settings');
        await Interaction.login(page, user);
        const idProject = await Interaction.createBlankProject(page, 'Phone Settings');
        const overview = `**/project/${idProject}/settings`;
        const states = page.getByTestId('settings-link-states');
        const tags = page.getByTestId('settings-link-tags');
        const back = page.getByTestId('settings-back').getByRole('button');

        await page.getByTestId('tab-more').tap();
        await page
            .getByTestId('project-left-menu')
            .getByRole('link', { name: 'Project settings' })
            .tap();
        await page.waitForURL(overview);
        await expect(states).toContainText(/\d/);
        await expectNoSidewaysScroll(page);
        const count = Number((await states.innerText()).match(/\d+/)![0]);

        await states.tap();
        await page.waitForURL(`${overview}/states`);
        await expectNoSidewaysScroll(page);
        await page.getByRole('button', { name: 'New state' }).tap();
        await page.locator('#state-name').fill('Waiting for client');
        await page.getByRole('button', { name: 'Save', exact: true }).tap();
        await expect(page.locator('#state-name')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Edit Waiting for client' })).toBeVisible();

        await back.tap();
        await page.waitForURL(overview);
        await expect(states).toContainText(String(count + 1));

        await tags.tap();
        await page.waitForURL(`${overview}/tags`);
        await expectNoSidewaysScroll(page);
        await page.goBack();
        await page.waitForURL(overview);
        await expect(tags).toBeVisible();

        await tags.tap();
        await page.waitForURL(`${overview}/tags`);
        await page.reload();
        await back.tap();
        await page.waitForURL(overview);
        await page.goBack();
        await page.waitForURL(`**/project/${idProject}/view`);
    });
});

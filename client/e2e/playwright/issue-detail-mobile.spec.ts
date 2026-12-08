import { APIRequestContext, devices, expect, Page, test } from '@playwright/test';
import { Interaction } from './support/interaction';
import { stateIdOf, tokenOf } from './support/sprint';
import { createUser } from './support/user';

const TITLE = 'Fix the login form';
const SEGMENTS = ['properties', 'description', 'related'];
// Controls shared with every other form (select, tags, time tracker) keep their own sizes.
const SHARED_CONTROLS = 'ui-select, app-tag-input, app-tracker';

async function openTask(
    page: Page,
    request: APIRequestContext,
    baseURL: string,
    label: string
): Promise<{ idProject: number; url: string }> {
    const user = await createUser(request, baseURL, label);
    await Interaction.login(page, user);
    const idProject = await Interaction.createBlankProject(page, `Phone ${label}`);
    const token = await tokenOf(request, baseURL, user);
    const idNew = await stateIdOf(request, baseURL, token, idProject, 'New');
    await Interaction.createIssuesViaApi(request, baseURL, token, idProject, idNew, [TITLE]);

    await page.goto(`/project/${idProject}/issue/view/table`);
    await page.getByTestId('issue-phone-row').first().locator('.phone-row__link').tap();
    await page.waitForURL(/\/issue\/[1-9]\d*$/);
    await expect(page.getByTestId('issue-phone-bar')).toBeVisible();
    return { idProject, url: page.url() };
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
}

/** The controls of the open Details a finger would miss, and how far its body overflows. */
async function detailsFit(page: Page): Promise<{ overflow: number; small: string[] }> {
    return page.evaluate(shared => {
        const body = document.querySelector<HTMLElement>('.details__body')!;
        const small = [...body.querySelectorAll<HTMLElement>('button, a, [role="button"]')]
            .filter(target => !target.closest(shared))
            .filter(target => {
                const { width, height } = target.getBoundingClientRect();
                return width > 0 && height > 0 && (width < 36 || height < 36);
            })
            .map(target => {
                const { width, height } = target.getBoundingClientRect();
                const name = target.getAttribute('aria-label') ?? target.textContent?.trim();
                return `${name} ${Math.round(width)}x${Math.round(height)}`;
            });
        return { overflow: body.scrollWidth - body.clientWidth, small };
    }, SHARED_CONTROLS);
}

function composer(page: Page) {
    return page.locator('.feed-editor [contenteditable="true"]');
}

test.describe('the task on a phone', () => {
    const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
    test.use({ ...phone, viewport: { width: 390, height: 844 } });

    // Scenario:
    // - create a dedicated user, a blank project and a task; open the task from the phone list
    // - assert the bar "Tasks", the read-only header with "#N" and the composer; nothing scrolls sideways
    // - open Details at Properties, change the state and close; assert the header shows the new state
    // - send a comment and assert it is the last card of the feed
    // - go back with the arrow and assert the list of tasks
    test('reads as a conversation with the properties in Details', async ({
        page,
        request,
        baseURL
    }) => {
        const { idProject } = await openTask(page, request, baseURL!, 'mob-detail');

        await expect(page.getByTestId('issue-bar-title')).toHaveText('Tasks');
        await expect(page.getByTestId('issue-head-id')).toHaveText('#1');
        await expect(page.getByTestId('mobile-top-bar')).toBeHidden();
        await expect(page.locator('app-issue-phone-header h1')).toHaveText(TITLE);
        await expect(page.getByTestId('issue-head-meta')).toContainText('New');
        await expect(composer(page)).toBeVisible();
        await expect(page.locator('app-issue-info')).toBeHidden();
        await expectNoHorizontalScroll(page);

        await page.getByTestId('issue-head-details').tap();
        await expect(page.getByTestId('issue-details-seg-properties')).toHaveAttribute(
            'aria-selected',
            'true'
        );
        const saved = page.waitForResponse(
            response => response.request().method() === 'PATCH' && response.ok()
        );
        await Interaction.pickOption(page, '.issue-details-sheet #issue-state', 'In progress');
        await saved;
        await page.getByTestId('issue-details-close').tap();
        await expect(page.locator('.issue-details-sheet')).toHaveCount(0);
        await expect(page.getByTestId('issue-head-meta')).toContainText('In progress');

        await composer(page).fill('Looks good on a phone');
        await page.locator('.feed-editor').getByTestId('message-editor-send').tap();
        await expect(page.locator('.feed-scroll .activity-item').last()).toContainText(
            'Looks good on a phone'
        );
        await expectNoHorizontalScroll(page);

        await page.getByTestId('issue-bar-back').tap();
        await page.waitForURL(`**/project/${idProject}/issue/view/table`);
        await expect(page.getByTestId('issue-phone-row').first()).toContainText(TITLE);
    });

    // Scenario:
    // - create a dedicated user, a blank project and a task; open the task on a phone
    // - write a comment without sending it and turn the screen to 1024 px
    // - assert the text is still in the composer and the form sits beside the feed again
    test('keeps a comment being written when the screen turns wide', async ({
        page,
        request,
        baseURL
    }) => {
        await openTask(page, request, baseURL!, 'mob-draft');
        await composer(page).fill('Half a thought');

        await page.setViewportSize({ width: 1024, height: 768 });

        await expect(page.getByTestId('split-pane-start').locator('#issue-title')).toBeVisible();
        await expect(page.getByTestId('issue-phone-bar')).toHaveCount(0);
        await expect(composer(page)).toHaveText('Half a thought');
    });

    // Scenario:
    // - create a dedicated user, a blank project and a task
    // - at 320, 390 and 768 px open Details and walk its sections
    // - assert neither the page nor the sheet scrolls sideways and every control is finger-sized
    test('fits every phone width with Details open', async ({ page, request, baseURL }) => {
        const { url } = await openTask(page, request, baseURL!, 'mob-widths');

        for (const width of [320, 390, 768]) {
            await page.setViewportSize({ width, height: 844 });
            await page.goto(url);
            await page.getByTestId('issue-head-details').tap();
            for (const segment of SEGMENTS) {
                await page.getByTestId(`issue-details-seg-${segment}`).tap();
                await expect(page.getByTestId(`issue-details-seg-${segment}`)).toHaveAttribute(
                    'aria-selected',
                    'true'
                );
                await expectNoHorizontalScroll(page);
                expect(await detailsFit(page), `${segment} at ${width} px`).toEqual({
                    overflow: 0,
                    small: []
                });
            }
        }
    });
});

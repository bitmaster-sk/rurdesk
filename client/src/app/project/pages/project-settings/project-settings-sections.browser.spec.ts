import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { page } from 'vitest/browser';
import { StateApi } from 'src/app/state/api/state.api.service';
import { isShown, overflowing, textLines } from 'src/testing/layout';
import { ProjectSettingsBed } from 'src/testing/project-settings';
import { smallTargets } from 'src/testing/touch';
import 'src/styles.scss';
import 'src/tailwind.css';
import { ProjectMemberApi } from '../../api/project-member.api.service';
import { AclStore } from '../../store/acl.store';
import { ProjectSettingsPage } from './project-settings.page';

const SECTIONS = [
    ['general', 'General'],
    ['states', 'States'],
    ['severities', 'Severities'],
    ['types', 'Types'],
    ['tags', 'Tags'],
    ['custom-fields', 'Custom fields'],
    ['members', 'Members'],
    ['git', 'Git Integrations'],
    ['state-changes', 'Automatic state changes'],
    ['skills', 'Agent skills']
];

describe('Sections of the project settings (browser)', () => {
    let harness: RouterTestingHarness;
    let root: HTMLElement;

    async function open(section: string, width: number): Promise<void> {
        harness = await ProjectSettingsBed.open(`/10/settings${section}`, width);
        root = harness.fixture.nativeElement;
    }

    async function settle(): Promise<void> {
        await harness.fixture.whenStable();
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 50)));
        harness.fixture.detectChanges();
        await harness.fixture.whenStable();
    }

    async function resize(width: number): Promise<void> {
        await page.viewport(width, 700);
        await settle();
    }

    const link = (path: string): HTMLElement =>
        root.querySelector<HTMLElement>(`[data-testid="settings-link-${path}"]`)!;
    const back = (): HTMLElement | null =>
        root.querySelector<HTMLElement>('[data-testid="settings-back"] button');
    const scroller = (): HTMLElement =>
        root.querySelector<HTMLElement>('[data-testid="settings-scroller"]')!;
    const openPanels = (): string[] =>
        Array.from(root.querySelectorAll<HTMLElement>('[data-section]'))
            .filter(isShown)
            .map(panel => panel.dataset['section']!);
    const topOf = (path: string): number =>
        Math.round(
            root.querySelector(`[data-section="${path}"]`)!.getBoundingClientRect().top -
                scroller().getBoundingClientRect().top
        );

    async function tap(element: HTMLElement): Promise<void> {
        element.click();
        await settle();
    }

    afterEach(() => page.viewport(1280, 800));

    describe('on a phone', () => {
        it('lists the sections with their summaries in the order of the page', async () => {
            await open('', 390);
            await settle();

            const links = Array.from(root.querySelectorAll<HTMLElement>('nav a'));
            expect(links.map(textLines)).toEqual([
                ['General', ProjectSettingsBed.LONG],
                ['States', '3'],
                ['Severities', '2'],
                ['Types', '2'],
                ['Tags', '2'],
                ['Custom fields', '1'],
                ['Members', '3 users, 1 team'],
                ['Git Integrations', 'GitHub'],
                ['Automatic state changes', '1 of 8'],
                ['Agent skills', '1']
            ]);
            expect(links.map(item => item.getAttribute('href'))).toEqual(
                SECTIONS.map(([path]) => `/10/settings/${path}`)
            );
            expect(links.every(item => isShown(item.querySelector('tabler-icon svg')))).toBe(true);
            expect(openPanels()).toEqual([]);
            expect(root.querySelector('.page-header')).toBeNull();
        });

        it.each([320, 390, 768])('fits the overview at %ipx', async width => {
            await open('', width);
            await settle();

            expect(overflowing(root)).toEqual([]);
            expect(smallTargets(root, 44)).toEqual([]);
        });

        it('leaves out the summary of a section that is not loaded', async () => {
            harness = await ProjectSettingsBed.open('/10/settings', 390, [
                { provide: StateApi, useValue: { load$: () => new Subject() } }
            ]);
            root = harness.fixture.nativeElement;
            await settle();

            expect(textLines(link('states'))).toEqual(['States']);
        });

        it.each(
            SECTIONS.flatMap(([path, title]) =>
                [320, 390, 768].map(width => [path, width, title] as const)
            )
        )('fits the section %s at %ipx', async (path, width, title) => {
            await open(`/${path}`, width);
            await settle();

            expect(openPanels()).toEqual([path]);
            expect(root.querySelector(`[data-section="${path}"] .panel-title`)!.textContent).toBe(
                title
            );
            expect(overflowing(root)).toEqual([]);
            expect(smallTargets(root, 44)).toEqual([]);
        });

        it('keeps the general input comfortable to tap and type in', async () => {
            await open('/general', 320);
            await settle();
            const input = root.querySelector<HTMLElement>('#project-title')!;

            expect(input.offsetHeight).toBeGreaterThanOrEqual(44);
            expect(getComputedStyle(input).fontSize).toBe('16px');
        });

        it('opens a section from its start and returns to the same place', async () => {
            await open('', 390);
            await page.viewport(390, 300);
            root.style.height = '300px';
            await settle();
            scroller().scrollTop = 200;
            await settle();

            await tap(link('members'));
            expect(TestBed.inject(Location).path()).toBe('/10/settings/members');
            expect(openPanels()).toEqual(['members']);
            expect(scroller().scrollTop).toBe(0);
            expect(document.activeElement).toBe(back());

            await tap(back()!);
            expect(TestBed.inject(Location).path()).toBe('/10/settings');
            expect(scroller().scrollTop).toBe(200);
            expect(document.activeElement).toBe(link('members'));
        });

        it('returns with the back of the system as well', async () => {
            await open('', 390);
            await tap(link('tags'));

            TestBed.inject(Location).back();
            await settle();

            expect(openPanels()).toEqual([]);
            expect(document.activeElement).toBe(link('tags'));
        });

        it('steps back in the history when the overview opened the section', async () => {
            await open('', 390);
            await tap(link('tags'));
            const goBack = vi.spyOn(TestBed.inject(Location), 'back');

            await tap(back()!);

            expect(goBack).toHaveBeenCalledTimes(1);
        });

        it('puts the overview in place of a section opened directly', async () => {
            await open('/tags', 390);
            const location = TestBed.inject(Location);
            const goBack = vi.spyOn(location, 'back');
            const replace = vi.spyOn(location, 'replaceState');

            await tap(back()!);

            expect(goBack).not.toHaveBeenCalled();
            expect(replace).toHaveBeenCalled();
            expect(location.path()).toBe('/10/settings');
            expect(link('tags')).not.toBeNull();
        });

        it('keeps the head of the section on top while it scrolls', async () => {
            await open('/skills', 390);
            await page.viewport(390, 250);
            root.style.height = '250px';
            await settle();
            scroller().scrollTop = 100;
            await settle();

            expect(scroller().scrollTop).toBe(100);
            const head = root.querySelector('[data-section="skills"] .panel-head')!;
            expect(Math.round(head.getBoundingClientRect().top)).toBe(
                Math.round(scroller().getBoundingClientRect().top)
            );
        });

        it('keeps the page and its data between the sections', async () => {
            await open('', 390);
            const load = TestBed.inject(ProjectMemberApi).load$;
            const component = harness.routeDebugElement!.query(
                element => element.componentInstance instanceof ProjectSettingsPage
            ).componentInstance;

            await tap(link('members'));
            await tap(back()!);
            await tap(link('tags'));

            expect(load).toHaveBeenCalledTimes(1);
            expect(
                harness.routeDebugElement!.query(
                    element => element.componentInstance instanceof ProjectSettingsPage
                ).componentInstance
            ).toBe(component);
        });

        it('shows the overview at the address of an unknown section', async () => {
            await open('/unknown', 390);
            await settle();

            expect(TestBed.inject(Router).url).toBe('/10/settings');
            expect(root.querySelectorAll('nav a')).toHaveLength(10);
        });

        it('shows the overview without a section the user has no right to', async () => {
            harness = await ProjectSettingsBed.open('/10/settings/tags', 390, [
                {
                    provide: AclStore,
                    useFactory: () => Object.assign(new AclStore(), { canManageTag: signal(false) })
                }
            ]);
            root = harness.fixture.nativeElement;
            await settle();

            expect(openPanels()).toEqual([]);
            expect(root.querySelectorAll('nav a')).toHaveLength(9);
            expect(link('tags')).toBeNull();
        });
    });

    describe('on a desktop', () => {
        const ALL = SECTIONS.map(([path]) => path);

        it('shows every panel without the overview and the arrow', async () => {
            await open('', 1280);
            await settle();

            expect(openPanels()).toEqual(ALL);
            expect(root.querySelector('nav')).toBeNull();
            expect(back()).toBeNull();
            expect(isShown(root.querySelector('.page-header'))).toBe(true);
            expect(scroller().scrollTop).toBe(0);
        });

        it('draws the same icons in the rows of every panel', async () => {
            await open('', 1280);
            await settle();
            const looks = (action: string): string[] => [
                ...new Set(
                    Array.from(
                        root.querySelectorAll(`td button[aria-label^="${action} "]:enabled svg`)
                    ).map(icon => `${icon.clientWidth}px ${getComputedStyle(icon).color}`)
                )
            ];

            expect(looks('Edit')).toHaveLength(1);
            expect([...new Set([...looks('Delete'), ...looks('Remove')])]).toHaveLength(1);
        });

        it('stays at the section of the address until the user takes over', async () => {
            const states = new Subject<unknown[]>();
            harness = await ProjectSettingsBed.open('/10/settings/tags', 1280, [
                { provide: StateApi, useValue: { load$: () => states } }
            ]);
            root = harness.fixture.nativeElement;
            await settle();
            const top = topOf('tags');
            expect(top).toBeGreaterThanOrEqual(0);
            expect(top).toBeLessThan(30);

            const state = { idProject: 10, name: 'S', start: false, final: false };
            const list = (count: number): unknown[] =>
                Array.from({ length: count }, (_, idState) => ({ ...state, idState }));
            states.next(list(5));
            await settle();
            expect(topOf('tags')).toBe(top);

            scroller().dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
            scroller().scrollTop = 0;
            states.next(list(9));
            await settle();
            expect(scroller().scrollTop).toBe(0);
        });

        it('keeps the open section when the phone turns', async () => {
            await open('/tags', 390);
            await resize(1280);
            expect(openPanels()).toEqual(ALL);
            expect(topOf('tags')).toBeLessThan(30);

            await resize(390);
            expect(openPanels()).toEqual(['tags']);
        });
    });
});

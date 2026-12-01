import { DragDropModule } from '@angular/cdk/drag-drop';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { TablerIconStub, UiTooltipStub } from 'src/testing/stubs';
import { UiSidePanelRowComponent } from 'src/app/ui/components/side-panel/components/side-panel-row/side-panel-row.component';
import { WikiAgentAccess } from '../../constants/wiki-agent-access.enum';
import { WikiSpaceKind } from '../../constants/wiki-space-kind.enum';
import { WikiTreeConverter } from '../../converter/wiki-tree.converter';
import { WikiTreeNode } from '../../model/wiki-tree.model';
import { WikiTreeComponent, WikiTreeMove } from './wiki-tree.component';
// The panel's styles are global (ui.styles.scss) and not loaded by the test setup.
import 'src/app/ui/components/side-panel/side-panel.styles.scss';

class EmptyLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, string>> {
        return of({});
    }
}

const node = (
    idPage: number,
    idParent: number | null,
    title: string,
    agentAccess = WikiAgentAccess.OnDemand
): WikiTreeNode => ({
    idPage,
    idSpace: 2,
    idParent,
    slug: `page-${idPage}`,
    title,
    agentAccess,
    rank: `m${idPage}`
});

const nodes = [
    node(1, null, 'Operations'),
    node(2, 1, 'Deployment'),
    node(3, 2, 'Rollback when a database migration fails'),
    node(4, null, 'Conventions', WikiAgentAccess.Always)
];

async function setup(expanded: number[]): Promise<{
    fixture: ComponentFixture<WikiTreeComponent>;
    toggled: number[];
    moved: WikiTreeMove[];
}> {
    await TestBed.configureTestingModule({
        declarations: [WikiTreeComponent, UiSidePanelRowComponent],
        imports: [
            TranslateModule.forRoot({
                loader: { provide: TranslateLoader, useClass: EmptyLoader }
            }),
            DragDropModule,
            RouterLink,
            TablerIconStub,
            UiTooltipStub
        ],
        providers: [provideRouter([])]
    }).compileComponents();
    const fixture = TestBed.createComponent(WikiTreeComponent);
    fixture.componentRef.setInput('entries', WikiTreeConverter.toEntries(nodes, 2));
    fixture.componentRef.setInput('idProject', 7);
    fixture.componentRef.setInput('spaceKind', WikiSpaceKind.Project);
    fixture.componentRef.setInput('expanded', new Set(expanded));
    fixture.componentRef.setInput('activeIdPage', 3);
    const toggled: number[] = [];
    fixture.componentInstance.toggled.subscribe(id => toggled.push(id));
    const moved: WikiTreeMove[] = [];
    fixture.componentInstance.moved.subscribe(move => moved.push(move));
    fixture.detectChanges();
    return { fixture, toggled, moved };
}

function titles(fixture: ComponentFixture<WikiTreeComponent>): string[] {
    return Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="wiki-tree-node"]')
    ).map(element => {
        const title = element.querySelector('.ui-side-panel-row-label')?.textContent?.trim() ?? '';
        const count = element.querySelector('.ui-side-panel-meta')?.textContent?.trim();
        return count ? `${title} (${count})` : title;
    });
}

describe('WikiTreeComponent', () => {
    it('shows only root pages while folders are collapsed, with the subtree size', async () => {
        const { fixture } = await setup([]);
        expect(titles(fixture)).toEqual(['Operations (2)', 'Conventions']);
    });

    it('reveals nested pages of expanded folders and links each page to its route', async () => {
        const { fixture } = await setup([1, 2]);
        expect(titles(fixture)).toEqual([
            'Operations (2)',
            'Deployment (1)',
            'Rollback when a database migration fails',
            'Conventions'
        ]);
        const links = (fixture.nativeElement as HTMLElement).querySelectorAll('a');
        expect(links[2].getAttribute('href')).toBe('/project/7/wiki/project/page-3');
    });

    it('marks the open page as the current page', async () => {
        const { fixture } = await setup([1, 2]);

        const current = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
            '[aria-current="page"]'
        );
        expect(Array.from(current).map(link => link.title)).toEqual([
            'Rollback when a database migration fails'
        ]);
    });

    it('toggles a folder without navigating to it', async () => {
        const { fixture, toggled } = await setup([]);
        const chevron = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
            '.wiki-tree__chevron'
        );
        chevron?.click();
        expect(toggled).toEqual([1]);
    });

    describe('with a mouse', () => {
        type Fixture = ComponentFixture<WikiTreeComponent>;

        const mouse = (target: EventTarget, type: string, x: number, y: number): void => {
            target.dispatchEvent(
                new MouseEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    clientX: x,
                    clientY: y,
                    button: 0,
                    buttons: type === 'mouseup' ? 0 : 1,
                    detail: 1
                })
            );
        };

        function row(fixture: Fixture, title: string): HTMLElement {
            const found = Array.from(
                (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
                    '[data-testid="wiki-tree-row"]'
                )
            ).find(element => element.querySelector('a')?.title === title);
            if (!found) {
                throw new Error(`missing row ${title}`);
            }
            return found;
        }

        async function editable(expanded: number[]): Promise<Awaited<ReturnType<typeof setup>>> {
            const rendered = await setup(expanded);
            rendered.fixture.componentRef.setInput('canEdit', true);
            rendered.fixture.detectChanges();
            await rendered.fixture.whenStable();
            return rendered;
        }

        /** Picks up a row and moves the pointer to `fraction` of the height of the target. */
        function dragOver(
            fixture: Fixture,
            from: HTMLElement,
            target: HTMLElement,
            fraction: number
        ): void {
            const start = from.getBoundingClientRect();
            const x = start.left + 40;
            mouse(from.querySelector('a')!, 'mousedown', x, start.top + 5);
            mouse(document, 'mousemove', x, start.top + 15);
            fixture.detectChanges();
            const rect = target.getBoundingClientRect();
            mouse(document, 'mousemove', x, rect.top + rect.height * fraction);
            fixture.detectChanges();
        }

        async function release(fixture: Fixture): Promise<void> {
            mouse(document, 'mouseup', 0, 0);
            // The preview goes back to its place before the list reports the drop.
            await new Promise(resolve => setTimeout(resolve, 50));
            fixture.detectChanges();
        }

        it('puts a page under another one', async () => {
            const { fixture, moved } = await editable([]);

            dragOver(fixture, row(fixture, 'Conventions'), row(fixture, 'Operations'), 0.5);
            expect(row(fixture, 'Operations').classList).toContain('wiki-tree__item--drop-into');
            await release(fixture);

            expect(moved).toEqual([{ idPage: 4, idParent: 1, idPrev: null, idNext: null }]);
        });

        it('moves a subpage to the end of the top level', async () => {
            const { fixture, moved } = await editable([1, 2]);
            const from = row(fixture, 'Rollback when a database migration fails');

            dragOver(fixture, from, from, 0.5);
            const end = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
                '[data-testid="wiki-tree-end"]'
            )!;
            const rect = end.getBoundingClientRect();
            mouse(document, 'mousemove', rect.left + 40, rect.top + rect.height / 2);
            fixture.detectChanges();
            expect(end.classList).toContain('wiki-tree__end--drop');
            await release(fixture);

            expect(moved).toEqual([{ idPage: 3, idParent: null, idPrev: null, idNext: null }]);
        });

        it('places a page before another one among its neighbours', async () => {
            const { fixture, moved } = await editable([]);

            dragOver(fixture, row(fixture, 'Conventions'), row(fixture, 'Operations'), 0.1);
            const target = row(fixture, 'Operations');
            expect(target.classList).toContain('wiki-tree__item--drop-before');
            // A straight line across the row, not one bent by its rounded corners.
            const line = getComputedStyle(target, '::before');
            expect(line.height).toBe('2px');
            expect(line.borderRadius).toBe('0px');
            expect(getComputedStyle(target.querySelector('a')!).boxShadow).toBe('none');
            await release(fixture);

            expect(moved).toEqual([{ idPage: 4, idParent: null, idPrev: null, idNext: 1 }]);
        });

        it('offers no place on the page itself and emits nothing', async () => {
            const { fixture, moved } = await editable([1]);
            const from = row(fixture, 'Operations');

            for (const fraction of [0.1, 0.5, 0.9]) {
                dragOver(fixture, from, from, fraction);
                const host = fixture.nativeElement as HTMLElement;
                expect(from.classList).toContain('wiki-tree__item--drop-denied');
                expect(
                    host.querySelector(
                        '.wiki-tree__item--drop-into, .wiki-tree__item--drop-before, .wiki-tree__item--drop-after'
                    )
                ).toBeNull();
                await release(fixture);
            }

            expect(moved).toEqual([]);
        });

        it('folds the subpages of the dragged page and keeps the other rows in place', async () => {
            const { fixture } = await editable([1, 2]);
            const conventions = row(fixture, 'Conventions');

            dragOver(fixture, row(fixture, 'Operations'), conventions, 0.5);
            const top = conventions.getBoundingClientRect().top;
            const rect = conventions.getBoundingClientRect();
            mouse(document, 'mousemove', rect.left + 40, rect.top + rect.height * 0.9);
            fixture.detectChanges();

            expect(titles(fixture)).not.toContain('Deployment (1)');
            expect(conventions.getBoundingClientRect().top).toBe(top);
            await release(fixture);
            expect(titles(fixture)).toContain('Deployment (1)');
        });

        it('opens a collapsed folder held under the page', async () => {
            const { fixture, toggled } = await editable([]);

            dragOver(fixture, row(fixture, 'Conventions'), row(fixture, 'Operations'), 0.5);
            await new Promise(resolve => setTimeout(resolve, 300));
            expect(toggled).toEqual([]);
            await new Promise(resolve => setTimeout(resolve, 450));
            await release(fixture);

            expect(toggled).toEqual([1]);
        });

        it('shows the subpages of a folder opened during the drag and drops into one of them', async () => {
            const { fixture, moved } = await editable([]);
            // As the shell does: the toggle comes back as the expanded state.
            fixture.componentInstance.toggled.subscribe(id => {
                fixture.componentRef.setInput('expanded', new Set([id]));
                fixture.detectChanges();
            });

            dragOver(fixture, row(fixture, 'Conventions'), row(fixture, 'Operations'), 0.5);
            await new Promise(resolve => setTimeout(resolve, 750));
            fixture.detectChanges();
            expect(titles(fixture)).toContain('Deployment (1)');

            const target = row(fixture, 'Deployment').getBoundingClientRect();
            mouse(document, 'mousemove', target.left + 40, target.top + target.height / 2);
            fixture.detectChanges();
            await release(fixture);

            expect(moved).toEqual([{ idPage: 4, idParent: 2, idPrev: null, idNext: null }]);
            expect(titles(fixture)).toEqual(['Operations (2)', 'Deployment (1)', 'Conventions']);
        });
    });

    describe('under a finger', () => {
        const touch = (element: Element, type: string, pageY: number): void => {
            const point = new Touch({ identifier: 1, target: element, pageX: 20, pageY });
            element.dispatchEvent(
                new TouchEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    touches: type === 'touchend' ? [] : [point],
                    targetTouches: type === 'touchend' ? [] : [point],
                    changedTouches: [point]
                })
            );
        };

        /** A finger held on the first row for `holdMs`, then moved; whether the row goes with it. */
        async function drag(holdMs: number): Promise<boolean> {
            const { fixture } = await setup([]);
            fixture.componentRef.setInput('canEdit', true);
            fixture.detectChanges();
            await fixture.whenStable();
            const row = (fixture.nativeElement as HTMLElement).querySelector('.wiki-tree__item')!;
            touch(row, 'touchstart', 10);
            await new Promise(resolve => setTimeout(resolve, holdMs));
            touch(row, 'touchmove', 30);
            const isDragged = document.querySelector('.cdk-drag-preview') !== null;
            touch(row, 'touchend', 30);
            return isDragged;
        }

        it('scrolls the tree instead of moving a page', async () => {
            expect(await drag(0)).toBe(false);
        });

        it('moves a page after a long press', async () => {
            expect(await drag(400)).toBe(true);
        });
    });

    describe('on a phone', () => {
        afterEach(() => page.viewport(1280, 800));

        it('has a chevron of 44px that does not make the row taller', async () => {
            await page.viewport(390, 844);
            const { fixture } = await setup([]);
            const element = fixture.nativeElement as HTMLElement;
            const chevron = element.querySelector('.wiki-tree__chevron')!.getBoundingClientRect();
            const icons = [...element.querySelectorAll('.ui-side-panel-row-icon')];

            expect(chevron.width).toBeGreaterThanOrEqual(44);
            expect(chevron.height).toBeGreaterThanOrEqual(44);
            expect(chevron.right).toBeLessThanOrEqual(icons[0].getBoundingClientRect().left);
            expect(element.querySelector('a')!.getBoundingClientRect().height).toBe(44);
            expect(new Set(icons.map(icon => icon.getBoundingClientRect().left)).size).toBe(1);
        });
    });
});

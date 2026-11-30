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
import { WikiTreeComponent } from './wiki-tree.component';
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
    fixture.detectChanges();
    return { fixture, toggled };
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

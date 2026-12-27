import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { ProjectTagComponent } from './project-tag.component';
import { TagStore } from '../../store/tag.store';
import { TagModule } from '../../tag.module';
import { page } from 'vitest/browser';
import {
    dragRow,
    isShown,
    overflowing,
    tableRows,
    textLines,
    widthsAfterCancel
} from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import en from 'src/assets/i18n/en.json';
import 'src/styles.scss';
import 'src/tailwind.css';

describe('ProjectTagComponent layout (browser)', () => {
    const LONG =
        'Waiting for the customer and for an_unbreakable_identifier_of_the_external_system';

    async function render(width: number): Promise<HTMLElement> {
        await page.viewport(width, 844);
        TestBed.configureTestingModule({
            imports: [TagModule, TranslateModule.forRoot()],
            providers: [
                {
                    provide: TagStore,
                    useValue: {
                        load: vi.fn(),
                        tagsByProject$: () =>
                            of([
                                {
                                    idTag: 1,
                                    idProject: 10,
                                    name: 'next',
                                    color: '#f00',
                                    issueCount: 12
                                },
                                {
                                    idTag: 2,
                                    idProject: 10,
                                    name: LONG,
                                    color: '#0f0',
                                    issueCount: 0
                                }
                            ])
                    }
                }
            ]
        });
        TestBed.inject(TranslateService).setTranslation('en', en);
        TestBed.inject(TranslateService).use('en');
        const fixture = TestBed.createComponent(ProjectTagComponent);
        fixture.componentRef.setInput('project', { idProject: 10, name: 'P' });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture.nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('shows list rows at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, '.drag-handle, .ui-select-trigger')).toEqual([]);
        expect(tableRows(root).map(textLines)).toEqual([
            ['next', 'Tasks: 12'],
            [LONG, 'Tasks: 0']
        ]);
    });

    it('keeps the table on a desktop', async () => {
        const root = await render(1280);

        expect(isShown(root.querySelector('thead'))).toBe(true);
        expect(root.querySelectorAll('thead th')).toHaveLength(4);
        expect(Array.from(tableRows(root)[0].children).filter(isShown)).toHaveLength(4);
    });

    it('drags the list row as it looks in the list', async () => {
        const root = await render(390);
        const { preview, drop } = dragRow(tableRows(root)[0]);

        expect(getComputedStyle(preview).display).toBe('flex');
        expect(Array.from(preview.children).map(isShown)).toEqual(
            Array.from(tableRows(root)[1].children).map(isShown)
        );
        drop();
    });

    it('releases the cell widths when a scroll takes the touch over', async () => {
        const root = await render(390);

        expect(widthsAfterCancel(tableRows(root)[0])).toEqual([]);
    });

    it('names the row in its buttons', async () => {
        const root = await render(1280);
        const buttons = Array.from(tableRows(root)[0].querySelectorAll('button'));

        expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
            'Edit next',
            'Delete next'
        ]);
    });
});

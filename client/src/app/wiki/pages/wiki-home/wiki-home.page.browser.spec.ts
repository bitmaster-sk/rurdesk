import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { TablerIconStub, UiButtonStub, UiLoaderStub, UiSidePanelShowStub } from 'src/testing/stubs';
import { WikiTreeStore } from '../../store/wiki-tree.store';
import { WikiHomePage } from './wiki-home.page';

@Component({ template: '', standalone: true })
class PageStub {}

const HOME = '/project/7/wiki/project/start';

describe('WikiHomePage', () => {
    let fixture: ComponentFixture<WikiHomePage>;

    async function render(width: number): Promise<void> {
        await page.viewport(width, 844);
        TestBed.configureTestingModule({
            declarations: [WikiHomePage],
            imports: [
                TranslateModule.forRoot(),
                TablerIconStub,
                UiButtonStub,
                UiLoaderStub,
                UiSidePanelShowStub
            ],
            providers: [
                provideRouter([{ path: '**', component: PageStub }]),
                {
                    provide: ActivatedRoute,
                    useValue: { snapshot: { paramMap: convertToParamMap({ idProject: '7' }) } }
                },
                {
                    provide: WikiTreeStore,
                    useValue: {
                        tree: signal({ nodes: [{ idPage: 3, slug: 'start' }] }),
                        projectSpace: signal({ idHomePage: 3, canEdit: true })
                    }
                }
            ]
        });
        await TestBed.inject(Router).navigateByUrl('/project/7/wiki');
        fixture = TestBed.createComponent(WikiHomePage);
        await fixture.whenStable();
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([820, 1280])('opens the home page at %i px', async width => {
        await render(width);

        await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(HOME));
    });

    it('leaves the list open on a phone until the window grows past it', async () => {
        await render(390);
        expect(TestBed.inject(Router).url).toBe('/project/7/wiki');

        await page.viewport(820, 1180);
        await vi.waitFor(() => expect(TestBed.inject(UiViewportService).isPhone()).toBe(false));
        await fixture.whenStable();

        await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(HOME));
    });
});

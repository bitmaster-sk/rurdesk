import { Component, TemplateRef, input, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterLink, RouterOutlet, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { page } from 'vitest/browser';
import { SavedViewApi } from 'src/app/project/api/saved-view.api.service';
import { ProjectStore } from 'src/app/project/project.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { UiModule } from 'src/app/ui/ui.module';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { TablerIconStub } from 'src/testing/stubs';
import { IssueToolbarService } from '../../issue-toolbar.service';
import { SavedViewApplyService } from '../../service/saved-view-apply.service';
import { IssuePage } from './issue.page';

@Component({ selector: 'app-saved-view-menu', template: '', standalone: true })
class SavedViewMenuStub {
    public readonly idProject = input<number>(0);
}

@Component({
    standalone: true,
    template: `
        <ng-template #desktop><span data-testid="desktop-toolbar"></span></ng-template>
        <ng-template #phone><span data-testid="phone-toolbar"></span></ng-template>
    `
})
class ToolbarsStub {
    public readonly desktop = viewChild.required<TemplateRef<unknown>>('desktop');
    public readonly phone = viewChild.required<TemplateRef<unknown>>('phone');
}

describe('IssuePage header', () => {
    let toolbar: IssueToolbarService;

    beforeEach(async () => {
        toolbar = new IssueToolbarService();
        await TestBed.configureTestingModule({
            imports: [
                TranslateModule.forRoot(),
                UiModule,
                RouterLink,
                RouterOutlet,
                SavedViewMenuStub,
                TablerIconStub,
                ToolbarsStub
            ],
            declarations: [IssuePage],
            providers: [
                provideRouter([]),
                { provide: SavedViewApi, useValue: { loadByProject$: () => of([]) } },
                { provide: SavedViewApplyService, useValue: { apply: vi.fn(), markUrl: vi.fn() } },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 5 }) } },
                { provide: IssueToolbarService, useValue: toolbar },
                { provide: AclStore, useValue: { canCreateIssue: () => true } },
                { provide: UiToastService, useValue: { show: vi.fn() } },
                {
                    provide: ActivatedRoute,
                    useValue: { queryParamMap: new BehaviorSubject({ get: () => null }) }
                }
            ]
        }).compileComponents();
    });

    afterEach(async () => {
        await page.viewport(1280, 800);
    });

    async function render(withPhoneToolbar: boolean): Promise<ComponentFixture<IssuePage>> {
        const toolbars = TestBed.createComponent(ToolbarsStub);
        toolbars.detectChanges();
        const own = toolbars.componentInstance;
        toolbar.register(own.desktop(), withPhoneToolbar ? own.phone() : undefined);
        const fixture = TestBed.createComponent(IssuePage);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }

    const has = (fixture: ComponentFixture<IssuePage>, selector: string): boolean =>
        !!(fixture.nativeElement as HTMLElement).querySelector(selector);

    it('gives a phone the toolbar of the view instead of the title and the header', async () => {
        await page.viewport(390, 844);
        const fixture = await render(true);

        expect(has(fixture, '[data-testid="phone-toolbar"]')).toBe(true);
        expect(has(fixture, 'h2')).toBe(false);
        expect(has(fixture, '[data-testid="desktop-toolbar"]')).toBe(false);
    });

    it('keeps the header on a phone for a view without a phone toolbar', async () => {
        await page.viewport(390, 844);
        const fixture = await render(false);

        expect(has(fixture, 'h2')).toBe(true);
        expect(has(fixture, '[data-testid="desktop-toolbar"]')).toBe(true);
    });

    it('keeps the header above 768 px', async () => {
        await page.viewport(1024, 800);
        const fixture = await render(true);

        expect(has(fixture, 'h2')).toBe(true);
        expect(has(fixture, '[data-testid="desktop-toolbar"]')).toBe(true);
        expect(has(fixture, '[data-testid="phone-toolbar"]')).toBe(false);
    });
});

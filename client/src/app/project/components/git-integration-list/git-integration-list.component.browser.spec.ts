import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { UiModule } from '../../../ui/ui.module';
import { TablerIconStub } from 'src/testing/stubs';
import { GitIntegrationListComponent } from './git-integration-list.component';
import { GitIntegrationApi } from '../../api/git-integration.api.service';
import { AclStore } from '../../store/acl.store';
import { GitIntegrationRes, HostType } from '../../model/git-integration.model';
import { page } from 'vitest/browser';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { ProjectSettingsBed } from 'src/testing/project-settings';
import { smallTargets } from 'src/testing/touch';
import 'src/styles.scss';
import 'src/tailwind.css';

const makeIntegration = (idGitIntegration: number, hostType: HostType): GitIntegrationRes => ({
    idGitIntegration,
    idProject: 1,
    name: `int-${idGitIntegration}`,
    hostType,
    baseUrl: 'https://example.com',
    repoPath: 'owner/repo',
    baseBranch: null,
    createdAt: '',
    updatedAt: ''
});

describe('GitIntegrationListComponent', () => {
    let fixture: ComponentFixture<GitIntegrationListComponent>;
    let api: { load$: ReturnType<typeof vi.fn>; delete$: ReturnType<typeof vi.fn> };

    function setup(integrations: GitIntegrationRes[]): void {
        api.load$.mockReturnValue(of(integrations));
        fixture = TestBed.createComponent(GitIntegrationListComponent);
        fixture.componentRef.setInput('project', { idProject: 1 });
        fixture.detectChanges();
    }

    beforeEach(() => {
        api = { load$: vi.fn(), delete$: vi.fn() };

        TestBed.configureTestingModule({
            declarations: [GitIntegrationListComponent],
            imports: [HttpClientTestingModule, TranslateModule.forRoot(), UiModule, TablerIconStub],
            providers: [
                { provide: GitIntegrationApi, useValue: api },
                // Read-only viewer: hides the manage column so the row never
                // pulls ui-button/tabler-icon children into this DOM-focused spec.
                { provide: AclStore, useValue: { canManageGitIntegration: signal(false) } }
            ]
        });
    });

    it('renders a brand icon whose src matches each provider', () => {
        setup([
            makeIntegration(1, HostType.GitHub),
            makeIntegration(2, HostType.GitLab),
            makeIntegration(3, HostType.Gitea)
        ]);

        const srcs = fixture.debugElement
            .queryAll(By.css('tbody tr'))
            .map(row => row.query(By.css('img.git-provider-icon')))
            .map(el => (el.nativeElement as HTMLImageElement).getAttribute('src'));

        expect(srcs).toEqual([
            'assets/image/icons/github.svg',
            'assets/image/icons/gitlab.svg',
            'assets/image/icons/gitea.svg'
        ]);
    });

    it('shows the human-readable provider label, not the raw host type', () => {
        setup([makeIntegration(1, HostType.Gitea)]);

        const cellText = fixture.debugElement
            .queryAll(By.css('tbody td'))[1]
            .nativeElement.textContent.trim();

        expect(cellText).toBe('Gitea');
    });

    it('allows adding an integration only while the project has none', () => {
        setup([]);
        expect(fixture.componentInstance.canAdd()).toBe(true);
        expect(fixture.componentInstance.addTooltipKey()).toBe('');

        setup([makeIntegration(1, HostType.GitHub)]);
        expect(fixture.componentInstance.canAdd()).toBe(false);
        expect(fixture.componentInstance.addTooltipKey()).toBe('GIT_INTEGRATION.LIMIT_REACHED');
    });
});

describe('GitIntegrationListComponent — delete confirmation (browser)', () => {
    let fixture: ComponentFixture<GitIntegrationListComponent>;
    let deleteFn: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        deleteFn = vi.fn().mockReturnValue(of(void 0));

        TestBed.configureTestingModule({
            declarations: [GitIntegrationListComponent],
            imports: [HttpClientTestingModule, TranslateModule.forRoot(), UiModule, TablerIconStub],
            providers: [
                {
                    provide: GitIntegrationApi,
                    useValue: {
                        load$: vi.fn().mockReturnValue(of([makeIntegration(1, HostType.GitHub)])),
                        delete$: deleteFn
                    }
                },
                { provide: AclStore, useValue: { canManageGitIntegration: signal(true) } }
            ]
        });
    });

    function panel(): HTMLElement | null {
        return document.querySelector('.ui-confirm-panel');
    }

    it('shows a confirm popup on delete click and calls delete$ only on accept', () => {
        fixture = TestBed.createComponent(GitIntegrationListComponent);
        fixture.componentRef.setInput('project', { idProject: 1 });
        fixture.detectChanges();

        const trashButton = fixture.debugElement.queryAll(By.css('ui-button'))[1];
        (trashButton.nativeElement as HTMLElement).click();
        fixture.detectChanges();

        // Popup is open, delete not yet called.
        expect(panel()).not.toBeNull();
        expect(deleteFn).not.toHaveBeenCalled();

        // Click accept (second button in the confirm panel).
        const buttons = Array.from(document.querySelectorAll('.ui-confirm-panel button'));
        (buttons[1] as HTMLElement).click();
        fixture.detectChanges();

        expect(panel()).toBeNull();
        expect(deleteFn).toHaveBeenCalledTimes(1);
    });
});

describe('GitIntegrationListComponent layout (browser)', () => {
    const { LONG } = ProjectSettingsBed;

    async function render(width: number): Promise<HTMLElement> {
        return (await ProjectSettingsBed.render(GitIntegrationListComponent, width)).nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('fits the screen at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, 'a')).toEqual([]);
    });

    it('puts the host and the path under the name', async () => {
        expect(textLines(tableRows(await render(390))[0])).toEqual([
            LONG,
            'GitHub',
            `owner/${LONG}`
        ]);
    });

    it('names the integration in its buttons', async () => {
        const buttons = tableRows(await render(1280))[0].querySelectorAll('button');

        expect(Array.from(buttons).map(button => button.getAttribute('aria-label'))).toEqual([
            `Edit ${LONG}`,
            `Delete ${LONG}`
        ]);
    });

    it('keeps the table on a desktop', async () => {
        const root = await render(1280);

        expect(isShown(root.querySelector('thead'))).toBe(true);
        expect(Array.from(tableRows(root)[0].children).filter(isShown)).toHaveLength(4);
    });
});

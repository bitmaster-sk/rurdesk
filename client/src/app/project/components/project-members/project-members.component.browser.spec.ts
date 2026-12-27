import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { User } from 'src/app/auth/model/user.model';
import { Role } from 'src/app/shared/constants/role.enum';
import { TeamApi } from 'src/app/team/api/team.api.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { ProjectMemberApi } from '../../api/project-member.api.service';
import { AroUser, ProjectMembersRes } from '../../model/project-members.model';
import { AclStore } from '../../store/acl.store';
import { ProjectMembersComponent } from './project-members.component';
import { page } from 'vitest/browser';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { ProjectSettingsBed } from 'src/testing/project-settings';
import { sheetPane } from 'src/testing/sheet';
import { smallTargets } from 'src/testing/touch';
import 'src/styles.scss';
import 'src/tailwind.css';

interface MembersView {
    availableUsers(): User[];
    isLastOwner(user: AroUser): boolean;
}

function aro(overrides: Partial<AroUser>): AroUser {
    return {
        idUser: 1,
        name: 'Ada',
        email: '',
        colorAvatarBg: '#000',
        role: Role.Member,
        isDirect: true,
        idsTeams: [],
        ...overrides
    };
}

async function render(members: ProjectMembersRes, allUsers: User[]): Promise<MembersView> {
    await TestBed.configureTestingModule({
        declarations: [ProjectMembersComponent],
        imports: [TranslateModule.forRoot()],
        providers: [
            { provide: ProjectMemberApi, useValue: { load$: () => of(members) } },
            { provide: UserApi, useValue: { load$: () => of(allUsers) } },
            { provide: TeamApi, useValue: { load$: () => of([]) } },
            { provide: AclStore, useValue: {} }
        ]
    })
        .overrideComponent(ProjectMembersComponent, { set: { template: '' } })
        .compileComponents();

    const fixture = TestBed.createComponent(ProjectMembersComponent);
    fixture.componentRef.setInput('project', { idProject: 7 });
    fixture.detectChanges();
    return fixture.componentInstance as unknown as MembersView;
}

describe('ProjectMembersComponent — disabled users (browser)', () => {
    it('does not offer a disabled user to add', async () => {
        const view = await render({ users: [], teams: [] }, [
            { idUser: 5, name: 'Active', email: '', colorAvatarBg: '#000' },
            { idUser: 6, name: 'Gone', email: '', colorAvatarBg: '#000', isActive: false }
        ]);

        expect(view.availableUsers().map(user => user.idUser)).toEqual([5]);
    });

    it('does not count a disabled owner, so the active owner is the last one', async () => {
        const active = aro({ idUser: 1, role: Role.Owner });
        const disabled = aro({ idUser: 2, role: Role.Owner, isActive: false });
        const view = await render({ users: [active, disabled], teams: [] }, []);

        expect(view.isLastOwner(active)).toBe(true);
        expect(view.isLastOwner(disabled)).toBe(false);
    });
});

describe('ProjectMembersComponent layout (browser)', () => {
    const { LONG } = ProjectSettingsBed;

    async function render(width: number): Promise<HTMLElement> {
        return (await ProjectSettingsBed.render(ProjectMembersComponent, width)).nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('fits the screen at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, '.ui-select-trigger')).toEqual([]);
    });

    it('keeps every member in one line with a short role select', async () => {
        const root = await render(390);
        const rows = tableRows(root);
        const triggers = Array.from(root.querySelectorAll<HTMLElement>('.ui-select-trigger'));

        for (const row of rows) {
            const [main, actions] = [row.firstElementChild!, row.lastElementChild!].map(cell =>
                cell.getBoundingClientRect()
            );
            expect(actions.top).toBeLessThan(main.bottom);
        }
        expect(rows[0].clientHeight).toBe(rows[2].clientHeight);
        expect(new Set(triggers.map(trigger => trigger.offsetWidth)).size).toBe(1);
        expect(triggers[0].offsetWidth).toBeLessThan(130);
    });

    it('says under the name where the membership comes from', async () => {
        const rows = tableRows(await render(390));

        expect(textLines(rows[0])).toEqual(['AD', 'Ada', 'direct', 'owner']);
        expect(textLines(rows[1])).toEqual(expect.arrayContaining([LONG, 'direct, team']));
        expect(textLines(rows[2])).toEqual(['ZO', 'Zoe', 'team', 'viewer', '+ override']);
        expect(textLines(rows[3])).toEqual([LONG, 'Members: 4', 'member']);
    });

    it.each(['onAddUserToggle', 'onAddTeamToggle'] as const)(
        'gives the fields of the sheet of %s the size of the page',
        async toggle => {
            const fixture = await ProjectSettingsBed.render(ProjectMembersComponent, 390);
            const button = document.createElement('button');
            fixture.nativeElement.append(button);
            button.addEventListener('click', event => fixture.componentInstance[toggle](event));

            button.click();
            fixture.detectChanges();
            await fixture.whenStable();

            const pane = sheetPane()!;
            expect(isShown(pane.querySelector('.ui-select-trigger'))).toBe(true);
            expect(smallTargets(pane, 44, '.ui-select-trigger, input')).toEqual([]);
        }
    );

    it('names the user and the team in the removal', async () => {
        const root = await render(1280);
        const labels = Array.from(root.querySelectorAll('button[aria-label]')).map(button =>
            button.getAttribute('aria-label')
        );

        expect(labels).toEqual(['Remove Ada', `Remove ${LONG}`, `Remove ${LONG}`]);
    });

    it('keeps the tables on a desktop', async () => {
        const root = await render(1280);

        expect(Array.from(root.querySelectorAll('thead')).every(isShown)).toBe(true);
        expect(Array.from(tableRows(root)[0].children).filter(isShown)).toHaveLength(4);
        expect(textLines(tableRows(root)[3])).toContain('4');
    });
});

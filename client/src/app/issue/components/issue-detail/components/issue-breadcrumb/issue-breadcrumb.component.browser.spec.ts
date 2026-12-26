import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { IssueRelationRef } from 'src/app/issue/model/issue-relation.model';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { Fixtures } from 'src/testing/fixtures';
import { TablerIconStub } from 'src/testing/stubs';
import { IssueBreadcrumbComponent } from './issue-breadcrumb.component';

describe('IssueBreadcrumbComponent', () => {
    const ancestors = signal<IssueRelationRef[]>([]);

    const create = (isParentOnly = false): HTMLElement => {
        const fixture = TestBed.createComponent(IssueBreadcrumbComponent);
        fixture.componentRef.setInput('idProject', 5);
        fixture.componentRef.setInput('isParentOnly', isParentOnly);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    };
    const links = (host: HTMLElement) => [...host.querySelectorAll('a')];

    beforeEach(() => {
        ancestors.set([
            Fixtures.relationRef({ idIssuePublic: 3, title: 'Release' }),
            Fixtures.relationRef({ idIssuePublic: 7, title: 'Search' })
        ]);
        TestBed.configureTestingModule({
            declarations: [IssueBreadcrumbComponent],
            imports: [RouterLink, TranslateModule.forRoot(), TablerIconStub],
            providers: [provideRouter([]), { provide: IssueRelationStore, useValue: { ancestors } }]
        });
    });

    it('links every parent from the top of the tree down', () => {
        const found = links(create());
        expect(found.map(link => link.getAttribute('href'))).toEqual([
            '/project/5/issue/3',
            '/project/5/issue/7'
        ]);
        expect(found[0].textContent).toContain('#3');
        expect(found[0].textContent).toContain('Release');
    });

    it('shows only the direct parent when asked to', () => {
        expect(links(create(true)).map(link => link.getAttribute('href'))).toEqual([
            '/project/5/issue/7'
        ]);
    });

    it('takes no place without a parent', () => {
        ancestors.set([]);
        expect(create().querySelector('nav')).toBeNull();
    });
});

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { ReportFixture } from 'src/testing/report.fixture';
import { describe, expect, it } from 'vitest';
import { ReportAccessService } from './report-access.service';

describe('ReportAccessService', () => {
    it.each([
        ['the author', { isMine: true, isShared: false, isOwner: false }, true],
        ['a member and a shared report', { isMine: false, isShared: true, isOwner: false }, false],
        ['an owner and a shared report', { isMine: false, isShared: true, isOwner: true }, true],
        ['an owner and a private report', { isMine: false, isShared: false, isOwner: true }, false]
    ])('decides for %s', (_, { isMine, isShared, isOwner }, expected) => {
        TestBed.configureTestingModule({
            providers: [
                { provide: AuthStore, useValue: { user: signal({ idUser: isMine ? 1 : 2 }) } },
                { provide: AclStore, useValue: { canUpdateProject: signal(isOwner) } }
            ]
        });
        const report = ReportFixture.report({ isShared });
        expect(TestBed.inject(ReportAccessService).canManage(report)).toBe(expected);
    });
});

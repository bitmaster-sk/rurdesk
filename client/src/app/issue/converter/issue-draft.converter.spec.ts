import { describe, expect, it } from 'vitest';
import { Fixtures } from 'src/testing/fixtures';
import { IssueDraftConverter } from './issue-draft.converter';

describe('IssueDraftConverter', () => {
    it('makes an empty draft without the ids of a saved task', () => {
        const draft = IssueDraftConverter.toEmpty(7);

        expect(draft).toEqual({
            idProject: 7,
            idState: null,
            idSeverity: null,
            idIssueType: null,
            title: '',
            description: '',
            tracked: 0
        });
    });

    it('copies what a clone keeps and leaves out what belongs to the source', () => {
        const scheduledAt = new Date('2026-05-01T08:00:00Z');
        const source = Fixtures.issue({
            idIssue: 10,
            idIssuePublic: 42,
            idProject: 7,
            title: 'Invoice',
            description: 'Text',
            idState: 1,
            idSeverity: 2,
            idIssueType: 3,
            assignedTo: 4,
            estimated: 3600,
            points: 5,
            scheduledAt,
            tracked: 900,
            idGitIntegration: 9
        });

        const draft = IssueDraftConverter.toClone(source, 'Invoice (copy)', [
            Fixtures.user({ idUser: 4 })
        ]);

        expect(draft).toEqual({
            idProject: 7,
            idState: 1,
            idSeverity: 2,
            idIssueType: 3,
            title: 'Invoice (copy)',
            description: 'Text',
            assignedTo: 4,
            estimated: 3600,
            points: 5,
            scheduledAt,
            tracked: 0
        });
    });

    it('leaves a clone of a task held by a disabled user unassigned', () => {
        const source = Fixtures.issue({ assignedTo: 4 });

        const draft = IssueDraftConverter.toClone(source, 'Copy', [
            Fixtures.user({ idUser: 4, isActive: false })
        ]);

        expect(draft.assignedTo).toBeNull();
    });
});

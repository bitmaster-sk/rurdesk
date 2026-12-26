import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationErrorConverter } from './relation-error.converter';

describe('RelationErrorConverter', () => {
    const failure = (status: number, translateKey?: string) =>
        new HttpErrorResponse({ status, error: translateKey ? { translateKey } : null });
    const cycle = failure(422, 'error.relation_cycle');
    const conflict = failure(409, 'error.conflict');

    it.each([
        ['a loop of subtasks', cycle, RelationKind.Child, 'TREE_LOOP'],
        ['a loop of parents', cycle, RelationKind.Parent, 'TREE_LOOP'],
        ['a loop in the schedule', cycle, RelationKind.ScheduledBy, 'SCHEDULE_LOOP'],
        ['a repeated relation', conflict, RelationKind.RelatesTo, 'LINKED'],
        ['a parent changed meanwhile', conflict, RelationKind.Child, 'PARENT_CONFLICT'],
        ['a lost connection', failure(0), RelationKind.RelatesTo, 'FAILED']
    ])('explains %s', (_, error, kind, key) => {
        expect(RelationErrorConverter.toMessage(error, kind, 20)).toEqual({
            key: `ISSUE.RELATIONS.ERROR.${key}`,
            params: { id: 20 }
        });
    });

    it('keeps the reason of the server for anything else', () => {
        const error = failure(403, 'error.forbidden');
        expect(RelationErrorConverter.toMessage(error, RelationKind.Child, 20).key).toBe(
            'error.forbidden'
        );
    });
});

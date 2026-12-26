import { describe, expect, it } from 'vitest';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { Fixtures } from 'src/testing/fixtures';
import { IssueRelationDirection } from '../constants/issue-relation-direction.enum';
import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { IssueRelationType } from '../constants/issue-relation-type.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { ReadIssueRelationDto } from '../model/issue-relation.model';
import { RelationGroupConverter } from './relation-group.converter';

const OPEN = 10;
const STATE_OPEN = 1;
const STATE_FINAL = 2;

describe('RelationGroupConverter', () => {
    const states = new Map<number, IssueState>([
        [STATE_OPEN, Fixtures.state({ idState: STATE_OPEN, name: 'New', final: false })],
        [STATE_FINAL, Fixtures.state({ idState: STATE_FINAL, name: 'Done', final: true })]
    ]);
    const users = new Map([[5, Fixtures.user({ idUser: 5, name: 'Jana' })]]);

    let nextId = 0;
    const relation = (
        relationType: IssueRelationType,
        direction: IssueRelationDirection,
        other: Partial<ReadIssueRelationDto['to']>,
        overrides: Partial<ReadIssueRelationDto> = {}
    ): ReadIssueRelationDto => {
        const own = Fixtures.relationRef({ idIssuePublic: OPEN });
        const ref = Fixtures.relationRef(other);
        const isOutbound = direction === IssueRelationDirection.Outbound;
        return Fixtures.relation({
            idIssueRelation: ++nextId,
            relationType,
            direction,
            from: isOutbound ? own : ref,
            to: isOutbound ? ref : own,
            ...overrides
        });
    };
    const child = (idIssuePublic: number, idState: number | null = null): ReadIssueRelationDto =>
        relation(IssueRelationType.Hierarchy, IssueRelationDirection.Outbound, {
            idIssuePublic,
            idState
        });
    const groups = (relations: ReadIssueRelationDto[]) =>
        RelationGroupConverter.toGroups(relations, OPEN, states, users);

    it('puts the relations into groups in a fixed order', () => {
        const { Hierarchy, Schedule, Duplicates, RelatesTo } = IssueRelationType;
        const { Inbound, Outbound } = IssueRelationDirection;
        const result = groups([
            relation(RelatesTo, Inbound, { idIssuePublic: 1 }),
            relation(Duplicates, Outbound, { idIssuePublic: 2 }),
            relation(Schedule, Outbound, { idIssuePublic: 3 }),
            relation(Schedule, Inbound, { idIssuePublic: 4 }),
            relation(Hierarchy, Outbound, { idIssuePublic: 5 }),
            relation(Hierarchy, Inbound, { idIssuePublic: 6 })
        ]);

        expect(result.map(group => [group.kind, group.rows.map(r => r.ref.idIssuePublic)])).toEqual(
            [
                [RelationKind.Parent, [6]],
                [RelationKind.Child, [5]],
                [RelationKind.ScheduledBy, [4]],
                [RelationKind.Schedules, [3]],
                [RelationKind.Duplicates, [2]],
                [RelationKind.RelatesTo, [1]]
            ]
        );
    });

    it('leaves out the groups without a relation', () => {
        expect(groups([])).toEqual([]);
        expect(groups([child(20)]).map(group => group.kind)).toEqual([RelationKind.Child]);
    });

    it('skips the view of a relation seen from the other task', () => {
        const mirrored = relation(IssueRelationType.Hierarchy, IssueRelationDirection.Inbound, {
            idIssuePublic: 20
        });
        expect(groups([{ ...mirrored, from: mirrored.to, to: mirrored.from }])).toEqual([]);
    });

    it('gives a row its state and assignee', () => {
        const [group] = groups([
            relation(IssueRelationType.RelatesTo, IssueRelationDirection.Outbound, {
                idIssuePublic: 20,
                idState: STATE_OPEN,
                assignedTo: 5
            })
        ]);

        expect(group.rows[0]).toMatchObject({
            state: { name: 'New' },
            assigned: { name: 'Jana' },
            linkKey: null,
            lag: null
        });
    });

    it('describes the link and the lag of a scheduled task', () => {
        const [group] = groups([
            relation(
                IssueRelationType.Schedule,
                IssueRelationDirection.Outbound,
                { idIssuePublic: 20 },
                { relationSubType: IssueRelationSubType.StartToStart, lagMinutes: -120 }
            )
        ]);

        expect(group.rows[0]).toMatchObject({ linkKey: 'RELATION.START_TO_START', lag: '-2h' });
    });
});

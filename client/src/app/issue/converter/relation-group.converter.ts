import { User } from 'src/app/auth/model/user.model';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { IssueRelationDirection } from '../constants/issue-relation-direction.enum';
import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { IssueRelationType } from '../constants/issue-relation-type.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationGroup, RelationRow } from '../entity/relation-group.entity';
import { IssueRelationRef, ReadIssueRelationDto } from '../model/issue-relation.model';
import { RelationLagConverter } from './relation-lag.converter';

const LINK_KEYS: Partial<Record<IssueRelationSubType, string>> = {
    [IssueRelationSubType.FinishToStart]: 'RELATION.FINISH_TO_START',
    [IssueRelationSubType.StartToStart]: 'RELATION.START_TO_START',
    [IssueRelationSubType.FinishToFinish]: 'RELATION.FINISH_TO_FINISH',
    [IssueRelationSubType.StartToFinish]: 'RELATION.START_TO_FINISH'
};

export abstract class RelationGroupConverter {
    public static toGroups(
        relations: readonly ReadIssueRelationDto[],
        idIssuePublic: number,
        states: ReadonlyMap<number, IssueState>,
        users: ReadonlyMap<number, User>
    ): RelationGroup[] {
        const own = relations.filter(
            relation => RelationGroupConverter.ownerOf(relation).idIssuePublic === idIssuePublic
        );
        return Object.values(RelationKind)
            .map(kind => {
                const rows = own
                    .filter(relation => RelationGroupConverter.kindOf(relation) === kind)
                    .map(relation => RelationGroupConverter.toRow(relation, states, users));
                return { kind, rows };
            })
            .filter(group => group.rows.length > 0);
    }

    public static kindOf(relation: ReadIssueRelationDto): RelationKind {
        const isOutbound = relation.direction === IssueRelationDirection.Outbound;
        switch (relation.relationType) {
            case IssueRelationType.Hierarchy:
                return isOutbound ? RelationKind.Child : RelationKind.Parent;
            case IssueRelationType.Schedule:
                return isOutbound ? RelationKind.Schedules : RelationKind.ScheduledBy;
            case IssueRelationType.Duplicates:
                return RelationKind.Duplicates;
            case IssueRelationType.RelatesTo:
                return RelationKind.RelatesTo;
        }
    }

    /** The task from whose side the relation is described. */
    public static ownerOf(relation: ReadIssueRelationDto): IssueRelationRef {
        return relation.direction === IssueRelationDirection.Outbound ? relation.from : relation.to;
    }

    public static otherOf(relation: ReadIssueRelationDto): IssueRelationRef {
        return relation.direction === IssueRelationDirection.Outbound ? relation.to : relation.from;
    }

    private static toRow(
        relation: ReadIssueRelationDto,
        states: ReadonlyMap<number, IssueState>,
        users: ReadonlyMap<number, User>
    ): RelationRow {
        const ref = RelationGroupConverter.otherOf(relation);
        const state = ref.idState === null ? undefined : states.get(ref.idState);
        return {
            relation,
            ref,
            state,
            assigned: ref.assignedTo === null ? undefined : users.get(ref.assignedTo),
            linkKey: (relation.relationSubType && LINK_KEYS[relation.relationSubType]) ?? null,
            lag: RelationLagConverter.toText(relation.lagMinutes)
        };
    }
}

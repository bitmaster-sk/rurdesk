import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationDraft } from '../entity/relation-draft.entity';
import { RelationLinkOptions } from '../entity/relation-link.entity';
import { RelationLagConverter } from './relation-lag.converter';

export abstract class RelationDraftConverter {
    public static toDraft(kind: RelationKind): RelationDraft {
        return { kind, subType: IssueRelationSubType.FinishToStart, lagText: '' };
    }

    /** Returns `null` for a lag that cannot be read. */
    public static toOptions(draft: RelationDraft): RelationLinkOptions | null {
        if (!RelationDraftConverter.isSchedule(draft.kind)) {
            return { kind: draft.kind };
        }
        const lagMinutes = RelationLagConverter.toMinutes(draft.lagText);
        return lagMinutes === undefined
            ? null
            : { kind: draft.kind, subType: draft.subType, lagMinutes };
    }

    public static isSchedule(kind: RelationKind): boolean {
        return kind === RelationKind.ScheduledBy || kind === RelationKind.Schedules;
    }
}

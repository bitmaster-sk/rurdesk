import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationMessage } from '../entity/relation-message.entity';

export abstract class RelationErrorConverter {
    /** Says why the server refused to link the task with the given number. */
    public static toMessage(error: unknown, kind: RelationKind, id: number): RelationMessage {
        const isHierarchy = kind === RelationKind.Parent || kind === RelationKind.Child;
        const translateKey = ApiError.translateKeyOf(error);
        const own = (key: string): RelationMessage => ({
            key: `ISSUE.RELATIONS.ERROR.${key}`,
            params: { id }
        });
        if (translateKey === 'error.relation_cycle') {
            return own(isHierarchy ? 'TREE_LOOP' : 'SCHEDULE_LOOP');
        }
        if (error instanceof HttpErrorResponse && error.status === 409) {
            return own(isHierarchy ? 'PARENT_CONFLICT' : 'LINKED');
        }
        return translateKey ? { key: translateKey, params: {} } : own('FAILED');
    }
}

import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    model,
    output,
    viewChild
} from '@angular/core';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiChoiceComponent } from 'src/app/ui/components/choice/choice.component';
import { IssueRelationSubType } from '../../constants/issue-relation-subtype.enum';
import { RelationKind } from '../../constants/relation-kind.enum';
import { RelationDraftConverter } from '../../converter/relation-draft.converter';
import { RelationDraft } from '../../entity/relation-draft.entity';

const KIND_KEYS: Record<RelationKind, string> = {
    [RelationKind.Parent]: 'ISSUE.RELATIONS.KIND.PARENT',
    [RelationKind.Child]: 'ISSUE.RELATIONS.KIND.CHILD',
    [RelationKind.ScheduledBy]: 'ISSUE.RELATIONS.KIND.SCHEDULED_BY',
    [RelationKind.Schedules]: 'ISSUE.RELATIONS.KIND.SCHEDULES',
    [RelationKind.Duplicates]: 'ISSUE.RELATIONS.KIND.DUPLICATES',
    [RelationKind.RelatesTo]: 'ISSUE.RELATIONS.KIND.RELATES_TO'
};

const KINDS_OF_EXISTING = [
    RelationKind.RelatesTo,
    RelationKind.Duplicates,
    RelationKind.Parent,
    RelationKind.Child,
    RelationKind.ScheduledBy,
    RelationKind.Schedules
];

const KINDS_OF_NEW = [
    RelationKind.Child,
    RelationKind.Parent,
    RelationKind.ScheduledBy,
    RelationKind.Schedules,
    RelationKind.RelatesTo
];

const LINK_KEYS: [IssueRelationSubType, string][] = [
    [IssueRelationSubType.FinishToStart, 'RELATION.FINISH_TO_START'],
    [IssueRelationSubType.StartToStart, 'RELATION.START_TO_START'],
    [IssueRelationSubType.FinishToFinish, 'RELATION.FINISH_TO_FINISH'],
    [IssueRelationSubType.StartToFinish, 'RELATION.START_TO_FINISH']
];

/** What a relation is made of, apart from the other task: its kind, schedule link and lag. */
@Component({
    selector: 'app-relation-fields',
    templateUrl: './relation-fields.component.html',
    styleUrls: ['./relation-fields.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class RelationFieldsComponent {
    private readonly i18n = inject(I18nService);

    public readonly draft = model.required<RelationDraft>();
    public readonly idPrefix = input('');
    /** The other task is yet to be created. */
    public readonly isNew = input(false);
    public readonly canSwitch = input(false);
    public readonly hasParent = input(false);
    public readonly switched = output<void>();

    private readonly choice = viewChild(UiChoiceComponent);

    protected readonly targets = [false, true].map(value => ({
        value,
        label: this.i18n.instant(`ISSUE.RELATIONS.DIALOG.${value ? 'NEW' : 'EXISTING'}`)
    }));
    protected readonly links = LINK_KEYS.map(([value, key]) => ({
        value,
        label: this.i18n.instant(key)
    }));
    protected readonly kinds = computed(() =>
        (this.isNew() ? KINDS_OF_NEW : KINDS_OF_EXISTING)
            .filter(kind => kind !== RelationKind.Parent || !this.hasParent())
            .map(value => ({ value, label: this.i18n.instant(KIND_KEYS[value]) }))
    );
    protected readonly isSchedule = computed(() =>
        RelationDraftConverter.isSchedule(this.draft().kind)
    );
    protected readonly isLagInvalid = computed(
        () => RelationDraftConverter.toOptions(this.draft()) === null
    );

    protected onChange(changes: Partial<RelationDraft>): void {
        this.draft.update(draft => ({ ...draft, ...changes }));
    }

    protected onTargetChange(isNew: boolean): void {
        if (isNew !== this.isNew()) {
            // The choice shows the other side already, but the switch may be refused.
            this.choice()?.writeValue(this.isNew());
            this.switched.emit();
        }
    }
}

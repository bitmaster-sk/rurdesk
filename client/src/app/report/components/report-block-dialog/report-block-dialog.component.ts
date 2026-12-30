import { HttpErrorResponse } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    linkedSignal,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import isEqual from 'lodash-es/isEqual';
import { EMPTY, Observable, timer } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import { ChartPalette } from 'src/app/shared/components/chart/chart-palette';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { ReportApi } from '../../api/report.api.service';
import { REPORT_CONDITION } from '../../constants/report-condition';
import {
    ReportBlockException,
    ReportBlockFormConverter
} from '../../converter/report-block-form.converter';
import { ReportDefinitionConverter } from '../../converter/report-definition.converter';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import { ReportViewContext, ReportViewConverter } from '../../converter/report-view.converter';
import {
    ReportBlock,
    ReportBlockType,
    ReportBucket,
    ReportCatalog,
    ReportCatalogMeasure,
    ReportDefinition,
    ReportEntity,
    ReportFilterValues,
    ReportOptions,
    ReportOrder,
    ReportResult
} from '../../model/report.model';

interface Choice<T> {
    value: T;
    label: string;
}

/** What the server computes a block from. */
type BlockData = Pick<ReportBlock, 'type' | 'query' | 'filters'>;

const PREVIEW_DELAY_MS = 400;
const MAX_TITLE_LENGTH = 100;
const FOLLOW = 'follow';
const OFF = 'off';
const FIELD_PREFIX = 'field:';

/** Edits one block; the preview shows it with live data before it is applied. */
@Component({
    selector: 'app-report-block-dialog',
    templateUrl: './report-block-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportBlockDialogComponent {
    public readonly block = input.required<ReportBlock>();
    public readonly isNew = input.required<boolean>();
    public readonly idReport = input.required<number>();
    /** The edited content of the report. */
    public readonly definition = input.required<ReportDefinition>();
    /** The filter values chosen on the page. */
    public readonly chosen = input.required<ReportFilterValues>();
    public readonly catalog = input.required<ReportCatalog>();
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();

    public readonly applied = output<ReportBlock>();
    public readonly closed = output<void>();
    public readonly optionsRetried = output<void>();

    private readonly api = inject(ReportApi);
    private readonly i18n = inject(I18nService);
    private readonly context: ReportViewContext = {
        colors: ChartPalette.read(),
        translate: (key, params) => this.i18n.instant(key, params)
    };

    protected readonly maxTitleLength = MAX_TITLE_LENGTH;
    protected readonly draft = linkedSignal(() => this.block());
    protected readonly isTitleTouched = signal(false);

    protected readonly errors = computed(() =>
        ReportBlockFormConverter.errors(this.draft(), this.catalog())
    );

    protected readonly types = computed(() =>
        this.toChoices(
            this.catalog().blocks.map(({ type }) => type),
            'BLOCK_TYPE'
        )
    );
    protected readonly widths = computed(() => this.toChoices(this.catalog().widths, 'WIDTH'));
    protected readonly orders = computed(() => this.toChoices(this.catalog().orders, 'ORDER'));
    protected readonly entities = computed(() =>
        this.toChoices(
            this.catalog().entities.map(({ name }) => name),
            'ENTITY'
        )
    );

    private readonly entity = computed(() =>
        this.catalog().entities.find(({ name }) => name === this.draft().query?.entity)
    );

    protected readonly measures = computed(() =>
        (this.entity()?.measures ?? []).map(measure => ({
            value: ReportBlockDialogComponent.measureKey(measure),
            label: this.context.translate(
                `REPORT.MEASURE.${measure.op}_${measure.field ?? this.entity()?.name}`
            )
        }))
    );
    protected readonly measure = computed(() => {
        const measure = this.draft().query?.measure;
        return measure ? ReportBlockDialogComponent.measureKey(measure) : null;
    });

    /** One row for every field the block can be split by. */
    protected readonly groups = computed(() => {
        const draft = this.draft();
        const minGroups =
            this.catalog().blocks.find(({ type }) => type === draft.type)?.minGroups ?? 0;
        return [0, 1]
            .map(index => {
                const group = draft.query?.groupBy?.[index];
                const buckets = this.entity()?.fields.find(
                    ({ name }) => name === group?.field
                )?.buckets;
                return {
                    index,
                    field: group?.field ?? null,
                    bucket: group?.bucket ?? null,
                    buckets: this.toChoices(buckets ?? [], 'BUCKET'),
                    isOptional: index >= minGroups,
                    choices: this.toChoices(
                        ReportBlockFormConverter.groupFields(draft, index, this.catalog()),
                        'FIELD'
                    )
                };
            })
            .filter(({ choices }) => choices.length > 0);
    });

    protected readonly hasLimit = computed(() =>
        ReportBlockFormConverter.hasLimit(this.draft(), this.catalog())
    );
    protected readonly limit = computed(() => {
        const limit = this.draft().query?.limit ?? this.catalog().limits.defaultGroups;
        return Number.isNaN(limit) ? '' : String(limit);
    });
    protected readonly order = computed(
        () => this.draft().query?.order ?? this.catalog().orders[0]
    );

    protected readonly conditions = computed(() =>
        Object.entries(this.draft().query?.where ?? {}).map(([key, value]) => {
            const known = this.entity()?.where.find(condition => condition.key === key);
            const condition = REPORT_CONDITION[key];
            return {
                key,
                value,
                name: condition ? this.context.translate(`REPORT.FIELD.${condition.field}`) : key,
                source: condition?.source,
                kind: condition ? known?.kind : undefined,
                isNullable: known?.isNullable ?? false,
                isInvalid: !ReportBlockFormConverter.isConditionValid(
                    key,
                    value,
                    this.draft(),
                    this.catalog()
                )
            };
        })
    );
    protected readonly newConditions = computed<UiMenuItem[]>(() =>
        ReportBlockFormConverter.newConditions(this.draft(), this.catalog()).map(
            ({ key, kind }) => ({
                labelKey: `REPORT.FIELD.${REPORT_CONDITION[key]?.field}`,
                command: () => this.onCondition(key, ReportBlockFormConverter.startValue(kind))
            })
        )
    );

    protected readonly exceptions = computed(() =>
        ReportBlockFormConverter.exceptions(
            this.draft(),
            this.definition().filters,
            this.catalog()
        ).map(exception => ({
            id: exception.filter.id,
            label: ReportFilterConverter.toLabel(exception.filter, this.context.translate),
            value: ReportBlockDialogComponent.exceptionKey(exception.value),
            choices: this.toExceptionChoices(exception)
        }))
    );

    private readonly attempt = signal(0);
    private readonly computedBlock = signal<{
        data: BlockData;
        result: ReportResult | undefined;
    } | null>(null);
    protected readonly previewError = signal<string | null>(null);

    /** `null` when there is nothing the server could compute. */
    private readonly previewRequest = computed(
        () => {
            const draft = this.draft();
            return ReportBlockFormConverter.isQueryValid(draft, this.catalog())
                ? { attempt: this.attempt(), data: ReportBlockDialogComponent.dataOf(draft) }
                : null;
        },
        { equal: isEqual }
    );
    protected readonly hasPreview = computed(
        () => !this.draft().query || this.previewRequest() !== null
    );

    protected readonly preview = computed(() => {
        const draft = this.draft();
        const known = this.computedBlock();
        const isCurrent = !!known && isEqual(known.data, ReportBlockDialogComponent.dataOf(draft));
        return isCurrent
            ? ReportViewConverter.toView(draft, known.result, this.context)
            : ReportViewConverter.toPending(draft, true, this.context);
    });

    public constructor() {
        toObservable(this.previewRequest)
            .pipe(
                tap(() => this.previewError.set(null)),
                switchMap(request =>
                    request
                        ? timer(PREVIEW_DELAY_MS).pipe(
                              switchMap(() => this.loadPreview$(request.data))
                          )
                        : EMPTY
                ),
                takeUntilDestroyed()
            )
            .subscribe();
    }

    protected onTitle(title: string): void {
        this.draft.update(draft => ({ ...draft, title }));
    }

    protected onText(text: string): void {
        this.draft.update(draft => ({ ...draft, text }));
    }

    protected onWidth(w: number): void {
        this.draft.update(draft => ({ ...draft, w }));
    }

    protected onType(type: ReportBlockType): void {
        this.draft.update(draft => ReportBlockFormConverter.withType(draft, type, this.catalog()));
    }

    protected onEntity(entity: ReportEntity): void {
        this.draft.update(draft =>
            ReportBlockFormConverter.withEntity(
                draft,
                entity,
                this.catalog(),
                this.definition().filters
            )
        );
    }

    protected onMeasure(key: string): void {
        const measure = this.entity()?.measures.find(
            known => ReportBlockDialogComponent.measureKey(known) === key
        );
        if (measure) {
            this.draft.update(draft => ReportBlockFormConverter.withMeasure(draft, measure));
        }
    }

    protected onGroup(index: number, field: string | null): void {
        this.draft.update(draft =>
            ReportBlockFormConverter.withGroup(draft, index, field, this.catalog())
        );
    }

    protected onBucket(bucket: ReportBucket): void {
        this.draft.update(draft => ReportBlockFormConverter.withBucket(draft, bucket));
    }

    protected onLimit(text: string): void {
        const limit = text.trim() === '' ? NaN : Number(text);
        this.draft.update(draft =>
            ReportBlockFormConverter.withLimit(draft, limit, this.catalog())
        );
    }

    protected onOrder(order: ReportOrder): void {
        this.draft.update(draft =>
            ReportBlockFormConverter.withOrder(draft, order, this.catalog())
        );
    }

    /** `undefined` removes the condition. */
    protected onCondition(key: string, value: unknown): void {
        this.draft.update(draft => ReportBlockFormConverter.withCondition(draft, key, value));
    }

    protected onException(id: string, key: string): void {
        const value =
            key === FOLLOW ? undefined : key === OFF ? null : key.slice(FIELD_PREFIX.length);
        this.draft.update(draft => ReportBlockFormConverter.withException(draft, id, value));
    }

    protected onRetryPreview(): void {
        this.attempt.update(attempt => attempt + 1);
    }

    protected onApply(): void {
        if (this.errors().length === 0) {
            this.applied.emit(ReportBlockFormConverter.toBlock(this.draft()));
        }
    }

    private loadPreview$(data: BlockData): Observable<unknown> {
        const block = ReportBlockFormConverter.toBlock(this.draft());
        const definition = ReportDefinitionConverter.toValid(
            ReportDefinitionConverter.withBlock(this.definition(), block),
            this.catalog()
        );
        return this.api
            .query$({
                idReport: this.idReport(),
                definition,
                filterValues: ReportDefinitionConverter.toValidValues(definition, this.chosen()),
                tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
                blockIds: [block.id]
            })
            .pipe(
                tap(({ results }) =>
                    this.computedBlock.set({
                        data,
                        result: results.find(({ id }) => id === block.id)
                    })
                ),
                catchError((error: HttpErrorResponse) => {
                    this.previewError.set(
                        ApiError.translateKeyOf(error) ?? 'REPORT.BLOCK_FORM.PREVIEW_FAILED'
                    );
                    return EMPTY;
                })
            );
    }

    private toChoices<T extends string | number>(values: T[], group: string): Choice<T>[] {
        return values.map(value => ({
            value,
            label: this.context.translate(`REPORT.${group}.${value}`)
        }));
    }

    private toExceptionChoices({
        filter,
        isApplied,
        canSwitchOff,
        fields
    }: ReportBlockException): Choice<string>[] {
        const text = (key: string, field?: string): string =>
            this.context.translate(
                `REPORT.BLOCK_FORM.${key}`,
                field ? { field: this.context.translate(`REPORT.FIELD.${field}`) } : {}
            );
        const target = filter.targets[this.draft().query?.entity ?? 'issue'];
        return [
            { value: FOLLOW, label: isApplied ? text('FOLLOW', target) : text('NOT_APPLIED') },
            ...(canSwitchOff ? [{ value: OFF, label: text('OFF') }] : []),
            ...fields.map(field => ({
                value: FIELD_PREFIX + field,
                label: text(isApplied ? 'OTHER_FIELD' : 'FOLLOW', field)
            }))
        ];
    }

    private static exceptionKey(value: string | null | undefined): string {
        return value === undefined ? FOLLOW : value === null ? OFF : FIELD_PREFIX + value;
    }

    private static measureKey({ op, field }: Pick<ReportCatalogMeasure, 'op' | 'field'>): string {
        return field ? `${op}_${field}` : op;
    }

    private static dataOf({ type, query, filters }: ReportBlock): BlockData {
        return { type, query, filters };
    }
}

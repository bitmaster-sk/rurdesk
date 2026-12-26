import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { QualityApi } from '../../api/quality.api.service';
import { QualityReport, QualitySuggestion } from '../../model/quality.model';

@Component({
    selector: 'app-quality-panel',
    templateUrl: './quality-panel.component.html',
    styleUrls: ['./quality-panel.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class QualityPanelComponent {
    public idProject = input.required<number>();
    public idIssue = input<number | null>(null);
    public title = input<string>('');
    public description = input<string>('');

    public titleChanged = output<string>();
    public descriptionChanged = output<string>();

    public report = signal<QualityReport | null>(null);
    public isChecking = signal(false);
    public errorMessage = signal<string | null>(null);
    public dismissedIndexes = signal<Set<number>>(new Set());
    // Card starts closed so the issue panel isn't dominated by quality
    // details — the header still surfaces the score chip and Check button
    // so users can act on it without opening the body.
    public collapsed = signal(true);

    public band = computed<'poor' | 'acceptable' | 'good' | null>(() => {
        const r = this.report();
        if (!r) return null;
        if (r.score <= 40) return 'poor';
        if (r.score <= 70) return 'acceptable';
        return 'good';
    });

    public bandLabel = computed<string>(() => {
        const b = this.band();
        if (b === 'poor') return 'QUALITY.POOR';
        if (b === 'acceptable') return 'QUALITY.ACCEPTABLE';
        if (b === 'good') return 'QUALITY.GOOD';
        return '';
    });

    public readonly dimensions = computed(() => {
        const r = this.report();
        if (!r) return [];
        return [
            { key: 'clarity', label: 'QUALITY.DIMENSION.CLARITY', value: r.dimensions.clarity },
            {
                key: 'completeness',
                label: 'QUALITY.DIMENSION.COMPLETENESS',
                value: r.dimensions.completeness
            },
            {
                key: 'actionability',
                label: 'QUALITY.DIMENSION.ACTIONABILITY',
                value: r.dimensions.actionability
            },
            { key: 'scope', label: 'QUALITY.DIMENSION.SCOPE', value: r.dimensions.scope },
            { key: 'metadata', label: 'QUALITY.DIMENSION.METADATA', value: r.dimensions.metadata }
        ];
    });

    private qualityApi = inject(QualityApi);
    private readonly destroyRef = inject(DestroyRef);
    private request: Subscription | null = null;

    public constructor() {
        effect(() => {
            const idIssue = this.idIssue();
            untracked(() => this.open(idIssue));
        });
    }

    public onToggle(): void {
        this.collapsed.update(c => !c);
    }

    public onCheck(): void {
        const idIssue = this.idIssue();
        if (idIssue == null) {
            this.runPreview();
        } else {
            this.runCheck(idIssue);
        }
    }

    public onAcceptSuggestion(suggestion: QualitySuggestion, index: number): void {
        this.onDismissSuggestion(index);
        if (!suggestion.newValue) return;
        if (suggestion.type === 'rewrite_title') {
            this.titleChanged.emit(suggestion.newValue);
        } else if (suggestion.type === 'rewrite_description') {
            this.descriptionChanged.emit(suggestion.newValue);
        } else if (suggestion.type === 'add_section') {
            const current = this.description();
            this.descriptionChanged.emit(
                current ? `${current}\n\n${suggestion.newValue}` : suggestion.newValue
            );
        }
    }

    public onDismissSuggestion(index: number): void {
        this.dismissedIndexes.update(set => {
            const next = new Set(set);
            next.add(index);
            return next;
        });
    }

    public isSuggestionDismissed(index: number): boolean {
        return this.dismissedIndexes().has(index);
    }

    /** The panel stays on the page while the user goes from task to task. */
    private open(idIssue: number | null): void {
        this.request?.unsubscribe();
        this.report.set(null);
        this.errorMessage.set(null);
        this.isChecking.set(false);
        this.dismissedIndexes.set(new Set());
        if (idIssue != null) {
            this.loadCached(idIssue);
        }
    }

    private loadCached(idIssue: number): void {
        this.request = this.qualityApi
            .load$(this.idProject(), idIssue)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: report => {
                    this.report.set(report);
                },
                error: (err: HttpErrorResponse) => {
                    if (err.status !== 404) {
                        this.errorMessage.set('QUALITY.UNAVAILABLE');
                    }
                }
            });
    }

    private runPreview(): void {
        this.run(this.qualityApi.preview$(this.idProject(), this.title(), this.description()));
    }

    private runCheck(idIssue: number): void {
        this.run(
            this.qualityApi.check$(this.idProject(), idIssue, this.title(), this.description())
        );
    }

    private run(report$: Observable<QualityReport>): void {
        if (!this.title()) return;

        this.request?.unsubscribe();
        this.isChecking.set(true);
        this.errorMessage.set(null);

        this.request = report$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: report => {
                this.report.set(report);
                this.isChecking.set(false);
                this.dismissedIndexes.set(new Set());
            },
            error: (err: HttpErrorResponse) => {
                this.isChecking.set(false);
                this.errorMessage.set(
                    err.status === 429 ? 'QUALITY.RATE_LIMITED' : 'QUALITY.UNAVAILABLE'
                );
            }
        });
    }
}

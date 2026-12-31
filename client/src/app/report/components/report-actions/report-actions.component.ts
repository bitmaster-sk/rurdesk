import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    input,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { AclStore } from 'src/app/project/store/acl.store';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { ReportApi } from '../../api/report.api.service';
import { Report, UpdateReportReq } from '../../model/report.model';
import { ReportAccessService } from '../../service/report-access.service';

interface RenameForm {
    name: FormControl<string>;
    description: FormControl<string>;
}

type Dialog = 'rename' | 'delete' | 'unshare';

const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 500;

@Component({
    selector: 'app-report-actions',
    templateUrl: './report-actions.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportActionsComponent {
    public readonly report = input.required<Report>();
    /** The filters differ from the saved ones. */
    public readonly hasChosen = input.required<boolean>();
    public readonly isSavingFilters = input<boolean>(false);
    public readonly isStartingEdit = input<boolean>(false);

    public readonly changed = output<Report>();
    /** The report is deleted, or the user can no longer open it. */
    public readonly left = output<void>();
    public readonly filtersSaved = output<void>();
    public readonly editRequested = output<void>();
    public readonly copyRequested = output<void>();
    public readonly aiRequested = output<void>();

    private readonly api = inject(ReportApi);
    private readonly access = inject(ReportAccessService);
    private readonly acl = inject(AclStore);
    private readonly fb = inject(NonNullableFormBuilder);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly maxNameLength = MAX_NAME_LENGTH;
    protected readonly maxDescriptionLength = MAX_DESCRIPTION_LENGTH;
    protected readonly dialog = signal<Dialog | null>(null);
    public readonly isBusy = signal(false);

    protected readonly form: FormGroup<RenameForm> = this.fb.group<RenameForm>({
        name: this.fb.control(''),
        description: this.fb.control('')
    });

    private readonly isAuthor = computed(() => this.access.isAuthor(this.report()));

    protected readonly canManage = computed(() => this.access.canManage(this.report()));

    protected readonly menu = computed<UiMenuItem[]>(() => {
        const copy: UiMenuItem[] = this.acl.canCreateReport()
            ? [
                  {
                      labelKey: 'REPORT.COPY',
                      icon: 'copy',
                      command: () => this.copyRequested.emit()
                  }
              ]
            : [];
        if (!this.canManage()) {
            return copy;
        }
        return [
            {
                labelKey: 'REPORT.AI.EDIT',
                icon: 'sparkles',
                command: () => this.aiRequested.emit()
            },
            { labelKey: 'REPORT.RENAME', icon: 'pencil', command: () => this.onRename() },
            this.report().isShared
                ? { labelKey: 'REPORT.UNSHARE', icon: 'share', command: () => this.onUnshare() }
                : {
                      labelKey: 'REPORT.SHARE',
                      icon: 'share',
                      command: () => this.update({ isShared: true })
                  },
            ...copy,
            { labelKey: 'REPORT.DELETE', icon: 'trash', command: () => this.dialog.set('delete') }
        ];
    });

    protected onPrint(): void {
        window.print();
    }

    protected onSaveName(): void {
        const { name, description } = this.form.getRawValue();
        if (name.trim() === '') {
            return;
        }
        this.update({ name: name.trim(), description: description.trim() });
    }

    protected onConfirm(): void {
        const { idReport } = this.report();
        const request$: Observable<unknown> =
            this.dialog() === 'delete'
                ? this.api.delete$(idReport)
                : this.api.update$(idReport, { isShared: false });
        this.run(request$, () => this.left.emit());
    }

    protected onDialogClosed(): void {
        this.dialog.set(null);
    }

    private onRename(): void {
        const { name, description } = this.report();
        this.form.setValue({ name, description });
        this.dialog.set('rename');
    }

    /** An owner loses a report of somebody else by making it private. */
    private onUnshare(): void {
        if (this.isAuthor()) {
            this.update({ isShared: false });
        } else {
            this.dialog.set('unshare');
        }
    }

    private update(change: UpdateReportReq): void {
        this.run(this.api.update$(this.report().idReport, change), report =>
            this.changed.emit(report)
        );
    }

    private run<T>(request$: Observable<T>, onDone: (result: T) => void): void {
        if (this.isBusy()) {
            return;
        }
        this.isBusy.set(true);
        request$
            .pipe(
                finalize(() => this.isBusy.set(false)),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe({
                next: result => {
                    this.dialog.set(null);
                    onDone(result);
                },
                error: () => {}
            });
    }
}

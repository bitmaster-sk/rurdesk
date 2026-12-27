import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Initials } from 'src/app/shared/avatar/initials';

@Component({
    selector: 'app-agent-cell',
    templateUrl: './agent-cell.component.html',
    styleUrls: ['./agent-cell.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentCellComponent {
    public readonly name = input.required<string>();
    /** Replaces the initials made from the name. */
    public readonly initials = input<string>();

    protected readonly shownInitials = computed(
        () => this.initials() || Initials.fromName(this.name())
    );
}

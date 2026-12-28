import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'app-agent-cell',
    templateUrl: './agent-cell.component.html',
    styleUrls: ['./agent-cell.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentCellComponent {
    public readonly name = input.required<string>();
    /** Background of the avatar. */
    public readonly color = input('');
    /** Replaces the initials made from the name. */
    public readonly initials = input<string | null>(null);
}

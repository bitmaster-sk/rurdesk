import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A help icon whose tooltip tells where a default comes from. */
@Component({
    selector: 'app-agent-effort-hint',
    templateUrl: './agent-effort-hint.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'inline-flex' }
})
export class AgentEffortHintComponent {
    public readonly text = input.required<string>();
    public readonly testId = input('effort-help');
}

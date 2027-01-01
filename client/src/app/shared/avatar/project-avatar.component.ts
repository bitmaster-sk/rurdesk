import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Abbreviation } from '../abbreviation/abbreviation';
import { Color } from '../color/color';

/** The round tile of a project: two letters on its colour, or on the primary one when it has none. */
@Component({
    selector: 'app-project-avatar',
    templateUrl: './project-avatar.component.html',
    styleUrls: ['./project-avatar.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProjectAvatarComponent {
    /** Without a name the tile is empty. */
    public readonly name = input('');
    public readonly color = input<string | null>('');
    /** The diameter in rem. */
    public readonly size = input(1.75);

    protected readonly letters = computed(() => (this.name() ? Abbreviation.of(this.name()) : ''));
    /** Both letters must fit also in a small tile. */
    protected readonly fontSize = computed(
        () => `min(var(--font-size-xs), ${this.size() * 0.55}rem)`
    );
    protected readonly textColor = computed(() => {
        const color = this.color();
        return color ? Color.getContrastColor(color) : null;
    });
}

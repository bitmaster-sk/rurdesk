import { Directive, input } from '@angular/core';
import { Params } from '@angular/router';

/**
 * A `ui-side-panel` (a child, or the only child of one) beside its content. On a phone one of them
 * shows at a time: the panel is the list, and `ui-side-panel-show` in the content links back to it.
 */
@Directive({
    selector: '[uiListDetail]',
    standalone: false,
    host: {
        'class': 'ui-list-detail',
        '[class.ui-list-detail--detail]': 'isDetail()'
    }
})
export class UiListDetailDirective {
    /** Whether the content shows on a phone, not the list. */
    public readonly isDetail = input.required<boolean>();
    public readonly listLabel = input.required<string>();
    public readonly listLink = input.required<unknown[]>();
    public readonly listQueryParams = input<Params | null>(null);
}

import { Params } from '@angular/router';
import { UiMessageSeverity } from '../components/message/message.component';

export type UiMessageStackSeverity = Exclude<UiMessageSeverity, 'success'>;

export type UiMessageStackAction =
    | {
          readonly label: string;
          /** Commands of `routerLink`. */
          readonly link: string | readonly unknown[];
          readonly fragment?: string;
          readonly queryParams?: Params;
      }
    | { readonly label: string; readonly run: () => void };

/** One row of `ui-message-stack`. */
export interface UiMessageStack {
    /** Dismissing hides this id for the day; a new occurrence that must show needs a new one. */
    readonly id: string;
    readonly severity: UiMessageStackSeverity;
    readonly title: string;
    readonly text?: string;
    /** Tabler icon name, provided by the module of the caller; by severity when omitted. */
    readonly icon?: string;
    readonly action?: UiMessageStackAction;
}

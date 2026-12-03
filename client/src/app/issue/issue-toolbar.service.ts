import { Injectable, signal, TemplateRef } from '@angular/core';

@Injectable()
export class IssueToolbarService {
    public readonly toolbarTemplate = signal<TemplateRef<unknown> | null>(null);
    /** Replaces the whole page header on a phone when a view registers one. */
    public readonly phoneToolbarTemplate = signal<TemplateRef<unknown> | null>(null);

    public register(template: TemplateRef<unknown>, phoneTemplate?: TemplateRef<unknown>): void {
        this.toolbarTemplate.set(template);
        this.phoneToolbarTemplate.set(phoneTemplate ?? null);
    }

    public clear(): void {
        this.toolbarTemplate.set(null);
        this.phoneToolbarTemplate.set(null);
    }
}

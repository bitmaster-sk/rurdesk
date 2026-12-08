import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { page } from 'vitest/browser';
import { Tag } from 'src/app/tag/model/tag.model';
import { UiModule } from 'src/app/ui/ui.module';
import { TablerIconStub } from 'src/testing/stubs';
import { TagChipComponent } from '../tag-chip/tag-chip.component';
import { TagColorPickerComponent } from '../tag-color-picker/tag-color-picker.component';
import { TagInputComponent } from './tag-input.component';
import 'src/styles.scss';
import 'src/tailwind.css';

const PALETTE = [
    '#dc2626',
    '#ea580c',
    '#d97706',
    '#16a34a',
    '#0d9488',
    '#0284c7',
    '#2563eb',
    '#9333ea',
    '#db2777',
    '#78716c'
];

const TAGS: Tag[] = ['next', 'needs-design'].map((name, index) => ({
    idTag: index + 1,
    idProject: 1,
    name,
    color: '#16a34a',
    orderRank: index,
    issueCount: 0
}));

@Component({
    template: `
        <div class="scroller" style="height: 300px; overflow: auto">
            <div style="height: 200px"></div>
            <app-tag-input
                [formControl]="control"
                [idProject]="1"
                [tags]="tags"
                [canCreate]="true"
                [colors]="palette"
                [defaultColor]="palette[0]"
            />
            <div style="height: 600px"></div>
        </div>
    `,
    standalone: false
})
class HostComponent {
    public readonly control = new FormControl<number[]>([], { nonNullable: true });
    public readonly tags = TAGS;
    public readonly palette = PALETTE;
}

describe('TagInputComponent on a phone (browser)', () => {
    let fixture: ComponentFixture<HostComponent>;

    async function render(width: number): Promise<void> {
        await page.viewport(width, 844);
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                FormsModule,
                ReactiveFormsModule,
                TranslateModule.forRoot(),
                UiModule,
                TablerIconStub
            ],
            declarations: [
                HostComponent,
                TagInputComponent,
                TagChipComponent,
                TagColorPickerComponent
            ]
        }).compileComponents();
    });

    afterEach(() => page.viewport(1280, 800));

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

    function type(text: string): void {
        const field = el().querySelector<HTMLInputElement>('[data-testid="tag-input-field"]')!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    }

    function swatches(): DOMRect[] {
        return Array.from(el().querySelectorAll('[data-testid="tag-color-swatch"]')).map(swatch =>
            swatch.getBoundingClientRect()
        );
    }

    it('lays the colors of a new tag out in two rows a finger can hit', async () => {
        await render(320);
        type('release');

        const boxes = swatches();
        const panel = el().querySelector('.tag-input__panel')!.getBoundingClientRect();

        expect(boxes).toHaveLength(10);
        for (const box of boxes) {
            expect(box.width).toBe(32);
            expect(box.height).toBe(32);
            expect(box.right).toBeLessThanOrEqual(panel.right);
        }
        // The swatches are smaller than a finger, so their centers keep a finger apart.
        expect(boxes[1].left - boxes[0].left).toBeGreaterThanOrEqual(40);
        expect(boxes[5].top - boxes[0].top).toBeGreaterThanOrEqual(40);
        expect(new Set(boxes.map(box => Math.round(box.top))).size).toBe(2);
    });

    it('keeps the colors small and in one row on a computer', async () => {
        await render(1280);
        type('release');

        const boxes = swatches();

        expect(boxes[0].width).toBeLessThan(24);
        expect(new Set(boxes.map(box => Math.round(box.top))).size).toBe(1);
    });

    it('moves the field to the top of what scrolls when the suggestions open', async () => {
        await render(390);
        const scroller = el().querySelector<HTMLElement>('.scroller')!;

        type('ne');

        const top = el().querySelector('app-tag-input')!.getBoundingClientRect().top;
        expect(Math.abs(top - scroller.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
    });

    it('leaves the scroll alone on a computer', async () => {
        await render(1280);
        const scroller = el().querySelector<HTMLElement>('.scroller')!;

        type('ne');

        expect(scroller.scrollTop).toBe(0);
    });
});

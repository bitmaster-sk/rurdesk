import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { page } from 'vitest/browser';
import { User } from 'src/app/auth/model/user.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { UiModule } from 'src/app/ui/ui.module';
import { settledSheet, sheetPane } from 'src/testing/sheet';
import { TablerIconStub } from 'src/testing/stubs';
import { applyTouchStyles } from 'src/testing/touch';
import { TrackApi } from '../api/track.api.service';
import { Tracker } from '../model/tracker.model';
import { TrackerService } from '../tracker.service';
import { TrackerControlVariant } from '../constants/tracker-control-variant.enum';
import { TrackerControlComponent } from './tracker-control.component';
// The spacing tokens the side menu geometry depends on live in the global styles.
import 'src/styles.scss';

const ME: User = { idUser: 7, name: 'Me', email: 'm@m.sk', colorAvatarBg: '#111' };

const runningFor = (seconds: number): Tracker => ({
    idTracker: 1,
    idUser: 7,
    idIssue: 10,
    startAt: new Date(Date.now() - seconds * 1000),
    pausedAt: null,
    pausedSeconds: 0,
    duration: {},
    idProject: 2,
    idIssuePublic: 142,
    issueTitle: 'Global time tracker',
    projectName: 'RuRdesk'
});

describe('TrackerControlComponent (browser)', () => {
    let tracker$: BehaviorSubject<Tracker | null>;
    let pauseTracker$: ReturnType<typeof vi.fn>;
    let resumeTracker$: ReturnType<typeof vi.fn>;
    let submitTracker$: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        tracker$ = new BehaviorSubject<Tracker | null>(null);
        pauseTracker$ = vi.fn(() => of(runningFor(60)));
        resumeTracker$ = vi.fn(() => of(runningFor(60)));
        submitTracker$ = vi.fn(() => of({ idTrack: 1 }));

        await TestBed.configureTestingModule({
            declarations: [TrackerControlComponent],
            providers: [
                { provide: AuthStore, useValue: { user: signal(ME) } },
                { provide: TrackApi, useValue: { load$: () => of([]) } },
                {
                    provide: TrackerService,
                    useValue: {
                        tracker$,
                        pauseTracker$,
                        resumeTracker$,
                        submitTracker$,
                        deleteTracker$: () => of(undefined)
                    }
                }
            ]
        })
            .overrideComponent(TrackerControlComponent, { set: { template: '' } })
            .compileComponents();
    });

    function create() {
        const fixture = TestBed.createComponent(TrackerControlComponent);
        fixture.detectChanges();
        return fixture.componentInstance as unknown as {
            tracker: () => Tracker | null;
            elapsedLabel: () => string;
            isPaused: () => boolean;
            isRunaway: () => boolean;
            todayTotalLabel: () => string;
            sparkBars: () => { height: number; isNow: boolean }[];
            onTogglePause: () => void;
            onConfirm: () => void;
        };
    }

    it('shows nothing in the header while no timer runs', () => {
        expect(create().tracker()).toBeNull();
    });

    it('counts the elapsed time as a clock', () => {
        const component = create();
        tracker$.next(runningFor(3671));

        expect(component.elapsedLabel()).toBe('01:01:11');
    });

    it('flags a timer that has been forgotten', () => {
        const component = create();
        tracker$.next(runningFor(9 * 3600));

        expect(component.isRunaway()).toBe(true);
    });

    it('does not flag a paused timer no matter how old', () => {
        const component = create();
        const paused = runningFor(30 * 3600);
        paused.pausedAt = new Date();
        tracker$.next(paused);

        expect(component.isPaused()).toBe(true);
        expect(component.isRunaway()).toBe(false);
    });

    it('pauses a running timer and resumes a paused one', () => {
        const component = create();
        tracker$.next(runningFor(60));
        component.onTogglePause();
        expect(pauseTracker$).toHaveBeenCalledWith(1);

        const paused = runningFor(60);
        paused.pausedAt = new Date();
        tracker$.next(paused);
        component.onTogglePause();
        expect(resumeTracker$).toHaveBeenCalledWith(1);
    });

    it('submits without a note unless the note field was opened', () => {
        const component = create();
        tracker$.next(runningFor(60));

        component.onConfirm();

        expect(submitTracker$).toHaveBeenCalledWith(1, null);
    });

    it('marks the current bucket in the day chart', () => {
        const component = create();
        tracker$.next(runningFor(60));

        const bars = component.sparkBars();
        expect(bars).toHaveLength(10);
        expect(bars.filter(bar => bar.isNow)).toHaveLength(1);
    });
});

@Component({
    standalone: false,
    template: `
        <div [style.width]="variant === TrackerControlVariant.Rail ? '3.25rem' : '12rem'">
            <app-tracker-control [variant]="variant" />
        </div>
    `
})
class SideMenuHost {
    protected readonly TrackerControlVariant = TrackerControlVariant;
    public variant = TrackerControlVariant.Side;
}

describe('TrackerControlComponent in the side menu (browser)', () => {
    let tracker$: BehaviorSubject<Tracker | null>;

    beforeEach(async () => {
        tracker$ = new BehaviorSubject<Tracker | null>(null);

        await TestBed.configureTestingModule({
            declarations: [TrackerControlComponent, SideMenuHost],
            imports: [
                UiModule,
                ReactiveFormsModule,
                RouterLink,
                TranslateModule.forRoot(),
                TablerIconStub
            ],
            providers: [
                provideRouter([]),
                { provide: AuthStore, useValue: { user: signal(ME) } },
                { provide: TrackApi, useValue: { load$: () => of([]) } },
                {
                    provide: TrackerService,
                    useValue: {
                        tracker$,
                        pauseTracker$: () => of(runningFor(60)),
                        resumeTracker$: () => of(runningFor(60)),
                        submitTracker$: () => of({ idTrack: 1 }),
                        deleteTracker$: () => of(undefined)
                    }
                }
            ]
        }).compileComponents();
    });

    afterEach(async () => {
        await page.viewport(1280, 800);
    });

    async function render(variant = TrackerControlVariant.Side): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(SideMenuHost);
        fixture.componentInstance.variant = variant;
        fixture.autoDetectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const byTestId = (element: HTMLElement, id: string): HTMLElement | null =>
        element.querySelector<HTMLElement>(`[data-testid="${id}"]`);

    it('takes no room while no timer runs', async () => {
        const element = await render();

        expect(byTestId(element, 'tracker-control')).toBeNull();
        expect(element.querySelector('app-tracker-control')!.getBoundingClientRect().height).toBe(
            0
        );
    });

    it('shows the time and pause across the menu row, without the issue link', async () => {
        const element = await render();

        tracker$.next(runningFor(60));

        await vi.waitFor(() =>
            expect(byTestId(element, 'tracker-control-clock')?.textContent?.trim()).toBe('00:01:00')
        );
        expect(byTestId(element, 'tracker-control-pause')).not.toBeNull();
        expect(byTestId(element, 'tracker-control-issue-link')).toBeNull();
        const row = element.firstElementChild!.getBoundingClientRect();
        const control = byTestId(element, 'tracker-control')!.getBoundingClientRect();
        expect(control.width).toBeGreaterThan(row.width * 0.8);
    });

    it('keeps the time and pause whole inside the menu row', async () => {
        const element = await render();

        tracker$.next(runningFor(60));

        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-pause')).not.toBeNull());
        const control = byTestId(element, 'tracker-control')!.getBoundingClientRect();
        const pause = byTestId(element, 'tracker-control-pause')!.getBoundingClientRect();
        for (const id of ['tracker-control-clock', 'tracker-control-pause']) {
            const box = byTestId(element, id)!.getBoundingClientRect();
            expect(box.width, id).toBeGreaterThan(0);
            expect(box.left, id).toBeGreaterThanOrEqual(control.left);
            expect(box.right, id).toBeLessThanOrEqual(control.right + 0.5);
        }
        const digits = element.querySelector('.ctl-digits')!.getBoundingClientRect();
        expect(digits.right).toBeLessThanOrEqual(pause.left);
    });

    it('shows only the clock icon in the rail and tells the time and issue on focus', async () => {
        const element = await render(TrackerControlVariant.Rail);

        tracker$.next(runningFor(60));

        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());
        const clock = byTestId(element, 'tracker-control-clock')!;
        const row = element.firstElementChild!.getBoundingClientRect();
        const icon = clock.querySelector('.tt-dot')!.getBoundingClientRect();
        expect(icon.left + icon.width / 2).toBeCloseTo(row.left + row.width / 2, 0);
        expect(clock.querySelector('.ctl-digits')!.getBoundingClientRect().width).toBe(0);
        expect(byTestId(element, 'tracker-control-pause')).toBeNull();

        clock.focus();

        await vi.waitFor(() =>
            expect(document.querySelector('.ui-tooltip')?.textContent?.trim()).toBe(
                '00:01:00 · #142'
            )
        );
    });

    it('opens the details beside the menu, not over it', async () => {
        const element = await render();
        tracker$.next(runningFor(60));
        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());

        byTestId(element, 'tracker-control-clock')!.click();

        // The overlay positions itself after the next render, so wait for the final place.
        const menuRight = element.firstElementChild!.getBoundingClientRect().right;
        await vi.waitFor(() => {
            const pane = document.querySelector<HTMLElement>('.cdk-overlay-pane.tracker-popover');
            expect(pane?.getBoundingClientRect().left).toBeGreaterThanOrEqual(menuRight + 4);
        });
    });

    it.each([
        [820, 1180, TrackerControlVariant.Rail],
        [820, 1180, TrackerControlVariant.Side],
        [1024, 768, TrackerControlVariant.Rail],
        [1024, 768, TrackerControlVariant.Side]
    ])('keeps the details on a %i × %i screen (%s)', async (width, height, variant) => {
        await page.viewport(width, height);
        const element = await render(variant);
        tracker$.next(runningFor(60));
        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());

        byTestId(element, 'tracker-control-clock')!.click();

        const menuRight = element.firstElementChild!.getBoundingClientRect().right;
        await vi.waitFor(() => {
            const box = document
                .querySelector('.cdk-overlay-pane.tracker-popover')!
                .getBoundingClientRect();
            expect(box.left).toBeGreaterThanOrEqual(menuRight);
            expect(box.top).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(width);
            expect(box.bottom).toBeLessThanOrEqual(height);
        });
    });

    it.each([TrackerControlVariant.Rail, TrackerControlVariant.Side])(
        'is finger-sized on a touch tablet (%s)',
        async variant => {
            await page.viewport(820, 1180);
            const element = await render(variant);
            tracker$.next(runningFor(60));
            await vi.waitFor(() =>
                expect(byTestId(element, 'tracker-control-clock')).not.toBeNull()
            );
            const restore = applyTouchStyles();
            try {
                const clock = byTestId(element, 'tracker-control-clock')!.getBoundingClientRect();
                expect(clock.height).toBeGreaterThanOrEqual(44);
                const pause = byTestId(element, 'tracker-control-pause')?.getBoundingClientRect();
                if (variant === TrackerControlVariant.Side) {
                    expect(pause!.width).toBeGreaterThanOrEqual(44);
                    expect(pause!.height).toBeGreaterThanOrEqual(44);
                }
            } finally {
                restore();
            }
        }
    );

    const detailControls = (): HTMLElement[] => [
        ...document.querySelectorAll<HTMLElement>(
            '.tracker-panel button, .tracker-panel input, .tracker-panel a'
        )
    ];

    async function openDetails(): Promise<void> {
        const element = await render();
        tracker$.next(runningFor(60));
        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());
        byTestId(element, 'tracker-control-clock')!.click();
        await vi.waitFor(() => expect(detailControls().length).toBeGreaterThanOrEqual(5));
    }

    it('has finger-sized details on a touch tablet', async () => {
        await page.viewport(820, 1180);
        await openDetails();
        const restore = applyTouchStyles();
        try {
            for (const control of detailControls()) {
                const box = control.getBoundingClientRect();
                expect(box.height, control.outerHTML).toBeGreaterThanOrEqual(44);
            }
        } finally {
            restore();
        }
    });

    it.each([390, 320])('opens finger-sized details as a sheet on a %i px phone', async width => {
        await page.viewport(width, 844);
        await openDetails();

        const box = await settledSheet();

        expect([box.left, box.width, box.bottom]).toEqual([0, width, 844]);
        const popover = sheetPane()!.querySelector('.ui-popover')!;
        expect(popover.scrollWidth).toBeLessThanOrEqual(popover.clientWidth);
        for (const control of detailControls()) {
            const controlBox = control.getBoundingClientRect();
            expect(controlBox.height, control.outerHTML).toBeGreaterThanOrEqual(44);
            expect(controlBox.left, control.outerHTML).toBeGreaterThanOrEqual(0);
            expect(controlBox.right, control.outerHTML).toBeLessThanOrEqual(width);
        }
    });

    it('is finger-sized in the menu of a phone', async () => {
        await page.viewport(390, 844);
        const element = await render(TrackerControlVariant.Side);
        tracker$.next(runningFor(60));
        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());

        const clock = byTestId(element, 'tracker-control-clock')!.getBoundingClientRect();
        const pause = byTestId(element, 'tracker-control-pause')!.getBoundingClientRect();
        expect(clock.height).toBeGreaterThanOrEqual(44);
        expect(pause.width).toBeGreaterThanOrEqual(44);
        expect(pause.height).toBeGreaterThanOrEqual(44);
    });

    it('has an icon as big as in the bar in the menu of a phone, its pulse clear of the time', async () => {
        await page.viewport(390, 844);
        const element = await render(TrackerControlVariant.Side);
        tracker$.next(runningFor(60));
        await vi.waitFor(() => expect(byTestId(element, 'tracker-control-clock')).not.toBeNull());

        const icon = element.querySelector('.tt-dot')!;
        const drawing = getComputedStyle(icon, '::before');
        expect([drawing.width, drawing.height]).toEqual(['18px', '18px']);
        // The pulse reaches 4px around the icon.
        expect(
            element.querySelector('.ctl-digits')!.getBoundingClientRect().left -
                icon.getBoundingClientRect().right
        ).toBeGreaterThan(4);
    });

    describe('in the bar of a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        it('is one finger-sized pulsing icon without the time', async () => {
            const element = await render(TrackerControlVariant.Mini);
            expect(byTestId(element, 'tracker-control')).toBeNull();

            tracker$.next(runningFor(60));
            await vi.waitFor(() => expect(byTestId(element, 'tracker-control')).not.toBeNull());

            expect(element.querySelectorAll('button, a').length).toBe(1);
            expect(element.querySelector('.ctl-digits')!.getBoundingClientRect().width).toBe(0);
            const control = byTestId(element, 'tracker-control')!.getBoundingClientRect();
            expect([control.width, control.height]).toEqual([32, 32]);
            expect(getComputedStyle(byTestId(element, 'tracker-control')!).borderWidth).toBe('0px');
            const icon = element.querySelector('.tt-dot')!;
            const iconBox = icon.getBoundingClientRect();
            expect(iconBox.left + iconBox.width / 2).toBeCloseTo(control.left + 16, 0);
            expect(iconBox.top + iconBox.height / 2).toBeCloseTo(control.top + 16, 0);
            expect(getComputedStyle(icon).animationName).not.toBe('none');

            // Away from the edge of the screen, where the bar gives the touch area its room.
            Object.assign((element.firstElementChild as HTMLElement).style, { margin: '40px' });
            const clock = byTestId(element, 'tracker-control-clock')!;
            const moved = byTestId(element, 'tracker-control')!.getBoundingClientRect();
            const [x, y] = [moved.left + 16, moved.top + 16];
            for (const [dx, dy] of [
                [0, 0],
                [-21, 0],
                [21, 0],
                [0, -21],
                [0, 21]
            ]) {
                expect(clock.contains(document.elementFromPoint(x + dx, y + dy))).toBe(true);
            }
        });

        it('stays while paused, in grey', async () => {
            const element = await render(TrackerControlVariant.Mini);
            tracker$.next(runningFor(60));
            await vi.waitFor(() => expect(byTestId(element, 'tracker-control')).not.toBeNull());
            const running = getComputedStyle(byTestId(element, 'tracker-control')!).color;

            tracker$.next({ ...runningFor(60), pausedAt: new Date() });

            await vi.waitFor(() =>
                expect(getComputedStyle(byTestId(element, 'tracker-control')!).color).not.toBe(
                    running
                )
            );
            expect(getComputedStyle(element.querySelector('.tt-dot')!).animationName).toBe('none');
        });

        it('opens the details as a sheet', async () => {
            const element = await render(TrackerControlVariant.Mini);
            tracker$.next(runningFor(60));
            await vi.waitFor(() => expect(byTestId(element, 'tracker-control')).not.toBeNull());

            byTestId(element, 'tracker-control-clock')!.click();

            expect((await settledSheet()).bottom).toBe(844);
            expect(document.querySelector('.tracker-panel')).not.toBeNull();
        });
    });
});

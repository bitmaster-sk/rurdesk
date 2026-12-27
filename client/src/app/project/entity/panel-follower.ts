/**
 * Keeps a panel at the top of its scroller while the panels above it load and grow. The first
 * scroll, click or key of the user ends it.
 */
export class PanelFollower {
    private readonly scroller: HTMLElement;
    private readonly panel: HTMLElement;
    private readonly userActions = new AbortController();
    private readonly growth = new ResizeObserver(() => this.align());

    public constructor(scroller: HTMLElement, panel: HTMLElement) {
        this.scroller = scroller;
        this.panel = panel;
        for (const action of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
            document.addEventListener(action, () => this.stop(), {
                capture: true,
                passive: true,
                signal: this.userActions.signal
            });
        }
        this.align();
        this.growth.observe(panel.parentElement!);
    }

    public stop(): void {
        this.userActions.abort();
        this.growth.disconnect();
    }

    private align(): void {
        const gap = parseFloat(getComputedStyle(this.panel.parentElement!).paddingTop);
        this.scroller.scrollTop +=
            this.panel.getBoundingClientRect().top -
            this.scroller.getBoundingClientRect().top -
            gap;
    }
}

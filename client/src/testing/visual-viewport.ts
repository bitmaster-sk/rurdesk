/** Stands in for the visual viewport, which only an on-screen keyboard shrinks. */
export class FakeVisualViewport extends EventTarget {
    public height: number;
    public offsetTop = 0;
    private readonly fullHeight: number;

    public constructor(fullHeight = 844) {
        super();
        this.fullHeight = fullHeight;
        this.height = fullHeight;
    }

    /** Puts the fake in place of the real one; the returned function takes it away again. */
    public install(): () => void {
        Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => this });
        // Drops the own property, so the real one of the prototype shows again.
        return () => delete (window as { visualViewport?: unknown }).visualViewport;
    }

    public showKeyboard(height: number): void {
        this.height = this.fullHeight - height;
        this.dispatchEvent(new Event('resize'));
    }

    public hideKeyboard(): void {
        this.height = this.fullHeight;
        this.dispatchEvent(new Event('resize'));
    }
}

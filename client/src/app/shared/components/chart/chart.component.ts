import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Chart, ChartConfiguration } from 'chart.js';

const PRINT_PIXEL_RATIO = 3;

/** A chart on the screen and its image for the printer. */
@Component({
    selector: 'app-chart',
    templateUrl: './chart.component.html',
    styleUrl: './chart.component.scss',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChartComponent {
    public readonly config = input.required<ChartConfiguration>();
    public readonly label = input.required<string>();
    /** In pixels, the same on the screen and on paper. */
    public readonly height = input.required<number>();
    /** Width on paper in pixels. */
    public readonly printWidth = input.required<number>();

    protected readonly image = computed(() =>
        ChartComponent.toImage(this.config(), this.printWidth(), this.height())
    );

    private static toImage(config: ChartConfiguration, width: number, height: number): string {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const chart = new Chart(canvas, {
            type: config.type,
            // Charts keep listeners on the arrays of their data, so each gets its own.
            data: {
                ...config.data,
                datasets: config.data.datasets.map(dataset => ({
                    ...dataset,
                    data: [...dataset.data]
                }))
            },
            options: {
                ...config.options,
                responsive: false,
                animation: false,
                devicePixelRatio: PRINT_PIXEL_RATIO
            }
        });
        const image = chart.toBase64Image();
        chart.destroy();
        return image;
    }
}

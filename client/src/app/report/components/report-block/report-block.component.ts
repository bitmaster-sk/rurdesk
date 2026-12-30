import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ReportChartConverter } from '../../converter/report-chart.converter';
import { ReportBlockView } from '../../entity/report-block-view.entity';

/** Width of a page of A4 between its margins, in pixels. */
const PAGE_WIDTH = 700;
const COLUMNS = 12;

@Component({
    selector: 'app-report-block',
    templateUrl: './report-block.component.html',
    styleUrl: './report-block.component.scss',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.report-block--table]': "view().body.kind === 'table'" }
})
export class ReportBlockComponent {
    public readonly view = input.required<ReportBlockView>();
    /** Whether controls are projected next to the title. */
    public readonly hasTools = input<boolean>(false);

    protected readonly chart = computed(() => {
        const { body, width } = this.view();
        return body.kind === 'chart'
            ? {
                  config: ReportChartConverter.toConfig(body),
                  height: ReportChartConverter.toHeight(body),
                  printWidth: Math.round((PAGE_WIDTH * width) / COLUMNS)
              }
            : null;
    });
}

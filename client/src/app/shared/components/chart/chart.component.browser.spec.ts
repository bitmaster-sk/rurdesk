import { TestBed } from '@angular/core/testing';
import { Chart, ChartConfiguration } from 'chart.js';
import { BaseChartDirective } from 'ng2-charts';
import 'src/app/app.chart';
import { beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { ChartComponent } from './chart.component';
import { ChartPalette } from './chart-palette';
import 'src/styles.scss';

const config = (values: number[]): ChartConfiguration => ({
    type: 'bar',
    data: { labels: ['a', 'b'], datasets: [{ data: values, backgroundColor: '#0284c7' }] },
    options: {}
});

const sizeOf = async (image: HTMLImageElement): Promise<[number, number]> => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
};

describe('ChartComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [BaseChartDirective],
            declarations: [ChartComponent]
        }).compileComponents();
    });

    function setup(printWidth = 700) {
        const fixture = TestBed.createComponent(ChartComponent);
        const element = fixture.nativeElement as HTMLElement;
        element.style.cssText = 'display: block; width: 400px';
        fixture.componentRef.setInput('config', config([1, 2]));
        fixture.componentRef.setInput('label', 'Open tasks');
        fixture.componentRef.setInput('height', 200);
        fixture.componentRef.setInput('printWidth', printWidth);
        fixture.detectChanges();
        return {
            fixture,
            image: element.querySelector('img')!,
            canvas: element.querySelector('canvas')!
        };
    }

    it('makes an image of the printed width, whatever the width of the window', async () => {
        const { image, canvas } = setup();

        expect(await sizeOf(image)).toEqual([2100, 600]);
        expect(canvas.getBoundingClientRect().width).toBe(400);
        expect(image.alt).toBe('Open tasks');
        expect(getComputedStyle(image).display).toBe('none');
    });

    it('makes a narrower image for a narrower block', async () => {
        expect(await sizeOf(setup(350).image)).toEqual([1050, 600]);
    });

    it('keeps only the chart on the screen', () => {
        const before = Object.keys(Chart.instances).length;
        setup();
        expect(Object.keys(Chart.instances)).toHaveLength(before + 1);
    });

    it('makes a new image for new data, not for a hover', async () => {
        const { fixture, image, canvas } = setup();
        const first = image.src;

        await userEvent.hover(canvas);
        fixture.detectChanges();
        expect(image.src).toBe(first);

        fixture.componentRef.setInput('config', config([5, 1]));
        fixture.detectChanges();
        expect(image.src).not.toBe(first);
    });
});

describe('ChartPalette', () => {
    it('reads the colors from the tokens', () => {
        const root = document.documentElement;
        root.style.setProperty('--ui-brand-500', '#123456');
        try {
            const colors = ChartPalette.read();
            expect(colors.series[0]).toBe('#123456');
            expect(new Set(colors.series).size).toBe(12);
            expect([...colors.series, colors.neutral].every(color => color.startsWith('#'))).toBe(
                true
            );
        } finally {
            root.style.removeProperty('--ui-brand-500');
        }
    });
});

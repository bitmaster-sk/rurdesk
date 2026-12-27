export enum UiMeterLevel {
    Normal = 'normal',
    Warn = 'warn',
    Bad = 'bad'
}

const WARN_FROM_PERCENT = 80;
const BAD_FROM_PERCENT = 100;

export abstract class UiMeterLevels {
    public static fromPercent(percent: number): UiMeterLevel {
        if (percent >= BAD_FROM_PERCENT) {
            return UiMeterLevel.Bad;
        }
        return percent >= WARN_FROM_PERCENT ? UiMeterLevel.Warn : UiMeterLevel.Normal;
    }
}

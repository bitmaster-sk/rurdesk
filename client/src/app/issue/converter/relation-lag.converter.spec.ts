import { describe, expect, it } from 'vitest';
import { RelationLagConverter } from './relation-lag.converter';

describe('RelationLagConverter', () => {
    it.each([
        [30, '+30m'],
        [90, '+1h 30m'],
        [1440, '+1d'],
        [3120, '+2d 4h'],
        [-120, '-2h']
    ])('writes %i minutes as %s', (minutes, text) => {
        expect(RelationLagConverter.toText(minutes)).toBe(text);
    });

    it.each([null, 0])('writes no lag for %s', minutes => {
        expect(RelationLagConverter.toText(minutes)).toBeNull();
    });

    it.each([
        ['2d 4h', 3120],
        ['2d4h', 3120],
        ['+30m', 30],
        ['-2h', -120],
        ['3', 180],
        ['1.5h', 90],
        ['', null],
        ['  ', null]
    ])('reads "%s"', (text, minutes) => {
        expect(RelationLagConverter.toMinutes(text)).toBe(minutes);
    });

    it.each(['soon', '2x', '2d soon', '-', '4h 2'])('refuses "%s"', text => {
        expect(RelationLagConverter.toMinutes(text)).toBeUndefined();
    });
});

/**
 * 参数均衡模式切换：启用 / 退出参数模式都只切模式，保留预设名（presetId）与自定义快照
 */
import { disableParametric, enableParametric } from './parametric';

import type { EqState } from './types';

const GRAPHIC_GAINS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

it('启用参数模式保留预设名与自定义快照', () => {
    const eq: EqState = {
        gains: [...GRAPHIC_GAINS],
        presetId: 'builtin/rock',
        customGains: GRAPHIC_GAINS.map(() => 0),
    };
    const next = enableParametric(eq);
    expect(next).toBeDefined();
    expect(next!.parametric!.length).toBeGreaterThan(0);
    expect(next!.presetId).toBe('builtin/rock');
    expect(next!.gains).toEqual(GRAPHIC_GAINS);
    expect(next!.customGains).toEqual(eq.customGains);
});

it('退出参数模式保留预设名与自定义快照', () => {
    const eq: EqState = {
        gains: [...GRAPHIC_GAINS],
        presetId: 'builtin/rock',
        customGains: GRAPHIC_GAINS.map(() => 0),
        parametric: [{ filter: 'peaking', freq: 1000, q: 1, gain: 3 }],
    };
    const next = disableParametric(eq);
    expect(next).toEqual({
        gains: GRAPHIC_GAINS,
        presetId: 'builtin/rock',
        customGains: eq.customGains,
    });
});

it('已是参数模式再启用、已是图形模式再退出：不产生变化', () => {
    expect(
        enableParametric({
            gains: [...GRAPHIC_GAINS],
            parametric: [{ filter: 'peaking', freq: 1000, q: 1, gain: 0 }],
        }),
    ).toBeUndefined();
    expect(disableParametric({ gains: [...GRAPHIC_GAINS] })).toBeUndefined();
});

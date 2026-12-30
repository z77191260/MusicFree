import { composeChain } from './spec/compose';

import type { ComposeState } from './spec/compose';

const base: ComposeState = {
    eq: { gains: Array(10).fill(0) },
    effect: { knobs: {} },
    volumeBoostDb: 0,
};
const lookup = () => undefined;

function headroomDb(chain: ReturnType<typeof composeChain>): number {
    const node = chain.nodes.find(n => n.type === 'gain');
    return node && node.type === 'gain' ? node.db : 0;
}

describe('composeChain 响度对齐正增益', () => {
    it('replayGainDb = 0 时与关态链一致（-3 dB，无限幅器）', () => {
        const chain = composeChain(base, lookup);
        expect(chain.nodes).toHaveLength(1);
        expect(headroomDb(chain)).toBeCloseTo(-3, 1);
        expect(chain.nodes.some(n => n.id === '_limiter')).toBe(false);
    });

    it('正增益并入余量节点并接限幅器', () => {
        const chain = composeChain({ ...base, replayGainDb: 6 }, lookup);
        expect(headroomDb(chain)).toBeCloseTo(3, 1);
        expect(chain.nodes.some(n => n.id === '_limiter')).toBe(true);
    });

    it('非法 / 负值按 0 处理', () => {
        const chain = composeChain({ ...base, replayGainDb: -5 }, lookup);
        expect(chain.nodes).toHaveLength(1);
        expect(chain.nodes.some(n => n.id === '_limiter')).toBe(false);
    });
});

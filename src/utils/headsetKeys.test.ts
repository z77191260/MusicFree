import {
    DEFAULT_HEADSET_KEY_CONFIG,
    HEADSET_ACTIONS,
    HEADSET_KEY_SLOTS,
    isHeadsetAction,
    isHeadsetKeyConfig,
    normalizeHeadsetKeyConfig,
    serializeHeadsetKeyConfig,
} from './headsetKeys';

describe('headsetKeys', () => {
    it('动作枚举与默认映射完整', () => {
        expect(HEADSET_ACTIONS).toContain('togglePlay');
        expect(HEADSET_ACTIONS).toContain('none');
        expect(HEADSET_KEY_SLOTS).toEqual([
            'click',
            'doubleClick',
            'tripleClick',
            'longPress',
        ]);
        expect(
            HEADSET_KEY_SLOTS.every(
                slot => DEFAULT_HEADSET_KEY_CONFIG[slot] === 'default',
            ),
        ).toBe(true);
    });

    it('isHeadsetAction 只认枚举值', () => {
        expect(isHeadsetAction('next')).toBe(true);
        expect(isHeadsetAction('unknown')).toBe(false);
        expect(isHeadsetAction(null)).toBe(false);
        expect(isHeadsetAction(3)).toBe(false);
    });

    it('isHeadsetKeyConfig 要求四槽齐全且合法', () => {
        expect(isHeadsetKeyConfig(DEFAULT_HEADSET_KEY_CONFIG)).toBe(true);
        expect(
            isHeadsetKeyConfig({
                click: 'next',
                doubleClick: 'default',
                tripleClick: 'default',
                longPress: 'stop',
            }),
        ).toBe(true);
        expect(isHeadsetKeyConfig({ click: 'next' })).toBe(false);
        expect(
            isHeadsetKeyConfig({
                click: 'bogus',
                doubleClick: 'default',
                tripleClick: 'default',
                longPress: 'default',
            }),
        ).toBe(false);
        expect(isHeadsetKeyConfig([])).toBe(false);
        expect(isHeadsetKeyConfig('default')).toBe(false);
    });

    it('normalize 填充缺失与非法槽位', () => {
        expect(normalizeHeadsetKeyConfig(undefined)).toEqual(
            DEFAULT_HEADSET_KEY_CONFIG,
        );
        expect(
            normalizeHeadsetKeyConfig({ click: 'prev', longPress: 'nope' }),
        ).toEqual({
            click: 'prev',
            doubleClick: 'default',
            tripleClick: 'default',
            longPress: 'default',
        });
    });

    it('serialize 按固定槽位顺序拼接', () => {
        expect(serializeHeadsetKeyConfig(DEFAULT_HEADSET_KEY_CONFIG)).toBe(
            'default|default|default|default',
        );
        expect(
            serializeHeadsetKeyConfig({
                click: 'togglePlay',
                doubleClick: 'next',
                tripleClick: 'prev',
                longPress: 'none',
            }),
        ).toBe('togglePlay|next|prev|none');
    });
});

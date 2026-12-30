/**
 * 网络电台单测：地址校验、增删改、去重与转曲目
 */
jest.mock('@/infra/storage', () => {
    const data = new Map<string, unknown>();
    return {
        getOrCreateMMKV: jest.fn(() => ({})),
        getObject: jest.fn((_store: unknown, key: string) => data.get(key)),
        setObject: jest.fn(
            (_store: unknown, key: string, value: unknown) => {
                data.set(key, value);
            },
        ),
    };
});

import type * as RadioModule from '.';

async function freshRadio(): Promise<typeof RadioModule> {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('.') as typeof RadioModule;
}

describe('core/radio', () => {
    it('isValidStationUrl 只接受无空白的 http(s) 地址', async () => {
        const radio = await freshRadio();
        expect(radio.isValidStationUrl('http://host/live.mp3')).toBe(true);
        expect(radio.isValidStationUrl('https://host/live.m3u8')).toBe(true);
        expect(radio.isValidStationUrl('ftp://host/live')).toBe(false);
        expect(radio.isValidStationUrl('http://host/a b.mp3')).toBe(false);
        expect(radio.isValidStationUrl('   ')).toBe(false);
    });

    it('新增校验名称 / 地址并拒绝重复地址', async () => {
        const radio = await freshRadio();
        expect(radio.addRadioStation({ name: ' ', url: 'http://x' })).toEqual({
            ok: false,
            reason: 'invalidName',
        });
        expect(
            radio.addRadioStation({ name: 'A', url: 'http://host/a' }),
        ).toMatchObject({ ok: true });
        expect(
            radio.addRadioStation({ name: 'A2', url: 'http://host/a' }),
        ).toEqual({ ok: false, reason: 'duplicate' });
        expect(radio.getRadioStations()).toHaveLength(1);
    });

    it('编辑与删除：改地址冲突保持原样，删除后列表减少', async () => {
        const radio = await freshRadio();
        const first = radio.addRadioStation({
            name: 'A',
            url: 'http://host/a',
            note: 'jazz',
        });
        const second = radio.addRadioStation({
            name: 'B',
            url: 'http://host/b',
        });
        if (!first.ok || !second.ok) {
            throw new Error('fixture failed');
        }
        expect(
            radio.updateRadioStation(second.station.id, {
                url: 'http://host/a',
            }),
        ).toBe(false);
        expect(
            radio.updateRadioStation(second.station.id, {
                name: 'B2',
                note: 'news',
            }),
        ).toBe(true);
        expect(
            radio.getRadioStations().find(s => s.id === second.station.id),
        ).toMatchObject({ name: 'B2', note: 'news', url: 'http://host/b' });
        expect(radio.removeRadioStation(first.station.id)).toBe(true);
        expect(radio.removeRadioStation(first.station.id)).toBe(false);
        expect(radio.getRadioStations()).toHaveLength(1);
    });

    it('stationToMusicItem 生成网络电台平台的直链曲目', async () => {
        const radio = await freshRadio();
        const item = radio.stationToMusicItem({
            id: 's1',
            name: 'Jazz FM',
            url: 'http://host/jazz',
            note: 'jazz',
            createdAt: 1,
        });
        expect(item).toEqual({
            platform: '网络电台',
            id: 's1',
            title: 'Jazz FM',
            artist: 'jazz',
            album: '',
            artwork: '',
            duration: 0,
            url: 'http://host/jazz',
        });
    });
});

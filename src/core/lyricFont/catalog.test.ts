import {
    DEFAULT_LYRIC_FONT_SAMPLE,
    LYRIC_FONT_CATALOG,
    SYSTEM_FONT_ID,
    isValidLyricFontId,
    lyricFontDef,
} from './catalog';

describe('歌词字体目录', () => {
    it('首项是系统默认，其余均可在线下载且 id 合法唯一', () => {
        expect(LYRIC_FONT_CATALOG[0]?.id).toBe(SYSTEM_FONT_ID);
        const ids = LYRIC_FONT_CATALOG.map(font => font.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const font of LYRIC_FONT_CATALOG) {
            expect(isValidLyricFontId(font.id)).toBe(true);
            expect(font.sample).toHaveLength(3);
            if (font.id === SYSTEM_FONT_ID) {
                expect(font.urls).toBeUndefined();
            } else {
                expect(font.urls?.length).toBeGreaterThanOrEqual(3);
                expect(font.urls?.every(url => url.startsWith('https://'))).toBe(
                    true,
                );
            }
        }
    });

    it('目录字体都声明了开源许可证；未知 id 返回 undefined', () => {
        const knownLicenses = [
            'SIL OFL 1.1',
            'Arphic Public License (1999)',
        ];
        expect(
            LYRIC_FONT_CATALOG.filter(f => f.id !== SYSTEM_FONT_ID).every(
                f => !!f.license && knownLicenses.includes(f.license),
            ),
        ).toBe(true);
        expect(lyricFontDef('xuanhe-shoujin')?.name).toBe('宣和瘦金');
        expect(lyricFontDef(SYSTEM_FONT_ID)?.name).toBe('系统默认');
        expect(lyricFontDef('missing-font')).toBeUndefined();
    });

    it('本地导入字体的默认样句为中文三行', () => {
        expect(DEFAULT_LYRIC_FONT_SAMPLE).toHaveLength(3);
        expect(DEFAULT_LYRIC_FONT_SAMPLE[0]).toContain('星海');
    });
});

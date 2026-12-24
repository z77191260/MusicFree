/**
 * 封面页顶部歌词：只显示当前句与下一句两行歌词（不再固定歌名 / 歌手）
 *
 * 封面按 contain 居中后，上半屏留出一大片氛围底；这里把空着的地方用
 * 「正在唱到哪一句」填上。纯展示、不吃触摸，上下滑动切歌与左右滑动翻页仍交给外层 Pager
 */
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useCurrentLyricLine, useLyric } from '@/core/lyric';
import { useLyricFontFamily } from '@/core/lyricFont';
import { fontSize, layout, space, useColors } from '@/design';

import type { LyricLine, ParsedLyric } from '@/types';

/** 下一句要显示的主歌词（跳过空行与和声行） */
function nextReadableLine(
    lines: ParsedLyric,
    index: number,
): LyricLine | undefined {
    for (let i = index + 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (line && !line.isBackground && line.text.trim().length > 0) {
            return line;
        }
    }
    return undefined;
}

export const NowPlayingHead = memo(function NowPlayingHeadBase() {
    const colors = useColors();
    const fontFamily = useLyricFontFamily();
    const { status, lines } = useLyric();
    const active = useCurrentLyricLine();

    const peek = useMemo(() => {
        if (status !== 'loaded' || lines.length === 0) {
            return null;
        }
        // 前奏（定时歌词还没进首行）或纯文本歌词没有当前行：先给第一句可读歌词
        if (active.line) {
            return {
                current: active.line,
                next: nextReadableLine(lines, active.index),
            };
        }
        const firstIndex = lines.findIndex(
            line => !line.isBackground && line.text.trim().length > 0,
        );
        if (firstIndex < 0) {
            return null;
        }
        const first = lines[firstIndex];
        return first
            ? { current: first, next: nextReadableLine(lines, firstIndex) }
            : null;
    }, [active.index, active.line, lines, status]);

    const fontStyle = fontFamily
        ? { fontFamily, fontWeight: 'normal' as const }
        : null;

    return (
        <View style={styles.wrap} pointerEvents="none">
            {peek ? (
                <>
                    <Text
                        allowFontScaling={false}
                        numberOfLines={1}
                        style={[
                            styles.line,
                            { color: colors.coverText },
                            fontStyle,
                        ]}
                    >
                        {peek.current.text}
                    </Text>
                    {peek.next ? (
                        <Text
                            allowFontScaling={false}
                            numberOfLines={1}
                            style={[
                                styles.line,
                                styles.next,
                                { color: colors.coverTextSecondary },
                                fontStyle,
                            ]}
                        >
                            {peek.next.text}
                        </Text>
                    ) : null}
                </>
            ) : null}
        </View>
    );
});

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.md,
        gap: space.xs,
    },
    line: {
        fontSize: fontSize.md,
        // 行高按字号 1.35 固定：不随系统字号，两行节奏稳定
        lineHeight: fontSize.md * 1.35,
        textAlign: 'center',
    },
    next: {
        opacity: 0.72,
    },
});

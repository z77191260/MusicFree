/**
 * 封面页顶部信息区：歌名 - 歌手 + 当前歌词（下一句淡显）
 *
 * 封面按 contain 居中后，上半屏留出一大片氛围底；这里把原来空着的地方用
 * 「正在唱到哪一句」填上，和参考的沉浸播放页一致。纯展示、不吃触摸，
 * 上下滑动切歌与左右滑动翻页的手势仍交给外层 Pager。
 */
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useCurrentLyricLine, useLyric } from '@/core/lyric';
import { layout, space } from '@/design';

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

interface NowPlayingHeadProps {
    title: string;
    artist?: string;
}

export const NowPlayingHead = memo(function NowPlayingHeadBase({
    title,
    artist,
}: NowPlayingHeadProps) {
    const { status, lines } = useLyric();
    const active = useCurrentLyricLine();
    const heading = artist ? `${title} - ${artist}` : title;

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

    return (
        <View style={styles.wrap} pointerEvents="none">
            <Text
                size="lg"
                weight="bold"
                color="coverText"
                lineHeight="tight"
                numberOfLines={1}
            >
                {heading}
            </Text>
            {peek ? (
                <View style={styles.lyric}>
                    <Text
                        size="md"
                        color="coverTextSecondary"
                        lineHeight="normal"
                        numberOfLines={2}
                    >
                        {peek.current.text}
                    </Text>
                    {peek.next ? (
                        <Text
                            size="sm"
                            color="coverTextSecondary"
                            lineHeight="normal"
                            numberOfLines={1}
                            style={styles.next}
                        >
                            {peek.next.text}
                        </Text>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
});

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.lg,
    },
    lyric: {
        marginTop: space.sm,
        gap: space.xs,
    },
    next: {
        opacity: 0.72,
    },
});

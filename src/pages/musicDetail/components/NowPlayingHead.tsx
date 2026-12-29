/**
 * 封面页顶部歌词：显示当前句与下一句（可带译文 / 音译）
 *
 * 字号档位与译文、音译开关都读歌词设置（lyric.fontSize / lyric.showTranslation /
 * lyric.showRomanization），与歌词页共用同一套字号表；大屏按屏幕与栏宽同样放大。
 * 只展示、不吃触摸，上下滑动切歌与左右滑动翻页仍交给外层 Pager
 */
import { memo, useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useConfig } from '@/core/config';
import { useCurrentLyricLine, useLyric } from '@/core/lyric';
import { useLyricFontFamily } from '@/core/lyricFont';
import { layout, space, useColors } from '@/design';

import { useLyricClock } from '../hooks/useLyricClock';
import { lyricFontScaleFor, lyricTextSizes } from '../lib/lyricFontSize';
import { planClockedWindow, usableSegments } from '../lib/lyricTiming';

import { HeadKaraokeLine } from './HeadKaraokeLine';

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

/** 插件文字按不可信处理：不是字符串或纯空白就当没有 */
function cleanText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

interface HeadBlock {
    key: string;
    text: string;
    translation?: string;
    romanization?: string;
    /** 下一句整体降一级亮度，仍在当前句下方占一行 */
    isNext: boolean;
}

export const NowPlayingHead = memo(function NowPlayingHeadBase() {
    const colors = useColors();
    const fontFamily = useLyricFontFamily();
    const { status, lines, timed } = useLyric();
    const active = useCurrentLyricLine();
    const fontSizeLevel = useConfig('lyric.fontSize') ?? 'standard';
    const showTranslation = useConfig('lyric.showTranslation') ?? false;
    const showRomanization = useConfig('lyric.showRomanization') ?? false;
    // 与歌词画布共用同一组文字颜色设置：自定义了就用，空串跟随主题
    const customTextColor = useConfig('lyric.textColor') ?? '';
    const customActiveColor = useConfig('lyric.activeColor') ?? '';
    const currentColor = customActiveColor || colors.coverText;
    const secondaryColor = customTextColor || colors.coverTextSecondary;
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    // 与歌词页同一套字号与屏幕放大；顶部文字占满内容宽（两侧 gutter），按此宽度封顶
    const scale = lyricFontScaleFor(
        windowWidth,
        windowHeight,
        Math.max(0, windowWidth - 2 * layout.screenGutter),
    );
    const sizes = useMemo(
        () => lyricTextSizes(fontSizeLevel, scale),
        [fontSizeLevel, scale],
    );

    const peek = useMemo(() => {
        if (status !== 'loaded' || lines.length === 0) {
            return null;
        }
        // 前奏（定时歌词还没进首行）或纯文本歌词没有当前行：先给第一句可读歌词
        if (active.line) {
            return {
                current: active.line,
                currentIndex: active.index,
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
            ? {
                  current: first,
                  currentIndex: firstIndex,
                  next: nextReadableLine(lines, firstIndex),
              }
            : null;
    }, [active.index, active.line, lines, status]);

    // 当前句（仅定时歌词的当前行）交给歌词时钟逐字驱动；前奏预览与纯文本不跑时钟
    const plannedLine = useMemo(() => {
        if (!timed || status !== 'loaded' || !peek || !active.line) {
            return null;
        }
        const window = planClockedWindow(
            lines,
            peek.currentIndex,
            showRomanization,
        );
        const plan = window.lines[peek.currentIndex - window.from];
        return plan?.karaoke ? plan : null;
    }, [timed, status, peek, active.line, lines, showRomanization]);
    const clock = useLyricClock(plannedLine ? 'smooth' : 'off', true);
    const karaokeSegments = useMemo(() => {
        if (!plannedLine || !peek) {
            return null;
        }
        const raw =
            typeof peek.current.text === 'string' ? peek.current.text : '';
        return (
            plannedLine.segments ??
            usableSegments(peek.current.textSegments, raw)
        );
    }, [plannedLine, peek]);

    const blocks = useMemo<readonly HeadBlock[]>(() => {
        if (!peek) {
            return [];
        }
        const out: HeadBlock[] = [];
        const push = (line: LyricLine | undefined, isNext: boolean) => {
            if (!line) {
                return;
            }
            const text = cleanText(line.text);
            if (!text) {
                return;
            }
            const translation = showTranslation
                ? cleanText(line.translation)
                : '';
            const romanization = showRomanization
                ? cleanText(line.romanization)
                : '';
            out.push({
                key: isNext ? 'next' : 'current',
                text,
                translation: translation || undefined,
                romanization: romanization || undefined,
                isNext,
            });
        };
        push(peek.current, false);
        push(peek.next, true);
        return out;
    }, [peek, showRomanization, showTranslation]);

    const fontStyle = fontFamily
        ? { fontFamily, fontWeight: 'normal' as const }
        : null;
    // 译文与音译都比主行小一档；主行颜色区分当前句 / 下一句
    const subSize = {
        fontSize: sizes.romanization.fontSize,
        lineHeight: sizes.romanization.lineHeight,
    };
    const mainSize = {
        fontSize: sizes.main.fontSize,
        lineHeight: sizes.main.lineHeight,
    };

    return (
        <View style={styles.wrap} pointerEvents="none">
            {blocks.map(block => (
                <View
                    key={block.key}
                    style={[styles.block, block.isNext && styles.next]}
                >
                    {block.romanization ? (
                        <Text
                            allowFontScaling={false}
                            numberOfLines={1}
                            style={[
                                styles.line,
                                subSize,
                                { color: secondaryColor },
                                fontStyle,
                            ]}
                        >
                            {block.romanization}
                        </Text>
                    ) : null}
                    {!block.isNext && karaokeSegments && plannedLine ? (
                        <HeadKaraokeLine
                            segments={karaokeSegments}
                            start={plannedLine.start}
                            liveEnd={plannedLine.liveEnd}
                            textEnd={plannedLine.textEnd}
                            clock={clock}
                            dimColor={secondaryColor}
                            activeColor={currentColor}
                            textStyle={[styles.line, mainSize, fontStyle]}
                        />
                    ) : (
                        <Text
                            allowFontScaling={false}
                            numberOfLines={1}
                            style={[
                                styles.line,
                                mainSize,
                                {
                                    color: block.isNext
                                        ? secondaryColor
                                        : currentColor,
                                },
                                fontStyle,
                            ]}
                        >
                            {block.text}
                        </Text>
                    )}
                    {block.translation ? (
                        <Text
                            allowFontScaling={false}
                            numberOfLines={1}
                            style={[
                                styles.line,
                                subSize,
                                { color: secondaryColor },
                                fontStyle,
                            ]}
                        >
                            {block.translation}
                        </Text>
                    ) : null}
                </View>
            ))}
        </View>
    );
});

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.md,
        gap: space.sm,
    },
    block: {
        gap: 2,
    },
    line: {
        textAlign: 'center',
    },
    next: {
        opacity: 0.72,
    },
});

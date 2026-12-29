/**
 * 封面页顶部歌词的逐字片段行：按歌词时钟逐字变色，并在长句放不下时跟着唱到的位置横向平移
 *
 * 单行不折行（保持顶部高度稳定）；整句放得下就居中，放不下时以当前唱到的位置为锚点平滑滑动，
 * 唱到后面时后面的字从右侧滑出来，句尾停在最右显示完整
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import {
    StyleSheet,
    View,
    type LayoutChangeEvent,
    type StyleProp,
    type TextStyle,
} from 'react-native';
import Animated, {
    useAnimatedStyle,
    useDerivedValue,
    useSharedValue,
    type SharedValue,
} from 'react-native-reanimated';

import {
    lineClock,
    linePhase,
    resolveSegmentEnds,
    segmentProgress,
} from '../lib/lyricTiming';
import { mixRgba, toRgba, type Rgba } from '../lib/rgba';

import type { LyricSegment } from '@/types';

interface HeadKaraokeLineProps {
    segments: readonly LyricSegment[];
    /** 本行开始时刻（秒） */
    start: number;
    /** 本行高亮到什么时候（秒） */
    liveEnd: number;
    /** 末尾片段缺结束时间时的兜底（秒） */
    textEnd: number | undefined;
    clock: SharedValue<number>;
    /** 未唱到的文字颜色 */
    dimColor: string;
    /** 唱到 / 正在唱的文字颜色 */
    activeColor: string;
    /** 字号与行高等文字样式（由顶部歌词按字号档位给出） */
    textStyle: StyleProp<TextStyle>;
}

/** 唱到的位置在可视区里的水平锚点（0.38 = 偏左，给后面的字留出更多空间） */
const SCROLL_ANCHOR = 0.38;

const SegmentText = memo(function SegmentTextBase({
    text,
    start,
    end,
    lineTime,
    lit,
    from,
    to,
    style,
    onLayout,
}: {
    text: string;
    start: number;
    end: number;
    lineTime: SharedValue<number>;
    lit: SharedValue<number>;
    from: Rgba;
    to: Rgba;
    style?: StyleProp<TextStyle>;
    onLayout: (event: LayoutChangeEvent) => void;
}) {
    const colorStyle = useAnimatedStyle(() => ({
        color: mixRgba(
            from,
            to,
            segmentProgress(lineTime.value, start, end) * lit.value,
        ),
    }));
    return (
        <Animated.Text
            allowFontScaling={false}
            numberOfLines={1}
            onLayout={onLayout}
            style={[styles.segment, style, colorStyle]}
        >
            {text}
        </Animated.Text>
    );
});

export const HeadKaraokeLine = memo(function HeadKaraokeLineBase({
    segments,
    start,
    liveEnd,
    textEnd,
    clock,
    dimColor,
    activeColor,
    textStyle,
}: HeadKaraokeLineProps) {
    const ends = useMemo(
        () => resolveSegmentEnds(segments, textEnd),
        [segments, textEnd],
    );
    const starts = useMemo(
        () => segments.map(segment => segment.time),
        [segments],
    );
    const segmentsEnd = useMemo(
        () => ends.reduce((latest, end) => Math.max(latest, end), start),
        [ends, start],
    );
    const from = useMemo(() => toRgba(dimColor), [dimColor]);
    const to = useMemo(() => toRgba(activeColor), [activeColor]);

    const lineTime = useDerivedValue(() =>
        lineClock(clock.value, start, segmentsEnd),
    );
    // 本行唱完后已高亮片段淡回普通色；未开始 / 正在唱都保持可点亮
    const lit = useDerivedValue<number>(() =>
        linePhase(clock.value, start, liveEnd) === 2 ? 0 : 1,
    );

    /** 每个片段的测量结果：扁平存 [x, width, ...] 放在 shared value 里供滑动样式读取 */
    const boxesRef = useRef<({ x: number; width: number } | undefined)[]>([]);
    const boxes = useSharedValue<number[]>([]);
    const contentWidth = useSharedValue(0);
    const viewportWidth = useSharedValue(0);

    useEffect(() => {
        boxesRef.current = [];
        boxes.value = [];
        contentWidth.value = 0;
    }, [segments, boxes, contentWidth]);

    const onViewportLayout = (event: LayoutChangeEvent) => {
        viewportWidth.value = event.nativeEvent.layout.width;
    };

    const onSegmentLayout = (index: number) => (event: LayoutChangeEvent) => {
        const { x, width } = event.nativeEvent.layout;
        const list = boxesRef.current;
        list[index] = { x, width };
        if (list.filter(Boolean).length < segments.length) {
            return;
        }
        const flat: number[] = [];
        let right = 0;
        for (let i = 0; i < segments.length; i += 1) {
            const box = list[i] ?? { x: 0, width: 0 };
            flat.push(box.x, box.width);
            right = Math.max(right, box.x + box.width);
        }
        boxes.value = flat;
        contentWidth.value = right;
    };

    const slideStyle = useAnimatedStyle(() => {
        const n = segments.length;
        const viewport = viewportWidth.value;
        const content = contentWidth.value;
        const flat = boxes.value;
        if (viewport <= 0 || content <= 0 || n === 0 || flat.length < n * 2) {
            return { transform: [{ translateX: 0 }] };
        }
        // 整句放得下：居中显示，不滑动
        if (content <= viewport + 0.5) {
            return { transform: [{ translateX: (viewport - content) / 2 }] };
        }
        // 找出当前唱到的横坐标（已唱完的片段取右缘，正在唱的按片段内进度插值）
        const time = lineTime.value;
        let sungX = 0;
        for (let i = 0; i < n; i += 1) {
            const x = flat[i * 2] ?? 0;
            const width = flat[i * 2 + 1] ?? 0;
            const segStart = starts[i] ?? 0;
            const segEnd = ends[i] ?? segStart;
            if (time >= segEnd) {
                sungX = x + width;
                continue;
            }
            if (time > segStart && segEnd > segStart) {
                sungX = x + width * ((time - segStart) / (segEnd - segStart));
            } else if (time >= segStart) {
                sungX = x;
            }
            break;
        }
        const minShift = viewport - content;
        let shift = viewport * SCROLL_ANCHOR - sungX;
        if (shift > 0) {
            shift = 0;
        }
        if (shift < minShift) {
            shift = minShift;
        }
        return { transform: [{ translateX: shift }] };
    });

    return (
        <View style={styles.clip} onLayout={onViewportLayout}>
            <Animated.View style={[styles.row, slideStyle]}>
                {segments.map((segment, i) => (
                    <SegmentText
                        key={i}
                        text={segment.text}
                        start={segment.time}
                        end={ends[i] ?? segment.time}
                        lineTime={lineTime}
                        lit={lit}
                        from={from}
                        to={to}
                        style={textStyle}
                        onLayout={onSegmentLayout(i)}
                    />
                ))}
            </Animated.View>
        </View>
    );
});

const styles = StyleSheet.create({
    clip: {
        width: '100%',
        overflow: 'hidden',
    },
    row: {
        flexDirection: 'row',
        alignSelf: 'flex-start',
    },
    segment: {
        includeFontPadding: false,
        textAlign: 'left',
    },
});

/**
 * 间奏呼吸点：三个圆点按真实间奏区间依次起伏，全程由歌词时钟（shared value）驱动，不触发 React 重渲染
 *
 * 不是无限循环的 loading：每个点的明暗与大小都是「当前处在间奏第几秒」的函数——
 * 开始时淡入、按间奏长度均分呼吸次数、结束前淡出，下一句一到就跟着停。
 * 时钟走出 [start, end] 时整体透明度为 0（仍占着调用方给的位置，不改变布局）
 */
import { memo } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
    useAnimatedStyle,
    useDerivedValue,
    type SharedValue,
} from 'react-native-reanimated';

import type { StyleProp, ViewStyle } from 'react-native';

/** 每个呼吸周期大致时长（秒）：间奏越长，循环次数按它均分，呼吸节奏保持一致 */
const BREATHE_CYCLE_SECONDS = 1.6;
/** 进入 / 离开间奏的淡入淡出时长（秒） */
const EDGE_FADE_SECONDS = 0.35;

interface BreathingDotsProps {
    /** 歌词时间轴上的当前位置（秒） */
    clock: SharedValue<number>;
    /** 间奏区间（秒） */
    start: number;
    end: number;
    /** 圆点颜色（通常取高亮色） */
    color: string;
    /** 参照字号（dp）：点的直径与间距由它派生，与歌词字号联动 */
    size: number;
    style?: StyleProp<ViewStyle>;
}

const BreathingDots = memo(function BreathingDotsBase({
    clock,
    start,
    end,
    color,
    size,
    style,
}: BreathingDotsProps) {
    const duration = end - start;
    const cycles = Math.max(1, Math.round(duration / BREATHE_CYCLE_SECONDS));

    // 整体显隐：落在区间内才淡入，进出两端各留一小段过渡，避免硬切
    const present = useDerivedValue(() => {
        if (!(duration > 0)) {
            return 0;
        }
        const t = clock.value;
        if (!(t >= start) || t >= end) {
            return 0;
        }
        const fade = Math.min(EDGE_FADE_SECONDS, duration / 4);
        if (!(fade > 0)) {
            return 1;
        }
        const edge = Math.min(1, (t - start) / fade, (end - t) / fade);
        return edge < 0 ? 0 : edge;
    });
    const rowStyle = useAnimatedStyle(() => ({ opacity: present.value }));

    const dot = Math.max(6, Math.round(size * 0.32));
    const gap = Math.max(4, Math.round(size * 0.2));
    return (
        <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
                styles.row,
                { height: Math.round(size * 1.2), gap },
                style,
                rowStyle,
            ]}
        >
            {DOT_INDICES.map(index => (
                <Dot
                    key={index}
                    index={index}
                    clock={clock}
                    start={start}
                    end={end}
                    duration={duration}
                    cycles={cycles}
                    color={color}
                    diameter={dot}
                />
            ))}
        </Animated.View>
    );
});

const DOT_INDICES = [0, 1, 2] as const;

const Dot = memo(function DotBase({
    index,
    clock,
    start,
    end,
    duration,
    cycles,
    color,
    diameter,
}: {
    index: number;
    clock: SharedValue<number>;
    start: number;
    end: number;
    duration: number;
    cycles: number;
    color: string;
    diameter: number;
}) {
    // 相位错开 1/3 周期：三个点依次鼓起来，形成波浪
    const phase = (index / DOT_INDICES.length) * 2 * Math.PI;
    const style = useAnimatedStyle(() => {
        if (!(duration > 0)) {
            return { opacity: 0.25, transform: [{ scale: 0.85 }] };
        }
        const t = clock.value;
        if (!(t >= start) || t >= end) {
            return { opacity: 0.25, transform: [{ scale: 0.85 }] };
        }
        const progress = (t - start) / duration;
        // 0..1：0 = 最暗最小，1 = 最亮最大
        const wave =
            0.5 + 0.5 * Math.sin(progress * cycles * 2 * Math.PI - phase);
        return {
            opacity: 0.3 + 0.7 * wave,
            transform: [{ scale: 0.8 + 0.3 * wave }],
        };
    });
    return (
        <Animated.View
            style={[
                styles.dot,
                {
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter / 2,
                    backgroundColor: color,
                },
                style,
            ]}
        />
    );
});

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    dot: {
        // 几何由 props 给出
    },
});

export { BreathingDots };
export type { BreathingDotsProps };

/**
 * 随封面配色的沉浸式氛围底：三层配色渐变 + 整屏模糊封面 + 竖直 scrim
 *
 * 视觉结构（由底到顶）：
 * 1. 底色渐变：取封面主色相压深的深色带（顶略亮、底近黑），任何封面上都兜得住文字对比度；
 * 2. 整屏模糊封面（一张图铺满，无缝；半径 32 直接烘进图片，竖屏横屏都连续）；
 * 3. 两道光斑：主色自左上、副色自右下，像环境光一样漫开，把封面的「情绪色」带进背景；
 * 4. 两侧暗角：中段通透、左右收暗，宽屏氛围更有纵深；
 * 5. 竖直 scrim（BackdropVeil）：压住上下边缘、保证沉浸文字对比度。
 *
 * 色板从封面采样（见 useCoverPalette），换歌时新旧两套渐变交叉淡入淡出；
 * 灰 / 黑白封面或采样失败时退回中性墨蓝渐变，模糊封面照常显示，不闪不空。
 * 所有层都在 scrim 之下、且任何颜色分量不超过纯白，故原有的对比度上界仍成立
 * （见 design/resolveThemeColors.test 的「最坏情况纯白封面」）。
 */
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
    Easing,
    runOnJS,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';

import { useResolvedArtwork } from '@/components/hooks/useResolvedArtwork';
import { Image } from '@/components/ui/Image';
import {
    BACKDROP_BASE_VECTOR,
    BACKDROP_PRIMARY_VECTOR,
    BACKDROP_SECONDARY_VECTOR,
    coverBackdrop,
    useColors,
    type BackdropGradient,
} from '@/design';
import { colord } from '@/utils/color';

import { useCoverPalette } from './useCoverPalette';

// 封面高斯模糊半径：直接烘进图片（静态、随屏转场、双端一致）
const BACKDROP_BLUR = 32;
// 合成参数与主题派生共用一组（见 design 的 coverBackdrop）：那边要按同一组数
// 算出「这一页实际的底色」才能派生出在它上面够看的强调色
const VEIL_LOCATIONS = coverBackdrop.scrimLocations;
/** 色板切换的交叉淡入时长：换色像环境光慢慢漫上来，而不是闪一下 */
const PALETTE_FADE_MS = 650;
/** 两侧暗角（水平方向，中段完全透空）：固定墨蓝，不随封面变 */
const VIGNETTE_COLORS = [
    'rgba(7, 11, 24, 0.42)',
    'rgba(7, 11, 24, 0)',
    'rgba(7, 11, 24, 0)',
    'rgba(7, 11, 24, 0.42)',
] as const;
const VIGNETTE_LOCATIONS = [0, 0.24, 0.76, 1] as const;
const VIGNETTE_START = { x: 0, y: 0.5 } as const;
const VIGNETTE_END = { x: 1, y: 0.5 } as const;

interface BackdropProps {
    /** 当前曲封面 uri，作模糊氛围底并从中取色 */
    artwork?: string;
    /** 是否叠竖直 scrim（默认叠；翻页版要在前景封面之上统一叠一层，故传 false） */
    veil?: boolean;
}

/** 竖直 scrim：压住上下边缘、保证沉浸文字对比度；调用方决定叠在哪些层之上 */
export const BackdropVeil = memo(function BackdropVeilBase() {
    const colors = useColors();
    const veil = colors.coverVeil;
    const [top, upper, middle, bottom]: readonly [
        number,
        number,
        number,
        number,
    ] = coverBackdrop.scrimAlphas;
    const veilColors = [
        colord(veil).alpha(top).toRgbString(),
        colord(veil).alpha(upper).toRgbString(),
        colord(veil).alpha(middle).toRgbString(),
        colord(veil).alpha(bottom).toRgbString(),
    ] as const;
    return (
        <LinearGradient
            colors={veilColors}
            locations={VEIL_LOCATIONS}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
        />
    );
});

/** 底色层：不透明的深色纵向渐变（在模糊封面之下） */
function BackdropBaseGradient({ gradient }: { gradient: BackdropGradient }) {
    return (
        <LinearGradient
            colors={gradient.base}
            locations={gradient.baseLocations}
            start={BACKDROP_BASE_VECTOR.start}
            end={BACKDROP_BASE_VECTOR.end}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
        />
    );
}

/** 光斑层：主光斑（左上起）+ 副光斑（右下起），带透明度的柔光（在模糊封面之上） */
function BackdropGlows({ gradient }: { gradient: BackdropGradient }) {
    return (
        <>
            <LinearGradient
                colors={gradient.primaryGlow}
                locations={gradient.glowLocations}
                start={BACKDROP_PRIMARY_VECTOR.start}
                end={BACKDROP_PRIMARY_VECTOR.end}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />
            <LinearGradient
                colors={gradient.secondaryGlow}
                locations={gradient.glowLocations}
                start={BACKDROP_SECONDARY_VECTOR.start}
                end={BACKDROP_SECONDARY_VECTOR.end}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />
        </>
    );
}

interface PaletteLayers {
    current: BackdropGradient;
    /** 正在淡出的上一套渐变；首次挂载 / 淡出结束后为 null */
    previous: BackdropGradient | null;
}

/** 沉浸式背景：随封面配色的渐变 + 整屏模糊封面（可选）竖直 scrim */
export const Backdrop = memo(function BackdropBase({
    artwork,
    veil = true,
}: BackdropProps) {
    // 插件给的封面不保证是字符串（#746）：不是非空字符串就不铺，免得图片组件遇到怪对象抛错
    const uri =
        typeof artwork === 'string' && artwork.trim() ? artwork : undefined;

    // 需鉴权封面（如 NAS）：等本地缓存文件就绪后再用文件 URI 取色；解析失败只剩请求头时放弃取色
    const resolved = useResolvedArtwork(uri);
    const paletteSource =
        !uri || resolved.pending || (resolved.failed && resolved.headers)
            ? undefined
            : resolved.uri ?? uri;
    const gradient = useCoverPalette(paletteSource);

    const [layers, setLayers] = useState<PaletteLayers>(() => ({
        current: gradient,
        previous: null,
    }));
    const fade = useSharedValue(1);
    // 当前展示的色板（ref 跟着 effect 走，避免把 layers.current 写进依赖）
    const shownRef = useRef(gradient);
    const clearPrevious = useCallback(() => {
        setLayers(prev =>
            prev.previous ? { current: prev.current, previous: null } : prev,
        );
    }, []);

    useEffect(() => {
        if (shownRef.current === gradient) {
            return;
        }
        const previous = shownRef.current;
        shownRef.current = gradient;
        // 新渐变放上层淡入、旧渐变留下层淡出：换歌换色是「光漫上来」而不是硬切
        setLayers({ current: gradient, previous });
        fade.value = 0;
        fade.value = withTiming(
            1,
            { duration: PALETTE_FADE_MS, easing: Easing.out(Easing.cubic) },
            finished => {
                if (finished) {
                    runOnJS(clearPrevious)();
                }
            },
        );
    }, [gradient, fade, clearPrevious]);

    const currentStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
    const previousStyle = useAnimatedStyle(() => ({ opacity: 1 - fade.value }));
    const { current, previous } = layers;

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {/* 底色：旧 → 新 交叉淡入（旧色在下，新色在其上淡入） */}
            {previous ? (
                <Animated.View style={[StyleSheet.absoluteFill, previousStyle]}>
                    <BackdropBaseGradient gradient={previous} />
                </Animated.View>
            ) : null}
            <Animated.View style={[StyleSheet.absoluteFill, currentStyle]}>
                <BackdropBaseGradient gradient={current} />
            </Animated.View>

            {/* 模糊封面：整屏一张，无内部接缝 */}
            {uri != null ? (
                <Image
                    source={uri}
                    style={[
                        StyleSheet.absoluteFill,
                        { opacity: coverBackdrop.artOpacity },
                    ]}
                    contentFit="cover"
                    blurRadius={BACKDROP_BLUR}
                    transition={0}
                />
            ) : null}

            {/* 光斑：旧 → 新 交叉淡入 */}
            {previous ? (
                <Animated.View style={[StyleSheet.absoluteFill, previousStyle]}>
                    <BackdropGlows gradient={previous} />
                </Animated.View>
            ) : null}
            <Animated.View style={[StyleSheet.absoluteFill, currentStyle]}>
                <BackdropGlows gradient={current} />
            </Animated.View>

            {/* 两侧暗角：固定静态层 */}
            <LinearGradient
                colors={VIGNETTE_COLORS}
                locations={VIGNETTE_LOCATIONS}
                start={VIGNETTE_START}
                end={VIGNETTE_END}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />

            {veil ? <BackdropVeil /> : null}
        </View>
    );
});

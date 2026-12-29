/**
 * 氛围底：取到主色时铺「封面配色渐变 + 模糊封面 + 光斑 + 暗角」，取色失败退回中性渐变；
 * 同一封面二次挂载命中缓存不重复采样；veil=false 时不叠 scrim
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

jest.mock('react-native-reanimated', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: { View },
        useSharedValue: (value: unknown) => ({ value }),
        useAnimatedStyle: (compute: () => unknown) => compute(),
        withTiming: (
            value: unknown,
            _config?: unknown,
            callback?: (finished: boolean) => void,
        ) => {
            callback?.(true);
            return value;
        },
        runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
        Easing: { out: (fn: unknown) => fn, cubic: (t: number) => t },
    };
});
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('@/components/ui/Image', () => ({ Image: 'Image' }));
jest.mock('@/components/hooks/useResolvedArtwork', () => ({
    useResolvedArtwork: (uri: string | undefined) => ({
        uri,
        pending: false,
        failed: false,
    }),
}));
const mockSampleCoverPalette = jest.fn();
jest.mock('@/infra/sampleCoverPalette', () => ({
    sampleCoverPalette: (uri: string) => mockSampleCoverPalette(uri),
}));
jest.mock('@/design', () => {
    const gradient = jest.requireActual('@/design/coverGradient');
    const tokens = jest.requireActual('@/design/tokens/colors');
    return {
        ...gradient,
        coverBackdrop: tokens.coverBackdrop,
        useColors: () => ({ coverVeil: '#070b18' }),
    };
});

import { buildCoverGradient, NEUTRAL_BACKDROP_GRADIENT } from '@/design';

import { Backdrop } from './Backdrop';

const PALETTE = {
    averageColor: '#5a7fa8',
    dominantColor: '#1e78dc',
    secondaryColor: '#e0603a',
};

function gradients(renderer: ReactTestRenderer) {
    return renderer.root
        .findAllByType('LinearGradient' as never)
        .map(node => node.props as { colors: readonly string[] });
}

async function renderBackdrop(props: {
    artwork?: string;
    veil?: boolean;
}): Promise<ReactTestRenderer> {
    let renderer!: ReactTestRenderer;
    await act(async () => {
        renderer = create(<Backdrop {...props} />);
        await Promise.resolve();
        await Promise.resolve();
    });
    return renderer;
}

beforeEach(() => {
    mockSampleCoverPalette.mockReset();
});

test('取到封面主色：底色 / 光斑换成本封面的配色渐变，模糊封面照旧', async () => {
    mockSampleCoverPalette.mockResolvedValue(PALETTE);
    const renderer = await renderBackdrop({
        artwork: 'https://img.test/blue.jpg',
    });
    const expected = buildCoverGradient(PALETTE);
    const colors = gradients(renderer).map(g => g.colors);
    expect(colors).toContainEqual(expected.base);
    expect(colors).toContainEqual(expected.primaryGlow);
    expect(colors).toContainEqual(expected.secondaryGlow);

    const image = renderer.root.findByType('Image' as never);
    expect(image.props.blurRadius).toBe(32);
    expect(image.props.source).toBe('https://img.test/blue.jpg');
});

test('取色失败：退回中性渐变，不影响渲染', async () => {
    mockSampleCoverPalette.mockResolvedValue(null);
    const renderer = await renderBackdrop({
        artwork: 'https://img.test/broken.jpg',
    });
    const colors = gradients(renderer).map(g => g.colors);
    expect(colors).toContainEqual(NEUTRAL_BACKDROP_GRADIENT.base);
    expect(colors).not.toContainEqual(buildCoverGradient(PALETTE).base);
});

test('无封面：只铺中性渐变与暗角，不渲染图片', async () => {
    const renderer = await renderBackdrop({});
    expect(mockSampleCoverPalette).not.toHaveBeenCalled();
    expect(renderer.root.findAllByType('Image' as never)).toHaveLength(0);
    // 底 1 + 光斑 2 + 暗角 1 + scrim 1
    expect(gradients(renderer)).toHaveLength(5);
});

test('veil=false 时不叠竖直 scrim', async () => {
    const renderer = await renderBackdrop({ veil: false });
    // 底 1 + 光斑 2 + 暗角 1
    expect(gradients(renderer)).toHaveLength(4);
});

test('同一封面二次挂载命中缓存，只采样一次', async () => {
    mockSampleCoverPalette.mockResolvedValue(PALETTE);
    const first = await renderBackdrop({
        artwork: 'https://img.test/cached.jpg',
    });
    act(() => first.unmount());
    await renderBackdrop({ artwork: 'https://img.test/cached.jpg' });
    expect(mockSampleCoverPalette).toHaveBeenCalledTimes(1);
});

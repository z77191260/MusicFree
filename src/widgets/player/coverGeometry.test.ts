/**
 * 封面 contain 几何与 onLoad 比例读取：前景封面、镜像氛围底和羽化蒙版共用同一套数字
 */
import {
    containCoverRect,
    coverAspectRatioFromEvent,
} from './coverGeometry';

describe('containCoverRect', () => {
    it('方图在竖屏里按宽度贴满、上下居中留白', () => {
        expect(containCoverRect(400, 800, 1)).toEqual({
            x: 0,
            y: 200,
            width: 400,
            height: 400,
        });
    });

    it('竖图（3:4）仍按宽度贴满，留白减小', () => {
        const rect = containCoverRect(400, 800, 0.75);
        expect(rect.x).toBe(0);
        expect(rect.width).toBe(400);
        expect(rect.height).toBeCloseTo(533.3333);
        expect(rect.y).toBeCloseTo(133.3333);
    });

    it('比屏幕更细长的图改为按高度贴满、左右居中', () => {
        expect(containCoverRect(400, 800, 0.4)).toEqual({
            x: 40,
            y: 0,
            width: 320,
            height: 800,
        });
    });

    it('横图按宽度贴满，上下留白很大', () => {
        expect(containCoverRect(400, 800, 16 / 9)).toMatchObject({
            x: 0,
            width: 400,
        });
        expect(containCoverRect(400, 800, 16 / 9).y).toBeCloseTo(287.5);
    });

    it('无效输入不产生 NaN 矩形', () => {
        expect(containCoverRect(0, 800, 1)).toEqual({
            x: 0,
            y: 0,
            width: 0,
            height: 0,
        });
        expect(containCoverRect(400, 800, 0)).toEqual({
            x: 0,
            y: 200,
            width: 400,
            height: 400,
        });
        expect(containCoverRect(Number.NaN, 800, 1).width).toBe(0);
    });
});

describe('coverAspectRatioFromEvent', () => {
    it('读取 expo-image 事件的 source 宽高', () => {
        expect(
            coverAspectRatioFromEvent({
                source: { width: 600, height: 800 },
            }),
        ).toBe(0.75);
    });

    it('读取原生 Image（含 SVG Image）事件的 nativeEvent.source 宽高', () => {
        expect(
            coverAspectRatioFromEvent({
                nativeEvent: { source: { width: 300, height: 600 } },
            }),
        ).toBe(0.5);
    });

    it('读不到或宽高非法时返回 undefined', () => {
        expect(coverAspectRatioFromEvent(null)).toBeUndefined();
        expect(coverAspectRatioFromEvent({})).toBeUndefined();
        expect(
            coverAspectRatioFromEvent({ source: { width: 0, height: 100 } }),
        ).toBeUndefined();
    });
});

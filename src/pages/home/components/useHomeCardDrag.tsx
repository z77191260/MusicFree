import { useCallback, useMemo, useRef } from 'react';
import {
    PanResponder,
    StyleSheet,
    View,
    type LayoutChangeEvent,
    type ViewInstance,
} from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { space, useColors } from '@/design';

import type { HomeCardConfig, HomeCardId } from '../lib/homeCards';

interface Frame {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface UseHomeCardDragOptions {
    active: boolean;
    cards: readonly HomeCardConfig[];
    onReorder: (fromId: HomeCardId, toIndex: number) => void;
}

/** 换位冷却（ms）：避免混排尺寸下布局跳动导致的来回抖动 */
const SWAP_COOLDOWN_MS = 180;
/** 手指落在卡片间隙时，允许命中最近卡片的最大中心距离（dp） */
const SNAP_DISTANCE = 120;

/**
 * 自定义首页编辑态的拖拽换位：手柄专属 PanResponder，不与纵向滚动抢手势
 * 用各卡片 onLayout 的相对矩形做命中判定，拖到哪张卡就插到它的位置，其余顺延
 */
export function useHomeCardDrag({
    active,
    cards,
    onReorder,
}: UseHomeCardDragOptions) {
    const gridRef = useRef<ViewInstance | null>(null);
    const frames = useRef<Partial<Record<HomeCardId, Frame>>>({});
    const origin = useRef({ x: 0, y: 0 });
    const originReady = useRef(false);
    const dragging = useRef<HomeCardId | null>(null);
    const lastSwapAt = useRef(0);
    const activeRef = useRef(active);
    activeRef.current = active;
    const cardsRef = useRef(cards);
    cardsRef.current = cards;
    const onReorderRef = useRef(onReorder);
    onReorderRef.current = onReorder;

    const measureOrigin = useCallback(() => {
        originReady.current = false;
        gridRef.current?.measureInWindow((x, y) => {
            origin.current = { x, y };
            originReady.current = true;
        });
    }, []);

    const beginDrag = useCallback(
        (id: HomeCardId) => {
            dragging.current = id;
            lastSwapAt.current = 0;
            measureOrigin();
        },
        [measureOrigin],
    );

    const moveDrag = useCallback((pageX: number, pageY: number) => {
        const fromId = dragging.current;
        if (!fromId || !originReady.current) {
            return;
        }
        const now = Date.now();
        if (now - lastSwapAt.current < SWAP_COOLDOWN_MS) {
            return;
        }
        const x = pageX - origin.current.x;
        const y = pageY - origin.current.y;
        const visible = cardsRef.current.filter(c => !c.hidden);
        let inside: HomeCardId | null = null;
        let nearest: { id: HomeCardId; distance: number } | null = null;
        for (const card of visible) {
            const frame = frames.current[card.id];
            if (!frame) {
                continue;
            }
            if (
                x >= frame.x &&
                x <= frame.x + frame.width &&
                y >= frame.y &&
                y <= frame.y + frame.height
            ) {
                inside = card.id;
                break;
            }
            const distance = Math.hypot(
                x - (frame.x + frame.width / 2),
                y - (frame.y + frame.height / 2),
            );
            if (!nearest || distance < nearest.distance) {
                nearest = { id: card.id, distance };
            }
        }
        const target =
            inside ??
            (nearest && nearest.distance < SNAP_DISTANCE
                ? nearest.id
                : null);
        if (!target || target === fromId) {
            return;
        }
        const to = visible.findIndex(c => c.id === target);
        if (to < 0) {
            return;
        }
        lastSwapAt.current = now;
        onReorderRef.current(fromId, to);
    }, []);

    const endDrag = useCallback(() => {
        dragging.current = null;
    }, []);

    const slotLayout = useCallback(
        (id: HomeCardId) => (event: LayoutChangeEvent) => {
            frames.current[id] = event.nativeEvent.layout;
        },
        [],
    );

    const responders = useMemo(() => {
        const map = new Map<
            HomeCardId,
            ReturnType<typeof PanResponder.create>
        >();
        for (const id of cardsRef.current.map(c => c.id)) {
            map.set(
                id,
                PanResponder.create({
                    onStartShouldSetPanResponder: () => activeRef.current,
                    onMoveShouldSetPanResponder: () => activeRef.current,
                    onPanResponderGrant: () => beginDrag(id),
                    onPanResponderMove: event =>
                        moveDrag(
                            event.nativeEvent.pageX,
                            event.nativeEvent.pageY,
                        ),
                    onPanResponderRelease: endDrag,
                    onPanResponderTerminate: endDrag,
                }),
            );
        }
        return map;
    }, [beginDrag, moveDrag, endDrag]);

    const panHandlersFor = useCallback(
        (id: HomeCardId) => responders.get(id)?.panHandlers,
        [responders],
    );

    return { gridRef, slotLayout, panHandlersFor };
}

/** 编辑态卡片上的拖拽手柄：按住即可拖动换位 */
export function DragHandle({
    id,
    panHandlers,
}: {
    id: HomeCardId;
    panHandlers?: Record<string, unknown>;
}) {
    const colors = useColors();
    return (
        <View
            style={[styles.handle, { backgroundColor: colors.primarySoft }]}
            accessibilityLabel={`拖动「${id}」排序`}
            accessibilityRole="adjustable"
            {...panHandlers}
        >
            <Icon name="grip-vertical" size="sm" color="onPrimarySoft" />
        </View>
    );
}

const styles = StyleSheet.create({
    handle: {
        width: 30,
        height: 30,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space.xs,
    },
});

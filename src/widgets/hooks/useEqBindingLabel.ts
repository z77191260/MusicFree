/**
 * 设备 / 歌曲均衡绑定的展示名：优先保存时记下的标签（设备名 / 歌名），没有则按作用域回落
 * 均衡器页的绑定卡片与播放页音效快捷面板共用，两处必须同名
 */
import { useT } from '@/i18n';

import type { EqBinding, OutputKind } from '@/core/audioEffect';
import type { PlainKey } from '@/i18n';

const OUTPUT_KIND_KEYS: Record<OutputKind, PlainKey> = {
    speaker: 'audioEffect.equalizer.binding.outputSpeaker',
    wired: 'audioEffect.equalizer.binding.outputWired',
    bluetooth: 'audioEffect.equalizer.binding.outputBluetooth',
    usb: 'audioEffect.equalizer.binding.outputUsb',
    other: 'audioEffect.equalizer.binding.outputOther',
};

/** 绑定的展示名；随语言变化 */
function useEqBindingLabel(): (binding: EqBinding) => string {
    const t = useT();
    return binding => {
        if (binding.label) {
            return binding.label;
        }
        switch (binding.scope.type) {
            case 'device':
                return binding.scope.device;
            case 'track':
                return binding.scope.track.replace(/\|/g, ' — ');
            case 'output':
                return t(OUTPUT_KIND_KEYS[binding.scope.output]);
        }
    };
}

export { OUTPUT_KIND_KEYS, useEqBindingLabel };

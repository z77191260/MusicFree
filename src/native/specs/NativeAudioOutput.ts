import {
    TurboModuleRegistry,
    type CodegenTypes,
    type TurboModule,
} from 'react-native';

/**
 * 当前音频输出设备（按设备自动切均衡用）
 * kind 是 OutputDeviceKind（spec 收发裸 string，桥层回填语义类型）
 * name 是系统给的设备名（蓝牙 / USB / 有线的产品名），取不到为空串；id 是 AudioDeviceInfo.id
 */
export interface OutputDeviceInfo {
    kind: string;
    name: string;
    id: number;
    /** 系统输出采样率（AudioManager PROPERTY_OUTPUT_SAMPLE_RATE，取不到为 0） */
    sampleRateHz: number;
    /** 系统输出缓冲帧数（PROPERTY_OUTPUT_FRAMES_PER_BUFFER，取不到为 0） */
    framesPerBuffer: number;
}

/**
 * 音频输出设备桥（Android-only）：读当前生效的输出设备 + 设备增减时推送
 * 只报设备，不参与路由：插拔判定完全由 AudioManager 的设备回调驱动
 */
export interface Spec extends TurboModule {
    /** 此刻的音频输出设备 */
    getOutputDevice(): Promise<OutputDeviceInfo>;
    /** 输出设备增减（插拔耳机 / 蓝牙连接断开）后推送当前生效的那个 */
    readonly onOutputDeviceChange: CodegenTypes.EventEmitter<OutputDeviceInfo>;
}

// Android-only：用 get（iOS 无此模块，getEnforcing 在 import 期即抛）
export default TurboModuleRegistry.get<Spec>('NativeAudioOutput');

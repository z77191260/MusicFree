/**
 * 耳机 / 蓝牙自动化（Android-only 副作用 core）：
 * - 连接恢复：耳机 / 蓝牙 / USB 连上时，若离开前在播或刚因断开暂停，则按设备类型配置自动恢复播放
 * - 按键映射：把「是否响应媒体按键」与四个按键槽动作同步给原生，由原生在 MediaSession 回调里拦截并执行
 * - 命令记录：设备切换、自动恢复与远端媒体命令写入 MMKV 记录（供设置页查看）
 */
import { os } from '@/infra/device';
import { audioEngine } from '@/native/audioEngine';
import {
    audioOutput,
    type AudioOutputDevice,
    type AudioOutputKind,
} from '@/native/audioOutput';
import {
    DEFAULT_HEADSET_KEY_CONFIG,
    normalizeHeadsetKeyConfig,
    serializeHeadsetKeyConfig,
} from '@/utils/headsetKeys';

import { appendHeadsetLog } from './log';

import type { ConfigKey, IConfig } from '@/core/config';

export {
    appendHeadsetLog,
    clearHeadsetLog,
    getHeadsetLog,
    useHeadsetLog,
} from './log';
export type { HeadsetLogEntry } from './log';

/** 离开耳机时播放态的记忆有效期（ms）：超过后重连不再自动恢复 */
export const RESUME_PENDING_TTL_MS = 30 * 60 * 1000;

/** 断开瞬间原生可能已先暂停：这么近的暂停仍视为「因断开暂停」 */
const RECENT_ACTIVE_WINDOW_MS = 3_000;

const HEAD_SET_CONFIG_KEYS = [
    'headset.respondToMediaKeys',
    'headset.keyActions',
] as const satisfies readonly ConfigKey[];

/** 记入命令记录的远端命令（duck 是内部避让，不记） */
const LOGGED_REMOTE_COMMANDS: ReadonlySet<string> = new Set([
    'play',
    'pause',
    'next',
    'prev',
    'stop',
]);

/** 播放器端口：只取本模块用到的读态 / 恢复播放 / 状态订阅 */
export interface HeadsetPlayerPort {
    getPlaybackState(): string;
    play(): Promise<void>;
    subscribePlaybackState(cb: (state: string) => void): () => void;
}

export interface HeadsetAutomationDeps {
    config: IConfig;
    player: HeadsetPlayerPort;
}

export interface IHeadsetAutomation {
    /** 启动：订阅配置 / 播放状态 / 输出设备 / 远端命令并同步一次按键配置；幂等；非 Android 为空操作 */
    setup(): void;
    /** 停止：退订（主要供测试，生产随进程存活）；不改原生状态 */
    dispose(): void;
}

/** 耳机类输出设备（可触发连接恢复与按键动作） */
export function isHeadsetKind(kind: AudioOutputKind): boolean {
    return kind === 'wired' || kind === 'bluetooth' || kind === 'usb';
}

function isActiveState(state: string): boolean {
    return state === 'playing' || state === 'loading' || state === 'buffering';
}

export class HeadsetAutomation implements IHeadsetAutomation {
    readonly #config: IConfig;
    readonly #player: HeadsetPlayerPort;

    #started = false;
    #unsubs: Array<() => void> = [];
    #deviceKind: AudioOutputKind | null = null;
    #deviceName = '';
    #playbackState = 'idle';
    /** 最近一次处于播放态的时刻（判定断开瞬间的暂停是否由断开引起） */
    #lastActiveAt = 0;
    /** 离开耳机时留下的恢复凭据；重连耳机（或手动起播 / 停止）后清掉 */
    #pendingResume: { kind: AudioOutputKind; at: number } | null = null;

    constructor(deps: HeadsetAutomationDeps) {
        this.#config = deps.config;
        this.#player = deps.player;
    }

    setup(): void {
        if (os !== 'android' || this.#started) {
            return;
        }
        this.#started = true;
        this.#playbackState = this.#player.getPlaybackState();
        if (isActiveState(this.#playbackState)) {
            this.#lastActiveAt = Date.now();
        }
        try {
            this.#unsubs.push(
                this.#config.subscribe(HEAD_SET_CONFIG_KEYS, () =>
                    this.#syncKeyConfig(),
                ),
            );
        } catch {
            // 配置订阅失败：仍先同步一次当前值
        }
        this.#syncKeyConfig();
        try {
            this.#unsubs.push(
                this.#player.subscribePlaybackState(state =>
                    this.#handlePlaybackState(state),
                ),
            );
        } catch {
            // 老替身无订阅：忽略
        }
        try {
            this.#unsubs.push(
                audioOutput.subscribe(device => this.#handleDevice(device)),
            );
        } catch {
            // 原生输出设备桥缺失（旧外壳）：跳过连接恢复
        }
        try {
            this.#unsubs.push(
                audioEngine.onRemote(({ command }) => {
                    if (LOGGED_REMOTE_COMMANDS.has(command)) {
                        appendHeadsetLog({
                            at: Date.now(),
                            kind: 'command',
                            command,
                        });
                    }
                }),
            );
        } catch {
            // 旧原生无远端事件：跳过命令记录
        }
        audioOutput
            .getCurrent()
            .then(device => {
                if (!this.#started || this.#deviceKind !== null) {
                    return;
                }
                this.#deviceKind = device.kind;
                this.#deviceName = device.name;
            })
            .catch(() => undefined);
    }

    dispose(): void {
        this.#started = false;
        for (const unsub of this.#unsubs.splice(0)) {
            try {
                unsub();
            } catch {
                // 退订失败不阻断其余清理
            }
        }
        this.#pendingResume = null;
    }

    #syncKeyConfig(): void {
        const respond = this.#config.get('headset.respondToMediaKeys') ?? true;
        const actions = normalizeHeadsetKeyConfig(
            this.#config.get('headset.keyActions') ?? DEFAULT_HEADSET_KEY_CONFIG,
        );
        try {
            audioEngine.setHeadsetKeyConfig(
                respond,
                serializeHeadsetKeyConfig(actions),
            );
        } catch {
            // 旧原生 / 测试替身无此方法：忽略
        }
    }

    #handlePlaybackState(state: string): void {
        this.#playbackState = state;
        if (isActiveState(state)) {
            this.#lastActiveAt = Date.now();
            // 用户手动起播（或其它路径恢复）：不再记挂断线前的待恢复
            this.#pendingResume = null;
            return;
        }
        if (state !== 'paused') {
            // stopped / idle / error：播放意图已结束，不恢复
            this.#pendingResume = null;
        }
    }

    #handleDevice(device: AudioOutputDevice): void {
        const now = Date.now();
        const prevKind = this.#deviceKind;
        const prevName = this.#deviceName;
        this.#deviceKind = device.kind;
        this.#deviceName = device.name;
        if (prevKind === null) {
            // 初始设备由 getCurrent 补齐，不算切换事件
            return;
        }
        if (prevKind === device.kind && prevName === device.name) {
            return;
        }
        appendHeadsetLog({
            at: now,
            kind: 'device',
            device: device.kind,
            name: device.name,
        });
        const leftHeadset = isHeadsetKind(prevKind) && !isHeadsetKind(device.kind);
        const enteredHeadset =
            !isHeadsetKind(prevKind) && isHeadsetKind(device.kind);
        if (leftHeadset) {
            const recentlyActive =
                isActiveState(this.#playbackState) ||
                (this.#playbackState === 'paused' &&
                    now - this.#lastActiveAt <= RECENT_ACTIVE_WINDOW_MS);
            if (recentlyActive) {
                this.#pendingResume = { kind: prevKind, at: now };
            }
            return;
        }
        if (!enteredHeadset) {
            return;
        }
        const pending = this.#pendingResume;
        this.#pendingResume = null;
        if (pending === null || now - pending.at > RESUME_PENDING_TTL_MS) {
            return;
        }
        if (this.#playbackState !== 'paused') {
            return;
        }
        if (!this.#resumeEnabled(device.kind)) {
            return;
        }
        appendHeadsetLog({ at: now, kind: 'resume', device: device.kind });
        try {
            void this.#player.play().catch(() => undefined);
        } catch {
            // play 抛出：保持暂停
        }
    }

    #resumeEnabled(kind: AudioOutputKind): boolean {
        if (kind === 'bluetooth') {
            return this.#config.get('playback.autoResumeBluetooth') ?? false;
        }
        if (kind === 'wired' || kind === 'usb') {
            return this.#config.get('playback.autoResumeWired') ?? false;
        }
        return false;
    }
}

/** 耳机 / 蓝牙自动化单例（由 app/container 装配）；未装配时测试直接构造类 */
export let headsetAutomation: IHeadsetAutomation;

/** 仅供 app/container 调用：装配单例 */
export function provideHeadsetAutomation(value: IHeadsetAutomation): void {
    headsetAutomation = value;
}

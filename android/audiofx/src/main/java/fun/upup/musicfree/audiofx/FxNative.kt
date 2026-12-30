package `fun`.upup.musicfree.audiofx

import `fun`.upup.musicfree.audiofx.open.OpenFxEngine
import java.nio.ByteBuffer

/** 一次 [FxNative.takeStats] 的结果：自上次读取以来的统计（读后清零） */
data class FxStats(
    /** 引擎已按某个格式 configure 且当前链非空 */
    val active: Boolean,
    /** 0 = 尚未 configure */
    val sampleRate: Int,
    val channels: Int,
    val framesProcessed: Long,
    val inputPeak: Double,
    val outputPeak: Double,
    val inputRms: Double,
    val outputRms: Double,
)

/**
 * 音效引擎绑定层：代理到本仓库自带的开源 DSP 实现 [OpenFxEngine]。
 *
 * 不再加载闭源 libaudiofx.so，也不做任何安装包签名校验——任何编译的 APK 都能使用完整音效。
 * 线程约定同 OpenFxEngine：setChain 在控制线程（可分配、读 IR）；configure / process / flush
 * 在音频线程；setParam / reclaim 在非音频线程；takeStats 任意线程。
 */
object FxNative {
    /** 兼容上层错误码：开源引擎永不返回此值（保留常量避免调用方改动） */
    const val UNLICENSED = "E_FX_UNLICENSED"

    /** 开源引擎纯 JVM 实现，始终可用 */
    val available: Boolean = true

    fun create(): Long = OpenFxEngine.create()

    fun destroy(handle: Long) = OpenFxEngine.destroy(handle)

    fun setChain(handle: Long, json: String): String? =
        OpenFxEngine.get(handle)?.setChain(json) ?: "invalid engine handle"

    fun setParam(handle: Long, nodeId: String, param: String, value: Float) {
        OpenFxEngine.get(handle)?.setParam(nodeId, param, value)
    }

    fun configure(handle: Long, sampleRate: Int, channels: Int) {
        OpenFxEngine.get(handle)?.configure(sampleRate, channels)
    }

    /**
     * 处理 frames 帧 channels 声道的交错 int16（本机字节序）：input 从 inputOffset 字节处读，
     * 结果写到 output 的第 0 字节起并 flip；两个 buffer 都须是 direct 的。
     * 返回是否已写全 output；false 时调用方须自行直通原 PCM。
     */
    fun process(
        handle: Long,
        input: ByteBuffer,
        inputOffset: Int,
        output: ByteBuffer,
        frames: Int,
        channels: Int,
    ): Boolean = OpenFxEngine.get(handle)?.process(input, inputOffset, output, frames, channels) ?: false

    fun flush(handle: Long) {
        OpenFxEngine.get(handle)?.flush()
    }

    /** 纯 Kotlin 实现，无 native 堆需延迟释放 */
    fun reclaim(handle: Long) = Unit

    fun getBuiltins(handle: Long): String? = OpenFxEngine.get(handle)?.getBuiltins()

    fun takeStats(handle: Long): FxStats =
        OpenFxEngine.get(handle)?.takeStats() ?: FxStats(false, 0, 0, 0, 0.0, 0.0, 0.0, 0.0)

    /** 实时频谱快照（0..1，长度 OpenFxEngine.SPECTRUM_BANDS）；句柄无效返回空数组 */
    fun takeSpectrum(handle: Long): FloatArray =
        OpenFxEngine.get(handle)?.takeSpectrum() ?: FloatArray(0)
}

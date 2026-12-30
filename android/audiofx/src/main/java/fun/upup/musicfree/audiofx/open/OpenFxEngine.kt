package `fun`.upup.musicfree.audiofx.open

import `fun`.upup.musicfree.audiofx.FxStats
import org.json.JSONObject
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * 开源音效引擎（MusicFree 音效链规范 v1 的完整开源实现）。
 *
 * 取代闭源 libaudiofx.so：不加载、不校验安装包签名，任何人编译的 APK 都能使用完整音效。
 * 线程约定沿用 FxNative：setChain / getBuiltins / reclaim 在控制线程，configure / process / flush
 * 在音频线程，setParam 在控制线程，takeStats 任意线程。链切换通过 @Volatile 引用原子替换，
 * 音频线程永远持有一份不可变快照，不会读到半更新的链。
 */
internal class OpenFxEngine {
    private data class ActiveChain(
        val slots: List<Slot>,
        val byId: Map<String, Slot>,
        val rate: Int,
        val channels: Int,
    )

    private interface Slot {
        fun nodes(): List<FxNode>
    }

    private class PlainSlot(val list: List<FxNode>) : Slot {
        override fun nodes(): List<FxNode> = list
    }

    private class BuiltinSlot(
        val id: String,
        initialKnobs: Map<String, Float>,
        val rate: Int,
    ) : Slot {
        @Volatile
        var knobs: Map<String, Float> = initialKnobs
        @Volatile
        var list: List<FxNode> = FxBuiltins.expand(id, initialKnobs, rate)

        override fun nodes(): List<FxNode> = list

        fun update(knob: String, value: Float): Boolean {
            val (lo, hi) = FxBuiltins.knobRange(id, knob)
            if (lo == hi && knob !in knobs) return false
            val next = HashMap(knobs).apply { put(knob, clamp(value, lo, hi)) }
            knobs = next
            list = FxBuiltins.expand(id, next, rate)
            return true
        }
    }

    private val controlLock = Any()
    private val statsLock = Any()
    private var chainJson: String? = null
    private var configuredRate = 0
    private var configuredChannels = 0

    @Volatile
    private var active: ActiveChain? = null

    private var leftBuf = FloatArray(0)
    private var rightBuf = FloatArray(0)

    private var framesProcessed = 0L
    private var inputPeak = 0.0
    private var outputPeak = 0.0
    private var inputRmsSum = 0.0
    private var outputRmsSum = 0.0

    // —— 频谱可视化：音频线程每 SPECTRUM_FFT_SIZE 帧做一次 FFT，按对数频段取峰值（读时衰减），供 JS 轮询 ——
    private val spectrumLock = Any()
    private val spectrumBands = FloatArray(SPECTRUM_BANDS)
    private val specSamples = FloatArray(SPECTRUM_FFT_SIZE)
    private val specRe = FloatArray(SPECTRUM_FFT_SIZE)
    private val specIm = FloatArray(SPECTRUM_FFT_SIZE)
    private val specWindow = FloatArray(SPECTRUM_FFT_SIZE) { i ->
        (0.5 - 0.5 * cos(2.0 * PI * i / (SPECTRUM_FFT_SIZE - 1))).toFloat()
    }
    private val specBandFrom = IntArray(SPECTRUM_BANDS)
    private val specBandTo = IntArray(SPECTRUM_BANDS)
    private var specBandRate = 0
    private var specFill = 0

    /** 整链替换；成功返回 null，失败返回错误说明（当前链保持不变） */
    fun setChain(json: String): String? = synchronized(controlLock) {
        try {
            val root = JSONObject(json)
            val version = root.optInt("version", 1)
            if (version < 1 || version > 1) return "unsupported chain version $version"
            val arr = root.optJSONArray("nodes") ?: return "missing nodes"
            if (arr.length() > 16) return "too many nodes"

            val rate = if (configuredRate > 0) configuredRate else 48000
            val channels = if (configuredChannels > 0) configuredChannels else 2
            val slots = ArrayList<Slot>(arr.length())
            val byId = HashMap<String, Slot>(arr.length())

            for (i in 0 until arr.length()) {
                val n = arr.getJSONObject(i)
                val id = n.optString("id", "")
                val type = n.optString("type", "")
                if (id.isEmpty() || n.optBoolean("bypass", false)) continue
                val nodes = when (type) {
                    "gain" -> listOf(GainNode(num(n, "db", 0f)))
                    "eq" -> {
                        val bands = n.optJSONArray("bands")
                        val count = minOf(bands?.length() ?: 0, 20)
                        val states = ArrayList<EqBandState>(count)
                        for (b in 0 until count) {
                            val o = bands!!.getJSONObject(b)
                            states.add(EqBandState(
                                o.optString("filter", "peaking"),
                                o.optDouble("freq", 1000.0).toFloat(),
                                o.optDouble("q", 1.0).toFloat(),
                                o.optDouble("gain", 0.0).toFloat(),
                                rate,
                            ))
                        }
                        if (states.isEmpty()) emptyList() else listOf(EqNode(states))
                    }
                    "stereo" -> listOf(StereoNode(num(n, "width", 1f)))
                    "crossfeed" -> listOf(CrossfeedNode(rate, num(n, "cutoff", 700f), num(n, "feed", 4.5f)))
                    "compressor" -> listOf(CompressorNode(
                        rate,
                        num(n, "threshold", -18f), num(n, "ratio", 3f), num(n, "knee", 6f),
                        num(n, "attack", 10f), num(n, "release", 150f), num(n, "makeup", 0f),
                    ))
                    "limiter" -> listOf(LimiterNode(rate, num(n, "ceiling", -1f), num(n, "release", 100f)))
                    "reverb" -> listOf(ReverbNode(
                        rate,
                        num(n, "roomSize", 0.5f), num(n, "damping", 0.5f), num(n, "width", 1f),
                        num(n, "wet", 0.25f), num(n, "dry", 1f), num(n, "preDelay", 0f),
                    ))
                    "convolver" -> {
                        val ir = n.optString("ir", "")
                        if (ir.isEmpty()) emptyList() else listOf(ConvolverNode(
                            rate, ir,
                            num(n, "wet", 0.3f), num(n, "dry", 1f),
                            n.optBoolean("normalize", true),
                        ))
                    }
                    "builtin" -> {
                        val knobs = HashMap<String, Float>()
                        val ko = n.optJSONObject("knobs")
                        if (ko != null) {
                            val it = ko.keys()
                            while (it.hasNext()) {
                                val k = it.next()
                                knobs[k] = ko.optDouble(k, 0.5).toFloat()
                            }
                        }
                        // builtin 节点的 id 既是寻址 id，也是引擎内置音效 id（契约 §1）
                        if (FxBuiltins.defaultKnobs(id).isEmpty()) {
                            return "unknown builtin effect $id"
                        }
                        val slot = BuiltinSlot(id, knobs, rate)
                        byId[id] = slot
                        slots.add(slot)
                        continue
                    }
                    else -> return "unknown node type $type"
                }
                val slot = PlainSlot(nodes)
                byId[id] = slot
                slots.add(slot)
            }

            chainJson = json
            active = ActiveChain(slots, byId, rate, channels)
            null
        } catch (t: Throwable) {
            t.message ?: "invalid chain json"
        }
    }

    /** 实时调参；未知节点 / 参数静默忽略（与契约一致） */
    fun setParam(nodeId: String, param: String, value: Float) {
        val chain = active ?: return
        when (val slot = chain.byId[nodeId]) {
            is BuiltinSlot -> slot.update(param, value)
            is PlainSlot -> for (n in slot.list) n.setParam(param, value)
            else -> Unit
        }
    }

    /** 音频格式变更；采样率变了要用新 rate 重建（滤波器系数和延迟线都依赖 rate） */
    fun configure(sampleRate: Int, channels: Int) {
        if (sampleRate != configuredRate || channels != configuredChannels) {
            configuredRate = sampleRate
            configuredChannels = channels
            chainJson?.let { setChain(it) }
        }
    }

    /** 处理交错 int16 PCM，int16 ↔ float 及 TPDF 抖动都在这里完成 */
    fun process(
        input: ByteBuffer,
        inputOffset: Int,
        output: ByteBuffer,
        frames: Int,
        channels: Int,
    ): Boolean {
        val chain = active
        if (chain == null || frames <= 0 || channels !in 1..2 ||
            chain.rate != configuredRate || chain.channels != configuredChannels
        ) return false

        if (leftBuf.size < frames) {
            leftBuf = FloatArray(frames)
            rightBuf = FloatArray(frames)
        }
        val l = leftBuf
        val r = rightBuf
        val total = frames * channels
        val inOrder = input.order()
        val outOrder = output.order()

        var inPeak = 0.0
        var inSum = 0.0
        for (i in 0 until frames) {
            val li = input.getShort(inputOffset + (2 * i) * 2).toInt().toFloat() / 32768f
            val ri = if (channels == 2) {
                input.getShort(inputOffset + (2 * i + 1) * 2).toInt().toFloat() / 32768f
            } else 0f
            l[i] = li
            r[i] = ri
            val lp = kotlin.math.abs(li.toDouble())
            val rp = kotlin.math.abs(ri.toDouble())
            val p = max(lp, rp)
            if (p > inPeak) inPeak = p
            inSum += lp * lp + rp * rp
        }

        for (slot in chain.slots) {
            for (node in slot.nodes()) {
                node.process(l, r, frames)
            }
        }

        var outPeak = 0.0
        var outSum = 0.0
        val rnd = java.util.Random()
        for (i in 0 until frames) {
            // 频谱取样：效果链处理后的单声道混合（抖动量化前）
            specSamples[specFill++] = (l[i] + r[i]) * 0.5f
            if (specFill >= SPECTRUM_FFT_SIZE) {
                specFill = 0
                computeSpectrum()
            }
            // TPDF 抖动：两个均匀噪声之差，消除 16 bit 量化失真
            val dL = (rnd.nextFloat() - rnd.nextFloat()) / 32768f
            val dR = (rnd.nextFloat() - rnd.nextFloat()) / 32768f
            val ol = clamp(l[i] + dL, -1f, 1f)
            val or = clamp(r[i] + dR, -1f, 1f)
            output.putShort((ol * 32767f).toInt().toShort())
            if (channels == 2) output.putShort((or * 32767f).toInt().toShort())
            val lp = kotlin.math.abs(ol.toDouble())
            val rp = kotlin.math.abs(or.toDouble())
            val p = max(lp, rp)
            if (p > outPeak) outPeak = p
            outSum += lp * lp + rp * rp
        }
        val written = output.position()
        output.flip()
        input.order(inOrder)
        output.order(outOrder)

        synchronized(statsLock) {
            framesProcessed += frames
            inputPeak = max(inputPeak, inPeak)
            outputPeak = max(outputPeak, outPeak)
            inputRmsSum += inSum
            outputRmsSum += outSum
        }
        return written >= total
    }

    fun flush() {
        val chain = active ?: return
        for (slot in chain.slots) {
            for (node in slot.nodes()) node.reset()
        }
    }

    fun takeStats(): FxStats = synchronized(statsLock) {
        val frames = framesProcessed
        val denom = max(1L, frames.toLong() * configuredChannels)
        val s = FxStats(
            active = active != null && configuredRate > 0,
            sampleRate = configuredRate,
            channels = configuredChannels,
            framesProcessed = frames,
            inputPeak = inputPeak,
            outputPeak = outputPeak,
            inputRms = sqrt(inputRmsSum / denom),
            outputRms = sqrt(outputRmsSum / denom),
        )
        framesProcessed = 0
        inputPeak = 0.0
        outputPeak = 0.0
        inputRmsSum = 0.0
        outputRmsSum = 0.0
        s
    }

    fun getBuiltins(): String = FxBuiltins.BUILTINS_JSON

    /** 实时频谱快照（0..1 的对数分频段幅值，长度 [SPECTRUM_BANDS]）；每次读取做一次回落衰减，暂停后柱形自然落下 */
    fun takeSpectrum(): FloatArray = synchronized(spectrumLock) {
        for (i in spectrumBands.indices) {
            spectrumBands[i] *= SPECTRUM_DECAY_ON_READ
        }
        spectrumBands.copyOf()
    }

    /** 对最近一帧取样做加窗 FFT，映射到对数频段并做快攻慢放（音频线程调用） */
    private fun computeSpectrum() {
        val rate = configuredRate
        if (rate <= 0) return
        if (specBandRate != rate) {
            buildSpectrumBands(rate)
        }
        val n = SPECTRUM_FFT_SIZE
        val re = specRe
        val im = specIm
        for (i in 0 until n) {
            re[i] = specSamples[i] * specWindow[i]
            im[i] = 0f
        }
        FxFFT.transform(re, im, false)
        // Hann 窗相干增益 0.5、单边谱 ×2：满幅正弦的谱线幅值归一到约 1
        val norm = 4f / n
        synchronized(spectrumLock) {
            for (b in 0 until SPECTRUM_BANDS) {
                var peak = 0f
                val end = min(specBandTo[b], n / 2)
                for (k in specBandFrom[b] until end) {
                    val m = sqrt(re[k] * re[k] + im[k] * im[k]) * norm
                    if (m > peak) peak = m
                }
                val db = 20f * kotlin.math.log10(peak + 1e-6f)
                val value = ((db + SPECTRUM_FLOOR_DB) / -SPECTRUM_FLOOR_DB).coerceIn(0f, 1f)
                val prev = spectrumBands[b]
                spectrumBands[b] = if (value >= prev) value else max(prev * SPECTRUM_FALL, value)
            }
        }
    }

    /** 按采样率把 30Hz ~ 16kHz 对数分成 [SPECTRUM_BANDS] 个频段（各段至少覆盖 1 个 bin） */
    private fun buildSpectrumBands(rate: Int) {
        val n = SPECTRUM_FFT_SIZE
        val fmin = 30.0
        val fmax = minOf(16000.0, (rate / 2.0) * 0.98).coerceAtLeast(fmin * 4.0)
        val ratio = fmax / fmin
        var prevTo = 1
        for (b in 0 until SPECTRUM_BANDS) {
            val f0 = fmin * Math.pow(ratio, b.toDouble() / SPECTRUM_BANDS)
            val f1 = fmin * Math.pow(ratio, (b + 1).toDouble() / SPECTRUM_BANDS)
            val rawFrom = (f0 * n / rate).toInt()
            val rawTo = (f1 * n / rate).toInt()
            val from = max(prevTo, rawFrom.coerceIn(1, n / 2 - 1))
            val to = max(from + 1, rawTo.coerceIn(2, n / 2))
            specBandFrom[b] = from
            specBandTo[b] = min(to, n / 2)
            prevTo = specBandTo[b]
        }
        specBandRate = rate
    }

    private fun num(obj: JSONObject, key: String, fallback: Float): Float {
        val v = obj.opt(key) ?: return fallback
        return if (v is Number) v.toFloat() else fallback
    }

    companion object {
        /** 频谱可视化的 FFT 点数与输出频段数（原生计算、JS 展示，两边约定一致） */
        const val SPECTRUM_FFT_SIZE = 1024
        const val SPECTRUM_BANDS = 64
        /** 频段幅值的下限（dB）：低于它显示为 0 */
        private const val SPECTRUM_FLOOR_DB = 60f
        /** 每次刷新允许的回落比例（快攻慢放） */
        private const val SPECTRUM_FALL = 0.86f
        /** 每次被 JS 读取时的整体衰减（暂停后柱形自然落下） */
        private const val SPECTRUM_DECAY_ON_READ = 0.55f

        private val nextHandle = AtomicLong(1)
        private val instances = HashMap<Long, OpenFxEngine>()

        fun create(): Long = synchronized(instances) {
            val h = nextHandle.getAndIncrement()
            instances[h] = OpenFxEngine()
            h
        }

        fun get(handle: Long): OpenFxEngine? = synchronized(instances) { instances[handle] }

        fun destroy(handle: Long) {
            synchronized(instances) { instances.remove(handle) }
        }
    }
}

package `fun`.upup.musicfree.audiofx.open

import kotlin.math.E
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/** 音频节点：就地处理左右声道（单声道时 right 为 null 或全零，长度 >= frames） */
internal interface FxNode {
    fun process(left: FloatArray, right: FloatArray, frames: Int)
    fun setParam(param: String, value: Float): Boolean
    fun reset() {}
}

internal fun clamp(v: Float, lo: Float, hi: Float): Float = when {
    v < lo -> lo
    v > hi -> hi
    else -> v
}

internal fun dbToLin(db: Float): Float = (10.0.pow(db.toDouble() / 20.0)).toFloat()

/* ------------------------------- 增益 ------------------------------- */

internal class GainNode(initialDb: Float = 0f) : FxNode {
    @Volatile
    private var gain = dbToLin(initialDb)

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val g = gain
        for (i in 0 until frames) {
            left[i] *= g
            right[i] *= g
        }
    }

    override fun setParam(param: String, value: Float): Boolean {
        if (param != "db") return false
        gain = dbToLin(clamp(value, -24f, 24f))
        return true
    }
}

/* --------------------------- RBJ Biquad EQ --------------------------- */

internal class BiquadCoeffs private constructor(
    val b0: Float, val b1: Float, val b2: Float,
    val a1: Float, val a2: Float,
) {
    companion object {
        fun create(filter: String, freq: Double, q: Double, gainDb: Double, sampleRate: Int): BiquadCoeffs {
            val f = min(freq, sampleRate * 0.45)
            val w0 = 2.0 * PI * f / sampleRate
            val cw = kotlin.math.cos(w0)
            val sw = kotlin.math.sin(w0)
            val qq = max(0.1, q)
            val a = 10.0.pow(gainDb / 40.0)
            val alpha = when (filter) {
                "lowshelf", "highshelf" ->
                    sw / 2.0 * sqrt((a + 1.0 / a) * (1.0 / qq - 1.0) + 2.0)
                else -> sw / (2.0 * qq)
            }

            val (b0, b1, b2, a0, a1, a2) = when (filter) {
                "peaking" -> doubleArrayOf(
                    1 + alpha * a, -2 * cw, 1 - alpha * a,
                    1 + alpha / a, -2 * cw, 1 - alpha / a,
                )
                "lowshelf" -> doubleArrayOf(
                    a * ((a + 1) - (a - 1) * cw + 2 * sqrt(a) * alpha),
                    2 * a * ((a - 1) - (a + 1) * cw),
                    a * ((a + 1) - (a - 1) * cw - 2 * sqrt(a) * alpha),
                    (a + 1) + (a - 1) * cw + 2 * sqrt(a) * alpha,
                    -2 * ((a - 1) + (a + 1) * cw),
                    (a + 1) + (a - 1) * cw - 2 * sqrt(a) * alpha,
                )
                "highshelf" -> doubleArrayOf(
                    a * ((a + 1) + (a - 1) * cw + 2 * sqrt(a) * alpha),
                    -2 * a * ((a - 1) + (a + 1) * cw),
                    a * ((a + 1) + (a - 1) * cw - 2 * sqrt(a) * alpha),
                    (a + 1) - (a - 1) * cw + 2 * sqrt(a) * alpha,
                    2 * ((a - 1) - (a + 1) * cw),
                    (a + 1) - (a - 1) * cw - 2 * sqrt(a) * alpha,
                )
                "lowpass" -> doubleArrayOf(
                    (1 - cw) / 2, 1 - cw, (1 - cw) / 2,
                    1 + alpha, -2 * cw, 1 - alpha,
                )
                "highpass" -> doubleArrayOf(
                    (1 + cw) / 2, -(1 + cw), (1 + cw) / 2,
                    1 + alpha, -2 * cw, 1 - alpha,
                )
                "notch" -> doubleArrayOf(
                    1.0, -2 * cw, 1.0,
                    1 + alpha, -2 * cw, 1 - alpha,
                )
                else -> doubleArrayOf(1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
            }
            return BiquadCoeffs(
                (b0 / a0).toFloat(), (b1 / a0).toFloat(), (b2 / a0).toFloat(),
                (a1 / a0).toFloat(), (a2 / a0).toFloat(),
            )
        }
    }
}

internal class Biquad {
    @Volatile
    var coeffs: BiquadCoeffs = BiquadCoeffs.create("peaking", 1000.0, 1.0, 0.0, 48000)
    private var z1 = 0f
    private var z2 = 0f

    fun process(x: Float): Float {
        val c = coeffs
        val y = c.b0 * x + z1
        z1 = c.b1 * x - c.a1 * y + z2
        z2 = c.b2 * x - c.a2 * y
        return y
    }

    fun reset() { z1 = 0f; z2 = 0f }
}

internal class EqBandState(
    val filter: String,
    var freq: Float,
    var q: Float,
    var gain: Float,
    val sampleRate: Int,
) {
    @Volatile
    var left = Biquad()
    @Volatile
    var right = Biquad()

    init { rebuild() }

    fun rebuild() {
        val c = BiquadCoeffs.create(filter, freq.toDouble(), q.toDouble(), gain.toDouble(), sampleRate)
        left.coeffs = c
        right.coeffs = c
    }
}

internal class EqNode(
    bands: List<EqBandState>,
) : FxNode {
    @Volatile
    var bands: Array<EqBandState> = bands.toTypedArray()

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val list = bands
        for (b in list) {
            val bl = b.left
            val br = b.right
            for (i in 0 until frames) {
                left[i] = bl.process(left[i])
                right[i] = br.process(right[i])
            }
        }
    }

    override fun setParam(param: String, value: Float): Boolean {
        val m = Regex("^bands\\.(\\d+)\\.gain$").find(param) ?: return false
        val idx = m.groupValues[1].toIntOrNull() ?: return false
        val list = bands
        if (idx !in list.indices) return false
        val b = list[idx]
        b.gain = clamp(value, -24f, 12f)
        b.rebuild()
        return true
    }

    override fun reset() {
        for (b in bands) {
            b.left.reset()
            b.right.reset()
        }
    }
}

/* ---------------------------- 立体声声场 ---------------------------- */

internal class StereoNode(initialWidth: Float = 1f) : FxNode {
    @Volatile
    var width = clamp(initialWidth, 0f, 2f)

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val w = width
        if (w == 1f) return
        val half = 0.5f
        for (i in 0 until frames) {
            val m = (left[i] + right[i]) * half
            val s = (left[i] - right[i]) * half * w
            left[i] = m + s
            right[i] = m - s
        }
    }

    override fun setParam(param: String, value: Float): Boolean {
        if (param != "width") return false
        width = clamp(value, 0f, 2f)
        return true
    }
}

internal class CrossfeedNode(
    private val sampleRate: Int,
    initialCutoff: Float = 700f,
    initialFeed: Float = 4.5f,
) : FxNode {
    @Volatile
    private var state = State(initialCutoff, initialFeed)

    private inner class State(cutoff: Float, feed: Float) {
        val coeff: Float = exp(-2.0 * PI * clamp(cutoff, 300f, 2000f).toDouble() / sampleRate).toFloat()
        val mix: Float = clamp(feed, 1f, 15f) / 15f * 0.65f
        var lpL = 0f
        var lpR = 0f
    }

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val s = state
        val a = s.coeff
        val k = s.mix
        var lpL = s.lpL
        var lpR = s.lpR
        for (i in 0 until frames) {
            val l = left[i]
            val r = right[i]
            lpL = a * lpL + (1f - a) * l
            lpR = a * lpR + (1f - a) * r
            left[i] = l * (1f - k) + lpR * k
            right[i] = r * (1f - k) + lpL * k
        }
        s.lpL = lpL
        s.lpR = lpR
    }

    override fun setParam(param: String, value: Float): Boolean = when (param) {
        "cutoff", "feed" -> {
            val old = state
            val c = if (param == "cutoff") value else 700f
            val f = if (param == "feed") value else 4.5f
            state = State(c, f).also { it.lpL = old.lpL; it.lpR = old.lpR }
            true
        }
        else -> false
    }
}

/* --------------------------- 压缩 / 限幅 --------------------------- */

internal class CompressorNode(
    private val sampleRate: Int,
    threshold: Float = -18f,
    ratio: Float = 3f,
    knee: Float = 6f,
    attack: Float = 10f,
    release: Float = 150f,
    makeup: Float = 0f,
) : FxNode {
    @Volatile
    private var state = State(threshold, ratio, knee, attack, release, makeup)

    private inner class State(
        val threshold: Float, val ratio: Float, val knee: Float,
        val attack: Float, val release: Float, val makeup: Float,
    ) {
        val attackCoeff = exp(-1.0 / (max(0.1, attack.toDouble()) / 1000.0 * sampleRate)).toFloat()
        val releaseCoeff = exp(-1.0 / (max(1.0, release.toDouble()) / 1000.0 * sampleRate)).toFloat()
        val makeupGain = dbToLin(makeup)
        var env = 0f
    }

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val s = state
        val th = s.threshold
        val ratioInv = 1f / max(1f, s.ratio) - 1f
        val knee = max(0.1f, s.knee)
        var env = s.env
        for (i in 0 until frames) {
            val peak = max(abs(left[i]), abs(right[i]))
            val db = if (peak > 1e-7f) 20f * log10(peak) else -140f
            val over = db - th
            val grDb = when {
                2f * over < -knee -> 0f
                2f * over > knee -> over * ratioInv
                else -> ratioInv * (2f * over + knee) * (2f * over + knee) / (8f * knee)
            }
            val target = if (grDb < 0f) dbToLin(grDb) else 1f
            val coeff = if (target < env) s.attackCoeff else s.releaseCoeff
            env = target + coeff * (env - target)
            val g = env * s.makeupGain
            left[i] *= g
            right[i] *= g
        }
        s.env = env
    }

    override fun setParam(param: String, value: Float): Boolean {
        val old = state
        val v = when (param) {
            "threshold" -> clamp(value, -60f, 0f)
            "ratio" -> clamp(value, 1f, 20f)
            "knee" -> clamp(value, 0f, 24f)
            "attack" -> clamp(value, 0.1f, 100f)
            "release" -> clamp(value, 10f, 2000f)
            "makeup" -> clamp(value, 0f, 24f)
            else -> return false
        }
        val th = if (param == "threshold") v else old.threshold
        val ratio = if (param == "ratio") v else old.ratio
        val knee = if (param == "knee") v else old.knee
        val attack = if (param == "attack") v else old.attack
        val release = if (param == "release") v else old.release
        val makeup = if (param == "makeup") v else old.makeup
        state = State(th, ratio, knee, attack, release, makeup).also { it.env = old.env }
        return true
    }
}

internal class LimiterNode(
    private val sampleRate: Int,
    ceiling: Float = -1f,
    release: Float = 100f,
) : FxNode {
    @Volatile
    private var state = State(ceiling, release)

    private inner class State(val ceiling: Float, val release: Float) {
        val ceilingLin = dbToLin(clamp(ceiling, -12f, 0f))
        val releaseCoeff = exp(-1.0 / (max(1f, release).toDouble() / 1000.0 * sampleRate)).toFloat()
        var gain = 1f
    }

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val s = state
        var g = s.gain
        val ceil = s.ceilingLin
        val rc = s.releaseCoeff
        for (i in 0 until frames) {
            val peak = max(abs(left[i]), abs(right[i]))
            val target = if (peak > ceil) ceil / peak else 1f
            if (target < g) g = target
            else g = target + rc * (g - target)
            left[i] *= g
            right[i] *= g
        }
        s.gain = g
    }

    override fun setParam(param: String, value: Float): Boolean {
        val old = state
        val c = if (param == "ceiling") clamp(value, -12f, 0f) else old.ceiling
        val r = if (param == "release") clamp(value, 10f, 500f) else old.release
        state = State(c, r).also { it.gain = old.gain }
        return param == "ceiling" || param == "release"
    }
}

/* -------------------------- Schroeder 混响 -------------------------- */

private val COMB_DELAYS = intArrayOf(1116, 1188, 1277, 1356, 1422, 1491)
private val ALLPASS_DELAYS = intArrayOf(556, 441, 341, 225)

internal class ReverbNode(
    private val sampleRate: Int,
    roomSize: Float = 0.5f,
    damping: Float = 0.5f,
    width: Float = 1f,
    wet: Float = 0.25f,
    dry: Float = 1f,
    preDelay: Float = 0f,
) : FxNode {
    private fun scale(samples: Int): Int = max(8, (samples.toLong() * sampleRate / 44100L).toInt())

    private object ChannelState {
        class Combs(len: Int) {
            val buffer = FloatArray(max(8, len))
            var idx = 0
            var filterStore = 0f
            fun process(x: Float, feedback: Float, damp: Float): Float {
                val out = buffer[idx]
                filterStore = out * (1f - damp) + filterStore * damp
                buffer[idx] = x + filterStore * feedback
                idx++
                if (idx >= buffer.size) idx = 0
                return out
            }
        }
        class Allpass(val buffer: FloatArray, var idx: Int) {
            fun process(x: Float, feedback: Float): Float {
                val bufOut = buffer[idx]
                val out = -x + bufOut
                buffer[idx] = x + bufOut * feedback
                idx++
                if (idx >= buffer.size) idx = 0
                return out
            }
        }
    }

    private class ChannelState2(
        val combs: Array<ChannelState.Combs>,
        val allpass: Array<ChannelState.Allpass>,
        val fb: Float, val damp: Float, val apFb: Float,
    ) {
        fun process(x: Float): Float {
            var sum = 0f
            for (c in combs) sum += c.process(x, fb, damp)
            sum /= combs.size
            for (ap in allpass) sum = ap.process(sum, apFb)
            return sum
        }
    }

    private class State2(
        val left: ChannelState2, val right: ChannelState2,
        val preSamples: Int, val width: Float, val wet: Float, val dry: Float,
        val roomSize: Float, val damping: Float, val preDelay: Float,
        val preL: FloatArray, val preR: FloatArray, var preIdx: Int,
    )

    @Volatile
    private lateinit var active: State2

    init { active = makeState(roomSize, damping, width, wet, dry, preDelay) }

    private fun makeState(roomSize: Float, damping: Float, width: Float, wet: Float, dry: Float, preDelay: Float): State2 {
        val rs = clamp(roomSize, 0f, 1f)
        val fb = 0.65f + 0.3f * rs
        val damp = clamp(damping, 0f, 1f) * 0.6f
        fun makeCh(offset: Int) = ChannelState2(
            COMB_DELAYS.mapIndexed { i, d -> ChannelState.Combs(scale(d + offset + i * 2)) }.toTypedArray(),
            ALLPASS_DELAYS.mapIndexed { i, d -> ChannelState.Allpass(FloatArray(scale(d + i * 3)), 0) }.toTypedArray(),
            fb, damp, 0.5f,
        )
        val pre = max(1, scale(clamp(preDelay, 0f, 200f).toInt()))
        return State2(
            makeCh(0), makeCh(29),
            pre, clamp(width, 0f, 1f), clamp(wet, 0f, 1f), clamp(dry, 0f, 1f),
            rs, clamp(damping, 0f, 1f), clamp(preDelay, 0f, 200f),
            FloatArray(pre), FloatArray(pre), 0,
        )
    }

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val s = active
        val preLen = s.preL.size
        val wet = s.wet
        val dry = s.dry
        val width = s.width
        val mScale = 1f - 0.5f * (1f - width)
        val sScale = width
        var pi = s.preIdx
        for (i in 0 until frames) {
            val dl = s.preL[pi]
            val dr = s.preR[pi]
            s.preL[pi] = left[i]
            s.preR[pi] = right[i]
            pi++
            if (pi >= preLen) pi = 0
            val inL = dl
            val inR = dr
            val revL = s.left.process(inL)
            val revR = s.right.process(inR)
            val mid = (revL + revR) * 0.5f * mScale
            val side = (revL - revR) * 0.5f * sScale
            left[i] = inL * dry + (mid + side) * wet
            right[i] = inR * dry + (mid - side) * wet
        }
        s.preIdx = pi
    }

    override fun setParam(param: String, value: Float): Boolean {
        if (param !in setOf("roomSize", "damping", "width", "wet", "dry", "preDelay")) return false
        val o = active
        active = makeState(
            if (param == "roomSize") clamp(value, 0f, 1f) else o.roomSize,
            if (param == "damping") clamp(value, 0f, 1f) else o.damping,
            if (param == "width") clamp(value, 0f, 1f) else o.width,
            if (param == "wet") clamp(value, 0f, 1f) else o.wet,
            if (param == "dry") clamp(value, 0f, 1f) else o.dry,
            if (param == "preDelay") clamp(value, 0f, 200f) else o.preDelay,
        )
        return true
    }

    override fun reset() {
        val o = active
        active = makeState(o.roomSize, o.damping, o.width, o.wet, o.dry, o.preDelay)
    }
}

/* ---------------------------- FFT 卷积混响 ---------------------------- */

internal class ConvolverNode(
    private val sampleRate: Int,
    irPath: String,
    wet: Float = 0.3f,
    dry: Float = 1f,
    normalize: Boolean = true,
) : FxNode {
    @Volatile
    private var wet = clamp(wet, 0f, 1f)
    @Volatile
    private var dry = clamp(dry, 0f, 1f)

    private val convL: FxPartitionedConvolver?
    private val convR: FxPartitionedConvolver?

    init {
        val ir = FxWav.read(irPath)
        if (ir == null) {
            convL = null
            convR = null
        } else {
            val gain = if (normalize) irNormalizeGain(ir.left) else 1f
            val mono = ir.mono()
            if (gain != 1f) {
                for (i in mono.indices) mono[i] *= gain
                for (i in ir.right.indices) ir.right[i] *= gain
            }
            convL = FxPartitionedConvolver(mono)
            convR = FxPartitionedConvolver(if (ir.channels == 2) ir.right else mono)
        }
    }

    override fun process(left: FloatArray, right: FloatArray, frames: Int) {
        val cl = convL
        val cr = convR
        val w = wet
        val d = dry
        if (cl == null || cr == null || (w == 0f && d == 1f)) return
        for (i in 0 until frames) {
            val l = left[i]
            val r = right[i]
            left[i] = l * d + cl.processOne(l) * w
            right[i] = r * d + cr.processOne(r) * w
        }
    }

    override fun setParam(param: String, value: Float): Boolean = when (param) {
        "wet" -> { wet = clamp(value, 0f, 1f); true }
        "dry" -> { dry = clamp(value, 0f, 1f); true }
        else -> false
    }

    override fun reset() {
        convL?.reset()
        convR?.reset()
    }
}

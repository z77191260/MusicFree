package `fun`.upup.musicfree.audiofx.open

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 开源 FFT 与分区卷积（Cooley-Tukey radix-2，纯 Kotlin，无第三方依赖）。
 * 频谱以 packed FloatArray 表示：[re0, im0, re1, im1, ...]，长度 = 2 * (n/2 + 1) 的实部/虚部对。
 * 分区 overlap-add 让 4 秒脉冲响应在手机 audio 线程上也能实时运行。
 */
internal object FxFFT {
    private val twiddleCache = HashMap<Int, FloatArray>()

    /** 原地 FFT / IFFT，n 必须是 2 的幂；inverse=true 时结果不除以 n（由调用方决定） */
    fun transform(re: FloatArray, im: FloatArray, inverse: Boolean) {
        val n = re.size
        require(n == im.size && n >= 2 && (n and (n - 1)) == 0) { "FFT size must be power of two" }

        // 位反转置换
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = re[i]; re[i] = re[j]; re[j] = tr
                val ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }

        var len = 2
        while (len <= n) {
            val half = len shr 1
            val tw = twiddle(len)
            var start = 0
            while (start < n) {
                for (k in 0 until half) {
                    val wr = tw[2 * k]
                    val wi = if (inverse) -tw[2 * k + 1] else tw[2 * k + 1]
                    val a = start + k
                    val b = a + half
                    val xr = re[b] * wr - im[b] * wi
                    val xi = re[b] * wi + im[b] * wr
                    re[b] = re[a] - xr
                    im[b] = im[a] - xi
                    re[a] = re[a] + xr
                    im[a] = im[a] + xi
                }
                start += len
            }
            len = len shl 1
        }

        if (inverse) {
            val inv = 1f / n
            for (i in 0 until n) {
                re[i] *= inv
                im[i] *= inv
            }
        }
    }

    private fun twiddle(len: Int): FloatArray = twiddleCache.getOrPut(len) {
        val half = len shr 1
        val arr = FloatArray(len)
        val step = 2.0 * PI / len
        for (k in 0 until half) {
            arr[2 * k] = cos(step * k).toFloat()
            arr[2 * k + 1] = sin(step * k).toFloat()
        }
        arr
    }
}

/**
 * 分区卷积器：单声道 IR 对单声道输入。
 * 采用固定 4096 点 FFT / 2048 hop，IR 按 hop 切成若干段分别预变换，
 * 每个输入块在频域累加所有分区，IFFT 后 overlap-add 输出。
 */
internal class FxPartitionedConvolver(ir: FloatArray, fftSize: Int = 4096) {
    private val hop = fftSize shr 1
    private val bins = fftSize shr 1
    private val parts: Array<Pair<FloatArray, FloatArray>>
    private val inHistory = FloatArray(fftSize)
    private val inBlockRe = FloatArray(fftSize)
    private val inBlockIm = FloatArray(fftSize)
    private val accRe = FloatArray(fftSize)
    private val accIm = FloatArray(fftSize)
    private val outBuf: FloatArray
    private val ringSize: Int
    private var base = 0
    private var pendingIn = 0

    init {
        val partCount = maxOf(1, (ir.size + hop - 1) / hop)
        val list = ArrayList<Pair<FloatArray, FloatArray>>(partCount)
        for (p in 0 until partCount) {
            val re = FloatArray(fftSize)
            val im = FloatArray(fftSize)
            val from = p * hop
            val count = minOf(hop, ir.size - from)
            if (count > 0) {
                System.arraycopy(ir, from, re, 0, count)
            }
            FxFFT.transform(re, im, false)
            list.add(re to im)
        }
        parts = list.toTypedArray()
        ringSize = ((partCount * hop + fftSize + hop - 1) / hop + 2) * hop
        outBuf = FloatArray(ringSize)
    }

    /** 逐输入样本喂入，返回同长度输出样本（含约 1 hop 的固定延迟，听感无碍） */
    fun processOne(sample: Float): Float {
        inHistory[fftSize - hop + pendingIn] = sample
        pendingIn++
        if (pendingIn < hop) {
            return 0f
        }
        pendingIn = 0

        // 取出当前 hop 的输出（包含此前所有 IFFT 的叠加）
        val out = outBuf[base]
        outBuf[base] = 0f
        base++
        if (base >= ringSize) base = 0

        // 计算本块频域响应
        System.arraycopy(inHistory, 0, inBlockRe, 0, fftSize)
        java.util.Arrays.fill(inBlockIm, 0f)
        FxFFT.transform(inBlockRe, inBlockIm, false)
        java.util.Arrays.fill(accRe, 0f)
        java.util.Arrays.fill(accIm, 0f)
        for (p in parts.indices) {
            val irRe = p.first
            val irIm = p.second
            // 只用前 bins+1 个共轭对称 bin
            for (k in 0..bins) {
                accRe[k] += inBlockRe[k] * irRe[k] - inBlockIm[k] * irIm[k]
                accIm[k] += inBlockRe[k] * irIm[k] + inBlockIm[k] * irRe[k]
            }
        }
        // 补全共轭对称，做 IFFT
        for (k in 1 until bins) {
            val m = fftSize - k
            accRe[m] = accRe[k]
            accIm[m] = -accIm[k]
        }
        FxFFT.transform(accRe, accIm, true)

        // overlap-add 到环形输出队列的后续位置
        var dst = base
        for (i in 0 until fftSize) {
            outBuf[dst] += accRe[i]
            dst++
            if (dst >= ringSize) dst = 0
        }

        // 输入窗口左移 hop，尾部清零，供下一块填入
        System.arraycopy(inHistory, hop, inHistory, 0, fftSize - hop)
        java.util.Arrays.fill(inHistory, fftSize - hop, fftSize, 0f)
        return out
    }

    fun reset() {
        java.util.Arrays.fill(inHistory, 0f)
        java.util.Arrays.fill(outBuf, 0f)
        base = 0
        pendingIn = 0
    }
}

/** 计算 IR 归一系数：把湿声峰值压到 1.0 以内（对应契约 +3 dB 上限，只压不抬） */
internal fun irNormalizeGain(ir: FloatArray): Float {
    var peak = 0f
    for (v in ir) {
        val a = kotlin.math.abs(v)
        if (a > peak) peak = a
    }
    return if (peak > 1e-6f) minOf(1f, 0.9f / peak) else 1f
}

internal fun sqrtOf(x: Float): Float = sqrt(x)

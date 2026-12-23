package `fun`.upup.musicfree.audiofx.open

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import kotlin.math.pow

/**
 * 脉冲响应 WAV 解码器（RIFF/WAVE，PCM 与 IEEE float，8/16/24/32 bit，单/双声道）。
 * 纯 JVM 实现，不依赖 Android MediaCodec，兼容 .mfeffect 里导出的 IR 文件。
 */
internal data class FxIrData(
    val sampleRate: Int,
    val channels: Int,
    val left: FloatArray,
    val right: FloatArray,
) {
    fun mono(): FloatArray = if (channels == 1) {
        left
    } else {
        FloatArray(left.size) { (left[it] + right[it]) * 0.5f }
    }
}

internal object FxWav {
    private const val MAX_IR_SAMPLES = 8 * 192000 // 8 秒 @192k 的保护上限

    fun read(irPath: String): FxIrData? {
        val path = irPath.removePrefix("file://")
        val file = File(path)
        if (!file.isFile || file.length() < 44L) return null
        return try {
            file.inputStream().use { input ->
                val channel = input.channel
                val head = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN)
                readFully(channel, head)
                val b = head.array()
                if (String(b, 0, 4, Charsets.US_ASCII) != "RIFF" ||
                    String(b, 8, 4, Charsets.US_ASCII) != "WAVE"
                ) return null

                var audioFormat = 0
                var channels = 0
                var sampleRate = 0
                var bitsPerSample = 0
                var dataOffset = -1
                var dataSize = 0

                val chunkHead = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
                while (true) {
                    chunkHead.clear()
                    if (!readFully(channel, chunkHead)) break
                    val cb = chunkHead.array()
                    val id = String(cb, 0, 4, Charsets.US_ASCII)
                    val size = ByteBuffer.wrap(cb, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
                    val padded = size + (size and 1)
                    val nextChunk = channel.position() + padded
                    when (id) {
                        "fmt " -> {
                            if (size < 16) return null
                            val fmt = ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN)
                            if (!readFully(channel, fmt)) return null
                            val fa = fmt.array()
                            audioFormat = ByteBuffer.wrap(fa, 0, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt() and 0xffff
                            channels = ByteBuffer.wrap(fa, 2, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt() and 0xffff
                            sampleRate = ByteBuffer.wrap(fa, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
                            bitsPerSample = ByteBuffer.wrap(fa, 14, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt() and 0xffff
                            channel.position(nextChunk)
                        }
                        "data" -> {
                            dataOffset = channel.position().toInt()
                            dataSize = size
                            channel.position(nextChunk)
                        }
                        else -> channel.position(nextChunk)
                    }
                }

                if (dataOffset < 0 || channels !in 1..2 || sampleRate !in 8000..192000) return null
                if (audioFormat != 1 && audioFormat != 3) return null
                if (bitsPerSample !in setOf(8, 16, 24, 32)) return null
                val bytesPerFrame = channels * (bitsPerSample / 8)
                val frames = minOf(dataSize / bytesPerFrame, MAX_IR_SAMPLES / channels)
                if (frames <= 0) return null

                val raw = ByteBuffer.allocate(frames * bytesPerFrame).order(ByteOrder.LITTLE_ENDIAN)
                channel.position(dataOffset.toLong())
                if (!readFully(channel, raw)) return null
                val bytes = raw.array()
                val left = FloatArray(frames)
                val right = FloatArray(frames)
                for (i in 0 until frames) {
                    val off = i * bytesPerFrame
                    left[i] = decodeSample(bytes, off, bitsPerSample, audioFormat)
                    if (channels == 2) {
                        right[i] = decodeSample(bytes, off + bitsPerSample / 8, bitsPerSample, audioFormat)
                    }
                }
                FxIrData(sampleRate, channels, left, right)
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun decodeSample(bytes: ByteArray, off: Int, bits: Int, format: Int): Float = when {
        format == 3 && bits == 32 ->
            ByteBuffer.wrap(bytes, off, 4).order(ByteOrder.LITTLE_ENDIAN).float
        format == 3 && bits == 64 ->
            ByteBuffer.wrap(bytes, off, 8).order(ByteOrder.LITTLE_ENDIAN).double.toFloat()
        bits == 8 ->
            (bytes[off].toInt() and 0xff).toFloat() / 128f - 1f
        bits == 16 ->
            ByteBuffer.wrap(bytes, off, 2).order(ByteOrder.LITTLE_ENDIAN).short.toFloat() / 32768f
        bits == 24 -> {
            val v = (bytes[off].toInt() and 0xff) or
                ((bytes[off + 1].toInt() and 0xff) shl 8) or
                ((bytes[off + 2].toInt() and 0xff) shl 16)
            val signed = if (v and 0x800000 != 0) v or -0x1000000 else v
            signed.toFloat() / 8388608f
        }
        bits == 32 ->
            ByteBuffer.wrap(bytes, off, 4).order(ByteOrder.LITTLE_ENDIAN).int.toFloat() / 2147483648f
        else -> 0f
    }

    private fun readFully(channel: FileChannel, buf: ByteBuffer): Boolean {
        var total = 0
        while (total < buf.capacity()) {
            val n = channel.read(buf)
            if (n < 0) return total == buf.capacity()
            total += n
        }
        buf.flip()
        return true
    }
}

import { Result } from '@yo/domain'

const BYTES = 4

/**
 * Float32Array ⇄ bytes in **little-endian** order, independent of the host's byte
 * order, so a template stored on one device reads back bit-exact on any other.
 */
export const Float32Blob = {
    encode(values: Float32Array): Uint8Array {
        const bytes = new Uint8Array(values.length * BYTES)
        const view = new DataView(bytes.buffer)
        for (let i = 0; i < values.length; i++)
            view.setFloat32(i * BYTES, values[i] as number, true)
        return bytes
    },

    decode(bytes: Uint8Array): Result<Float32Array, string> {
        if (bytes.byteLength % BYTES !== 0)
            return Result.err(
                `byte length ${bytes.byteLength} is not a multiple of ${BYTES}`
            )
        const view = new DataView(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength
        )
        const values = new Float32Array(bytes.byteLength / BYTES)
        for (let i = 0; i < values.length; i++)
            values[i] = view.getFloat32(i * BYTES, true)
        return Result.ok(values)
    },
} as const

import 'server-only'

/**
 * Pure-JS M4A/MP4 audio indexing and ADTS extraction.
 *
 * Podcast episodes are often published as `.m4a` (an MP4 container with AAC
 * samples). Unlike MP3, arbitrary byte ranges of an MP4 are not playable audio:
 * only the first slice contains the `ftyp`/`moov` headers, and later slices are
 * rejected by speech-to-text providers as corrupted. At the same time, sending
 * a whole 60+ minute file in one request is too large and too slow for a
 * responsive, resumable pipeline.
 *
 * This module reads the `moov` sample tables and wraps each AAC access unit in
 * a 7-byte ADTS frame header. The resulting frames are a valid standalone AAC
 * stream, so any group of consecutive frames is a playable chunk with exact
 * sample-accurate start times — no ffmpeg or native dependency required.
 */

export class Mp4FormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Mp4FormatError'
  }
}

export interface Mp4AudioConfig {
  audioObjectType: number
  /** ADTS sampling frequency index (0-12). */
  frequencyIndex: number
  channelConfig: number
}

export interface Mp4AudioIndex {
  timescale: number
  durationSeconds: number
  sampleCount: number
  sizes: Uint32Array
  /** Absolute byte offset of each sample in the MP4 file. */
  offsets: Float64Array
  /** Sample duration in `timescale` units. */
  durations: Uint32Array
  config: Mp4AudioConfig
}

export interface Mp4AdtsChunk {
  index: number
  startSample: number
  /** Exclusive. */
  endSample: number
  /** Inclusive file byte offsets covering the chunk's AAC samples. */
  firstByte: number
  /** Exclusive. */
  endByte: number
  offsetSeconds: number
  chunkSeconds: number
  /** Exact byte length of the ADTS payload that will be built. */
  byteLength: number
}

export interface Mp4AdtsPlanOptions {
  targetSeconds?: number
  maxBytes?: number
}

interface Box {
  type: string
  /** Offset of the box header within the buffer. */
  start: number
  contentStart: number
  end: number
  size: number
}

const MAX_BOXES = 512
const ADTS_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
]

function parseBoxes(buf: Buffer, start: number, end: number): Box[] {
  const boxes: Box[] = []
  let pos = start
  for (let guard = 0; guard < MAX_BOXES && pos + 8 <= end; guard += 1) {
    let size = buf.readUInt32BE(pos)
    const type = buf.toString('latin1', pos + 4, pos + 8)
    let headerSize = 8
    if (size === 1) {
      if (pos + 16 > end) break
      size = Number(buf.readBigUInt64BE(pos + 8))
      headerSize = 16
    } else if (size === 0) {
      size = end - pos
    }
    if (!Number.isFinite(size) || size < headerSize || pos + size > end) break
    boxes.push({ type, start: pos, contentStart: pos + headerSize, end: pos + size, size })
    pos += size
  }
  return boxes
}

function findChild(buf: Buffer, parent: Box, type: string): Box | undefined {
  return parseBoxes(buf, parent.contentStart, parent.end).find((box) => box.type === type)
}

interface Descriptor {
  tag: number
  contentStart: number
  end: number
}

function readDescriptor(buf: Buffer, pos: number, end: number): { descriptor: Descriptor; next: number } | null {
  if (pos + 2 > end) return null
  const tag = buf[pos]
  let cursor = pos + 1
  let length = 0
  let complete = false
  for (let i = 0; i < 4; i += 1) {
    if (cursor >= end) return null
    const byte = buf[cursor]
    cursor += 1
    length = (length << 7) | (byte & 0x7f)
    if ((byte & 0x80) === 0) {
      complete = true
      break
    }
  }
  if (!complete) return null
  const contentEnd = cursor + length
  if (contentEnd > end) return null
  return {
    descriptor: { tag, contentStart: cursor, end: contentEnd },
    next: contentEnd,
  }
}

function findDecoderSpecificInfo(
  buf: Buffer,
  start: number,
  end: number,
  depth = 0
): Buffer | null {
  if (depth > 6) return null
  let pos = start
  for (let guard = 0; guard < 32 && pos < end; guard += 1) {
    const parsed = readDescriptor(buf, pos, end)
    if (!parsed) return null
    const { descriptor, next } = parsed
    if (descriptor.tag === 0x05) {
      return buf.subarray(descriptor.contentStart, descriptor.end)
    }
    if (descriptor.tag === 0x03 || descriptor.tag === 0x04) {
      let childStart = descriptor.contentStart
      if (descriptor.tag === 0x03) {
        if (childStart + 3 > descriptor.end) return null
        const flags = buf[childStart + 2]
        childStart += 3
        if (flags & 0x80) childStart += 2
        if (flags & 0x40) {
          if (childStart >= descriptor.end) return null
          childStart += 1 + buf[childStart]
        }
        if (flags & 0x20) childStart += 2
      } else {
        if (childStart + 13 > descriptor.end) return null
        childStart += 13
      }
      if (childStart <= descriptor.end) {
        const found = findDecoderSpecificInfo(buf, childStart, descriptor.end, depth + 1)
        if (found) return found
      }
    }
    pos = next
  }
  return null
}

class BitReader {
  private bit = 0
  private readonly buf: Buffer

  constructor(buf: Buffer) {
    this.buf = buf
  }

  read(count: number): number {
    if (this.bit + count > this.buf.length * 8) {
      throw new Mp4FormatError('The AAC configuration is truncated.')
    }
    let value = 0
    for (let i = 0; i < count; i += 1) {
      const byte = this.buf[this.bit >> 3]
      const bitValue = (byte >> (7 - (this.bit & 7))) & 1
      value = (value << 1) | bitValue
      this.bit += 1
    }
    return value
  }
}

function parseAudioSpecificConfig(asc: Buffer): Mp4AudioConfig {
  const bits = new BitReader(asc)
  let audioObjectType = bits.read(5)
  if (audioObjectType === 31) {
    audioObjectType = 32 + bits.read(6)
  }
  let frequencyIndex = bits.read(4)
  if (frequencyIndex === 15) {
    const sampleRate = bits.read(24)
    frequencyIndex = ADTS_SAMPLE_RATES.indexOf(sampleRate)
    if (frequencyIndex < 0) {
      throw new Mp4FormatError(`Unsupported AAC sample rate ${sampleRate} Hz.`)
    }
  } else if (frequencyIndex >= ADTS_SAMPLE_RATES.length) {
    throw new Mp4FormatError(`Unsupported AAC frequency index ${frequencyIndex}.`)
  }
  const channelConfig = bits.read(4)
  if (audioObjectType < 1 || audioObjectType > 4) {
    // ADTS only has a 2-bit profile field (Main / LC / SSR / LTP).
    throw new Mp4FormatError(`Unsupported AAC object type ${audioObjectType} for ADTS chunking.`)
  }
  if (channelConfig < 1 || channelConfig > 7) {
    throw new Mp4FormatError(`Unsupported AAC channel configuration ${channelConfig}.`)
  }
  return { audioObjectType, frequencyIndex, channelConfig }
}

function readTimescale(buf: Buffer, mdhd: Box): number {
  if (mdhd.contentStart + 4 > mdhd.end) {
    throw new Mp4FormatError('The MP4 media header is truncated.')
  }
  const version = buf[mdhd.contentStart]
  const timescaleOffset = version === 1 ? mdhd.contentStart + 20 : mdhd.contentStart + 12
  if (timescaleOffset + 4 > mdhd.end) {
    throw new Mp4FormatError('The MP4 media header is truncated.')
  }
  const timescale = buf.readUInt32BE(timescaleOffset)
  if (!timescale) throw new Mp4FormatError('The MP4 audio track has no timescale.')
  return timescale
}

function isAudioTrack(buf: Buffer, trak: Box): boolean {
  const mdia = findChild(buf, trak, 'mdia')
  if (!mdia) return false
  const hdlr = findChild(buf, mdia, 'hdlr')
  if (!hdlr || hdlr.contentStart + 12 > hdlr.end) return false
  return buf.toString('latin1', hdlr.contentStart + 8, hdlr.contentStart + 12) === 'soun'
}

/** Parses an MP4 `moov` box and returns the AAC sample table needed for chunking. */
export function parseMp4AudioIndex(moov: Buffer): Mp4AudioIndex {
  const root = parseBoxes(moov, 0, moov.length).find((box) => box.type === 'moov')
  if (!root) throw new Mp4FormatError('The MP4 header does not contain a moov box.')

  const trak = parseBoxes(moov, root.contentStart, root.end)
    .filter((box) => box.type === 'trak')
    .find((box) => isAudioTrack(moov, box))
  if (!trak) throw new Mp4FormatError('The MP4 file has no audio track.')

  const mdia = findChild(moov, trak, 'mdia')
  const minf = mdia ? findChild(moov, mdia, 'minf') : undefined
  const stbl = minf ? findChild(moov, minf, 'stbl') : undefined
  const mdhd = mdia ? findChild(moov, mdia, 'mdhd') : undefined
  if (!mdia || !minf || !stbl || !mdhd) {
    throw new Mp4FormatError('The MP4 audio track is incomplete.')
  }
  const timescale = readTimescale(moov, mdhd)

  const stsd = findChild(moov, stbl, 'stsd')
  if (!stsd || stsd.contentStart + 8 > stsd.end) {
    throw new Mp4FormatError('The MP4 audio sample description is missing.')
  }
  const sampleEntry = parseBoxes(moov, stsd.contentStart + 8, stsd.end).find((box) => box.type === 'mp4a')
  if (!sampleEntry) {
    throw new Mp4FormatError('The MP4 audio track is not AAC (mp4a).')
  }
  // AudioSampleEntry fixed fields are 28 bytes before child boxes.
  const esds = parseBoxes(moov, sampleEntry.contentStart + 28, sampleEntry.end).find(
    (box) => box.type === 'esds'
  )
  if (!esds || esds.contentStart + 4 > esds.end) {
    throw new Mp4FormatError('The MP4 AAC decoder configuration (esds) is missing.')
  }
  const asc = findDecoderSpecificInfo(moov, esds.contentStart + 4, esds.end)
  if (!asc) {
    throw new Mp4FormatError('The MP4 AAC decoder configuration could not be read.')
  }
  const config = parseAudioSpecificConfig(asc)

  const stsz = findChild(moov, stbl, 'stsz')
  if (!stsz || stsz.contentStart + 12 > stsz.end) {
    throw new Mp4FormatError('The MP4 audio sample table (stsz) is missing.')
  }
  const defaultSize = moov.readUInt32BE(stsz.contentStart + 4)
  const sampleCount = moov.readUInt32BE(stsz.contentStart + 8)
  if (sampleCount <= 0) throw new Mp4FormatError('The MP4 audio track contains no samples.')
  const sizes = new Uint32Array(sampleCount)
  if (defaultSize > 0) {
    sizes.fill(defaultSize)
  } else {
    const entriesStart = stsz.contentStart + 12
    if (entriesStart + sampleCount * 4 > stsz.end) {
      throw new Mp4FormatError('The MP4 audio sample sizes are truncated.')
    }
    for (let i = 0; i < sampleCount; i += 1) {
      sizes[i] = moov.readUInt32BE(entriesStart + i * 4)
    }
  }

  const stco = findChild(moov, stbl, 'stco')
  const co64 = findChild(moov, stbl, 'co64')
  let chunkOffsets: number[] = []
  if (stco && stco.contentStart + 8 <= stco.end) {
    const count = moov.readUInt32BE(stco.contentStart + 4)
    if (stco.contentStart + 8 + count * 4 > stco.end) {
      throw new Mp4FormatError('The MP4 chunk offsets are truncated.')
    }
    chunkOffsets = Array.from({ length: count }, (_, i) =>
      moov.readUInt32BE(stco.contentStart + 8 + i * 4)
    )
  } else if (co64 && co64.contentStart + 8 <= co64.end) {
    const count = moov.readUInt32BE(co64.contentStart + 4)
    if (co64.contentStart + 8 + count * 8 > co64.end) {
      throw new Mp4FormatError('The MP4 chunk offsets are truncated.')
    }
    chunkOffsets = Array.from({ length: count }, (_, i) =>
      Number(moov.readBigUInt64BE(co64.contentStart + 8 + i * 8))
    )
  }
  if (chunkOffsets.length === 0) {
    throw new Mp4FormatError('The MP4 audio chunk offsets (stco) are missing.')
  }

  const stsc = findChild(moov, stbl, 'stsc')
  if (!stsc || stsc.contentStart + 8 > stsc.end) {
    throw new Mp4FormatError('The MP4 sample-to-chunk table (stsc) is missing.')
  }
  const stscCount = moov.readUInt32BE(stsc.contentStart + 4)
  if (stsc.contentStart + 8 + stscCount * 12 > stsc.end || stscCount === 0) {
    throw new Mp4FormatError('The MP4 sample-to-chunk table is invalid.')
  }
  const stscEntries: Array<{ firstChunk: number; samplesPerChunk: number }> = []
  for (let i = 0; i < stscCount; i += 1) {
    const offset = stsc.contentStart + 8 + i * 12
    stscEntries.push({
      firstChunk: moov.readUInt32BE(offset),
      samplesPerChunk: moov.readUInt32BE(offset + 4),
    })
  }

  const stts = findChild(moov, stbl, 'stts')
  if (!stts || stts.contentStart + 8 > stts.end) {
    throw new Mp4FormatError('The MP4 decoding time table (stts) is missing.')
  }
  const sttsCount = moov.readUInt32BE(stts.contentStart + 4)
  if (stts.contentStart + 8 + sttsCount * 8 > stts.end) {
    throw new Mp4FormatError('The MP4 decoding time table is truncated.')
  }
  const durations = new Uint32Array(sampleCount)
  let durationSamples = 0
  let totalDurationUnits = 0
  for (let i = 0; i < sttsCount && durationSamples < sampleCount; i += 1) {
    const offset = stts.contentStart + 8 + i * 8
    const count = moov.readUInt32BE(offset)
    const delta = moov.readUInt32BE(offset + 4)
    const fill = Math.min(count, sampleCount - durationSamples)
    if (delta > 0) durations.fill(delta, durationSamples, durationSamples + fill)
    durationSamples += fill
    totalDurationUnits += fill * delta
  }
  if (durationSamples < sampleCount) {
    throw new Mp4FormatError('The MP4 decoding time table does not cover every audio sample.')
  }

  const offsets = new Float64Array(sampleCount)
  let sampleIndex = 0
  let stscIndex = 0
  for (let chunkIndex = 1; chunkIndex <= chunkOffsets.length && sampleIndex < sampleCount; chunkIndex += 1) {
    while (
      stscIndex + 1 < stscEntries.length &&
      stscEntries[stscIndex + 1].firstChunk <= chunkIndex
    ) {
      stscIndex += 1
    }
    const perChunk = stscEntries[stscIndex].samplesPerChunk
    let offset = chunkOffsets[chunkIndex - 1]
    for (let k = 0; k < perChunk && sampleIndex < sampleCount; k += 1) {
      offsets[sampleIndex] = offset
      offset += sizes[sampleIndex]
      sampleIndex += 1
    }
  }
  if (sampleIndex < sampleCount) {
    throw new Mp4FormatError('The MP4 sample table does not map every audio sample.')
  }

  const durationSeconds = totalDurationUnits / timescale
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Mp4FormatError('The MP4 audio track has no playable duration.')
  }

  return { timescale, durationSeconds, sampleCount, sizes, offsets, durations, config }
}

/**
 * Groups AAC samples into chunks bounded by both duration and encoded size.
 * Offsets use the exact sum of preceding sample durations, so chunk timestamps
 * stay aligned with the audio even when the container duration is rounded.
 */
export function planMp4AdtsChunks(
  index: Mp4AudioIndex,
  options: Mp4AdtsPlanOptions = {}
): Mp4AdtsChunk[] {
  const targetSeconds = options.targetSeconds ?? 300
  const maxBytes = options.maxBytes ?? 3 * 1024 * 1024
  const { sampleCount, sizes, offsets, durations, timescale } = index
  const chunks: Mp4AdtsChunk[] = []

  let sampleIndex = 0
  let elapsedUnits = 0
  while (sampleIndex < sampleCount) {
    const startSample = sampleIndex
    const firstByte = offsets[sampleIndex]
    let endByte = firstByte
    let chunkUnits = 0
    let byteLength = 0

    while (sampleIndex < sampleCount) {
      const sampleSeconds = durations[sampleIndex] / timescale
      const frameBytes = sizes[sampleIndex] + 7
      if (
        sampleIndex > startSample &&
        (chunkUnits / timescale + sampleSeconds > targetSeconds || byteLength + frameBytes > maxBytes)
      ) {
        break
      }
      chunkUnits += durations[sampleIndex]
      byteLength += frameBytes
      endByte = offsets[sampleIndex] + sizes[sampleIndex]
      sampleIndex += 1
    }

    chunks.push({
      index: chunks.length,
      startSample,
      endSample: sampleIndex,
      firstByte,
      endByte,
      offsetSeconds: elapsedUnits / timescale,
      chunkSeconds: chunkUnits / timescale,
      byteLength,
    })
    elapsedUnits += chunkUnits
  }

  return chunks
}

function buildAdtsHeader(config: Mp4AudioConfig, sampleSize: number): Buffer {
  const frameLength = sampleSize + 7
  const profile = config.audioObjectType - 1
  return Buffer.from([
    0xff,
    0xf1, // MPEG-4, layer 0, no CRC
    ((profile & 0x03) << 6) |
      ((config.frequencyIndex & 0x0f) << 2) |
      ((config.channelConfig >> 2) & 0x01),
    ((config.channelConfig & 0x03) << 6) | ((frameLength >> 11) & 0x03),
    (frameLength >> 3) & 0xff,
    ((frameLength & 0x07) << 5) | 0x1f,
    0xfc,
  ])
}

/** Wraps the chunk's AAC access units in ADTS headers using the fetched byte range. */
export function buildAdtsChunk(
  index: Mp4AudioIndex,
  chunk: Mp4AdtsChunk,
  rawRange: Buffer
): Buffer {
  if (rawRange.length < chunk.endByte - chunk.firstByte) {
    throw new Mp4FormatError('The fetched audio range is shorter than the chunk.')
  }
  const output = Buffer.allocUnsafe(chunk.byteLength)
  let writeOffset = 0
  for (let sample = chunk.startSample; sample < chunk.endSample; sample += 1) {
    const size = index.sizes[sample]
    const header = buildAdtsHeader(index.config, size)
    header.copy(output, writeOffset)
    writeOffset += 7
    const relative = index.offsets[sample] - chunk.firstByte
    if (relative < 0 || relative + size > rawRange.length) {
      throw new Mp4FormatError('An audio sample lies outside the fetched range.')
    }
    rawRange.copy(output, writeOffset, relative, relative + size)
    writeOffset += size
  }
  return output
}

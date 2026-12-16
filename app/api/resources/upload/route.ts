/**
 * POST /api/resources/upload — authenticated PDF upload endpoint (SDD §12.2).
 *
 * Order is always asset-first: the PDF is validated, scanned and uploaded to
 * Sanity's file asset store; the dashboard then references the returned
 * asset ID in an academicResource document. PDF bytes are never proxied by
 * Vercel on download — only on this admin upload path (4 MB cap).
 */

import 'server-only'

import { createHash } from 'crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { getSession } from '@/lib/dashboard/auth'
import { hasPermission } from '@/lib/dashboard/rbac'
import { sanityPrivateClient, sanityWriteClient } from '@/lib/sanity'
import { MAX_UPLOAD_BYTES } from '@/lib/resources/write'

export const runtime = 'nodejs'
export const maxDuration = 60

const MULTIPART_OVERHEAD = 128 * 1024
const RATE_LIMIT_PER_HOUR = 60
const uploadTimestamps = new Map<string, number[]>()

function isRateLimited(workerId: string): boolean {
  const now = Date.now()
  const cutoff = now - 60 * 60 * 1000
  const recent = (uploadTimestamps.get(workerId) || []).filter((t) => t > cutoff)
  if (recent.length >= RATE_LIMIT_PER_HOUR) {
    uploadTimestamps.set(workerId, recent)
    return true
  }
  recent.push(now)
  uploadTimestamps.set(workerId, recent)
  return false
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function safePdfFilename(input: string): string {
  const base = input
    .replace(/\.pdf$/i, '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${base || 'paper'}.pdf`
}

function countPdfPages(buffer: Buffer): number | undefined {
  try {
    const text = buffer.toString('latin1')
    const matches = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)
    const count = matches ? matches.length : 0
    return count > 0 && count < 2000 ? count : undefined
  } catch {
    return undefined
  }
}

function hasUnsafePdfTokens(buffer: Buffer): boolean {
  const text = buffer.toString('latin1')
  return /\/JavaScript\b|\/JS\b|\/Launch\b|\/EmbeddedFile\b|\/OpenAction\b/.test(text)
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json(
      { ok: false, code: 'unauthenticated', error: 'Please sign in again.' },
      { status: 401 }
    )
  }
  if (!hasPermission(session.role, 'resources:upload', session)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'forbidden',
        error: "You don't have permission to upload resources.",
      },
      { status: 403 }
    )
  }
  if (isRateLimited(session.id || session.email || 'unknown')) {
    return NextResponse.json(
      { ok: false, code: 'rate_limited', error: 'Too many uploads. Try again in a few minutes.' },
      { status: 429 }
    )
  }

  const declaredLength = Number(request.headers.get('content-length') || 0)
  if (declaredLength > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD) {
    return NextResponse.json(
      {
        ok: false,
        code: 'too_large',
        error: `This file is about ${formatMb(declaredLength)}. Compress it below ${formatMb(
          MAX_UPLOAD_BYTES
        )}, or ask the Academic Lead to upload it from Studio.`,
      },
      { status: 413 }
    )
  }

  try {
    const formData = await request.formData()
    const file = formData.get('file')
    if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') {
      return NextResponse.json(
        { ok: false, code: 'not_pdf', error: 'Only PDF files can be added to the vault.' },
        { status: 415 }
      )
    }

    const blob = file as File
    if (blob.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          code: 'too_large',
          error: `This file is ${formatMb(blob.size)}. Compress it below ${formatMb(
            MAX_UPLOAD_BYTES
          )}, or ask the Academic Lead to upload it from Studio.`,
        },
        { status: 413 }
      )
    }
    if (blob.size === 0) {
      return NextResponse.json(
        { ok: false, code: 'not_pdf', error: 'Only PDF files can be added to the vault.' },
        { status: 415 }
      )
    }

    const arrayBuffer = await blob.arrayBuffer()
    if (arrayBuffer.byteLength > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          code: 'too_large',
          error: `This file is ${formatMb(arrayBuffer.byteLength)}. Compress it below ${formatMb(
            MAX_UPLOAD_BYTES
          )}, or ask the Academic Lead to upload it from Studio.`,
        },
        { status: 413 }
      )
    }
    const bytes = Buffer.from(arrayBuffer)

    // Magic bytes — extension and Content-Type are advisory only.
    if (bytes.length < 5 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
      return NextResponse.json(
        { ok: false, code: 'not_pdf', error: 'Only PDF files can be added to the vault.' },
        { status: 415 }
      )
    }

    if (hasUnsafePdfTokens(bytes)) {
      return NextResponse.json(
        {
          ok: false,
          code: 'unsafe_pdf',
          error: 'This PDF contains embedded scripts and was blocked.',
        },
        { status: 422 }
      )
    }

    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const sha1 = createHash('sha1').update(bytes).digest('hex')
    const likelyAssetId = `file-${sha1}-pdf`

    // Sanity dedupes assets by content hash; surface it before uploading.
    const existingAsset = await sanityPrivateClient
      .fetch<{ _id: string; url?: string; size?: number } | null>(
        `*[_id == $id][0]{ _id, url, size }`,
        { id: likelyAssetId }
      )
      .catch(() => null)

    if (existingAsset && existingAsset.url) {
      return NextResponse.json({
        ok: true,
        assetId: existingAsset._id,
        url: existingAsset.url,
        bytes: existingAsset.size ?? bytes.length,
        sha256,
        pageCount: countPdfPages(bytes) ?? null,
        duplicate: true,
      })
    }

    const filename = safePdfFilename(blob.name || 'paper.pdf')
    const asset = await sanityWriteClient.assets.upload('file', bytes, {
      filename,
      contentType: 'application/pdf',
    })

    if (!asset || !asset._id || !asset.url) {
      return NextResponse.json(
        {
          ok: false,
          code: 'upstream',
          error: "Sanity didn't accept the file. Retry, and if it persists, report it.",
        },
        { status: 502 }
      )
    }

    return NextResponse.json({
      ok: true,
      assetId: asset._id,
      url: asset.url,
      bytes: typeof asset.size === 'number' ? asset.size : bytes.length,
      sha256,
      pageCount: countPdfPages(bytes) ?? null,
      duplicate: false,
    })
  } catch (error) {
    console.error('[api/resources/upload] Upload failed:', error)
    return NextResponse.json(
      {
        ok: false,
        code: 'upstream',
        error: "Sanity didn't accept the file. Retry, and if it persists, report it.",
      },
      { status: 502 }
    )
  }
}

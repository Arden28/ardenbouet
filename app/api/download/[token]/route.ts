// GET /api/download/[token] — streams a purchased file. The R2/CDN URL never reaches the browser, a download
// is only counted once the file is actually available, and the count can't overshoot the limit.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const MIME_EXT: Record<string, string> = {
  'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'application/epub+zip': 'epub',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/json': 'json', 'text/plain': 'txt', 'text/markdown': 'md', 'text/csv': 'csv',
  'image/png': 'png', 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'application/x-figma': 'fig',
};

/** File extension from the stored URL, else from the upstream content type, else zip. */
function extensionFor(fileUrl: string, contentType: string): string {
  try {
    const m = new URL(fileUrl).pathname.match(/\.([a-z0-9]{1,8})$/i);
    if (m) return m[1].toLowerCase();
  } catch { /* not an absolute URL */ }
  return MIME_EXT[contentType.split(';')[0].trim().toLowerCase()] ?? 'zip';
}

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const token = params.token.slice(0, 64);
  const back = (state: string) => NextResponse.redirect(new URL(`/download/${encodeURIComponent(token)}?state=${state}`, req.url));

  const record = await prisma.downloadToken.findUnique({ where: { id: token } });
  if (!record) return back('invalid');
  if (record.expiresAt < new Date()) return back('expired');
  if (record.downloadCount >= record.maxDownloads) return back('exhausted');

  const upstream = await fetch(record.fileUrl, { cache: 'no-store' }).catch(() => null);
  if (!upstream?.ok || !upstream.body) {
    console.error('[download] file unavailable', { token, status: upstream?.status });
    return NextResponse.json({ error: 'File temporarily unavailable, please try again in a moment' }, { status: 502 });
  }

  // Count the download only now, and only while under the limit (two parallel clicks can't both pass).
  const { count } = await prisma.downloadToken.updateMany({
    where: { id: token, downloadCount: { lt: record.maxDownloads }, expiresAt: { gt: new Date() } },
    data: { downloadCount: { increment: 1 } },
  });
  if (count === 0) {
    await upstream.body.cancel().catch(() => {});
    return back('exhausted');
  }

  const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream';
  const base = record.productTitle.replace(/[^a-z0-9.\-_ ]/gi, '').trim().replace(/\s+/g, '-') || 'download';
  const filename = `${base}.${extensionFor(record.fileUrl, contentType)}`;
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex',
  };
  const length = upstream.headers.get('content-length');
  if (length) headers['Content-Length'] = length;

  return new NextResponse(upstream.body, { headers });
}

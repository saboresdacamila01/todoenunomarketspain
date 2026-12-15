import { NextRequest, NextResponse } from 'next/server';
import { getDropeaSecretsServerOnly } from '@/lib/dropea-server';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pid: string; mid: string }> },
) {
  const { pid, mid } = await context.params;

  if (!/^[a-fA-F0-9]{24}$/.test(pid)) {
    return NextResponse.json({ error: 'Identificador de producto inválido.' }, { status: 400 });
  }

  let decodedMid = mid;
  try {
    decodedMid = decodeURIComponent(mid);
  } catch {
    return NextResponse.json({ error: 'Identificador multimedia inválido.' }, { status: 400 });
  }

  if (!/^[A-Za-z0-9._-]{1,200}$/.test(decodedMid) || decodedMid.includes('..')) {
    return NextResponse.json({ error: 'Identificador multimedia no permitido.' }, { status: 400 });
  }

  const { apiKey, baseUrl } = getDropeaSecretsServerOnly();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'DROPEA_API_KEY no configurada en el servidor.' },
      { status: 503 },
    );
  }

  const targetUrl = `${baseUrl}/api/media/file/product/${pid}/${encodeURIComponent(decodedMid)}`;

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      cache: 'no-store',
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Dropea media respondió HTTP ${upstream.status}` },
        { status: upstream.status === 401 || upstream.status === 403 ? 403 : 404 },
      );
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
      return NextResponse.json({ error: 'Tipo de contenido no permitido.' }, { status: 415 });
    }

    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'Error de red al recuperar archivo multimedia de Dropea.' },
      { status: 502 },
    );
  }
}

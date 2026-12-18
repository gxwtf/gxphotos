import { existsSync } from 'fs';
import { join } from 'path';
import { NextResponse } from 'next/server';
import { incrementViewCount } from '@/lib/counter';
import { INFO_DIR } from '@/lib/paths';

/** 相册目录名不允许路径穿越/隐藏目录 */
function isValidAlbumId(albumId: string): boolean {
  return (
    albumId.length > 0 &&
    !albumId.startsWith('.') &&
    !albumId.includes('/') &&
    !albumId.includes('\\') &&
    !albumId.includes('\0')
  );
}

/**
 * 记录一次相册浏览：POST /api/albums/[albumId]/view
 * 返回 `{ id, viewCount }`，viewCount 为递增后的总人次。
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ albumId: string }> }
) {
  try {
    const { albumId } = await params;
    // 与 GET /api/albums/[albumId] 使用同一判定：存在 info.json 才算相册
    if (!isValidAlbumId(albumId) || !existsSync(join(INFO_DIR, albumId, 'info.json'))) {
      return NextResponse.json({ error: 'Album not found' }, { status: 404 });
    }

    const viewCount = await incrementViewCount(albumId);
    return NextResponse.json({ id: albumId, viewCount });
  } catch (error) {
    console.error('Error incrementing album views:', error);
    return NextResponse.json({ error: 'Failed to record view' }, { status: 500 });
  }
}

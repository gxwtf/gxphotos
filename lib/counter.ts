/**
 * 相册浏览人次计数器（本地持久化）。
 *
 * 数据保存在单个 JSON 文件：`{ "<albumId>": <人次> }`，路径见 `VIEWS_FILE`
 * （`.env` 可指定；默认 `<项目>/data/views.json`）。
 *
 * 口径：
 * - 每打开一次相册详情页 = 1 人次。页面加载后调用
 *   `POST /api/albums/[albumId]/view` 递增；`GET /api/albums/[albumId]` 只读，不产生副作用。
 * - 写操作在进程内串行执行（`next start` 单进程），先写临时文件再 rename，
 *   避免并发递增丢数或留下半截文件。
 * - 文件不存在按 0 处理；内容损坏时备份为 `views.json.corrupt-<时间戳>` 后从 0 重新计数。
 */

import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import { dirname } from 'path';
import { VIEWS_FILE } from '@/lib/paths';

type ViewCounts = Record<string, number>;

/** 所有写操作串行执行，避免 read-modify-write 互相覆盖 */
let writeQueue: Promise<unknown> = Promise.resolve();

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function emptyCounts(): ViewCounts {
  return Object.create(null) as ViewCounts;
}

function sanitizeCounts(raw: unknown): ViewCounts {
  const counts = emptyCounts();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return counts;
  for (const [albumId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      counts[albumId] = Math.floor(value);
    }
  }
  return counts;
}

async function readCounts(): Promise<ViewCounts> {
  let text: string;
  try {
    text = await readFile(VIEWS_FILE, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyCounts();
    throw error;
  }

  try {
    return sanitizeCounts(JSON.parse(text));
  } catch (error) {
    console.error(`相册浏览数文件损坏，已备份后从 0 重新计数（${VIEWS_FILE}）:`, error);
    try {
      await rename(VIEWS_FILE, `${VIEWS_FILE}.corrupt-${Date.now()}`);
    } catch {
      // 备份失败也继续；下一次写入会覆盖损坏文件
    }
    return emptyCounts();
  }
}

async function writeCounts(counts: ViewCounts): Promise<void> {
  await mkdir(dirname(VIEWS_FILE), { recursive: true });
  const tmpFile = `${VIEWS_FILE}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpFile, `${JSON.stringify(counts, null, 2)}\n`, 'utf-8');
  await rename(tmpFile, VIEWS_FILE);
}

/** 读取某个相册当前的浏览人次（不递增）；没有记录返回 0 */
export async function getViewCount(albumId: string): Promise<number> {
  const counts = await readCounts();
  return Object.hasOwn(counts, albumId) ? counts[albumId] : 0;
}

/** 浏览人次 +1，返回递增后的值 */
export async function incrementViewCount(albumId: string): Promise<number> {
  return runExclusive(async () => {
    const counts = await readCounts();
    const next = (Object.hasOwn(counts, albumId) ? counts[albumId] : 0) + 1;
    counts[albumId] = next;
    await writeCounts(counts);
    return next;
  });
}

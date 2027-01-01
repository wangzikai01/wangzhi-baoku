import { sha256 } from 'js-sha256';

const BASE = 'https://cdn.jsdelivr.net/gh/wangzikai01/wangzhi-baoku@main/release/';

async function download(file) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(BASE + file + '?t=' + Date.now(), { signal: controller.signal });
    if (!response.ok) throw new Error('下载失败 HTTP ' + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function fetchManifest() {
  return download('manifest.json');
}

export function validHtml(html, digest) {
  return typeof html === 'string' && /^<!doctype html>/i.test(html)
    && /<\/html>\s*$/i.test(html) && sha256(html) === digest;
}

export async function fetchUpdate(local, manifest) {
  const meta = manifest?.[local.key];
  if (!Number.isSafeInteger(meta?.version) || meta.version < 1 ||
      !/^[a-f0-9]{64}$/.test(meta.sha256)) throw new Error('版本清单无效');
  if (meta.version < local.version) return null;
  if (meta.version === local.version) {
    if (meta.sha256 !== local.sha256) throw new Error('同版本内容不一致');
    return null;
  }
  const pkg = await download(local.key + '.json');
  if (pkg.key !== local.key || pkg.version !== meta.version || !validHtml(pkg.html, meta.sha256)) {
    throw new Error('版本或完整性校验失败');
  }
  return { version: meta.version, sha256: meta.sha256, html: pkg.html };
}

export interface ArchiveEntry {
  path: string;
  content: string | Uint8Array;
  mode?: string; // e.g. '0755' or '0644'
}

function writeString(buf: Uint8Array, offset: number, str: string, length: number) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  for (let i = 0; i < Math.min(bytes.length, length); i++) {
    buf[offset + i] = bytes[i];
  }
}

function writeOctal(buf: Uint8Array, offset: number, value: number, length: number) {
  const octal = value.toString(8).padStart(length - 1, '0');
  writeString(buf, offset, octal, length - 1);
  buf[offset + length - 1] = 0;
}

function createUstarHeader(
  fullPath: string,
  size: number,
  modeOctal: string,
  mtime: number,
  typeFlag: '0' | '5'
): Uint8Array {
  const header = new Uint8Array(512);

  let name = fullPath;
  let prefix = '';
  if (fullPath.length > 99) {
    const idx = fullPath.lastIndexOf('/');
    if (idx > 0) {
      prefix = fullPath.slice(0, idx);
      name = fullPath.slice(idx + 1);
    }
  }

  writeString(header, 0, name, 100);
  writeOctal(header, 100, parseInt(modeOctal, 8), 8);
  writeOctal(header, 108, 0, 8);
  writeOctal(header, 116, 0, 8);
  writeOctal(header, 124, size, 12);
  writeOctal(header, 136, mtime, 12);

  for (let i = 148; i < 156; i++) {
    header[i] = 32;
  }

  header[156] = typeFlag.charCodeAt(0);
  writeString(header, 257, 'ustar', 6);
  writeString(header, 263, '00', 2);
  writeString(header, 265, 'root', 32);
  writeString(header, 297, 'root', 32);
  if (prefix) {
    writeString(header, 345, prefix, 155);
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i];
  }
  const chkStr = checksum.toString(8).padStart(6, '0');
  writeString(header, 148, chkStr, 6);
  header[154] = 0;
  header[155] = 32;

  return header;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Valid RFC 1952 + RFC 1951 stored-DEFLATE gzip fallback if CompressionStream is absent
function gzipStoredFallback(input: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const numBlocks = Math.max(1, Math.ceil(input.length / maxBlock));
  const deflateChunks: Uint8Array[] = [];
  let offset = 0;

  for (let b = 0; b < numBlocks; b++) {
    const isFinal = b === numBlocks - 1 ? 1 : 0;
    const len = Math.min(maxBlock, input.length - offset);
    const nlen = (~len) & 0xffff;
    const chunk = new Uint8Array(5 + len);
    chunk[0] = isFinal;
    chunk[1] = len & 0xff;
    chunk[2] = (len >>> 8) & 0xff;
    chunk[3] = nlen & 0xff;
    chunk[4] = (nlen >>> 8) & 0xff;
    chunk.set(input.subarray(offset, offset + len), 5);
    deflateChunks.push(chunk);
    offset += len;
  }

  const deflateLen = deflateChunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(10 + deflateLen + 8);
  // GZIP header (RFC 1952)
  out[0] = 0x1f;
  out[1] = 0x8b;
  out[2] = 0x08; // DEFLATE
  out[3] = 0x00; // flags
  out[4] = 0x00;
  out[5] = 0x00;
  out[6] = 0x00;
  out[7] = 0x00;
  out[8] = 0x00;
  out[9] = 0x03; // Unix OS

  let cursor = 10;
  for (const c of deflateChunks) {
    out.set(c, cursor);
    cursor += c.length;
  }

  const view = new DataView(out.buffer);
  view.setUint32(cursor, crc32(input), true);
  view.setUint32(cursor + 4, input.length >>> 0, true);
  return out;
}

export async function gzipCompressBytes(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const stream = new Blob([copy.buffer]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  return gzipStoredFallback(raw);
}

export async function createTarGzBlob(entries: ArchiveEntry[], rootFolder: string): Promise<Blob> {
  const encoder = new TextEncoder();
  const blocks: Uint8Array[] = [];
  const mtime = Math.floor(Date.now() / 1000);
  const createdDirs = new Set<string>();

  const ensureDir = (dirPath: string) => {
    const normalized = dirPath.endsWith('/') ? dirPath : `${dirPath}/`;
    if (createdDirs.has(normalized)) return;
    createdDirs.add(normalized);
    blocks.push(createUstarHeader(normalized, 0, '0755', mtime, '5'));
  };

  ensureDir(rootFolder);

  for (const entry of entries) {
    const cleanRel = entry.path.replace(/^\/+/, '');
    const parts = cleanRel.split('/');
    let running = rootFolder;
    for (let i = 0; i < parts.length - 1; i++) {
      running = `${running}/${parts[i]}`;
      ensureDir(running);
    }

    const fullPath = `${rootFolder}/${cleanRel}`;
    const contentBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;

    blocks.push(createUstarHeader(fullPath, contentBytes.length, entry.mode ?? '0644', mtime, '0'));

    if (contentBytes.length > 0) {
      const paddedSize = Math.ceil(contentBytes.length / 512) * 512;
      const fileBlock = new Uint8Array(paddedSize);
      fileBlock.set(contentBytes, 0);
      blocks.push(fileBlock);
    }
  }

  blocks.push(new Uint8Array(1024));

  const totalLength = blocks.reduce((acc, b) => acc + b.length, 0);
  const tarBuffer = new Uint8Array(totalLength);
  let cursor = 0;
  for (const b of blocks) {
    tarBuffer.set(b, cursor);
    cursor += b.length;
  }

  const gzBytes = await gzipCompressBytes(tarBuffer);
  const gzCopy = new Uint8Array(gzBytes.byteLength);
  gzCopy.set(gzBytes);
  return new Blob([gzCopy.buffer], { type: 'application/octet-stream' });
}

export async function downloadVerifiedTarGz(url: string, filename: string): Promise<void> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to download archive (${res.status})`);
  }
  const raw = new Uint8Array(await res.arrayBuffer());
  // Guard against proxies or static servers that set Content-Encoding: gzip and
  // cause the browser to transparently gunzip .tar.gz into an uncompressed .tar
  const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
  const finalBytes = isGzip ? raw : await gzipCompressBytes(raw);
  const copy = new Uint8Array(finalBytes.byteLength);
  copy.set(finalBytes);
  triggerDownload(new Blob([copy.buffer], { type: 'application/octet-stream' }), filename);
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, filename);
}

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

export async function createTarGzBlob(entries: ArchiveEntry[], rootFolder: string): Promise<Blob> {
  const encoder = new TextEncoder();
  const blocks: Uint8Array[] = [];
  const mtime = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    const fullPath = `${rootFolder}/${entry.path}`;
    const contentBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const header = new Uint8Array(512);

    // Split path into prefix + name if > 100 chars (ustar spec)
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
    const modeNum = parseInt(entry.mode ?? '0644', 8);
    writeOctal(header, 100, modeNum, 8);
    writeOctal(header, 108, 0, 8); // uid
    writeOctal(header, 116, 0, 8); // gid
    writeOctal(header, 124, contentBytes.length, 12);
    writeOctal(header, 136, mtime, 12);

    // Checksum placeholder = 8 spaces
    for (let i = 148; i < 156; i++) {
      header[i] = 32;
    }

    header[156] = '0'.charCodeAt(0); // regular file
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

    blocks.push(header);

    if (contentBytes.length > 0) {
      const paddedSize = Math.ceil(contentBytes.length / 512) * 512;
      const fileBlock = new Uint8Array(paddedSize);
      fileBlock.set(contentBytes, 0);
      blocks.push(fileBlock);
    }
  }

  // Two 512-byte zero blocks for EOF
  blocks.push(new Uint8Array(1024));

  const totalLength = blocks.reduce((acc, b) => acc + b.length, 0);
  const tarBuffer = new Uint8Array(totalLength);
  let cursor = 0;
  for (const b of blocks) {
    tarBuffer.set(b, cursor);
    cursor += b.length;
  }

  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([tarBuffer]).stream().pipeThrough(new CompressionStream('gzip'));
    return await new Response(stream, {
      headers: { 'Content-Type': 'application/gzip' },
    }).blob();
  }

  return new Blob([tarBuffer], { type: 'application/x-tar' });
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, filename);
}

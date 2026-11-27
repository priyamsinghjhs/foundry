import type { Bundle, Report } from "./types.ts";

export type PackedFile = { path: string; text: string };

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "task";
}

function readme(report: Report): string {
  return `# Foundry sheet ${report.runPin}

This folder was cast in the browser on the host device. Solver files are the task. Author files are the oracle and must stay private if you publish the tasks.

- Seed: ${report.seed}
- Emitted: ${report.metrics.accepted}
- Construction: ${(report.metrics.constructionRate * 100).toFixed(1)}%
- Grounded: ${(report.metrics.groundedRate * 100).toFixed(1)}%
- Flip rate: ${(report.metrics.flipRate * 100).toFixed(1)}%

\`\`\`
git init
git add .
git commit -m "Cast Foundry sheet ${report.runPin}"
\`\`\`
`;
}

function taskMeta(bundle: Bundle) {
  return {
    id: bundle.id,
    repo: bundle.repoName,
    file: bundle.file,
    family: bundle.family,
    strategy: bundle.strategy,
    pin: bundle.pin,
    license: bundle.license,
    site: bundle.site,
    ftp: bundle.ftp,
    ptp: bundle.ptp,
    gates: bundle.gates.map((gate) => ({ id: gate.id, pass: gate.pass, detail: gate.detail })),
  };
}

export function sheetFiles(report: Report): PackedFile[] {
  const files: PackedFile[] = [
    { path: "README.md", text: readme(report) },
    {
      path: "sheet.json",
      text: `${JSON.stringify(
        {
          seed: report.seed,
          runPin: report.runPin,
          metrics: report.metrics,
          rejections: report.rejections,
          tasks: report.bundles.map(taskMeta),
        },
        null,
        2,
      )}\n`,
    },
  ];
  for (const bundle of report.bundles) {
    const dir = `tasks/${safeSegment(bundle.id)}`;
    files.push(
      { path: `${dir}/solver/prompt.md`, text: `${bundle.prompt}\n` },
      { path: `${dir}/solver/starter.js`, text: bundle.starter.endsWith("\n") ? bundle.starter : `${bundle.starter}\n` },
      { path: `${dir}/author/oracle.js`, text: bundle.oracle.endsWith("\n") ? bundle.oracle : `${bundle.oracle}\n` },
      { path: `${dir}/author/withheld.md`, text: `${bundle.withheld}\n` },
      { path: `${dir}/author/tests.json`, text: `${JSON.stringify(bundle.tests, null, 2)}\n` },
      { path: `${dir}/author/diff.patch`, text: bundle.diff ? `${bundle.diff}\n` : "" },
      { path: `${dir}/meta.json`, text: `${JSON.stringify(taskMeta(bundle), null, 2)}\n` },
    );
  }
  return files;
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

function u16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function u32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

export function zipStore(files: PackedFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.path);
    const data = encoder.encode(file.text);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    u32(view, 0, 0x04034b50);
    u16(view, 4, 20);
    u16(view, 8, 0);
    u16(view, 10, time);
    u16(view, 12, date);
    u32(view, 14, crc);
    u32(view, 18, data.length);
    u32(view, 22, data.length);
    u16(view, 26, name.length);
    local.set(name, 30);
    parts.push(local, data);
    const cent = new Uint8Array(46 + name.length);
    const centView = new DataView(cent.buffer);
    u32(centView, 0, 0x02014b50);
    u16(centView, 4, 20);
    u16(centView, 6, 20);
    u16(centView, 12, time);
    u16(centView, 14, date);
    u32(centView, 16, crc);
    u32(centView, 20, data.length);
    u32(centView, 24, data.length);
    u16(centView, 28, name.length);
    u32(centView, 42, offset);
    cent.set(name, 46);
    central.push(cent);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  u32(endView, 0, 0x06054b50);
  u16(endView, 8, files.length);
  u16(endView, 10, files.length);
  u32(endView, 12, centralSize);
  u32(endView, 16, offset);
  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

export function sheetZip(report: Report): Blob {
  const bytes = zipStore(sheetFiles(report));
  return new Blob([bytes.slice()], { type: "application/zip" });
}

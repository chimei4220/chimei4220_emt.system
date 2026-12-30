// 在背景執行 Ghostscript，把 PDF 壓到目標大小以內。檔案不會離開瀏覽器。
import loadGhostscript from './engine/gs.js';

// 由畫質好到差依序嘗試，第一個達標的就採用。
// dpi: 圖片解析度上限；q: JPEG 壓縮強度（越大越糊）；force: 截圖類圖片也強制存成 JPEG
const LEVELS = [
  { name: '圖片不動，只精簡字型與結構', keep: true },
  { name: '圖片約 200 dpi', dpi: 200, q: 0.4 },
  { name: '圖片約 150 dpi', dpi: 150, q: 0.6 },
  { name: '圖片約 120 dpi', dpi: 120, q: 0.8, force: true },
  { name: '圖片約 96 dpi', dpi: 96, q: 1.0, force: true },
  { name: '圖片約 72 dpi', dpi: 72, q: 1.3, force: true },
];

// 使用者按「轉成圖片」時用：整頁變成一張 JPEG，文字不能再搜尋。jq: JPEG 品質（越大越清楚）
const IMAGE_LEVELS = [
  { name: '整頁圖片 200 dpi', image: true, dpi: 200, jq: 75 },
  { name: '整頁圖片 150 dpi', image: true, dpi: 150, jq: 65 },
  { name: '整頁圖片 120 dpi', image: true, dpi: 120, jq: 55 },
  { name: '整頁圖片 100 dpi', image: true, dpi: 100, jq: 45 },
  { name: '整頁圖片 72 dpi', image: true, dpi: 72, jq: 40 },
];

let enginePromise;
function getEngine() {
  enginePromise ??= (async () => {
    const res = await fetch(new URL('./engine/gs.wasm', import.meta.url));
    if (!res.ok) throw new Error('ENGINE');
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      postMessage({ type: 'engine', mb: got / 1048576 });
    }
    return WebAssembly.compile(await new Blob(chunks).arrayBuffer());
  })().catch((e) => { enginePromise = undefined; console.error(e); throw new Error('ENGINE'); });
  return enginePromise;
}

function buildArgs(l) {
  // 用兩倍解析度畫再縮小，字的邊緣才平滑
  if (l.image) return ['-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pdfimage24', `-r${l.dpi * 2}`, '-dDownScaleFactor=2',
    '-sCompression=JPEG', `-dJPEGQ=${l.jq}`, '-sOutputFile=out.pdf', '-f', 'in.pdf'];
  const a = ['-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.6',
    // 一定要轉 RGB：用預設的「保留原色彩」時，有透明背景的圖片會消失。不要拿掉。
    '-dColorConversionStrategy=/RGB', '-dAutoRotatePages=/None', '-dSubsetFonts=true', '-dCompressFonts=true', '-dEmbedAllFonts=true',
    '-dDetectDuplicateImages=true', '-sOutputFile=out.pdf'];
  if (l.keep) {
    a.push('-dDownsampleColorImages=false', '-dDownsampleGrayImages=false', '-dDownsampleMonoImages=false',
      '-dPassThroughJPEGImages=true', '-dAutoFilterColorImages=false', '-dAutoFilterGrayImages=false',
      '-dColorImageFilter=/FlateEncode', '-dGrayImageFilter=/FlateEncode', '-f', 'in.pdf');
    return a;
  }
  a.push('-dPassThroughJPEGImages=false', '-dPassThroughJPXImages=false');
  for (const c of ['Color', 'Gray']) {
    a.push(`-dDownsample${c}Images=true`, `-d${c}ImageDownsampleType=/Bicubic`, `-d${c}ImageResolution=${l.dpi}`,
      `-d${c}ImageDownsampleThreshold=1.0`, `-dAutoFilter${c}Images=${!l.force}`);
    if (l.force) a.push(`-d${c}ImageFilter=/DCTEncode`);
  }
  a.push('-dDownsampleMonoImages=true', '-dMonoImageDownsampleType=/Subsample', `-dMonoImageResolution=${Math.max(200, l.dpi * 2)}`);
  const d = `<</QFactor ${l.q} /Blend 1 /HSamples [2 1 1 2] /VSamples [2 1 1 2]>>`;
  a.push('-c', `<</ColorACSImageDict ${d} /GrayACSImageDict ${d} /ColorImageDict ${d} /GrayImageDict ${d}>> setdistillerparams`, '-f', 'in.pdf');
  return a;
}

async function run(engine, input, level) {
  const log = [];
  const gs = await loadGhostscript({
    instantiateWasm(imports, ok) {
      WebAssembly.instantiate(engine, imports).then((i) => ok(i, engine));
      return {};
    },
    print: (s) => log.push(s),
    printErr: (s) => log.push(s),
  });
  gs.FS.writeFile('in.pdf', input);
  let status;
  try { status = gs.callMain(buildArgs(level)); } catch (e) { status = e?.status ?? -1; }
  const text = log.join('\n');
  if (/password/i.test(text)) throw new Error('PASSWORD');
  const total = Number(text.match(/Processing pages \d+ through (\d+)/)?.[1] ?? 0);
  const done = (text.match(/^Page \d+/gm) ?? []).length;
  if (status !== 0 || !total || done !== total || /image error/i.test(text)) { console.error(text); throw new Error('FAILED'); }
  return { bytes: gs.FS.readFile('out.pdf'), text, pages: total };
}

onmessage = async ({ data: { id, buffer, target, image } }) => {
  try {
    if (buffer.byteLength <= target) return postMessage({ type: 'done', id, already: true });
    const engine = await getEngine();
    const input = new Uint8Array(buffer);
    const raw = new TextDecoder('latin1').decode(input);
    const levels = image ? IMAGE_LEVELS : LEVELS;
    let best = null;
    const warn = new Set();
    if (/\/ByteRange/.test(raw)) warn.add('原檔有數位簽章，壓縮後簽章會失效。');
    if (/\/AcroForm/.test(raw)) warn.add('原檔有可填寫的表單，壓縮後可能無法再填寫。');
    for (let i = 0; i < levels.length; i++) {
      postMessage({ type: 'step', id, n: i + 1, of: levels.length });
      const r = await run(engine, input, levels[i]);
      if (/Substitut|Can't find CID font|Loading a TT font from .*for a CIDFont/i.test(r.text)) {
        warn.add('原檔有字型沒有內嵌，壓縮後該部分文字的字體可能會改變，也可能無法搜尋或複製，請打開檢查。');
      }
      if (/errors that were repaired or ignored/i.test(r.text)) warn.add('原檔格式有些問題，已自動修復，請打開檢查內容是否完整。');
      if (!best || r.bytes.length < best.bytes.length) best = { ...r, level: levels[i].name };
      if (best.bytes.length <= target) break;
    }
    if (best.bytes.length >= input.length) return postMessage({ type: 'done', id, noGain: true });
    postMessage({ type: 'done', id, bytes: best.bytes, level: best.level, pages: best.pages,
      reached: best.bytes.length <= target, warnings: [...warn] }, [best.bytes.buffer]);
  } catch (e) {
    if (!['ENGINE', 'PASSWORD', 'FAILED'].includes(e.message)) console.error(e);
    postMessage({ type: 'error', id, code: e.message });
  }
};

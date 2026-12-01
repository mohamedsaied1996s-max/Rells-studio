const $ = id => document.getElementById(id);
const log = m => { $('log').textContent = m; };
const { FFmpeg } = FFmpegWASM;
const { fetchFile, toBlobURL } = FFmpegUtil;
const ff = new FFmpeg();
ff.on('progress', ({ progress }) => { if (progress > 0) log('جاري المونتاج... ' + Math.min(99, Math.round(progress * 100)) + '%'); });
(async () => {
  try {
    const U = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/';
    const workerSrc = 'import "https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm/worker.js";';
    await ff.load({
      classWorkerURL: URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' })),
      coreURL: await toBlobURL(U + 'ffmpeg-core.js', 'text/javascript'),
      wasmURL: await toBlobURL(U + 'ffmpeg-core.wasm', 'application/wasm')
    });
    $('go').disabled = false; $('go').textContent = 'ابدأ المونتاج';
    $('go').dataset.ready = '1';
  } catch (e) { log('المحرك مافتحش: ' + (e && e.message || e) + '\nجرب Chrome وتأكد من النت.'); }
})();

async function decodeAudio(file) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    return { samples: buf.getChannelData(0), sr: buf.sampleRate, dur: buf.duration };
  } catch (e) { return null; }
}

function captionPng(words, W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = Math.round(H * 0.16);
  const g = c.getContext('2d');
  const size = Math.round(W * 0.075);
  g.font = `800 ${size}px "Noto Naskh Arabic","Segoe UI",Tahoma,sans-serif`;
  g.direction = 'rtl'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const parts = words.map(w => ({ t: w.replace(/\*/g, ''), gold: /\*/.test(w) }));
  const space = size * 0.3;
  const widths = parts.map(p => g.measureText(p.t).width);
  let total = widths.reduce((a, b) => a + b, 0) + space * (parts.length - 1);
  let x = (W + total) / 2; // RTL: first word on the right
  parts.forEach((p, i) => {
    x -= widths[i];
    g.textAlign = 'left';
    g.lineWidth = size * 0.18; g.strokeStyle = '#000'; g.strokeText(p.t, x, c.height / 2);
    g.fillStyle = p.gold ? '#FFC700' : '#FFFFFF'; g.fillText(p.t, x, c.height / 2);
    x -= space;
  });
  return new Promise(r => c.toBlob(async b => r(new Uint8Array(await b.arrayBuffer())), 'image/png'));
}

$('go').onclick = async () => {
  const file = $('file').files[0];
  if (!file) return log('اختار فيديو الأول.');
  $('go').disabled = true;
  try {
    const H = $('res').value === '1080' ? 1920 : 1280, W = H === 1920 ? 1080 : 720;
    log('بحلل الصوت...');
    const au = await decodeAudio(file);
    let segs, dur;
    if (au && $('cut').value === '1') { segs = detectSpeech(au.samples, au.sr); dur = au.dur; }
    if (!segs || !segs.length) {
      const v = document.createElement('video'); v.src = URL.createObjectURL(file);
      await new Promise(r => v.onloadedmetadata = r);
      dur = au ? au.dur : v.duration; segs = [[0, dur]];
    }
    const outDur = segs.reduce((s, [a, b]) => s + (b - a), 0);
    const caps = planCaptions($('text').value, outDur, +$('wpc').value);
    await ff.writeFile('input.mp4', await fetchFile(file));
    for (let i = 0; i < caps.length; i++) await ff.writeFile(`cap${i}.png`, await captionPng(caps[i].words, W, H));
    log('جاري المونتاج...');
    const rc = await ff.exec(buildArgs(segs, caps, W, H, $('zoom').value === '1', !!au));
    if (rc !== 0) throw new Error('ffmpeg code ' + rc);
    const data = await ff.readFile('out.mp4');
    const url = URL.createObjectURL(new Blob([data.buffer], { type: 'video/mp4' }));
    $('out').src = url; $('out').hidden = false;
    $('dl').href = url; $('dl').download = 'reel.mp4'; $('dl').hidden = false;
    log('خلص. المدة ' + outDur.toFixed(1) + ' ثانية.');
    try { await ff.deleteFile('input.mp4'); await ff.deleteFile('out.mp4'); for (let i = 0; i < caps.length; i++) await ff.deleteFile(`cap${i}.png`); } catch (e) {}
  } catch (e) { log('حصل خطأ: ' + e.message + '\nجرب مقطع أقصر أو جودة 720.'); }
  $('go').disabled = false;
};

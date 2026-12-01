// Pure helpers (no browser needed). Used by app.js and tested in Node.
function detectSpeech(samples, sr, opts) {
  const o = Object.assign({ thresh: 0.02, minSilence: 0.35, pad: 0.08, win: 0.02 }, opts || {});
  const w = Math.max(1, Math.floor(sr * o.win));
  const n = Math.floor(samples.length / w);
  const loud = new Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < w; j++) { const v = samples[i * w + j]; s += v * v; }
    loud[i] = Math.sqrt(s / w) > o.thresh;
  }
  const segs = [];
  let start = null, lastLoud = -1;
  const gap = Math.ceil(o.minSilence / o.win);
  for (let i = 0; i < n; i++) {
    if (loud[i]) { if (start === null) start = i; lastLoud = i; }
    else if (start !== null && i - lastLoud >= gap) { segs.push([start, lastLoud + 1]); start = null; }
  }
  if (start !== null) segs.push([start, lastLoud + 1]);
  const dur = samples.length / sr;
  return segs.map(([a, b]) => [Math.max(0, a * o.win - o.pad), Math.min(dur, b * o.win + o.pad)])
    .filter(([a, b]) => b - a > 0.15);
}

// Split caption text into timed chunks. Words inside *stars* are gold.
function planCaptions(text, totalDur, wordsPerChunk) {
  const words = text.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const k = wordsPerChunk || 3;
  const chunks = [];
  for (let i = 0; i < words.length; i += k) chunks.push(words.slice(i, i + k));
  const total = words.length;
  let t = 0;
  return chunks.map(c => {
    const d = totalDur * c.length / total;
    const r = { words: c, start: t, end: t + d };
    t += d;
    return r;
  });
}

// Build ffmpeg args. segs: [[a,b]...] seconds in source. caps: count of caption PNGs (cap0.png...) with times.
function buildArgs(segs, caps, W, H, zoom, hasAudio) {
  const f = [];
  const outs = [];
  segs.forEach(([a, b], i) => {
    const z = zoom && i % 2 === 1 ? 1.12 : 1.0;
    f.push(`[0:v]trim=start=${a.toFixed(3)}:end=${b.toFixed(3)},setpts=PTS-STARTPTS,` +
      `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},` +
      (z > 1 ? `crop=iw/${z}:ih/${z},scale=${W}:${H},` : '') +
      `setsar=1,fps=30[v${i}]`);
    if (hasAudio) f.push(`[0:a]atrim=start=${a.toFixed(3)}:end=${b.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
    outs.push(`[v${i}]` + (hasAudio ? `[a${i}]` : ''));
  });
  f.push(`${outs.join('')}concat=n=${segs.length}:v=1:a=${hasAudio ? 1 : 0}[cv]` + (hasAudio ? '[ca]' : ''));
  let last = 'cv';
  caps.forEach((c, i) => {
    f.push(`[${last}][${i + 1}:v]overlay=x=(W-w)/2:y=H*0.62:enable='between(t,${c.start.toFixed(3)},${c.end.toFixed(3)})'[o${i}]`);
    last = `o${i}`;
  });
  const args = ['-i', 'input.mp4'];
  caps.forEach((c, i) => args.push('-i', `cap${i}.png`));
  args.push('-filter_complex', f.join(';'), '-map', `[${last}]`);
  if (hasAudio) args.push('-map', '[ca]');
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p');
  if (hasAudio) args.push('-c:a', 'aac', '-b:a', '128k');
  args.push('-movflags', '+faststart', 'out.mp4');
  return args;
}
if (typeof module !== 'undefined') module.exports = { detectSpeech, planCaptions, buildArgs };

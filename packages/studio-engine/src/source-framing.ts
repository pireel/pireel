export const BACKDROP_SAMPLE_WIDTH = 48;
export const BACKDROP_DIM = 0.28;
export const backdropBlurPx = (frameWidth: number) => Math.max(4, Math.round(frameWidth / 40));
export const backdropSampleSize = (frameWidth: number, frameHeight: number) => ({ width: BACKDROP_SAMPLE_WIDTH, height: Math.max(2, Math.round(BACKDROP_SAMPLE_WIDTH * frameHeight / Math.max(1, frameWidth))) });

export const SOURCE_BACKDROP_FUNCTION = `function(g, sample, img, sw0, sh0, x, y, w, h) {
  var sw = Math.max(1, sw0), sh = Math.max(1, sh0);
  var tw = ${BACKDROP_SAMPLE_WIDTH}, th = Math.max(2, Math.round(${BACKDROP_SAMPLE_WIDTH} * h / Math.max(1, w)));
  if (sample.width !== tw || sample.height !== th) { sample.width = tw; sample.height = th; }
  var s = sample.getContext('2d');
  var k = Math.max(tw / sw, th / sh);
  s.clearRect(0, 0, tw, th);
  s.drawImage(img, (tw - sw * k) / 2, (th - sh * k) / 2, sw * k, sh * k);
  var blur = Math.max(4, Math.round(w / 40));
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  if ('filter' in g) g.filter = 'blur(' + blur + 'px)';
  g.drawImage(sample, x - 2 * blur, y - 2 * blur, w + 4 * blur, h + 4 * blur);
  if ('filter' in g) g.filter = 'none';
  g.fillStyle = 'rgba(0,0,0,${BACKDROP_DIM})';
  g.fillRect(x, y, w, h);
  g.restore();
}`;

import {
  ShaderMount,
  ShaderFitOptions,
  heatmapFragmentShader,
  toProcessedHeatmap,
  getShaderColorFromString,
} from "@paper-design/shaders";

const COLORS = ["#8a4a14", "#c56e1c", "#e39a3c", "#f0c27a", "#ffe4b8", "#fff8ee"].map(getShaderColorFromString);
const COLOR_BACK = getShaderColorFromString("#00000000");
const STILL_FRAME = 1200;
const PROC_PAD = Math.ceil(Math.floor(1000 * 0.15) * 2.5);
const ZOOM = 4 / 7;
const FADE_MS = 980;

function stemValue(mark) {
  const raw = getComputedStyle(mark.parentElement).getPropertyValue("--one-stem").trim();
  const stem = parseFloat(raw);
  return Number.isFinite(stem) ? stem : 0.23;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function baselineOffset(mark) {
  const style = getComputedStyle(mark);
  const clone = mark.cloneNode(true);
  clone.style.cssText = [
    "position:fixed",
    "left:-10000px",
    "top:0",
    "margin:0",
    "visibility:hidden",
    `font-size:${style.fontSize}`,
    `font-weight:${style.fontWeight}`,
    `font-family:${style.fontFamily}`,
    `letter-spacing:${style.letterSpacing}`,
    `line-height:${style.lineHeight}`,
    "white-space:nowrap",
  ].join(";");
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;overflow:hidden;vertical-align:baseline;";
  clone.appendChild(marker);
  document.body.appendChild(clone);
  const offset = marker.getBoundingClientRect().bottom - clone.getBoundingClientRect().top;
  clone.remove();
  return offset;
}

function rasterizeWordmark(mark) {
  const style = getComputedStyle(mark);
  const markBox = mark.getBoundingClientRect();
  const one = mark.querySelector(".horizontal-smear");
  const mains = mark.lastChild;
  const previousTransform = one?.style.transform ?? "";
  if (one) one.style.transform = "none";
  const oneX = one ? one.getBoundingClientRect().left - markBox.left : 0;
  if (one) one.style.transform = previousTransform;
  const baseline = baselineOffset(mark);
  const pad = Math.ceil(markBox.height * 0.46);
  const scale = 2;
  const cssW = markBox.width + pad * 2;
  const cssH = markBox.height + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.ceil(cssW * scale));
  canvas.height = Math.max(2, Math.ceil(cssH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const fontSize = parseFloat(style.fontSize);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2.5, fontSize * 0.028);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const drawY = pad + baseline;
  const originX = pad + oneX + stemValue(mark) * fontSize;
  const drawGlyph = (text, x) => {
    ctx.strokeText(text, x, drawY);
    ctx.fillText(text, x, drawY);
  };

  ctx.save();
  ctx.translate(originX, 0);
  ctx.scale(-1, 1);
  ctx.translate(-originX, 0);
  drawGlyph("1", pad + oneX);
  ctx.restore();
  for (let i = 0; i < mains.data.length; i++) {
    const glyph = document.createRange();
    glyph.setStart(mains, i);
    glyph.setEnd(mains, i + 1);
    drawGlyph(mains.data[i], pad + glyph.getBoundingClientRect().left - markBox.left);
  }

  return {
    canvas,
    cssW,
    cssH,
    pad,
    markW: markBox.width,
    markH: markBox.height,
  };
}

function placeHost(root, mark, host, raster, image) {
  const rootBox = root.getBoundingClientRect();
  const markBox = mark.getBoundingClientRect();
  const procW = image.naturalWidth;
  const procH = image.naturalHeight;
  const imgW = procW - PROC_PAD * 2;
  const imgH = procH - PROC_PAD * 2;
  const visW = procW * ZOOM;
  const visH = procH * ZOOM;
  const unit = markBox.width / raster.markW;
  const scale = unit * raster.cssW / imgW;
  const hostW = visW * scale;
  const hostH = visH * scale;
  const visX = (procW - visW) / 2;
  const visY = (procH - visH) / 2;
  const markProcX = PROC_PAD + (raster.pad / raster.cssW) * imgW;
  const markProcY = PROC_PAD + (raster.pad / raster.cssH) * imgH;
  host.style.left = `${markBox.left - rootBox.left - (markProcX - visX) * scale}px`;
  host.style.top = `${markBox.top - rootBox.top - (markProcY - visY) * scale}px`;
  host.style.width = `${hostW}px`;
  host.style.height = `${hostH}px`;
  host.style.maskSize = `${(procW / visW) * 100}% ${(procH / visH) * 100}%`;
  host.style.webkitMaskSize = host.style.maskSize;
  host.style.maskPosition = "center";
  host.style.webkitMaskPosition = "center";
  return { imgW, imgH };
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(blob);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("heatmap image failed"));
    };
    image.src = url;
  });
}

function maskFromRaster(raster, procW, procH) {
  const imgW = procW - PROC_PAD * 2;
  const imgH = procH - PROC_PAD * 2;
  const letters = document.createElement("canvas");
  letters.width = procW;
  letters.height = procH;
  const letterCtx = letters.getContext("2d");
  if (!letterCtx) return null;
  letterCtx.drawImage(raster, PROC_PAD, PROC_PAD, imgW, imgH);
  const source = letterCtx.getImageData(0, 0, procW, procH);
  const src = source.data;
  const inset = 3;
  for (let y = 0; y < procH; y++) {
    for (let x = 0; x < procW; x++) {
      const i = (y * procW + x) * 4;
      const inside = x >= PROC_PAD + inset && x < PROC_PAD + imgW - inset && y >= PROC_PAD + inset && y < PROC_PAD + imgH - inset;
      const darkness = inside ? 1 - (0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) / 255 : 0;
      src[i] = 255;
      src[i + 1] = 255;
      src[i + 2] = 255;
      src[i + 3] = Math.round(Math.min(1, Math.max(0, darkness)) * 255);
    }
  }
  letterCtx.putImageData(source, 0, 0);

  const canvas = document.createElement("canvas");
  canvas.width = procW;
  canvas.height = procH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const halo = Math.max(8, Math.round(Math.min(imgW, imgH) * 0.022));
  ctx.clearRect(0, 0, procW, procH);
  ctx.filter = `blur(${halo}px)`;
  ctx.drawImage(letters, 0, 0);
  ctx.filter = "none";
  const pixels = ctx.getImageData(0, 0, procW, procH);
  const data = pixels.data;
  const cropX = procW * (1 - ZOOM) / 2;
  const cropY = procH * (1 - ZOOM) / 2;
  const fade = Math.max(72, Math.min(procW, procH) * 0.08);
  for (let y = 0; y < procH; y++) {
    for (let x = 0; x < procW; x++) {
      const i = (y * procW + x) * 4;
      const core = smoothstep(0.18, 0.52, data[i + 3] / 255);
      const edgeX = Math.min(x - cropX, procW - cropX - x);
      const edgeY = Math.min(y - cropY, procH - cropY - y);
      const edge = smoothstep(0, fade, Math.min(edgeX, edgeY));
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(core * edge * 255);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

export function startWordmarkHeat(root) {
  const mark = root?.querySelector(".wordmark");
  const host = root?.querySelector(".wordmark-heat");
  if (!mark || !host) return () => {};

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let mount = null;
  let token = 0;
  let timer = 0;
  let entranceTimer = 0;
  let dead = false;
  let revealed = false;
  let fontsReady = !document.fonts;
  let maskUrl = "";

  const settle = () => {
    window.clearTimeout(entranceTimer);
    root.classList.add("is-heat");
    root.classList.remove("is-heating");
    host.classList.add("is-on");
    revealed = true;
  };

  const playEntrance = () => {
    if (reduce.matches || revealed) {
      settle();
      return;
    }
    window.clearTimeout(entranceTimer);
    root.classList.add("is-heating");
    requestAnimationFrame(() => {
      if (dead) return;
      host.classList.add("is-on");
      entranceTimer = window.setTimeout(settle, FADE_MS + 40);
    });
  };

  const release = () => {
    mount?.dispose();
    mount = null;
    host.replaceChildren();
    if (maskUrl) URL.revokeObjectURL(maskUrl);
    maskUrl = "";
  };

  const clear = () => {
    window.clearTimeout(entranceTimer);
    release();
    host.classList.remove("is-on");
    host.style.maskImage = "";
    host.style.webkitMaskImage = "";
    root.classList.remove("is-heat", "is-heating");
  };

  const build = async () => {
    const ticket = ++token;
    window.clearTimeout(entranceTimer);
    const raster = rasterizeWordmark(mark);
    if (!raster) return;
    try {
      const processed = await toProcessedHeatmap(raster.canvas.toDataURL("image/png"));
      const image = await loadImage(processed.blob);
      if (dead || ticket !== token) return;
      const mask = maskFromRaster(raster.canvas, image.naturalWidth, image.naturalHeight);
      if (!mask) return;
      const nextMask = await new Promise((resolve, reject) => {
        mask.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("mask failed"))), "image/png");
      });
      if (dead || ticket !== token) {
        URL.revokeObjectURL(nextMask);
        return;
      }
      release();
      maskUrl = nextMask;
      placeHost(root, mark, host, raster, image);
      host.style.maskImage = `url("${maskUrl}")`;
      host.style.webkitMaskImage = host.style.maskImage;
      mount = new ShaderMount(
        host,
        heatmapFragmentShader,
        {
          u_image: image,
          u_contour: 0.16,
          u_angle: 0,
          u_noise: 0.22,
          u_innerGlow: 0.62,
          u_outerGlow: 0.14,
          u_colorBack: COLOR_BACK,
          u_colors: COLORS,
          u_colorsCount: COLORS.length,
          u_fit: ShaderFitOptions.contain,
          u_scale: 1,
          u_rotation: 0,
          u_offsetX: 0,
          u_offsetY: 0,
          u_originX: 0.5,
          u_originY: 0.5,
          u_worldWidth: 0,
          u_worldHeight: 0,
        },
        { alpha: true, premultipliedAlpha: true },
        reduce.matches ? 0 : 0.42,
        STILL_FRAME,
      );
      if (revealed || reduce.matches) settle();
      else playEntrance();
    } catch {
      if (!dead && ticket === token) clear();
    }
  };

  const schedule = () => {
    if (!fontsReady) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { build(); }, 80);
  };

  const onReduce = () => {
    if (!mount) return;
    mount.setSpeed(reduce.matches ? 0 : 0.42);
    if (reduce.matches) mount.setFrame(STILL_FRAME);
  };

  const start = () => {
    fontsReady = true;
    if (!dead) build();
  };
  if (document.fonts?.ready) document.fonts.ready.then(start);
  else start();
  const resize = new ResizeObserver(schedule);
  resize.observe(mark);
  reduce.addEventListener("change", onReduce);

  return () => {
    dead = true;
    window.clearTimeout(timer);
    window.clearTimeout(entranceTimer);
    resize.disconnect();
    reduce.removeEventListener("change", onReduce);
    clear();
  };
}

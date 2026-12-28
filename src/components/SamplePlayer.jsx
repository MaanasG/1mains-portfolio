import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { decodeTrack } from "./samplePeaks";

function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

function trackBpm(name) {
  const tagged = name.match(/(\d+)\s*bpm/i);
  if (tagged) return Number(tagged[1]);
  const nums = [...name.matchAll(/(?:^|[^\d])(\d{2,3})(?=[^\d]|$)/g)].map(match => Number(match[1]));
  return nums.find(n => n >= 70 && n <= 190) || 120;
}

const PALETTES = [
  [12, 42, 336],
  [188, 268, 156],
  [328, 198, 262],
  [78, 38, 168],
  [22, 348, 282],
  [168, 92, 210],
  [204, 176, 322],
  [292, 24, 56],
  [6, 48, 332],
  [152, 312, 52],
];

function motifOf(id) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const n = hash >>> 0;
  const [hue, alt, accent] = PALETTES[n % PALETTES.length];
  return { hue, alt, accent, motif: (n >>> 8) % 4 };
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 1.1c0-.7.8-1.2 1.4-.8l7 4.9c.5.4.5 1.2 0 1.6l-7 4.9c-.6.4-1.4-.1-1.4-.8V1.1z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <rect x="1.5" y="1" width="3" height="10" rx="1" />
      <rect x="7.5" y="1" width="3" height="10" rx="1" />
    </svg>
  );
}

function trackMeta(name) {
  const tags = [];
  const bpm = name.match(/(\d+)\s*bpm/i);
  if (bpm) tags.push(`${bpm[1]} bpm`);
  for (const match of name.matchAll(/\(([^)]+)\)/g)) {
    if (/bpm/i.test(match[1])) continue;
    match[1].split(",").forEach(part => {
      const clean = part.trim();
      if (clean) tags.push(clean);
    });
  }
  let title = name.replace(/!+/g, " ").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  title = title.replace(/^1mains\s*[-–—]\s*/i, "").trim();
  return {
    title: (title || name).toLowerCase(),
    tags: tags.slice(0, 4).map(tag => tag.toLowerCase()),
    bpm: trackBpm(name),
  };
}

const INTRO_FADE_MS = 3600;
let introPlayed = false;

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

export default function SamplePlayer({ groups = [], empty = "Drop audio files into the samples folder.", autoPlay = null }) {
  const tracks = useMemo(() => groups.flatMap(g => g.tracks || []), [groups]);
  const audioRef = useRef(null);
  const panelRef = useRef(null);
  const loadedId = useRef(null);
  const pendingSeek = useRef(null);
  const stopScrub = useRef(null);
  const fadeRaf = useRef(0);
  const introUnlock = useRef(null);
  const [currentId, setCurrentId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [scrubbing, setScrubbing] = useState(null);
  const [liveDuration, setLiveDuration] = useState(0);
  const [decoded, setDecoded] = useState({});
  const [leaving, setLeaving] = useState(null);

  const current = tracks.find(t => t.id === currentId) || null;
  const duration = liveDuration || current?.duration || decoded[current?.src]?.duration || 0;
  const progress = scrubbing ?? (duration ? Math.min(1, time / duration) : 0);
  const shownTime = scrubbing == null ? time : scrubbing * duration;

  useEffect(() => {
    document.body.classList.toggle("player-open", Boolean(current));
    return () => document.body.classList.remove("player-open");
  }, [current]);

  useEffect(() => () => {
    stopScrub.current?.();
    if (fadeRaf.current) cancelAnimationFrame(fadeRaf.current);
    introUnlock.current?.();
  }, []);

  function stopFade() {
    if (fadeRaf.current) cancelAnimationFrame(fadeRaf.current);
    fadeRaf.current = 0;
  }

  function fadeVolume(audio, to, ms) {
    stopFade();
    const from = audio.volume;
    if (ms <= 0 || Math.abs(to - from) < 0.001) {
      audio.volume = to;
      return;
    }
    const started = performance.now();
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - started) / ms));
      audio.volume = Math.min(1, Math.max(0, from + (to - from) * easeInOut(t)));
      if (t < 1) fadeRaf.current = requestAnimationFrame(tick);
      else fadeRaf.current = 0;
    };
    fadeRaf.current = requestAnimationFrame(tick);
  }

  useEffect(() => {
    if (!leaving) return undefined;
    const timer = window.setTimeout(() => setLeaving(null), 320);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return undefined;
    let cancel = false;
    let started = false;
    const run = async () => {
      for (const track of tracks) {
        if (cancel) return;
        if (track.peaks) continue;
        try {
          const meta = await decodeTrack(track.src);
          if (!cancel) setDecoded(prev => prev[track.src] ? prev : { ...prev, [track.src]: meta });
        } catch {
          /* duration stays unset if a file can't be read */
        }
      }
    };
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || started) return;
      started = true;
      const start = () => { if (!cancel) run(); };
      if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 1200 });
      else window.setTimeout(start, 400);
    }, { rootMargin: "160px 0px" });
    io.observe(panel);
    return () => {
      cancel = true;
      io.disconnect();
    };
  }, [tracks]);

  useEffect(() => {
    if (!autoPlay || introPlayed) return undefined;
    const track = tracks.find(item => item.name.toLowerCase().includes(autoPlay));
    const audio = audioRef.current;
    if (!track || !audio) return undefined;

    let alive = true;

    const clearUnlock = () => {
      if (!introUnlock.current) return;
      introUnlock.current();
      introUnlock.current = null;
    };

    const begin = () => {
      if (!alive || introPlayed || loadedId.current) return;
      stopScrub.current?.();
      pendingSeek.current = null;
      setScrubbing(null);
      setLeaving(null);
      audio.src = track.src;
      audio.volume = 0;
      loadedId.current = track.id;
      setCurrentId(track.id);
      setTime(0);
      setLiveDuration(track.duration || 0);
      audio.play().then(() => {
        if (!alive) return;
        clearUnlock();
        fadeVolume(audio, 1, INTRO_FADE_MS);
        window.setTimeout(() => {
          if (alive) introPlayed = true;
        }, 0);
      }).catch(() => {
        if (!alive || introPlayed) return;
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        audio.volume = 1;
        loadedId.current = null;
        setCurrentId(null);
        setPlaying(false);
        const onGesture = (event) => {
          if (introPlayed || loadedId.current) return;
          if (event.target instanceof Element && event.target.closest(".sample-row, .now-bar, .catalog-switch")) return;
          clearUnlock();
          begin();
        };
        introUnlock.current = () => {
          window.removeEventListener("pointerdown", onGesture, true);
          window.removeEventListener("touchstart", onGesture, true);
          window.removeEventListener("keydown", onGesture, true);
        };
        window.addEventListener("pointerdown", onGesture, true);
        window.addEventListener("touchstart", onGesture, true);
        window.addEventListener("keydown", onGesture, true);
      });
    };

    begin();
    return () => {
      alive = false;
      clearUnlock();
      stopFade();
      if (introPlayed) return;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audio.volume = 1;
      loadedId.current = null;
    };
  }, [autoPlay, tracks]);

  function toggle(track) {
    const audio = audioRef.current;
    introPlayed = true;
    introUnlock.current?.();
    stopFade();
    if (loadedId.current === track.id) {
      if (!audio.paused) {
        audio.pause();
        return;
      }
      if (audio.ended || (audio.duration && audio.currentTime >= audio.duration - 0.05)) audio.currentTime = 0;
    } else {
      stopScrub.current?.();
      pendingSeek.current = null;
      setScrubbing(null);
      setLeaving(null);
      audio.src = track.src;
      loadedId.current = track.id;
      setCurrentId(track.id);
      setTime(0);
      setLiveDuration(track.duration || 0);
    }
    audio.volume = 1;
    audio.play().catch(() => {});
  }

  function seek(ratio) {
    const el = audioRef.current;
    const wanted = Math.min(1, Math.max(0, ratio));
    if (el.readyState < 1 || !Number.isFinite(el.duration) || el.duration <= 0) {
      pendingSeek.current = wanted;
      setTime(wanted * duration);
      return;
    }
    const next = wanted * el.duration;
    el.currentTime = next;
    setTime(next);
  }

  function startScrub(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    stopScrub.current?.();
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const id = event.pointerId;
    const ratioAt = (e) => Math.min(1, Math.max(0, (e.clientX - left) / width));
    let ratio = ratioAt(event);

    const move = (e) => {
      if (e.pointerId !== id) return;
      ratio = ratioAt(e);
      setScrubbing(ratio);
    };
    const end = (e) => {
      if (e.pointerId !== id) return;
      if (e.type === "pointerup") ratio = ratioAt(e);
      cleanup();
      seek(ratio);
      setScrubbing(null);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopScrub.current = null;
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopScrub.current = cleanup;
    setScrubbing(ratio);
    seek(ratio);
  }

  const scrubHandlers = {
    onPointerDown: startScrub,
    onKeyDown: (event) => {
      const step = duration ? 5 / duration : 0.05;
      const moves = {
        ArrowRight: progress + step,
        ArrowUp: progress + step,
        ArrowLeft: progress - step,
        ArrowDown: progress - step,
        Home: 0,
        End: 1,
      };
      if (!(event.key in moves)) return;
      event.preventDefault();
      seek(moves[event.key]);
    },
  };

  function onLoadedMetadata(event) {
    const el = event.currentTarget;
    if (Number.isFinite(el.duration)) setLiveDuration(el.duration);
    if (pendingSeek.current != null && Number.isFinite(el.duration)) {
      el.currentTime = pendingSeek.current * el.duration;
      setTime(el.currentTime);
      pendingSeek.current = null;
    }
  }

  function stop() {
    if (!current) return;
    const audio = audioRef.current;
    introPlayed = true;
    introUnlock.current?.();
    stopFade();
    setLeaving({ track: current, time: shownTime, duration, progress, playing });
    audio.pause();
    audio.volume = 1;
    audio.removeAttribute("src");
    audio.load();
    loadedId.current = null;
    stopScrub.current?.();
    pendingSeek.current = null;
    setScrubbing(null);
    setCurrentId(null);
    setPlaying(false);
    setTime(0);
    setLiveDuration(0);
  }

  const bar = current
    ? { track: current, time: shownTime, duration, progress, playing }
    : leaving;

  if (!tracks.length) {
    return (
      <div className="sample-panel">
        <p className="sample-empty">{empty}</p>
      </div>
    );
  }

    return (
      <>
      <div className="sample-panel" ref={panelRef}>
        {groups.map(group => (
          <div className="sample-group" key={group.group}>
            {groups.length > 1 && (
              <div className="sample-group-head">
                <span>{group.group}</span>
                <span>{group.tracks.length}</span>
              </div>
            )}
            {group.tracks.map((track) => {
              const active = track.id === currentId;
              const total = active && duration ? duration : (decoded[track.src]?.duration || track.duration || 0);
              const { title, tags, bpm } = trackMeta(track.name);
              const motif = motifOf(track.id);
              return (
                <div
                  className={active && playing ? "sample-row is-playing" : active ? "sample-row is-active" : "sample-row"}
                  key={track.id}
                  onClick={() => toggle(track)}
                  style={{
                    "--glow-h": motif.hue,
                    "--glow-b": motif.alt,
                    "--glow-c": motif.accent,
                    "--cycle": `${((12 * 60) / bpm).toFixed(2)}s`,
                  }}
                >
                  <div className="sample-glow" data-motif={motif.motif} aria-hidden="true" />
                  <button
                    type="button"
                    className="sample-play"
                    aria-label={`${active && playing ? "Pause" : "Play"} ${track.name}`}
                  >
                    {active && playing ? <PauseIcon /> : <PlayIcon />}
                  </button>
                  <div className="sample-info">
                    <div className="sample-name" title={track.name}>{title}</div>
                    {tags.length > 0 && <div className="sample-tags">{tags.join(" · ")}</div>}
                  </div>
                  <div className="sample-time">{active ? fmtTime(shownTime) : fmtTime(total)}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={onLoadedMetadata}
        onDurationChange={onLoadedMetadata}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />

      {bar && createPortal(
        <div
          className={current ? "now-bar" : "now-bar is-leaving"}
          role="region"
          aria-label="now playing"
          inert={!current}
        >
          <button
            type="button"
            className="sample-play"
            aria-label={bar.playing ? "Pause" : "Play"}
            onClick={() => current && toggle(current)}
          >
            {bar.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <div className="now-main">
            <div className="now-name" title={bar.track.name}>{trackMeta(bar.track.name).title}</div>
            <div
              className={scrubbing == null ? "now-track" : "now-track is-scrubbing"}
              role="slider"
              tabIndex={0}
              aria-label={`Seek ${bar.track.name}`}
              aria-valuemin={0}
              aria-valuemax={Math.round(bar.duration)}
              aria-valuenow={Math.round(bar.time)}
              aria-valuetext={`${fmtTime(bar.time)} of ${fmtTime(bar.duration)}`}
              style={{ "--progress": `${bar.progress * 100}%` }}
              {...scrubHandlers}
            >
              <div className="now-fill" />
              <div className="now-thumb" />
            </div>
          </div>
          <div className="now-time">{fmtTime(bar.time)} / {fmtTime(bar.duration)}</div>
          <button type="button" className="now-close" aria-label="Stop" onClick={stop}>×</button>
        </div>,
        document.body
      )}
    </>
  );
}

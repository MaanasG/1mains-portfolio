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

export default function SamplePlayer({ groups = [], empty = "Drop audio files into the samples folder." }) {
  const tracks = useMemo(() => groups.flatMap(g => g.tracks || []), [groups]);
  const audioRef = useRef(null);
  const panelRef = useRef(null);
  const loadedId = useRef(null);
  const seekRatio = useRef(null);
  const awaitingMeta = useRef(false);
  const [currentId, setCurrentId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [liveDuration, setLiveDuration] = useState(0);
  const [decoded, setDecoded] = useState({});

  const current = tracks.find(t => t.id === currentId) || null;
  const duration = liveDuration || current?.duration || 0;
  const progress = duration ? Math.min(1, time / duration) : 0;

  useEffect(() => {
    document.body.classList.toggle("player-open", Boolean(current));
    return () => document.body.classList.remove("player-open");
  }, [current]);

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

  function ensure(track) {
    const audio = audioRef.current;
    if (loadedId.current !== track.id) {
      audio.src = track.src;
      loadedId.current = track.id;
      setCurrentId(track.id);
      setLiveDuration(track.duration || 0);
    }
    return audio;
  }

  function toggle(track) {
    const audio = audioRef.current;
    if (loadedId.current === track.id && !audio.paused) {
      audio.pause();
      return;
    }
    const el = ensure(track);
    if (el.ended || (el.duration && el.currentTime >= el.duration - 0.05)) el.currentTime = 0;
    el.play().catch(() => {});
  }

  function seek(track, ratio) {
    const el = ensure(track);
    seekRatio.current = ratio;
    const apply = () => {
      const wanted = seekRatio.current;
      if (wanted == null) return;
      const dur = Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : (track.duration || decoded[track.src]?.duration || 0);
      if (!dur) return;
      const next = Math.min(dur, Math.max(0, wanted * dur));
      if (Math.abs(el.currentTime - next) > 0.03) el.currentTime = next;
      setTime(next);
      if (Number.isFinite(el.duration) && el.duration > 0) setLiveDuration(el.duration);
    };
    if (el.readyState >= 1) apply();
    else if (!awaitingMeta.current) {
      awaitingMeta.current = true;
      el.addEventListener("loadedmetadata", () => {
        awaitingMeta.current = false;
        apply();
      }, { once: true });
    }
    if (el.paused) el.play().catch(() => {});
  }

  function scrub(track, event) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seek(track, ratio);
  }

  function scrubHandlers(track) {
    return {
      onPointerDown: (event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        scrub(track, event);
      },
      onPointerMove: (event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) scrub(track, event);
      },
    };
  }

  function stop() {
    const audio = audioRef.current;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    loadedId.current = null;
    setCurrentId(null);
    setPlaying(false);
    setTime(0);
    setLiveDuration(0);
  }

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
              const amount = active ? progress : 0;
              const { title, tags, bpm } = trackMeta(track.name);
              const motif = motifOf(track.id);
              return (
                <div
                  className={active && playing ? "sample-row is-playing" : active ? "sample-row is-active" : "sample-row"}
                  key={track.id}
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
                    onClick={() => toggle(track)}
                  >
                    {active && playing ? <PauseIcon /> : <PlayIcon />}
                  </button>
                  <div className="sample-info">
                    <div className="sample-name" title={track.name}>{title}</div>
                    {tags.length > 0 && <div className="sample-tags">{tags.join(" · ")}</div>}
                  </div>
                  <div className="sample-time">{active ? fmtTime(time) : fmtTime(total)}</div>
                  <div
                    className="sample-seek"
                    role="slider"
                    tabIndex={0}
                    aria-label={`Seek ${track.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(amount * 100)}
                    {...scrubHandlers(track)}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                      e.preventDefault();
                      const next = Math.min(1, Math.max(0, amount + (e.key === "ArrowRight" ? 0.05 : -0.05)));
                      seek(track, next);
                    }}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setLiveDuration(e.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />

      {current && createPortal(
        <div className="now-bar" role="region" aria-label="now playing">
          <button
            type="button"
            className="sample-play"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => toggle(current)}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <div className="now-main">
            <div className="now-name" title={current.name}>{trackMeta(current.name).title}</div>
            <div
              className="now-track"
              role="slider"
              tabIndex={0}
              aria-label={`Seek ${current.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              {...scrubHandlers(current)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const next = Math.min(1, Math.max(0, progress + (e.key === "ArrowRight" ? 0.05 : -0.05)));
                seek(current, next);
              }}
            >
              <div className="now-fill" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
          <div className="now-time">{fmtTime(time)}</div>
          <button type="button" className="now-close" aria-label="Stop" onClick={stop}>×</button>
        </div>,
        document.body
      )}
    </>
  );
}

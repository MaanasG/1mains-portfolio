import { useState, useEffect, useLayoutEffect, useRef } from "react";
import SamplePlayer from "./components/SamplePlayer";
import DATA from "./portfolio-data.json";
import SAMPLES from "virtual:samples";
import BEATS from "virtual:beats";
import REELS from "virtual:reels";
import { startSmoothScroll } from "./smoothScroll";

function fmtStreams(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return n.toString();
}

const geniusProfile = DATA.socials.find(s => /genius/i.test(s.name));
const moreProduction = geniusProfile?.url
  ? { id: "more", more: true, url: geniusProfile.url }
  : null;
const productionItems = moreProduction ? [...DATA.productions, moreProduction] : DATA.productions;

function Productions() {
  return (
    <div className="prod-shelf">
      {productionItems.map(prod => (
        <a
          key={prod.id}
          className={`prod-card${prod.more ? " is-more" : ""}`}
          href={prod.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={prod.more ? "More productions on Genius" : `${prod.artist}, ${prod.title}`}
        >
          <span className="prod-card-art">
            {prod.more ? (
              <span className="prod-card-more">and more</span>
            ) : (
              <img src={prod.cover} alt="" decoding="async" loading="lazy" />
            )}
          </span>
          <span className="prod-card-copy">
            <span className="prod-card-title">{prod.more ? "and more" : prod.title}</span>
            <span className="prod-card-artist">{prod.more ? "genius" : prod.artist}</span>
          </span>
        </a>
      ))}
    </div>
  );
}

function DawScroll() {
  const items = [...DATA.daws, ...DATA.daws];
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const io = new IntersectionObserver(([entry]) => {
      el.classList.toggle("is-on", entry.isIntersecting);
    }, { rootMargin: "80px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div className={`daw-track flex items-center gap-12 whitespace-nowrap`} ref={ref}>
      {items.map((d, i) => (
        <div key={`${d.name}-${i}`} className="flex-shrink-0 flex flex-col items-center gap-2">
          <img
            src={d.logo}
            alt={d.name}
            className="w-8 h-8 object-contain opacity-55"
            decoding="async"
            onError={e => { e.target.style.display = "none"; }}
          />
          <span className="text-white/35 text-[0.68rem] tracking-[0.14em] uppercase">{d.name}</span>
        </div>
      ))}
    </div>
  );
}

function ReelColumns({ items }) {
  const ref = useRef(null);
  const files = items.filter(item => item.type === "file");

  useEffect(() => {
    const root = ref.current;
    const frame = root?.parentElement;
    if (!root || !frame) return;
    const videos = [...root.querySelectorAll("video")];
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let sectionOn = false;
    let scrolling = false;
    let scrollTimer = 0;

    const apply = () => {
      const allow = sectionOn && !scrolling && !motion.matches;
      videos.forEach(video => {
        if (allow && video.dataset.on === "1") video.play().catch(() => {});
        else video.pause();
      });
    };

    const clip = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        entry.target.dataset.on = entry.isIntersecting ? "1" : "0";
      });
      apply();
    }, { root: frame, threshold: 0.55 });
    videos.forEach(video => clip.observe(video));

    const section = new IntersectionObserver(([entry]) => {
      sectionOn = entry.isIntersecting;
      frame.classList.toggle("is-live", sectionOn);
      apply();
    }, { threshold: 0.12 });
    section.observe(frame);

    const onScroll = () => {
      if (!scrolling) {
        scrolling = true;
        apply();
      }
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        scrolling = false;
        apply();
      }, 140);
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      clip.disconnect();
      section.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(scrollTimer);
      videos.forEach(video => video.pause());
    };
  }, [files.length]);

  if (!files.length) {
    return <p className="reel-empty">Drop clips into the reels folder, or add reel links to reels/links.txt.</p>;
  }

  const columns = [0, 1, 2].map(col => {
    const picked = [];
    for (let step = 0; picked.length < 3; step += 1) picked.push(files[(col + step * 3) % files.length]);
    return picked;
  });
  const eagerSrc = new Set();

  return (
    <div className="reel-columns" ref={ref} aria-label="reels">
      {columns.map((col, i) => (
        <div className="reel-col" key={i}>
          <div className="reel-track" style={{ "--reel-dur": `${11 + i * 2.5}s`, "--reel-delay": `${-i * 2.2}s` }}>
            {[...col, ...col].map((item, j) => {
              const lead = !eagerSrc.has(item.src);
              if (lead) eagerSrc.add(item.src);
              return (
                <video
                  key={`${item.id}-${j}`}
                  src={item.src}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-label={item.name}
                  onLoadedData={(e) => e.currentTarget.classList.add("is-ready")}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function BetaTools() {
  const items = Array.isArray(DATA.betaTools) ? DATA.betaTools : [];
  if (!items.length) return null;

  return (
    <div className="beta-row">
      {items.map((t, idx) => (
        t.url ? (
          <a key={t.label || idx} href={t.url} target="_blank" rel="noopener noreferrer">
            {t.label}
          </a>
        ) : (
          <span key={t.label || idx}>{t.label}</span>
        )
      ))}
    </div>
  );
}

function useReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = document.querySelectorAll(".reveal");
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.16, rootMargin: "0px 0px -8% 0px" });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);
}

function CursorGlow() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarse = window.matchMedia("(pointer: coarse)");
    if (reduce.matches || coarse.matches) return;
    const ctx = canvas.getContext("2d");
    const marks = [];
    let dpr = 1;
    let raf = 0;
    let primed = false;
    let lastX = 0;
    let lastY = 0;

    const fit = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();

    const spawn = (x, y) => {
      const count = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) {
        const hot = Math.random() > 0.65;
        marks.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + (i - (count - 1) / 2) * 7 + (Math.random() - 0.5) * 4,
          len: 5 + Math.random() * (hot ? 16 : 9),
          life: 1,
          decay: 0.008 + Math.random() * 0.007,
          hot,
        });
      }
      if (marks.length > 260) marks.splice(0, marks.length - 260);
    };

    const draw = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.lineCap = "butt";
      ctx.shadowBlur = 6;
      ctx.shadowColor = "rgba(255, 140, 32, 0.9)";
      for (let i = marks.length - 1; i >= 0; i--) {
        const mark = marks[i];
        mark.life -= mark.decay;
        if (mark.life <= 0) {
          marks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = mark.life * mark.life;
        ctx.strokeStyle = mark.hot ? "rgba(255, 244, 220, 0.98)" : "rgba(255, 176, 54, 0.95)";
        ctx.lineWidth = mark.hot ? 1.6 : 1.15;
        ctx.beginPath();
        ctx.moveTo(mark.x - mark.len * 0.5, mark.y);
        ctx.lineTo(mark.x + mark.len * 0.5, mark.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      raf = marks.length ? requestAnimationFrame(draw) : 0;
    };

    const move = (event) => {
      const x = event.clientX;
      const y = event.clientY;
      canvas.classList.add("is-on");
      if (!primed) {
        lastX = x;
        lastY = y;
        primed = true;
        return;
      }
      let dx = x - lastX;
      let dy = y - lastY;
      let dist = Math.hypot(dx, dy);
      const gap = 22;
      while (dist >= gap) {
        const step = gap / dist;
        lastX += dx * step;
        lastY += dy * step;
        spawn(lastX, lastY);
        dx = x - lastX;
        dy = y - lastY;
        dist = Math.hypot(dx, dy);
      }
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const hide = () => canvas.classList.remove("is-on");
    window.addEventListener("pointermove", move);
    window.addEventListener("resize", fit);
    document.documentElement.addEventListener("mouseleave", hide);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", fit);
      document.documentElement.removeEventListener("mouseleave", hide);
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas className="cursor-glow" ref={ref} aria-hidden="true" />;
}

const HERO_VIDEO_START = 2;

export default function Portfolio() {
  const heroRef = useRef(null);

  useEffect(() => startSmoothScroll(), []);
  const [catalog, setCatalog] = useState("samples");
  const switchRef = useRef(null);
  const [underline, setUnderline] = useState({ x: 0, w: 0 });
  const store = DATA.links.find(l => /store/i.test(l.label));
  const archive = DATA.links.find(l => /telegram/i.test(l.label));
  useReveal();

  useEffect(() => {
    const video = heroRef.current;
    if (!video) return undefined;
    const cue = () => {
      if (video.currentTime < 0.35) video.currentTime = HERO_VIDEO_START;
    };
    const io = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= 0.25) video.play().catch(() => {});
      else video.pause();
    }, { threshold: [0, 0.25] });
    video.addEventListener("loadedmetadata", cue);
    video.addEventListener("seeked", cue);
    io.observe(video);
    return () => {
      video.removeEventListener("loadedmetadata", cue);
      video.removeEventListener("seeked", cue);
      io.disconnect();
    };
  }, []);

  const streamsLabel = fmtStreams(DATA.streamCount);

  useLayoutEffect(() => {
    const root = switchRef.current;
    if (!root) return undefined;
    let cancel = false;
    const measure = () => {
      const selected = root.querySelector('[aria-selected="true"]');
      if (!selected) return;
      const rootBox = root.getBoundingClientRect();
      const box = selected.getBoundingClientRect();
      setUnderline({ x: box.left - rootBox.left, w: box.width });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    root.querySelectorAll("button").forEach(button => ro.observe(button));
    document.fonts?.ready.then(() => { if (!cancel) measure(); });
    return () => {
      cancel = true;
      ro.disconnect();
    };
  }, [catalog]);

  return (
    <>
      <CursorGlow />
      <a className="brand" id="top" href="#top" aria-label="1mains">
        <img src="/favicon.svg" alt="" />
      </a>

      <section className="hero">
        <div className="hero-media" aria-hidden="true">
          <video ref={heroRef} autoPlay loop playsInline muted preload="auto" fetchPriority="high">
            <source src="/bg.mp4" type="video/mp4" />
          </video>
          <div className="hero-shade" />
        </div>
        <div className="hero-copy">
          <h1 className="wordmark">
            <span className="horizontal-smear">1</span>mains
          </h1>
          <p className="hero-liner">indian american record producer</p>
          <p className="hero-liner is-soft">based in nyc</p>
        </div>
      </section>

      <main>
        <section className="band preview-band" id="previews">
          <div className="preview-layout">
            <div className="preview-main reveal">
              <p className="band-kicker">previews</p>
              <div className="catalog-switch" role="tablist" aria-label="preview catalog" ref={switchRef}>
                <button type="button" role="tab" aria-selected={catalog === "samples"} onClick={() => setCatalog("samples")}>samples</button>
                <button type="button" role="tab" aria-selected={catalog === "beats"} onClick={() => setCatalog("beats")}>beats</button>
                <span
                  className="catalog-underline"
                  style={{ transform: `translateX(${underline.x}px)`, width: underline.w }}
                  aria-hidden="true"
                />
              </div>
              <SamplePlayer
                key={catalog}
                groups={catalog === "beats" ? BEATS : SAMPLES}
                empty={catalog === "beats" ? "Drop audio files into the beats folder." : "Drop audio files into the samples folder."}
              />
              {(catalog === "beats" ? store : archive) && (
                <a
                  className="sample-more"
                  href={catalog === "beats" ? store.url : archive.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {catalog === "beats" ? "beat store →" : "samples archive →"}
                </a>
              )}
            </div>
            <div className="preview-reels" id="reels">
              <ReelColumns items={REELS} />
            </div>
          </div>
        </section>

        <section className="band work-band" id="work">
          <div className="work-layout reveal">
            <div className="work-head">
              <p className="band-kicker">productions</p>
              <p className="streams-quiet">{streamsLabel} streams</p>
            </div>
            <Productions />
          </div>
        </section>

        <section className="band tools-band" id="tools">
          <div className="tools-layout reveal">
            <div>
              <p className="band-kicker">tools</p>
              <div className="tool-marquee">
                <DawScroll />
              </div>
            </div>
            <div className="tools-links">
              <p className="band-kicker">links</p>
              <BetaTools />
            </div>
          </div>
        </section>

        <section className="band" id="about">
          <div className="about-quote-frame" aria-hidden="true">
            <p className="about-quote">“</p>
          </div>
          <p className="band-kicker">about</p>
          <div className="about-layout">
            <a className="about-photo-link" href="https://www.maanasgopi.com" target="_blank" rel="noopener noreferrer" aria-label="Maanas Gopi">
              <img className="about-photo" src={DATA.about.image} alt="" decoding="async" loading="lazy" />
            </a>
            <div className="about-copy">
              {DATA.about.paragraphs.map(text => (
                <p key={text}>
                  {text.startsWith("Maanas Gopi") ? (
                    <>
                      <a className="about-name" href="https://www.maanasgopi.com" target="_blank" rel="noopener noreferrer">Maanas Gopi</a>
                      {text.slice("Maanas Gopi".length)}
                    </>
                  ) : text}
                </p>
              ))}
              <a className="about-genius" href={geniusProfile?.url || "https://genius.com/artists/1mains"} target="_blank" rel="noopener noreferrer">Genius →</a>
            </div>
          </div>
        </section>

        <section className="band contact-band" id="contact">
          <p className="band-kicker">contact</p>
          <div className="contact-marks reveal">
            {[
              ...DATA.socials.map(s => ({ name: s.name, url: s.url, icon: s.icon })),
              ...DATA.links.filter(l => l.icon).map(l => ({ name: l.label, url: l.url, icon: l.icon, note: l.description })),
            ].map(item => (
              <a key={item.name} className="contact-mark" href={item.url} target="_blank" rel="noopener noreferrer">
                <img src={item.icon} alt="" />
                <span>
                  {item.name}
                  {item.note && <small>{item.note}</small>}
                </span>
              </a>
            ))}
          </div>
        </section>
      </main>

      <footer className="colophon">1mains</footer>
    </>
  );
}

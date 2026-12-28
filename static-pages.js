import fs from "fs";
import path from "path";
import { syncMuso } from "./scripts/sync-muso.mjs";

const SITE = "https://www.mains.live";
const CSS_PATH = path.resolve("src/credits.css");
const DATA_PATH = path.resolve("src/data/credits.json");

const LINK_LABELS = [
  ["spotify", "spotify"],
  ["appleMusic", "apple music"],
  ["youtube", "youtube"],
  ["genius", "genius"],
  ["qobuz", "qobuz"],
  ["tidal", "tidal"],
  ["muso", "muso"],
  ["bandcamp", "bandcamp"],
  ["shazam", "shazam"],
];

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function load() {
  return JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
}

function link(href, label) {
  return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}

function metaBits(track) {
  const bits = [];
  if (track.album) bits.push(esc(track.album));
  if (track.role) bits.push(esc(/^songwriter$/i.test(track.role) ? "Songwriter" : track.role));
  if (track.year) bits.push(esc(track.year));
  if (track.label) bits.push(esc(track.label));
  return bits.join(" · ");
}

function trackLinks(track) {
  const items = [];
  for (const [key, label] of LINK_LABELS) {
    if (track.links?.[key]) items.push(link(track.links[key], label));
  }
  for (const note of track.notes || []) {
    if (note.url) items.push(link(note.url, note.text));
  }
  return items.length ? `<p class="links">${items.join("")}</p>` : "";
}

function trackItem(track) {
  const meta = metaBits(track);
  return `<li>
      <a class="song" href="${esc(track.links?.spotify || track.links?.appleMusic || track.links?.youtube || "/credits")}">${esc(track.song)}</a>
      <p class="by">${esc(track.artist)}${meta ? ` · ${meta}` : ""}</p>
      ${trackLinks(track)}
    </li>`;
}

function musicGroup(artist) {
  const node = {
    "@type": "MusicGroup",
    name: artist.name,
    alternateName: artist.alternateName,
    url: artist.url,
  };
  if (artist.sameAs?.length) node.sameAs = artist.sameAs;
  return node;
}

function recordings(tracks) {
  return tracks.map((track) => {
    const node = {
      "@type": "MusicRecording",
      name: track.song,
      byArtist: { "@type": "MusicGroup", name: track.artist },
    };
    if (track.album) node.inAlbum = { "@type": "MusicAlbum", name: track.album };
    if (track.year) node.datePublished = String(track.year);
    const sameAs = LINK_LABELS.map(([key]) => track.links?.[key]).filter(Boolean);
    if (sameAs.length) node.sameAs = sameAs;
    return node;
  });
}

function shell({ title, description, pathName, body, graph }) {
  const url = `${SITE}${pathName}`;
  const jsonLd = graph
    ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${SITE}/genius-profile.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${SITE}/genius-profile.jpg" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@500;600;700&amp;display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/credits.css" />
  ${jsonLd}
</head>
<body>
  <header>
    <a class="mark" href="/" aria-label="1mains"><img src="/favicon.svg" alt="" /></a>
    <nav aria-label="primary">
      <a href="/">home</a>
      <a href="/credits"${pathName === "/credits" ? ' aria-current="page"' : ""}>credits</a>
      <a href="/proof"${pathName === "/proof" ? ' aria-current="page"' : ""}>proof</a>
    </nav>
  </header>
  <main>
    ${body}
  </main>
</body>
</html>
`;
}

function renderCredits(data) {
  const charts = data.charts.map((chart) => `
      <li>
        <a href="${esc(chart.file)}">${esc(chart.line)}</a>
        <span>${esc(chart.detail)}</span>
      </li>`).join("");

  const elsewhere = data.elsewhere.map((item) => link(item.url, item.label)).join("");

  const body = `
    <p class="kicker">1mains</p>
    <h1>Credits</h1>
    <p class="streams">${data.tracks?.length ? `${esc(data.tracks.length)} credits · ` : ""}${esc(data.streams.label)} · as of ${esc(data.streams.asOf)}${data.source?.provider === "muso" && data.source.profileId ? ` · live via ${link(`https://muso.ai/profile/${data.source.profileId}`, "muso")}` : ""}</p>
    <ul class="credits">
      ${data.tracks.map(trackItem).join("")}
    </ul>
    <section class="charts">
      <h2>Charts</h2>
      <ul>${charts}</ul>
    </section>
    <nav class="elsewhere" aria-label="elsewhere">${elsewhere}</nav>`;

  return shell({
    title: "Credits · 1mains",
    description: "Production credits for 1mains — LOST IN YOU, Lefty, they don’t even know, and more.",
    pathName: "/credits",
    body,
    graph: [musicGroup(data.artist), ...recordings(data.tracks)],
  });
}

function renderProof(data) {
  const items = [
    ...data.charts.map((chart) => `
      <figure>
        <img src="${esc(chart.file)}" alt="${esc(chart.alt)}" width="360" />
        <figcaption>${esc(chart.alt)}</figcaption>
      </figure>`),
    `
      <p>${link("https://www.youtube.com/watch?v=tNcpeMgaQao", "LOST IN YOU · Chill Nation")}</p>
      <p>${link("https://www.youtube.com/watch?v=MWHIV79BHfc", "LOST IN YOU · Red Rocks")} · ${link("https://www.youtube.com/watch?v=MWHIV79BHfc&t=2624s", "43:44")}</p>`,
  ].join("");

  const body = `
    <p class="kicker">1mains</p>
    <h1>Proof</h1>
    <p class="streams">chart screenshots and live links</p>
    ${items}
    <nav class="elsewhere" aria-label="elsewhere"><a href="/credits">credits</a></nav>`;

  return shell({
    title: "Proof · 1mains",
    description: "Chart screenshots and live performance links for 1mains production credits.",
    pathName: "/proof",
    body,
    graph: null,
  });
}

function send(res, status, type, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", type);
  res.end(body);
}

function pathnameOf(req) {
  return (req.url || "/").split("?")[0];
}

export function staticPages() {
  let outDir = path.resolve("dist");

  const serve = (req, res, next) => {
    const pathname = pathnameOf(req);
    if (pathname === "/credits.css") {
      send(res, 200, "text/css; charset=utf-8", fs.readFileSync(CSS_PATH));
      return;
    }
    if (pathname === "/credits" || pathname === "/credits/" || pathname === "/credits.html") {
      try {
        send(res, 200, "text/html; charset=utf-8", renderCredits(load()));
      } catch (error) {
        send(res, 500, "text/plain; charset=utf-8", String(error?.stack || error));
      }
      return;
    }
    if (pathname === "/proof" || pathname === "/proof/" || pathname === "/proof.html") {
      try {
        send(res, 200, "text/html; charset=utf-8", renderProof(load()));
      } catch (error) {
        send(res, 500, "text/plain; charset=utf-8", String(error?.stack || error));
      }
      return;
    }
    next();
  };

  return {
    name: "static-pages",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async buildStart() {
      try {
        await syncMuso();
      } catch (error) {
        console.warn(`Muso sync failed, using cached credits. ${error.message || error}`);
      }
    },
    async configureServer(server) {
      try {
        await syncMuso();
      } catch (error) {
        console.warn(`Muso sync failed, using cached credits. ${error.message || error}`);
      }
      server.middlewares.use(serve);
      server.watcher.add(DATA_PATH);
      server.watcher.add(CSS_PATH);
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        const pathname = pathnameOf(req);
        if (pathname === "/credits" || pathname === "/credits/") req.url = "/credits/index.html";
        next();
      });
      server.middlewares.use(serve);
    },
    closeBundle() {
      const data = load();
      fs.mkdirSync(path.join(outDir, "credits"), { recursive: true });
      fs.mkdirSync(path.join(outDir, "proof"), { recursive: true });
      fs.writeFileSync(path.join(outDir, "credits", "index.html"), renderCredits(data));
      fs.writeFileSync(path.join(outDir, "proof", "index.html"), renderProof(data));
      fs.copyFileSync(CSS_PATH, path.join(outDir, "credits.css"));
    },
  };
}

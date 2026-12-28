import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_PATH = path.join(ROOT, "src/data/credits.json");
const PORTFOLIO_PATH = path.join(ROOT, "src/portfolio-data.json");
const ENV_PATH = path.join(ROOT, ".env.local");
const BASE = "https://api.muso.ai/api/c/v4a";
const PROFILE_NAME = "1mains";
const PAGE_SIZE = 50;
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const SCHEMA = 3;
const MUSO_PROFILE = "https://muso.ai/profile/01539d58-0ac9-443c-b9b7-fc7f69bd1551";

function loadEnvFile() {
  if (!fs.existsSync(ENV_PATH)) return;
  for (const line of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const split = trimmed.indexOf("=");
    if (split < 1) continue;
    const key = trimmed.slice(0, split).trim();
    const value = trimmed.slice(split + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

function readJson(file, fallback = null) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function fmtStreams(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatAsOf(date = new Date()) {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
}

function spotifyIdFromUrl(url) {
  return url?.match(/track\/([A-Za-z0-9]+)/)?.[1] || null;
}

function trackKey(track) {
  return spotifyIdFromUrl(track.links?.spotify) || `${track.song}::${track.artist}`.toLowerCase();
}

function cacheIsFresh(data) {
  const stamp = Date.parse(data?.source?.fetchedAt || "");
  return data?.source?.schema === SCHEMA && Number.isFinite(stamp) && Date.now() - stamp < MAX_AGE_MS;
}

async function musoGet(pathname, key) {
  const res = await fetch(`${BASE}${pathname}`, {
    headers: { "workspace-api-key": key },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.result !== "ok") {
    const detail = String(json?.message || json?.code || res.statusText).split(key).join("[redacted]");
    throw new Error(`Muso ${pathname} failed: ${detail}`);
  }
  return json.data;
}

async function fetchAll(pathname, sortKey, key) {
  const items = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const page = await musoGet(
      `${pathname}?limit=${PAGE_SIZE}&offset=${offset}&sortKey=${sortKey}&sortDirection=DESC`,
      key,
    );
    const batch = page.items || [];
    items.push(...batch);
    total = Number(page.totalCount) || items.length;
    if (!batch.length) break;
    offset += batch.length;
  }
  return items;
}

function roleLabel(credits = []) {
  const roles = [...new Set(credits.map((credit) => credit.child).filter(Boolean))];
  return roles.join(" · ") || null;
}

function artistLabel(artists = []) {
  return artists.map((artist) => artist.name).filter(Boolean).join(", ") || "Unknown artist";
}

function yearFromDate(value) {
  const year = Number(String(value || "").slice(0, 4));
  return Number.isFinite(year) && year > 1900 ? year : null;
}

function mapCredit(item, previousByKey, streamsById) {
  const spotifyId = item.track?.spotifyId || null;
  const mapped = {
    song: item.track?.title || "Untitled",
    artist: artistLabel(item.artists),
    album: item.album?.title || null,
    cover: item.album?.albumArt || null,
    role: roleLabel(item.credits),
    year: yearFromDate(item.releaseDate),
    label: item.label || null,
    isrc: item.track?.isrcs?.[0] || null,
    streams: streamsById.get(item.track?.id) ?? null,
    links: {
      spotify: spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null,
      appleMusic: null,
      youtube: null,
      genius: null,
      qobuz: null,
      tidal: null,
      muso: item.track?.id ? `https://muso.ai/track/${item.track.id}` : null,
      bandcamp: null,
    },
    notes: [],
  };

  const previous = previousByKey.get(trackKey(mapped));
  if (!previous) return mapped;

  mapped.notes = previous.notes || [];
  for (const [name, url] of Object.entries(previous.links || {})) {
    if (url && !mapped.links[name]) mapped.links[name] = url;
  }
  if (!mapped.album && previous.album) mapped.album = previous.album;
  if (!mapped.cover && previous.cover) mapped.cover = previous.cover;
  if (!mapped.role && previous.role) mapped.role = previous.role;
  return mapped;
}

function mergeTracks(musoItems, previousTracks = [], streamsById = new Map()) {
  const previousByKey = new Map(previousTracks.map((track) => [trackKey(track), track]));
  const merged = musoItems.map((item) => mapCredit(item, previousByKey, streamsById));
  const seen = new Set(merged.map(trackKey));
  for (const track of previousTracks) {
    if (!seen.has(trackKey(track))) merged.push(track);
  }
  return merged;
}

function withMusoLink(elsewhere = []) {
  if (elsewhere.some((item) => /muso/i.test(item.label) || /muso\.ai/i.test(item.url))) return elsewhere;
  return [...elsewhere, { label: "muso", url: MUSO_PROFILE }];
}

export async function syncMuso({ force = false } = {}) {
  loadEnvFile();
  const current = readJson(DATA_PATH, {});
  if (!force && cacheIsFresh(current)) {
    return { skipped: true, reason: "fresh", fetchedAt: current.source.fetchedAt };
  }

  const key = process.env.MUSO_WORKSPACE_KEY;
  if (!key) {
    return { skipped: true, reason: "missing-key" };
  }

  const roster = await musoGet("/workspace/roster", key);
  const profile = (roster.items || []).find((item) => item.name?.toLowerCase() === PROFILE_NAME);
  if (!profile?.id) throw new Error("1mains was not found on the Muso workspace roster.");

  const [analytics, credits, trackStats] = await Promise.all([
    musoGet(`/analytics/profile/${profile.id}`, key),
    fetchAll(`/profile/${profile.id}/credits`, "popularity", key),
    fetchAll(`/analytics/profile/${profile.id}/tracks`, "streams", key),
  ]);
  const streamsById = new Map(
    trackStats
      .filter((stat) => stat.id && Number.isFinite(Number(stat.streams)))
      .map((stat) => [stat.id, Number(stat.streams)]),
  );

  const streamsTotal = Number(analytics?.summary?.streams);
  if (!Number.isFinite(streamsTotal) || streamsTotal <= 0) {
    throw new Error("Muso analytics did not return a stream total.");
  }

  const fetchedAt = new Date().toISOString();
  const next = {
    ...current,
    source: {
      provider: "muso",
      schema: SCHEMA,
      profileId: profile.id,
      fetchedAt,
      creditCount: credits.length,
    },
    streams: {
      total: streamsTotal,
      label: `${fmtStreams(streamsTotal)} streams`,
      asOf: formatAsOf(new Date(fetchedAt)),
    },
    tracks: mergeTracks(credits, current.tracks || [], streamsById),
    elsewhere: withMusoLink(current.elsewhere || []),
  };

  writeJson(DATA_PATH, next);

  const portfolio = readJson(PORTFOLIO_PATH);
  if (portfolio) {
    portfolio.streamCount = streamsTotal;
    writeJson(PORTFOLIO_PATH, portfolio);
  }

  return {
    skipped: false,
    fetchedAt,
    creditCount: next.tracks.length,
    streams: streamsTotal,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const force = process.argv.includes("--force");
  syncMuso({ force })
    .then((result) => {
      if (result.skipped) {
        console.log(`Muso sync skipped (${result.reason}).`);
        return;
      }
      console.log(`Muso sync updated ${result.creditCount} credits and ${result.streams} streams.`);
    })
    .catch((error) => {
      console.error(error.message || error);
      process.exitCode = 1;
    });
}

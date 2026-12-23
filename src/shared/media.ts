// What a search shows besides its links: videos, the song it names, and the encyclopedia's page about it. Pure
// functions with no imports, so media.check.ts runs them in Node. The relay (src/app/api/web) asks the sites; the web
// client and the search engine show what these read.

export type Video = {
  id: string;
  title: string;
  channel: string;
  /** "3:12", or "LIVE". */
  length: string;
  /** "38M", and how long ago it was put up: "1y ago". Empty when YouTube doesn't say. */
  views: string;
  age: string;
  image: string;
};
export type Song = { title: string; artist: string; album: string; year: string; genre: string; cover?: string; photo?: string; /** Its first lines only. */ lyrics?: string[] };
export type About = { title: string; note: string; text: string; url: string; image?: string };
export type Media = { videos: Video[]; song?: Song; about?: About };

const ID = /^[\w-]{11}$/;
export const isVideoId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

const parsed = (address: string) => (/^https?:/i.test(address) && URL.canParse(address) ? new URL(address) : null);
const onYouTube = (url: URL) => /^(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com$/.test(url.hostname);

/** The video a YouTube address is of, or "". */
export function videoId(address: string): string {
  const url = parsed(address);
  if (!url) return "";
  const id = url.hostname === "youtu.be" ? url.pathname.slice(1) : !onYouTube(url) ? "" : url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
  return isVideoId(id) ? id : "";
}

/** The words a YouTube results address searches for, or "". */
export function youtubeSearch(address: string): string {
  const url = parsed(address);
  return url && onYouTube(url) && url.pathname === "/results" ? (url.searchParams.get("search_query") ?? "").trim() : "";
}

type Runs = { simpleText?: string; runs?: { text?: string }[] };
const said = (t?: Runs) => (t?.simpleText ?? t?.runs?.map((r) => r.text ?? "").join("") ?? "").replace(/\s+/g, " ").trim();

/** The videos on YouTube's own results page, best first: the page carries them as JSON for its scripts to draw. Ads and
 *  shorts are other kinds of entry there, so they are never read. Empty for any other page. */
export function readYouTube(html: string): Video[] {
  const json = html.match(/ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)?.[1];
  if (!json) return [];
  const videos: Video[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || videos.length >= 18) return;
    const v = (node as { videoRenderer?: { videoId?: string; title?: Runs; ownerText?: Runs; lengthText?: Runs; shortViewCountText?: Runs; publishedTimeText?: Runs; thumbnail?: { thumbnails?: { url?: string }[] } } }).videoRenderer;
    if (!v) return Object.values(node).forEach(walk);
    const title = said(v.title);
    if (!isVideoId(v.videoId) || !title || videos.some((seen) => seen.id === v.videoId)) return;
    const image = v.thumbnail?.thumbnails?.at(-1)?.url ?? "";
    videos.push({
      id: v.videoId,
      title,
      channel: said(v.ownerText),
      length: said(v.lengthText) || "LIVE",
      views: said(v.shortViewCountText).replace(/\s*views?$/i, ""),
      age: said(v.publishedTimeText),
      image: /^https:\/\/i\.ytimg\.com\//.test(image) ? image : `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    });
  };
  try {
    walk(JSON.parse(json));
  } catch {
    /* cut off, or not the page it was: no videos */
  }
  return videos;
}

/** Text as words to compare: lower case, no accents, no punctuation. */
const words = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
const without = (text: string, drop: RegExp) => new Set(words(text).filter((w) => !drop.test(w)));
const within = (some: Set<string>, all: Set<string>) => [...some].every((w) => all.has(w));

const MUSIC_WORDS = /^(?:by|the|a|an|and|feat|ft|song|songs|lyrics?|official|music|audio|video|mv|mp3|play|listen|to|on|youtube|spotify)$/;
/** A name without what is said about it: "Vibrate (feat. X)", "Bohemian Rhapsody - Remastered 2011". */
const bare = (title: string) => title.replace(/\s+-\s+.*$/, "").replace(/\s*[([].*$/, "").trim() || title;
const MUSIC_VIDEO = /\b(?:official (?:music |lyric |hd )?(?:video|audio)|lyrics?|music video|visuali[sz]er|karaoke|audio|m\/?v)\b/i;
const MUSIC_ASKED = /\bby\b|\s[-–]\s|\b(?:songs?|lyrics?|music|play|listen)\b/i;

/**
 * The song `query` names, out of what iTunes found for it (it finds a song for nearly any words, so its word alone is
 * nothing). Either the query is the song and its artist, whole ("vibrate by la mave"), asked as music or answered by
 * YouTube with music; or it is the title alone, and YouTube's first videos are music by that artist. "Mount Everest"
 * is a song too: its videos aren't.
 */
export function songIn(query: string, itunes: unknown, videos: Video[]): Song | undefined {
  const asked = without(query, MUSIC_WORDS);
  if (!asked.size) return;
  const musical = videos.slice(0, 5).filter((v) => MUSIC_VIDEO.test(v.title) || / - Topic$/.test(v.channel)).length >= 2;
  const found = (itunes as { results?: Record<string, string | undefined>[] } | null)?.results ?? [];
  for (const r of found) {
    if (!r.trackName || !r.artistName) continue;
    const title = without(bare(r.trackName), MUSIC_WORDS);
    const everyone = without(r.artistName, MUSIC_WORDS);
    const lead = without(r.artistName.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i)[0], MUSIC_WORDS);
    if (!title.size || !lead.size || !within(title, asked)) continue;
    const named = within(lead, asked) && within(asked, new Set([...title, ...everyone])) && (musical || MUSIC_ASKED.test(query));
    const alone = title.size === asked.size && musical && videos.slice(0, 3).some((v) => within(lead, new Set(words(`${v.title} ${v.channel}`))));
    if (!named && !alone) continue;
    return {
      title: bare(r.trackName),
      artist: r.artistName,
      album: (r.collectionName ?? "").replace(/\s+-\s+(?:Single|EP)$/i, ""),
      year: r.releaseDate?.match(/^\d{4}/)?.[0] ?? "",
      genre: r.primaryGenreName ?? "",
      cover: r.artworkUrl100?.replace(/100x100bb/, "300x300bb"),
    };
  }
}

/** A song's first lines, from LRCLIB's answer (lrclib.net/api/search), and no more: the rest is a link away. */
export function firstLines(lrclib: unknown, artist: string, lines = 4): string[] | undefined {
  const lead = without(artist, MUSIC_WORDS);
  const hit = (Array.isArray(lrclib) ? lrclib : []).find((l) => typeof l?.plainLyrics === "string" && l.plainLyrics && within(without(String(l.artistName ?? ""), MUSIC_WORDS), lead));
  const text = (hit?.plainLyrics as string | undefined)?.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, lines);
  return text?.length ? text : undefined;
}

const ASKING = /^(?:who|what|whats|whos|when|where|which|how|why|is|are|was|were|the|a|an|of|in|on|for|to|and|about|tell|me)$/;

/** The encyclopedia's page `query` is about, out of the first Wikipedia found (action=query, generator=search): one whose
 *  title is in the query and is at least half of it. "Best ramen in Manila" is not about a ramen chain, and a search
 *  to make, get or judge a thing ("adobo recipe") wants those links first, not what the thing is. */
export function aboutIn(query: string, wikipedia: unknown): About | undefined {
  if (/\b(?:recipes?|how to|near me|prices?|buy|download|tutorial|reviews?)\b/i.test(query)) return;
  const pages = (wikipedia as { query?: { pages?: Record<string, { title?: string; extract?: string; description?: string; fullurl?: string; thumbnail?: { source?: string } }> } } | null)?.query?.pages ?? {};
  const page = Object.values(pages)[0];
  if (!page?.title || !page.extract || !page.fullurl || /refer(?:red)? to by the same term/i.test(page.description ?? "")) return;
  const title = without(page.title.replace(/\s*\(.*$/, ""), ASKING);
  const asked = without(query, ASKING);
  if (!title.size || !within(title, asked) || title.size * 2 < asked.size) return;
  const image = page.thumbnail?.source;
  return { title: page.title, note: page.description ?? "", text: page.extract.trim(), url: page.fullurl, ...(image && /^https:/.test(image) && { image }) };
}

/** Whether a search is for something to watch or hear, so its first video plays without being pressed. */
export const wantsVideo = (query: string) => /^(?:watch|play|listen to)\s|\b(?:(?:music|official|lyrics?|live) video|mv|trailer|teaser)\b|\bvideo\s*$/i.test(query.trim());

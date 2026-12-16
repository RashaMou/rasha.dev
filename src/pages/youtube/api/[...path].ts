// API for the /youtube page and its browser extension, served at /youtube/api/*.
// State lives in one Netlify Blobs key:
//   { channels: { [id]: {title, category} }, videos: { [id]: "watched" | "removed" } }
// Every request needs "Authorization: Bearer <YOUTUBE_TOKEN>" (a site environment variable).
import type { APIRoute } from "astro";
import { getStore } from "@netlify/blobs";

export const prerender = false;

type State = {
  channels: Record<string, { title: string; category: string }>;
  videos: Record<string, "watched" | "removed">;
};

const DEFAULT_FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=";

const json = (data: unknown, status = 200) => Response.json(data, { status });

const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&");

function parseFeed(xml: string) {
  const out: { id: string; title: string; published: string }[] = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([^<]+)</)?.[1];
    if (!id) continue;
    out.push({
      id,
      title: unescapeXml(entry.match(/<title>([^<]*)</)?.[1] ?? ""),
      published: entry.match(/<published>([^<]+)</)?.[1] ?? "",
    });
  }
  return out;
}

async function channelVideos(channelId: string) {
  try {
    const res = await fetch((process.env.YOUTUBE_FEED_BASE || DEFAULT_FEED) + channelId);
    return res.ok ? parseFeed(await res.text()) : [];
  } catch {
    return [];
  }
}

export const ALL: APIRoute = async ({ request: req, params }) => {
  const token = process.env.YOUTUBE_TOKEN;
  if (!token || req.headers.get("Authorization") !== `Bearer ${token}`)
    return json({ error: "unauthorized" }, 401);

  // /youtube/api/<resource>/<id>
  const [resource, id] = (params.path ?? "").split("/").filter(Boolean);
  const store = getStore({ name: "youtube", consistency: "strong" });
  const state: State = (await store.get("state", { type: "json" })) || { channels: {}, videos: {} };
  const save = () => store.setJSON("state", state);
  // Channels and the list of categories in use.
  if (req.method === "GET" && resource === "channels" && !id) {
    const categories = [...new Set(Object.values(state.channels).map((c) => c.category))].sort();
    return json({ channels: state.channels, categories });
  }

  // Add a channel, or move it to another category.
  if (req.method === "PUT" && resource === "channels" && id) {
    if (!/^UC[\w-]{22}$/.test(id)) return json({ error: "bad channel id" }, 400);
    const body = await req.json().catch(() => ({} as any));
    const category = String(body.category ?? "").trim().toLowerCase();
    const title = String(body.title ?? "").trim();
    if (!category || !title) return json({ error: "title and category required" }, 400);
    state.channels[id] = { title, category };
    await save();
    return json({ ok: true });
  }

  if (req.method === "DELETE" && resource === "channels" && id) {
    delete state.channels[id];
    await save();
    return json({ ok: true });
  }

  // Latest videos of every channel, newest first, without removed ones.
  if (req.method === "GET" && resource === "videos" && !id) {
    const lists = await Promise.all(
      Object.entries(state.channels).map(async ([channelId, ch]) =>
        (await channelVideos(channelId)).map((v) => ({
          ...v,
          channelId,
          channelTitle: ch.title,
          category: ch.category,
          watched: state.videos[v.id] === "watched",
        }))
      )
    );
    const videos = lists
      .flat()
      .filter((v) => state.videos[v.id] !== "removed")
      .sort((a, b) => b.published.localeCompare(a.published));
    return json({ videos });
  }

  // Mark one video watched, unwatched or removed.
  if (req.method === "PUT" && resource === "videos" && id) {
    const { status } = await req.json().catch(() => ({} as any));
    if (status === "unwatched") delete state.videos[id];
    else if (status === "watched" || status === "removed") state.videos[id] = status;
    else return json({ error: "status must be watched, unwatched or removed" }, 400);
    await save();
    return json({ ok: true });
  }

  return json({ error: "not found" }, 404);
};

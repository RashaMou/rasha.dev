// Runs inside the YouTube tab. Finds the channel of the page being viewed
// (a channel page, a video or a Short) and returns { id, title }, or null.
// YouTube swaps pages without reloading, so what is already on the page can
// belong to an earlier page; this fetches the current address fresh instead.
// Must stay self-contained: it is injected into the tab on its own.
async function detectChannel() {
  const res = await fetch(location.href, { credentials: "include" });
  if (!res.ok) return null;
  const html = await res.text();

  const jsonString = (s) => {
    try {
      return JSON.parse(`"${s}"`);
    } catch {
      return s;
    }
  };
  const attr = (s) => new DOMParser().parseFromString(s, "text/html").documentElement.textContent;

  // Videos and Shorts: the player data names the uploader.
  const details = html.match(/"videoDetails":\{[\s\S]*?"channelId":"(UC[\w-]{22})"[\s\S]*?"author":"((?:[^"\\]|\\.)*)"/);
  if (details) return { id: details[1], title: jsonString(details[2]) };

  // Channel pages (/@handle, /channel/UC…, /c/name), any tab.
  const canonical = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/);
  if (canonical) {
    const title = html.match(/<meta property="og:title" content="([^"]*)"/);
    return { id: canonical[1], title: title ? attr(title[1]) : canonical[1] };
  }
  return null;
}

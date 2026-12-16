const API = "https://rasha.dev/youtube/api";
const NEW = "__new__";
const $ = (id) => document.getElementById(id);

let token = "";
let channel = null; // { id, title }

const say = (text) => ($("message").textContent = text);

async function api(path, method = "GET", body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function askForToken(rejected) {
  $("add-form").hidden = true;
  $("token-form").hidden = false;
  say(rejected ? "That token was not accepted." : "Enter your access token once to get started.");
  $("token").focus();
}

function syncNewCategoryField() {
  const isNew = $("category").value === NEW;
  $("new-category").hidden = $("new-category-label").hidden = !isNew;
  $("new-category").required = isNew;
  if (isNew) $("new-category").focus();
}

async function findChannel() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https:\/\/(www|m)\.youtube\.com\//.test(tab.url)) return null;
  const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: detectChannel });
  return injection?.result ?? null;
}

async function start() {
  $("token-form").hidden = true;
  try {
    channel ??= await findChannel();
  } catch {
    channel = null;
  }
  if (!channel) return say("Open a YouTube channel or video first, then click this again.");

  let data;
  try {
    data = await api("/channels");
  } catch (err) {
    if (err.message === "unauthorized") return askForToken(Boolean(token));
    return say("Could not reach rasha.dev. Try again.");
  }

  const existing = data.channels[channel.id];
  $("category").replaceChildren(
    ...data.categories.map((name) => new Option(name, name)),
    new Option("+ New category…", NEW)
  );
  if (existing) $("category").value = existing.category;
  syncNewCategoryField();

  $("channel").textContent = channel.title;
  $("submit").textContent = existing ? "Move channel" : "Add channel";
  say(existing ? `Already in “${existing.category}”. Pick another category to move it.` : "");
  $("add-form").hidden = false;
}

$("category").addEventListener("change", syncNewCategoryField);

$("token-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  token = $("token").value.trim();
  await chrome.storage.local.set({ token });
  start();
});

$("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const picked = $("category").value;
  const category = (picked === NEW ? $("new-category").value : picked).trim().toLowerCase();
  if (!category) return;
  $("submit").disabled = true;
  try {
    await api(`/channels/${channel.id}`, "PUT", { title: channel.title, category });
    $("add-form").hidden = true;
    say(`${channel.title} is now in “${category}”.`);
  } catch (err) {
    say(err.message === "unauthorized" ? "That token was not accepted." : "Could not save. Try again.");
  } finally {
    $("submit").disabled = false;
  }
});

chrome.storage.local.get("token").then((stored) => {
  token = stored.token ?? "";
  if (token) start();
  else askForToken(false);
});

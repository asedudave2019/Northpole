import { getStore } from "@netlify/blobs";

export const config = { path: "/api/*" };

const store = getStore("northpole");
const ALPHA = "abcdefghjkmnpqrstuvwxyz23456789";
const json = (data, status = 200) => Response.json(data, { status });
const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHA[b % ALPHA.length]).join("");
const isAdmin = (url) =>
  process.env.ADMIN_TOKEN && url.searchParams.get("token") === process.env.ADMIN_TOKEN;

export default async (req) => {
  const url = new URL(req.url);
  const [, , kind, id, sub] = url.pathname.split("/"); // /api/kind/id/sub
  const m = req.method;

  // Create a wish
  if (m === "POST" && kind === "wishes" && !id) {
    const body = await req.json().catch(() => ({}));
    const recipient = clean(body.recipient, 40);
    const wish = clean(body.wish, 280);
    if (!recipient || !wish) return json({ error: "Recipient and wish are required." }, 400);

    const wid = newId();
    await store.setJSON(`wish:${wid}`, {
      id: wid, recipient, wish, path: clean(body.path, 80), createdAt: Date.now(),
    });
    const index = (await store.get("index", { type: "json" })) ?? [];
    index.unshift(wid);
    await store.setJSON("index", index);
    return json({ id: wid }, 201);
  }

  // Get a wish (for the letter page)
  if (m === "GET" && kind === "wishes" && id && !sub) {
    const wish = await store.get(`wish:${id}`, { type: "json" });
    return wish ? json(wish) : json({ error: "Not found." }, 404);
  }

  // Reply to a wish
  if (m === "POST" && kind === "wishes" && id && sub === "replies") {
    if (!(await store.get(`wish:${id}`, { type: "json" }))) {
      return json({ error: "Wish not found." }, 404);
    }
    const body = await req.json().catch(() => ({}));
    const message = clean(body.message, 500);
    if (!message) return json({ error: "Message is required." }, 400);

    const replies = (await store.get(`replies:${id}`, { type: "json" })) ?? [];
    replies.push({ name: clean(body.name, 40) || "Anonymous", message, createdAt: Date.now() });
    await store.setJSON(`replies:${id}`, replies);
    return json({ ok: true }, 201);
  }

  // Admin: list wishes and replies
  if (m === "GET" && kind === "admin") {
    if (!isAdmin(url)) return json({ error: "Not found." }, 404);
    const ids = (await store.get("index", { type: "json" })) ?? [];
    const entries = [];
    for (const wid of ids.slice(0, 50)) {
      const wish = await store.get(`wish:${wid}`, { type: "json" });
      if (wish) {
        const replies = (await store.get(`replies:${wid}`, { type: "json" })) ?? [];
        entries.push({ wish, replies });
      }
    }
    return json({ entries });
  }

  // Admin: delete a wish and its replies
  if (m === "DELETE" && kind === "wishes" && id) {
    if (!isAdmin(url)) return json({ error: "Not found." }, 404);
    await store.delete(`wish:${id}`);
    await store.delete(`replies:${id}`);
    const index = (await store.get("index", { type: "json" })) ?? [];
    await store.setJSON("index", index.filter((x) => x !== id));
    return json({ ok: true });
  }

  return json({ error: "Not found." }, 404);
};

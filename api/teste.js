import { get, head, put } from "@vercel/blob";
export async function GET() {
  if (process.env.VERCEL_ENV === "production") return new Response("", { status: 404 });
  const out = [];
  for (const n of [300, 1000, 1100, 3000, 9000]) {
    const f = `bolao/teste/${n}.json`, corpo = JSON.stringify({ x: "palpite ".repeat(n / 8) });
    const o = { access: "private", contentType: "application/json", allowOverwrite: true };
    await put(f, corpo, o);
    const g = await get(f, { access: "private", useCache: false }); await new Response(g.stream).text();
    const h = await head(f);
    const t = async e => { try { await put(f, corpo + " ", { ...o, ifMatch: e }); return "ok"; } catch (e) { return e.name + ": " + e.message; } };
    const comGet = await t(g.blob.etag);
    const comHead = await t((await head(f)).etag);
    out.push({ n: corpo.length, get: g.blob.etag, head: h.etag, comGet, comHead });
  }
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}

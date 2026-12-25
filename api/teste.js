import { GET as estado, POST } from "./bolao.js";
const post = o => POST(new Request("http://x/api/bolao", { method: "POST", body: JSON.stringify(o) })).then(r => r.json());
export async function GET() {
  if (process.env.VERCEL_ENV === "production") return new Response("", { status: 404 });
  const lote = async (dias) => (await Promise.all(dias.map((d, i) => post({ acao: "reservar", nome: "Pessoa de teste " + i, dia: d })))).map(r => r.ok || r.erro);
  const seq = []; for (const d of ["2027-01-06","2027-01-06","2027-01-07","2027-01-07","2027-01-08","2027-01-08","2027-01-09","2027-01-09"]) seq.push(...await lote([d]));
  const juntos = await lote(["2027-01-11","2027-01-11","2027-01-11","2027-01-11","2027-01-04"]);
  const s = await (await estado(new Request("http://x/api/bolao"))).json();
  return Response.json({ seq, juntos, v: s.v, n: s.palpites.length, bytes: JSON.stringify(s).length }, { headers: { "Cache-Control": "no-store" } });
}

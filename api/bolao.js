// Bolão da Catarina: guarda os palpites num arquivo privado do Vercel Blob.
// Cada gravação confere o ETag, então duas pessoas não ficam com a mesma vaga.
import { get, head, put } from "@vercel/blob";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

const ARQUIVO = `bolao/${process.env.VERCEL_ENV || "local"}/estado.json`;
const FECHA = "2027-01-19"; // último dia para apostar (igual ao do site)
const VAGAS = {
  "2026-12-26": 1, "2026-12-27": 1, "2026-12-28": 1, "2026-12-29": 1, "2026-12-30": 1, "2026-12-31": 1,
  "2027-01-01": 1, "2027-01-02": 1, "2027-01-03": 1, "2027-01-04": 1, "2027-01-05": 1,
  "2027-01-06": 2, "2027-01-07": 2, "2027-01-08": 2, "2027-01-09": 2, "2027-01-10": 2,
  "2027-01-11": 3, "2027-01-12": 3, "2027-01-13": 3, "2027-01-14": 3, "2027-01-15": 3,
  "2027-01-16": 2, "2027-01-17": 2, "2027-01-18": 2, "2027-01-19": 2, "2027-01-20": 2
};

class Aviso extends Error {}
const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

async function ler() {
  const r = await get(ARQUIVO, { access: "private", useCache: false });
  if (!r) return { estado: { v: 0, palpites: [], nascimento: "", senha: null } };
  return { estado: await new Response(r.stream).json() };
}

// O ETag da gravação vem do head(): acima de ~1 KB, o get() devolve um ETag "fraco" (W/"..."),
// que o Blob recusa. É lido antes do conteúdo, então uma mudança no meio só causa nova tentativa.
async function versaoAtual() {
  try { return (await head(ARQUIVO)).etag; } catch (e) {
    if (e?.name === "BlobNotFoundError" || /not found|does not exist/i.test(String(e?.message))) return null;
    throw e;
  }
}

async function mudar(fn) {
  for (let i = 0; i < 8; i++) {
    const etag = await versaoAtual();
    const { estado } = await ler();
    fn(estado); // lança Aviso quando a mudança não é permitida
    estado.v++;
    try {
      await put(ARQUIVO, JSON.stringify(estado), {
        access: "private", contentType: "application/json",
        ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false })
      });
      return estado;
    } catch (e) {
      if (e?.name !== "BlobPreconditionFailedError" && !/precondition|already exists/i.test(String(e?.message))) throw e;
      await new Promise(r => setTimeout(r, 60 + Math.random() * 200 * (i + 1)));
    }
  }
  console.error("Gravação recusada 8 vezes seguidas");
  throw new Aviso("Não consegui gravar agora. Espere um minuto e tente de novo.");
}

const publico = e => ({ v: e.v, nascimento: e.nascimento, pausado: !!e.pausado, palpites: e.palpites.map(({ nome, dia, pago }) => ({ nome, dia, pago })) });
const dosPais = e => ({ ...publico(e), palpites: e.palpites });

const embaralhar = (senha, sal) => scryptSync(senha, sal, 32);
function conferir(e, senha) {
  if (!e.senha) throw new Aviso("Crie a senha primeiro.");
  if (!timingSafeEqual(embaralhar(String(senha || ""), e.senha.sal), Buffer.from(e.senha.hash, "hex"))) throw new Aviso("Senha errada.");
}

const json = (o, status = 200, extra = {}) => Response.json(o, { status, headers: { "Cache-Control": "no-store", ...extra } });

export async function GET(request) {
  try {
    const { estado } = await ler();
    if (new URL(request.url).searchParams.has("pais")) return json({ temSenha: !!estado.senha });
    return json(publico(estado), 200, { "Cache-Control": "public, max-age=0, must-revalidate", "Vercel-CDN-Cache-Control": "max-age=8" });
  } catch (e) {
    console.error(e);
    return json({ erro: "Não deu para ler os palpites." }, 500);
  }
}

export async function POST(request) {
  let p;
  try { p = await request.json(); } catch { return json({ ok: false, erro: "Pedido inválido." }, 400); }
  try {
    if (p?.acao === "reservar") {
      const nome = String(p.nome || "").replace(/\s+/g, " ").trim().slice(0, 40), dia = String(p.dia || "");
      const e = await mudar(e => {
        if (!nome) throw new Aviso("Escreva seu nome para reservar.");
        if (!Object.hasOwn(VAGAS, dia)) throw new Aviso("Essa data não está no bolão.");
        if (e.nascimento || e.pausado || hoje() > FECHA) throw new Aviso("As apostas já foram encerradas.");
        if (dia <= hoje()) throw new Aviso("Essa data já fechou. Escolha outro dia.");
        if (e.palpites.filter(x => x.dia === dia).length >= VAGAS[dia]) throw new Aviso("Essa vaga acabou de ser ocupada. Escolha outro dia.");
        e.palpites.push({ id: randomUUID(), nome, dia, pago: false, quando: new Date().toISOString() });
      });
      return json({ ok: true, estado: publico(e) });
    }
    const senha = String(p?.senha || "");
    if (p?.acao === "criar") {
      if (senha.length < 8 || senha.length > 200) throw new Aviso("Use pelo menos 8 caracteres.");
      const e = await mudar(e => {
        if (e.senha) throw new Aviso("A senha já foi criada.");
        const sal = randomBytes(16).toString("hex");
        e.senha = { sal, hash: embaralhar(senha, sal).toString("hex") };
      });
      return json({ ok: true, estado: dosPais(e) });
    }
    if (p?.acao === "entrar") {
      const { estado } = await ler();
      conferir(estado, senha);
      return json({ ok: true, estado: dosPais(estado) });
    }
    const mudancas = {
      pago: e => { const x = e.palpites.find(x => x.id === p.id); if (!x) throw new Aviso("Esse palpite não existe mais."); x.pago = p.pago === true; },
      pausar: e => { e.pausado = p.pausado === true; },
      apagar: e => { e.palpites = e.palpites.filter(x => x.id !== p.id); },
      nascimento: e => {
        const d = String(p.data || "");
        if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) throw new Aviso("Data inválida.");
        e.nascimento = d;
      }
    };
    if (!Object.hasOwn(mudancas, p?.acao)) return json({ ok: false, erro: "Pedido inválido." }, 400);
    const e = await mudar(e => { conferir(e, senha); mudancas[p.acao](e); });
    return json({ ok: true, estado: dosPais(e) });
  } catch (e) {
    if (e instanceof Aviso) {
      let estado; try { estado = publico((await ler()).estado); } catch {}
      return json({ ok: false, erro: e.message, estado });
    }
    console.error(e);
    return json({ ok: false, erro: "Erro no servidor. Tente de novo." }, 500);
  }
}

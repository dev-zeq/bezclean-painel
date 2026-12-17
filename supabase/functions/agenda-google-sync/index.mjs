// Edge Function agenda-google-sync: leva os atendimentos do painel para a "Agenda Bez Clean" no Google.
// Mão única (painel -> Google). Chamada pelo banco (pg_net) a cada mudança em agendamentos/itens
// e uma vez por dia pelo pg_cron com {"modo":"completo"}. Só aceita o header x-sync-secret correto
// (SYNC_SECRET, ou o segredo agenda_sync_secret do Vault lido pela função agenda_google_sync_segredo).
import { deveExistir, eventoId, eventosParaApagar, idValido, janela, montarEvento } from "./core.mjs";

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" }
});

const SELECT = [
  "id", "inicio_em", "fim_em", "endereco", "bairro", "cidade", "descricao_servico", "tipo", "valor",
  "status", "status_pagamento", "observacoes", "excluido_em",
  "clientes(nome,telefone)", "apartamentos(nome,edificio,endereco)", "agendamento_itens(nome,quantidade)"
].join(",");

function mesmoSegredo(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlTexto = (texto) => b64url(new TextEncoder().encode(texto));

async function chavePrivada(pem) {
  const corpo = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(corpo), c => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

// Token de acesso do Google pela conta de serviço (JWT RS256), guardado até perto de expirar.
export function criarGoogle(env, upstream = fetch, agora = () => Date.now()) {
  let cache = null;
  let conta;
  try { conta = JSON.parse(env.serviceAccount || "{}"); } catch { conta = {}; }
  const base = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(env.calendarId) + "/events";

  async function token() {
    if (cache && cache.expira > agora() + 60_000) return cache.valor;
    if (!conta.client_email || !conta.private_key) throw new Error("Conta de serviço do Google inválida.");
    const aud = conta.token_uri || "https://oauth2.googleapis.com/token";
    const iat = Math.floor(agora() / 1000);
    const cabecalho = b64urlTexto(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = b64urlTexto(JSON.stringify({
      iss: conta.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud, iat, exp: iat + 3600
    }));
    const assinatura = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await chavePrivada(conta.private_key),
      new TextEncoder().encode(cabecalho + "." + claims));
    const res = await upstream(aud, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: cabecalho + "." + claims + "." + b64url(assinatura)
      }).toString()
    });
    if (!res.ok) throw new Error("Google recusou o login da conta de serviço (" + res.status + ").");
    const dados = await res.json();
    cache = { valor: dados.access_token, expira: agora() + (Number(dados.expires_in) || 3600) * 1000 };
    return cache.valor;
  }

  async function chamar(metodo, caminho, corpo) {
    const res = await upstream(base + caminho, {
      method: metodo,
      headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json" },
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    return res;
  }

  return {
    async salvar(evento) {
      let res = await chamar("PUT", "/" + evento.id, evento);
      if (res.status === 404) {
        res = await chamar("POST", "", evento);
        if (res.status === 409) res = await chamar("PUT", "/" + evento.id, evento);
      }
      if (!res.ok) throw new Error("Google não salvou o evento (" + res.status + ").");
      return "salvo";
    },
    async apagar(id) {
      const res = await chamar("DELETE", "/" + id);
      if (res.ok || res.status === 404 || res.status === 410) return "apagado";
      throw new Error("Google não apagou o evento (" + res.status + ").");
    },
    async listar(inicio, fim) {
      const eventos = [];
      let pagina = "";
      do {
        const q = new URLSearchParams({ timeMin: inicio, timeMax: fim, singleEvents: "true", maxResults: "2500" });
        if (pagina) q.set("pageToken", pagina);
        const res = await chamar("GET", "?" + q.toString());
        if (!res.ok) throw new Error("Google não listou os eventos (" + res.status + ").");
        const dados = await res.json();
        eventos.push(...(dados.items || []));
        pagina = dados.nextPageToken || "";
      } while (pagina);
      return eventos;
    }
  };
}

function criarBanco(env, upstream) {
  const headers = { apikey: env.key };
  if (!env.key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + env.key;
  async function ler(filtro) {
    const res = await upstream(env.url + "/rest/v1/agendamentos?select=" + SELECT + "&" + filtro, { headers });
    if (!res.ok) throw new Error("Não foi possível ler os agendamentos (" + res.status + ").");
    return res.json();
  }
  return {
    // Segredo do gatilho guardado no Vault (função só para service_role).
    async segredo() {
      const res = await upstream(env.url + "/rest/v1/rpc/agenda_google_sync_segredo", {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}"
      });
      if (!res.ok) throw new Error("Não foi possível ler o segredo (" + res.status + ").");
      return (await res.json()) || "";
    },
    async um(id) { return (await ler("id=eq." + id))[0] || null; },
    async ativos(inicio, fim) {
      return ler("excluido_em=is.null&status=neq.cancelado" +
        "&inicio_em=gte." + encodeURIComponent(inicio) + "&inicio_em=lte." + encodeURIComponent(fim) + "&order=inicio_em");
    }
  };
}

export function createHandler(env, upstream = fetch, agora = () => Date.now()) {
  const google = criarGoogle(env, upstream, agora);
  const banco = env.url && env.key ? criarBanco(env, upstream) : null;
  let segredo = env.secret || "";

  async function sincronizarUm(id) {
    const a = await banco.um(id);
    if (deveExistir(a)) return { id, acao: await google.salvar(montarEvento(a)) };
    return { id, acao: await google.apagar(eventoId(id)) };
  }

  async function reconciliar() {
    const { inicio, fim } = janela(new Date(agora()));
    const ativos = await banco.ativos(inicio, fim);
    const erros = [];
    let salvos = 0, apagados = 0;
    for (const a of ativos) {
      try { await google.salvar(montarEvento(a)); salvos++; }
      catch (e) { erros.push({ id: a.id, erro: String(e.message || e) }); }
    }
    const limite = new Date(Date.parse(fim) + 24 * 3600 * 1000).toISOString();
    for (const id of eventosParaApagar(await google.listar(inicio, limite), ativos.map(a => a.id))) {
      try { await google.apagar(id); apagados++; }
      catch (e) { erros.push({ id, erro: String(e.message || e) }); }
    }
    return { modo: "completo", salvos, apagados, erros };
  }

  return async (request) => {
    if (!banco || !env.calendarId || !env.serviceAccount) return json(503, { error: "Configuração incompleta." });
    if (request.method !== "POST") return json(405, { error: "Use POST." });
    if (!segredo) {
      try { segredo = await banco.segredo(); } catch (e) { console.error("agenda-google-sync", e); }
      if (!segredo) return json(503, { error: "Segredo não configurado." });
    }
    if (!mesmoSegredo(request.headers.get("x-sync-secret") || "", segredo)) return json(401, { error: "Não autorizado." });
    let corpo;
    try { corpo = await request.json(); } catch { return json(400, { error: "JSON inválido." }); }
    try {
      if (corpo?.modo === "completo") {
        const r = await reconciliar();
        return json(r.erros.length ? 207 : 200, r);
      }
      if (!idValido(corpo?.agendamento_id)) return json(400, { error: "Informe agendamento_id." });
      return json(200, await sincronizarUm(corpo.agendamento_id.toLowerCase()));
    } catch (e) {
      console.error("agenda-google-sync", e);
      return json(502, { error: String(e.message || e) });
    }
  };
}

if (import.meta.main) {
  const get = (name) => Deno.env.get(name) || "";
  let key = "";
  try { key = JSON.parse(get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch {}
  Deno.serve(createHandler({
    secret: get("SYNC_SECRET"),
    url: get("SUPABASE_URL"),
    key: key || get("SUPABASE_SERVICE_ROLE_KEY"),
    // Agenda Bez Clean; GOOGLE_CALENDAR_ID troca a agenda sem novo deploy.
    calendarId: get("GOOGLE_CALENDAR_ID") || "45ba5ab9ff341501ef88322042e19f26dd675232b55ba7cd5bc97d675ff60d84@group.calendar.google.com",
    serviceAccount: get("GOOGLE_SERVICE_ACCOUNT_JSON")
  }));
}

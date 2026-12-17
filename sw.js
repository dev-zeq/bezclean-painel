// Ao publicar uma versão nova, altere somente esta constante e use o mesmo valor nos links dos HTML.
const APP_VERSION = "20261216recibo";
const CACHE_NAME = `bezclean-painel-${APP_VERSION}-avaliacao`;
const asset = path => `${path}?v=${APP_VERSION}`;
const APP_SHELL = [
  "/",
  asset("/index.html"),
  asset("/clientes.html"),
  asset("/orcamentos.html"),
  asset("/configuracoes.html"),
  asset("/tabela-precos.html"),
  asset("/mensagens.html"),
  asset("/campanhas.html"),
  asset("/metas.html"),
  asset("/assets/css/metas.css"),
  asset("/assets/js/metas-core.js"),
  asset("/assets/js/metas-distribuicao.js"),
  asset("/assets/js/metas-fechamento.js"),
  asset("/assets/js/metas-dados.js"),
  asset("/assets/js/metas-deposito.js"),
  asset("/assets/js/metas.js"),
  asset("/assets/js/metas-card.js"),
  asset("/assets/css/campanhas.css"),
  asset("/assets/js/campanhas-core.js"),
  asset("/assets/js/campanhas.js"),
  asset("/assets/js/campanhas-modelos.js"),
  asset("/manifest.webmanifest"),
  asset("/pwa.js"),
  asset("/assets/css/base.css"),
  asset("/assets/css/panel-theme.css"),
  asset("/assets/css/styles.css"),
  asset("/assets/css/tabela-precos.css"),
  asset("/assets/js/tabela-precos-core.js"),
  asset("/assets/js/orcamento-modelos.js"),
  asset("/assets/js/orcamento-pendencias.js"),
  asset("/assets/js/orcamento-acrescimo.js"),
  asset("/assets/js/orcamento-seletor.js"),
  asset("/assets/js/orcamento-datas.js"),
  asset("/assets/js/gerenciar-core.js"),
  "/assets/js/gerenciar.js?v=20261124a",
  asset("/assets/js/tabela-precos.js"),
  asset("/assets/js/dialogs.js"),
  asset("/assets/js/nav.js"),
  asset("/assets/js/agenda-core.js"),
  asset("/assets/js/agenda.js"),
  asset("/assets/js/app.js"),
  asset("/assets/js/recibos.js"),
  asset("/assets/css/agenda-live.css"),
  asset("/assets/js/agenda-live.js"),
  asset("/assets/js/agenda-assistant-audio.js"),
  asset("/assets/js/agenda-assistant.js"),
  asset("/assets/js/panel-session.js"),
  asset("/assets/css/agenda-assistant.css"),
  asset("/proposta-agenda/styles/tokens.css"),
  asset("/proposta-agenda/styles/layout.css"),
  asset("/proposta-agenda/styles/views.css"),
  asset("/proposta-agenda/styles/assistant.css"),
  asset("/proposta-agenda/js/time-utils.js"),
  asset("/proposta-agenda/js/theme-manager.js"),
  asset("/proposta-agenda/js/icons.js"),
  asset("/proposta-agenda/js/components/state-views.js"),
  asset("/proposta-agenda/js/components/summary-header.js"),
  asset("/proposta-agenda/js/components/day-view.js"),
  asset("/proposta-agenda/js/components/week-view.js"),
  asset("/proposta-agenda/js/components/month-view.js")
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
  )));
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const shell = new Set(APP_SHELL.map(path => new URL(path, self.location.origin).pathname));
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && shell.has(url.pathname)) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)));
    }
    return response;
  }).catch(() => caches.match(event.request).then(cached => cached || (
    event.request.mode === "navigate" ? caches.match("/") : Response.error()
  ))));
});



// Metas Financeiras — cartão compacto da página inicial (Agenda).
// Fica escondido se não houver meta ativa ou se o recurso ainda não foi ativado no banco.
(function () {
  'use strict';
  const C = window.MetasCore, D = window.MetasDados, db = panelSupabase;
  const caixa = document.getElementById('metasCard');
  if (!caixa) return;
  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };
  let metas = [], atual = null, movs = [], lembretes = [], usuario = null, timer = null;

  const olho = oculto => oculto
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.7 10.7 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 4M6.1 6.1A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8"/></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';

  function render() {
    if (!atual) { caixa.hidden = true; return; }
    const r = C.resumo(atual, movs), oculto = D.privacidade.oculto();
    const conta = C.contaDia(atual, r.hoje) && r.hoje >= atual.data_inicio && r.hoje <= atual.data_fim;
    const aviso = C.lembretesPendentes(atual, movs, lembretes, D.lembretesVistos())[0];
    caixa.hidden = false;
    caixa.innerHTML =
      '<div class="metas-card-topo"><a href="metas.html" title="Abrir Metas Financeiras">🎯 ' + esc(atual.nome) + '</a>' +
      '<span class="pct">' + Math.floor(r.percentual) + '%</span>' +
      '<button type="button" class="metas-card-olho" data-olho aria-label="' + (oculto ? 'Mostrar valores' : 'Ocultar valores') + '" aria-pressed="' + oculto + '">' + olho(oculto) + '</button></div>' +
      '<div class="metas-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.floor(r.percentual) + '" aria-label="Progresso da meta"><i style="width:' + r.percentual.toFixed(1) + '%"></i></div>' +
      '<div class="metas-card-info"><span>' + (conta
        ? 'Hoje <b>' + D.dinheiro(r.guardadoHoje) + '</b> de ' + D.dinheiro(r.metaDiaria) + (r.faltaHoje > 0 ? ' · faltam <b>' + D.dinheiro(r.faltaHoje) + '</b>' : ' · meta do dia atingida ✓')
        : 'Hoje não conta na meta · guardado <b>' + D.dinheiro(r.acumulado) + '</b>') + '</span>' +
      '<span class="metas-card-botoes"><button type="button" class="mt-btn primario" data-guardar>＋ Guardar</button><a class="metas-card-link" href="metas.html">Ver metas</a></span></div>' +
      (aviso ? '<div class="metas-card-info"><span><b>' + esc(aviso.titulo) + '.</b> ' + esc(aviso.texto) + '</span><button type="button" class="mt-btn secundario" data-visto="' + aviso.tipo + '">Ok</button></div>' : '');
    caixa.querySelector('[data-olho]').onclick = () => D.privacidade.alternar();
    caixa.querySelector('[data-guardar]').onclick = () => window.MetasDeposito.abrir({
      metas, metaId: atual.id, tipo: 'deposito',
      aoSalvar: async (m) => { await carregar(); const novos = D.marcosParaComemorar(m, C.resumo(m, movs).percentual); if (novos.length) D.comemorar(Math.max(...novos), m.nome); }
    });
    const visto = caixa.querySelector('[data-visto]');
    if (visto) visto.onclick = () => { D.marcarLembreteVisto(visto.dataset.visto); render(); };
  }

  async function carregar() {
    try {
      metas = (await D.carregarMetas()).filter(m => m.status === 'ativa');
      atual = metas.find(m => m.data_inicio <= C.hoje() && m.data_fim >= C.hoje()) || metas[0] || null;
      if (atual) {
        [movs, lembretes] = await Promise.all([D.carregarMovimentos(atual.id), D.carregarLembretes(atual.id)]);
        D.marcosParaComemorar(atual, C.resumo(atual, movs).percentual); // registra o ponto de partida sem comemorar o que já existia
      }
    } catch { atual = null; }
    render();
  }

  async function verificarLembretes() {
    if (!atual) return;
    for (const l of C.lembretesPendentes(atual, movs, lembretes, D.lembretesVistos())) {
      if (await D.notificar(l.titulo, l.texto, 'metas-' + l.tipo)) D.marcarLembreteVisto(l.tipo);
    }
    render();
  }

  function iniciar(sessao) {
    const id = sessao?.user?.id || null;
    if (id === usuario) return;
    usuario = id;
    clearInterval(timer);
    atual = null; metas = []; movs = []; lembretes = [];
    caixa.hidden = true;
    if (!id) return;
    carregar().then(verificarLembretes);
    timer = setInterval(verificarLembretes, 60000);
  }

  window.addEventListener('metas:atualizar', () => { if (usuario) carregar(); });
  D.privacidade.aoMudar(render);
  db.auth.getSession().then(({ data }) => iniciar(data.session));
  db.auth.onAuthStateChange((_evento, sessao) => iniciar(sessao));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && usuario) carregar(); });
})();

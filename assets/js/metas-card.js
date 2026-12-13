// Metas Financeiras — cartão da página inicial (Agenda).
// Meta com distribuição automática ativa: cartão de FECHAMENTO financeiro do dia.
// Meta sem distribuição: cartão compacto de progresso e depósito rápido.
// Fica escondido se não houver meta ativa ou se o recurso ainda não existe no banco.
(function () {
  'use strict';
  const C = window.MetasCore, X = window.MetasDistribuicao, D = window.MetasDados, db = panelSupabase;
  const caixa = document.getElementById('metasCard');
  if (!caixa) return;
  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };
  const CHAVE_ABERTO = 'bez-metas-card-aberto';
  const estaAberto = () => { try { return localStorage.getItem(CHAVE_ABERTO) === '1'; } catch { return false; } };
  const guardarAberto = v => { try { localStorage.setItem(CHAVE_ABERTO, v ? '1' : '0'); } catch {} };
  let metas = [], atual = null, movs = [], lembretes = [], dist = null, usuario = null, timer = null;

  const olho = oculto => oculto
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.7 10.7 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 4M6.1 6.1A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8"/></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';

  // "⋯" discreto ao lado do olho: opções pouco usadas, como o dinheiro extra (fora da caixinha do dia).
  const botaoMais = () =>
    '<span class="metas-card-mais"><button type="button" class="metas-card-olho" data-mais aria-haspopup="menu" aria-expanded="false" aria-controls="metasCardMenu" aria-label="Mais opções da meta">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' +
      '<span class="metas-card-menu" id="metasCardMenu" role="menu" hidden>' +
        '<button type="button" role="menuitem" data-extra><b aria-hidden="true">＋</b><span>Dinheiro extra<small>Soma na meta, fora da caixinha do dia</small></span></button>' +
        '<a role="menuitem" href="metas.html"><b aria-hidden="true">🎯</b><span>Ver metas</span></a>' +
      '</span></span>';

  const botaoOlho = oculto => '<button type="button" class="metas-card-olho" data-olho aria-label="' + (oculto ? 'Mostrar valores' : 'Ocultar valores') + '" aria-pressed="' + oculto + '">' + olho(oculto) + '</button>';
  const barra = pct => '<div class="metas-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.floor(pct) + '" aria-label="Progresso da meta"><i style="width:' + pct.toFixed(1) + '%"></i></div>';

  function toastCard(texto) {
    const t = document.getElementById('toast'); if (!t) return;
    t.textContent = texto; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3200);
  }

  function renderFechamento(r, oculto) {
    const cfg = X.configOuPadrao(dist.config), hoje = C.hoje();
    const d = X.resumoDia(cfg, dist.fechamentos, dist.abertos, movs, hoje);
    const anteriores = X.diasEmAberto(dist.abertos, hoje, movs);
    const pendAnt = X.pendenteAnterior(cfg, dist.fechamentos, dist.abertos, movs, hoje);
    const din = D.dinheiro;
    const aviso = C.lembretesPendentes(atual, movs, lembretes, D.lembretesVistos())[0];
    const nota = d.pulado ? 'Caixinha de hoje pulada · ' + (d.pulado.observacao || '') : d.fechado ? (d.pendente > 0 ? 'Fechado · falta transferir' : 'Fechado ✓') : d.qtdAbertos ? d.qtdAbertos + ' recebimento(s) ainda não fechado(s)' : 'Nenhum recebimento hoje';
    const aberto = estaAberto();
    const resumoTexto = d.pulado && !(pendAnt > 0 || anteriores.length) ? 'Caixinha pulada' : d.pendente > 0 ? 'Pendente ' + din(d.pendente) : (pendAnt > 0 || anteriores.length) ? 'Há dias para fechar' : d.qtdAbertos ? d.qtdAbertos + ' sem fechar' : d.fechado ? 'Fechado ✓' : 'Sem recebimentos';
    const resumoClasse = d.pendente > 0 || pendAnt > 0 || anteriores.length ? 'atencao' : '';
    caixa.className = 'metas-card metas-card-fech' + (aberto ? ' aberto' : ' recolhido');
    caixa.innerHTML =
      '<div class="metas-card-topo"><button type="button" class="fech-toggle" data-toggle aria-expanded="' + aberto + '" aria-controls="fechDetalhe">' +
        '<span class="fech-texto"><span class="fech-titulo">💰 Fechamento de hoje</span>' +
        '<span class="fech-resumo ' + resumoClasse + '">' + resumoTexto + '</span></span>' +
        '<span class="pct">' + Math.floor(r.percentual) + '%</span>' +
        '<svg class="fech-seta" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>' +
        botaoMais() + botaoOlho(oculto) + '</div>' +
      barra(r.percentual) +
      '<div id="fechDetalhe" class="fech-detalhe"' + (aberto ? '' : ' hidden') + '>' +
      '<div class="fech-grade">' +
        '<div><span>Recebido hoje</span><b>' + din(d.recebido) + '</b></div>' +
        '<div><span>Despesas (' + cfg.pct_despesas + '%)</span><b>' + din(d.despesas) + '</b></div>' +
        '<div><span>' + esc(atual.nome.replace(/^Projeto\s+/i, '')) + ' (' + cfg.pct_meta + '%)</span><b>' + din(d.meta) + '</b></div>' +
        '<div><span>Guardado hoje</span><b>' + din(d.guardado) + '</b></div>' +
        '<div class="' + (d.pendente > 0 ? 'atencao' : '') + '"><span>Pendente de transferência</span><b>' + din(d.pendente) + '</b></div>' +
        '<div><span>Meta de ' + din(r.valorTotal) + '</span><b>' + din(r.acumulado) + '</b></div>' +
      '</div>' +
      '<div class="metas-card-info"><span>' + esc(nota) + (pendAnt > 0 ? ' · <b>+' + din(pendAnt) + '</b> pendentes de dias anteriores' : '') + '</span></div>' +
      (anteriores.length ? '<div class="metas-card-info"><span class="atencao-txt">' + anteriores.length + ' dia(s) anterior(es) com recebimento sem fechar.</span><button type="button" class="mt-btn secundario" data-dia="' + anteriores[0].dia + '">Fechar ' + C.mostrarCurta(anteriores[0].dia) + '</button></div>' : '') +
      '<div class="metas-card-botoes"><button type="button" class="mt-btn primario fech-principal" data-fechar>Realizar fechamento do dia</button>' +
      '<button type="button" class="mt-btn secundario" data-guardar>＋ Guardar</button><a class="metas-card-link" href="metas.html">Ver metas</a></div>' +
      (aviso ? '<div class="metas-card-info"><span><b>' + esc(aviso.titulo) + '.</b> ' + esc(aviso.texto) + '</span><button type="button" class="mt-btn secundario" data-visto="' + aviso.tipo + '">Ok</button></div>' : '') +
      '</div>';
    const abrirFechamento = dia => window.MetasFechamento.abrir({
      meta: atual, config: dist.config, fechamentos: dist.fechamentos, abertos: dist.abertos, movs, dia,
      aoConcluir: async mensagem => { await carregar(); celebrar(); toastCard(mensagem); }
    });
    caixa.querySelector('[data-toggle]').onclick = () => { guardarAberto(!estaAberto()); render(); };
    caixa.querySelector('[data-fechar]').onclick = () => abrirFechamento(null);
    const ant = caixa.querySelector('[data-dia]');
    if (ant) ant.onclick = () => abrirFechamento(ant.dataset.dia);
  }

  function renderCompacto(r, oculto) {
    const conta = C.contaDia(atual, r.hoje) && r.hoje >= atual.data_inicio && r.hoje <= atual.data_fim;
    const aviso = C.lembretesPendentes(atual, movs, lembretes, D.lembretesVistos())[0];
    caixa.className = 'metas-card';
    caixa.innerHTML =
      '<div class="metas-card-topo"><a href="metas.html" title="Abrir Metas Financeiras">🎯 ' + esc(atual.nome) + '</a>' +
      '<span class="pct">' + Math.floor(r.percentual) + '%</span>' + botaoMais() + botaoOlho(oculto) + '</div>' +
      barra(r.percentual) +
      '<div class="metas-card-info"><span>' + (conta
        ? 'Hoje <b>' + D.dinheiro(r.guardadoHoje) + '</b> de ' + D.dinheiro(r.metaDiaria) + (r.puladoHoje && r.guardadoHoje <= 0 ? ' · caixinha pulada' : r.faltaHoje > 0 ? ' · faltam <b>' + D.dinheiro(r.faltaHoje) + '</b>' : ' · meta do dia atingida ✓')
        : 'Hoje não conta na meta · guardado <b>' + D.dinheiro(r.acumulado) + '</b>') + '</span>' +
      '<span class="metas-card-botoes"><button type="button" class="mt-btn primario" data-guardar>＋ Guardar</button><a class="metas-card-link" href="metas.html">Ver metas</a></span></div>' +
      (aviso ? '<div class="metas-card-info"><span><b>' + esc(aviso.titulo) + '.</b> ' + esc(aviso.texto) + '</span><button type="button" class="mt-btn secundario" data-visto="' + aviso.tipo + '">Ok</button></div>' : '');
  }

  function ligarMenu() {
    const botao = caixa.querySelector('[data-mais]'), menu = caixa.querySelector('#metasCardMenu');
    if (!botao || !menu) return;
    const itens = () => [...menu.querySelectorAll('[role="menuitem"]')];
    const fechar = (focar = false) => {
      menu.hidden = true; botao.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', fora, true);
      if (focar) botao.focus();
    };
    const fora = e => { if (!e.target.closest('.metas-card-mais')) fechar(); };
    botao.onclick = () => {
      if (!menu.hidden) return fechar();
      menu.hidden = false; botao.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', fora, true);
      itens()[0].focus();
    };
    menu.onkeydown = e => {
      const lista = itens(), i = lista.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); fechar(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); lista[(i + (e.key === 'ArrowDown' ? 1 : -1) + lista.length) % lista.length].focus(); }
      else if (e.key === 'Tab') fechar();
    };
    menu.querySelector('[data-extra]').onclick = () => {
      fechar();
      window.MetasDeposito.abrir({
        metas, metaId: atual.id, tipo: 'deposito', extra: true,
        aoSalvar: async (_m, mov) => { await carregar(); celebrar(); toastCard(mov.repetido ? 'Esse valor já estava salvo.' : 'Dinheiro extra adicionado à meta! 💪'); }
      });
    };
  }

  function celebrar() {
    const novos = D.marcosParaComemorar(atual, C.resumo(atual, movs).percentual);
    if (novos.length) D.comemorar(Math.max(...novos), atual.nome);
  }

  function render() {
    if (!atual) { caixa.hidden = true; return; }
    const r = C.resumo(atual, movs), oculto = D.privacidade.oculto();
    caixa.hidden = false;
    if (dist?.config?.ativa) renderFechamento(r, oculto); else renderCompacto(r, oculto);
    caixa.querySelector('[data-olho]').onclick = () => D.privacidade.alternar();
    const g = caixa.querySelector('[data-guardar]');
    if (g) g.onclick = () => window.MetasDeposito.abrir({
      metas, metaId: atual.id, tipo: 'deposito',
      aoSalvar: async () => { await carregar(); celebrar(); }
    });
    ligarMenu();
    const visto = caixa.querySelector('[data-visto]');
    if (visto) visto.onclick = () => { D.marcarLembreteVisto(visto.dataset.visto); render(); };
  }

  async function carregar() {
    try {
      metas = (await D.carregarMetas()).filter(m => m.status === 'ativa');
      atual = metas.find(m => m.data_inicio <= C.hoje() && m.data_fim >= C.hoje()) || metas[0] || null;
      dist = null;
      if (atual) {
        [movs, lembretes] = await Promise.all([D.carregarMovimentos(atual.id), D.carregarLembretes(atual.id)]);
        try { dist = await D.carregarDistribuicao(atual.id); } catch { dist = null; } // sem distribuição, segue com o cartão compacto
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
    atual = null; metas = []; movs = []; lembretes = []; dist = null;
    caixa.hidden = true;
    if (!id) return;
    carregar().then(verificarLembretes);
    timer = setInterval(() => { if (!document.hidden) carregar().then(verificarLembretes); }, 60000);
  }

  window.addEventListener('metas:atualizar', () => { if (usuario) carregar(); });
  D.privacidade.aoMudar(render);
  db.auth.getSession().then(({ data }) => iniciar(data.session));
  db.auth.onAuthStateChange((_evento, sessao) => iniciar(sessao));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && usuario) carregar(); });
  window.addEventListener('pageshow', e => { if (e.persisted && usuario) carregar(); });
  window.addEventListener('online', () => { if (usuario) carregar(); });
})();

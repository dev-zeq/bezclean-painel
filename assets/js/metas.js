// Metas Financeiras — controlador da página completa.
(function () {
  'use strict';
  const C = window.MetasCore, X = window.MetasDistribuicao, D = window.MetasDados, db = panelSupabase;
  const $ = id => document.getElementById(id);
  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };
  const dinheiro = D.dinheiro;
  const mostrar = (el, sim) => el.classList.toggle('hidden', !sim);
  const toast = t => { $('toast').textContent = t; $('toast').classList.add('show'); setTimeout(() => $('toast').classList.remove('show'), 2800); };

  const ESTADOS = { ativa: 'Ativa', pausada: 'Pausada', concluida: 'Concluída', arquivada: 'Arquivada' };
  const DIAS_COMPLETOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  const st = {
    metas: [], metaId: null, movs: [], itens: [], lembretes: [], mes: C.hoje().slice(0, 7), diaSel: C.hoje(),
    mostrarArquivadas: false, dist: null, periodoResumo: 'dia', carregando: false, editandoMeta: null, editandoMov: null, editandoItem: null
  };
  const meta = () => st.metas.find(m => m.id === st.metaId) || null;

  /* ---------- Carga ---------- */

  async function carregarTudo(manterMeta = true) {
    st.metas = await D.carregarMetas();
    const visiveis = st.metas.filter(m => st.mostrarArquivadas || m.status !== 'arquivada');
    if (!manterMeta || !visiveis.some(m => m.id === st.metaId)) {
      st.metaId = (visiveis.find(m => m.status === 'ativa') || visiveis[0] || {}).id || null;
    }
    await carregarMeta();
    st.atualizadoEm = new Date();
  }

  /* ---------- Atualização automática: a página nunca fica com a "foto" antiga ---------- */

  const horaFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  const textoHora = () => st.atualizadoEm ? 'Atualizado às ' + horaFmt.format(st.atualizadoEm) : '';
  const assinatura = () => JSON.stringify([st.metas, st.movs, st.itens, st.lembretes, st.dist && [st.dist.config, st.dist.fechamentos, st.dist.abertos, st.dist.reserva]]);
  let atualizandoAgora = false, ultimaTentativa = 0;

  /** Relê tudo do banco; só redesenha se algo mudou (sem piscar nem perder o lugar na tela). */
  async function atualizarSilencioso(forcar = false) {
    if (atualizandoAgora || !meta() || document.hidden && !forcar) return false;
    if (!forcar && Date.now() - ultimaTentativa < 15000) return false;
    atualizandoAgora = true; ultimaTentativa = Date.now();
    const antes = assinatura();
    try {
      await carregarTudo(true);
      if (assinatura() !== antes) { render(); return true; }
      const el = $('metasAtualizadoEm'); if (el) el.textContent = textoHora();
    } catch { /* sem conexão agora: mantém o que está na tela e tenta de novo depois */ }
    finally { atualizandoAgora = false; }
    return false;
  }

  async function carregarMeta() {
    const m = meta();
    if (!m) { st.movs = []; st.itens = []; st.lembretes = []; st.dist = null; return; }
    // A distribuição é opcional: se faltar no banco ou falhar, o resto da página continua funcionando.
    const [movs, itens, lembretes, dist] = await Promise.all([
      D.carregarMovimentos(m.id), D.carregarItens(m.id), D.carregarLembretes(m.id), D.carregarDistribuicao(m.id).catch(() => null)
    ]);
    if (m.id !== st.metaId) return;
    st.movs = movs; st.itens = itens; st.lembretes = lembretes; st.dist = dist;
  }

  async function atualizar(aposSalvar) {
    try { await carregarTudo(); } catch (e) { erroGeral(e.message); return; }
    render();
    if (aposSalvar && meta()) comemorarSeHouver(meta());
  }

  function comemorarSeHouver(m) {
    const r = C.resumo(m, st.movs);
    const novos = D.marcosParaComemorar(m, r.percentual);
    if (novos.length) D.comemorar(Math.max(...novos), m.nome);
  }

  function erroGeral(texto) {
    mostrar($('metasErro'), !!texto);
    $('metasErro').textContent = texto || '';
  }

  /* ---------- Render ---------- */

  function render() {
    erroGeral('');
    mostrar($('metasCarregando'), false);
    renderOlho();
    const visiveis = st.metas.filter(m => st.mostrarArquivadas || m.status !== 'arquivada');
    const arquivadas = st.metas.filter(m => m.status === 'arquivada').length;
    mostrar($('metasTabs'), st.metas.length > 0);
    $('metasTabs').innerHTML = visiveis.map(m =>
      '<button type="button" data-meta="' + m.id + '" aria-pressed="' + (m.id === st.metaId) + '">' + esc(m.nome) + (m.status !== 'ativa' ? ' · ' + ESTADOS[m.status].toLowerCase() : '') + '</button>').join('') +
      (arquivadas ? '<button type="button" data-arq aria-pressed="' + st.mostrarArquivadas + '">Arquivadas (' + arquivadas + ')</button>' : '');
    $('metasTabs').querySelectorAll('[data-meta]').forEach(b => b.onclick = async () => {
      st.metaId = b.dataset.meta; st.mes = C.hoje().slice(0, 7); st.diaSel = C.hoje();
      try { await carregarMeta(); } catch (e) { erroGeral(e.message); }
      render();
    });
    const arq = $('metasTabs').querySelector('[data-arq]');
    if (arq) arq.onclick = async () => { st.mostrarArquivadas = !st.mostrarArquivadas; await atualizar(); };

    mostrar($('metasInicio'), !meta());
    mostrar($('metasConteudo'), !!meta());
    if (!meta()) { renderInicio(); return; }
    renderMeta();
    renderBanners();
  }

  function renderOlho() {
    const oculto = D.privacidade.oculto();
    const botao = $('metasOlho');
    botao.setAttribute('aria-pressed', String(oculto));
    botao.setAttribute('aria-label', oculto ? 'Mostrar valores' : 'Ocultar valores');
    botao.title = oculto ? 'Mostrar valores' : 'Ocultar valores';
    botao.innerHTML = oculto
      ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.7 10.7 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 4M6.1 6.1A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8"/></svg>'
      : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  }

  const CAMERA = {
    dados: { nome: 'Projeto Câmera 2027', descricao: 'Equipamento de vídeo para 2027.', valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: '2026-12-01', data_fim: '2027-03-10', dias_semana: [0, 1, 2, 3, 4, 5, 6] },
    itens: ['Sony A7S III', 'Sony 70-200mm f/2.8 GM II', 'Filtro ND', 'Cartões de memória V90', 'Baterias adicionais', 'Leitor de cartões', 'Outros acessórios'].map(nome => ({ nome }))
  };

  function renderInicio() {
    const jaTem = st.metas.some(m => m.nome === CAMERA.dados.nome && m.status !== 'arquivada');
    $('metasInicio').innerHTML = '<div class="metas-inicio"><h2>Sua primeira meta</h2><p>Crie uma meta, registre o que você guarda a cada dia e acompanhe o caminho até o objetivo.</p>' +
      '<div class="metas-cta">' + (jaTem ? '' : '<button id="criarCamera" class="primary metas-guardar" type="button">Criar Projeto Câmera 2027</button>') +
      '<button id="criarOutra" class="secondary metas-retirar" type="button">Criar outra meta</button></div>' +
      '<p class="md-aviso">Projeto Câmera 2027: R$ 35.000,00 em 100 dias (01/12/2026 a 10/03/2027), R$ 350,00 por dia, com a lista de equipamentos pronta para preencher os preços.</p></div>';
    const cam = $('criarCamera');
    if (cam) cam.onclick = async () => {
      cam.disabled = true;
      try { st.metaId = await D.criarMeta(CAMERA.dados, CAMERA.itens); toast('Projeto Câmera 2027 criado.'); await atualizar(); }
      catch (e) { toast(e.message); cam.disabled = false; }
    };
    $('criarOutra').onclick = () => abrirFormMeta(null);
  }

  function renderBanners() {
    const m = meta();
    const pendentes = C.lembretesPendentes(m, st.movs, st.lembretes, D.lembretesVistos());
    $('metasBanners').innerHTML = pendentes.map(l => '<div class="metas-banner" role="status"><p><b>' + esc(l.titulo) + '.</b> ' + esc(l.texto) + '</p><button type="button" data-visto="' + l.tipo + '">Ok</button></div>').join('');
    $('metasBanners').querySelectorAll('[data-visto]').forEach(b => b.onclick = () => { D.marcarLembreteVisto(b.dataset.visto); renderBanners(); });
  }

  function cartao(rotulo, valor, extra = '', classe = '') {
    return '<div class="metas-stat ' + classe + '"><span>' + rotulo + '</span><strong>' + valor + '</strong>' + (extra ? '<small>' + extra + '</small>' : '') + '</div>';
  }

  function renderMeta() {
    const m = meta(), r = C.resumo(m, st.movs);
    const arquivada = m.status === 'arquivada';
    const plano = m.valor_total > 0 ? Math.min(100, (r.planejado / r.valorTotal) * 100) : 0;
    const diferencaTexto = r.diferenca === 0 ? 'Em dia' : (r.diferenca > 0 ? 'Adiantado ' : 'Atrasado ') + dinheiro(Math.abs(r.diferenca));
    const hojeAberto = C.contaDia(m, r.hoje);
    const previsao = r.concluida ? 'Meta atingida 🎉' : r.previsaoConclusao
      ? C.mostrarData(r.previsaoConclusao) + (r.atrasoPrevisto ? ' (+' + r.atrasoPrevisto + ' d)' : '')
      : 'Sem previsão ainda';
    const info = [
      cartao('Valor total', dinheiro(r.valorTotal)),
      cartao('Falta guardar', dinheiro(r.restante)),
      cartao('Guardado hoje', dinheiro(r.guardadoHoje), hojeAberto ? (r.faltaHoje > 0 ? 'faltam ' + dinheiro(r.faltaHoje) + ' para a meta de hoje' : 'meta de hoje atingida') : 'hoje não conta na meta'),
      cartao('Previsto até hoje', dinheiro(r.planejado)),
      cartao('Planejado × realizado', diferencaTexto, r.diferenca === 0 ? '' : 'sobre o planejado até hoje', r.diferenca >= 0 ? 'bom' : 'ruim'),
      cartao('Média por dia', dinheiro(r.mediaDiaria), 'efetivamente guardada'),
      cartao('Necessário por dia', dinheiro(r.necessarioPorDia), 'para fechar no prazo original', r.necessarioPorDia > r.metaDiaria ? 'ruim' : ''),
      cartao('Dias restantes', r.prazoEncerrado ? 'Prazo encerrado' : String(r.diasRestantes), 'até ' + C.mostrarData(m.data_fim)),
      cartao('Previsão de conclusão', previsao, 'mantendo a média atual'),
      cartao('Meta diária', dinheiro(r.metaDiaria)),
      cartao('Meta semanal', dinheiro(r.metaSemanal)),
      cartao('Meta mensal', dinheiro(r.metaMensal))
    ].join('');

    const gerir = arquivada
      ? '<button type="button" class="secondary metas-mini" data-ger="restaurar">Restaurar</button>'
      : '<button type="button" class="secondary metas-mini" data-ger="editar">Editar</button>' +
        (m.status === 'pausada' ? '<button type="button" class="secondary metas-mini" data-ger="retomar">Retomar</button>' : m.status === 'ativa' ? '<button type="button" class="secondary metas-mini" data-ger="pausar">Pausar</button>' : '') +
        (m.status === 'concluida' ? '<button type="button" class="secondary metas-mini" data-ger="retomar">Reabrir</button>' : '<button type="button" class="secondary metas-mini" data-ger="concluir">Concluir</button>') +
        '<button type="button" class="secondary metas-mini" data-ger="arquivar">Arquivar</button>';

    $('metasConteudo').innerHTML =
      '<section class="metas-hero" aria-label="Resumo da meta">' +
        '<div class="metas-hero-top"><div><h2>' + esc(m.nome) + '<span class="metas-status ' + m.status + '">' + ESTADOS[m.status] + '</span></h2>' +
        (m.descricao ? '<p>' + esc(m.descricao) + '</p>' : '') +
        '<p>' + C.mostrarData(m.data_inicio) + ' a ' + C.mostrarData(m.data_fim) + ' · ' + diasDescricao(m) + '</p></div></div>' +
        '<div class="metas-big"><strong>' + dinheiro(r.acumulado) + '</strong><span>de ' + dinheiro(r.valorTotal) + '</span><span class="metas-pct">' + Math.floor(r.percentual) + '%</span></div>' +
        '<div class="metas-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.floor(r.percentual) + '" aria-label="Progresso da meta"><i id="metasBarra"></i><b style="left:' + plano.toFixed(2) + '%" title="Previsto até hoje"></b></div>' +
        '<div class="metas-barra-legenda"><span>Realizado ' + Math.floor(r.percentual) + '%</span><span>Previsto até hoje ' + Math.floor(plano) + '%</span></div>' +
        '<div class="metas-cta"><button type="button" id="metasGuardar" class="primary metas-guardar"' + (arquivada ? ' disabled' : '') + '>＋ Guardar dinheiro</button><button type="button" id="metasRetirar" class="secondary metas-retirar"' + (arquivada ? ' disabled' : '') + '>Retirar</button>' +
        '<button type="button" id="metasExtra" class="secondary metas-mini" title="Soma no total, mas não conta como caixinha do dia"' + (arquivada ? ' disabled' : '') + '>＋ Dinheiro extra</button></div>' +
        '<div class="metas-cta" style="margin-top:10px">' + gerir + '</div>' +
      '</section>' +
      '<section class="metas-stats" aria-label="Indicadores">' + info + '</section>' +
      '<div id="metasDistribuicao"></div>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Planejado × realizado</h3></div><div id="metasGrafico" class="metas-grafico"></div>' +
        '<p id="metasLeitura" class="metas-leitura" aria-live="polite"></p>' +
        '<div class="metas-legenda"><span><i class="plano"></i>Planejado</span><span><i></i>Realizado</span></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Calendário</h3><div class="metas-cal-nav"><button type="button" class="secondary" data-mes="-1" aria-label="Mês anterior">‹</button><strong id="metasMes"></strong><button type="button" class="secondary" data-mes="1" aria-label="Próximo mês">›</button></div></div>' +
        '<div id="metasCal" class="metas-cal"></div>' +
        '<div class="metas-chaves"><span style="--c:var(--mt-ok-bg)">Meta atingida</span><span style="--c:var(--mt-warn-bg)">Parcial</span><span style="--c:var(--mt-bad-bg)">Sem depósito</span><span style="--c:var(--mt-up-bg)">Acima da meta</span><span class="chave-pulado">Caixinha pulada</span><span style="--c:var(--mt-idle-bg)">Futuro / não conta</span></div>' +
        '<div id="metasDetalhe" class="metas-detalhe"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Histórico de movimentações</h3></div><div id="metasHistorico"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Equipamentos</h3><button type="button" id="itemNovo" class="secondary metas-mini">+ Adicionar</button></div><div id="metasItens"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Lembretes</h3></div><div id="metasLembretes"></div></section>';

    requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('metasBarra'); if (b) b.style.width = r.percentual.toFixed(2) + '%'; }));

    $('metasGuardar').onclick = () => abrirDeposito('deposito');
    $('metasRetirar').onclick = () => abrirDeposito('retirada');
    $('metasExtra').onclick = () => abrirDeposito('deposito', undefined, true);
    $('metasConteudo').querySelectorAll('[data-ger]').forEach(b => b.onclick = () => gerenciar(b.dataset.ger));
    $('itemNovo').onclick = () => abrirItem(null);
    $('metasConteudo').querySelectorAll('[data-mes]').forEach(b => b.onclick = () => { st.mes = C.somarMeses(st.mes, Number(b.dataset.mes)); st.diaSel = null; renderCalendario(); });

    renderDistribuicao();
    renderGrafico();
    renderCalendario();
    renderHistorico();
    renderItens();
    renderLembretes();
  }

  function diasDescricao(m) {
    const dias = C.normalizarDias(m.dias_semana);
    return dias.length === 7 ? 'todos os dias (inclui fins de semana e feriados)' : dias.map(d => C.NOMES_DIAS[d]).join(', ');
  }

  /* ---------- Ações da meta ---------- */

  function abrirDeposito(tipo, data, extra = false) {
    window.MetasDeposito.abrir({
      metas: st.metas, metaId: st.metaId, tipo, data, extra,
      aoSalvar: async (_m, mov) => {
        toast(mov.repetido ? 'Esse registro já estava salvo.' : (tipo === 'retirada' ? 'Retirada registrada.' : extra ? 'Dinheiro extra adicionado! 💪' : 'Guardado! 💪'));
        if (data || mov.data) st.diaSel = mov.data;
        await atualizar(true);
      }
    });
  }

  async function gerenciar(acao) {
    const m = meta();
    const mudar = async (status, texto) => {
      try { await D.atualizarMeta(m.id, { status }); toast(texto); await atualizar(); } catch (e) { toast(e.message); }
    };
    if (acao === 'editar') return abrirFormMeta(m);
    if (acao === 'pausar') return mudar('pausada', 'Meta pausada.');
    if (acao === 'retomar') return mudar('ativa', 'Meta ativa.');
    if (acao === 'concluir') {
      const ok = await Manage.confirm({ title: 'Concluir a meta?', message: 'A meta ' + m.nome + ' será marcada como concluída. Você pode reabri-la depois.', confirmLabel: 'Concluir' });
      return ok && mudar('concluida', 'Meta concluída. 🎉');
    }
    if (acao === 'arquivar') {
      const ok = await Manage.confirm({ title: 'Arquivar a meta?', message: 'A meta some da lista, mas o histórico fica guardado. Dá para restaurar quando quiser.', confirmLabel: 'Arquivar' });
      return ok && mudar('arquivada', 'Meta arquivada.');
    }
    if (acao === 'restaurar') return mudar('ativa', 'Meta restaurada.');
  }


  /* ---------- Distribuição financeira: recebido → despesas / meta ---------- */

  const cfgAtual = () => st.dist?.config || null;

  function celulaDist(rotulo, valor, extra = '', classe = '') {
    return '<div class="dist-cel ' + classe + '"><span>' + rotulo + '</span><b>' + valor + '</b>' + (extra ? '<small>' + extra + '</small>' : '') + '</div>';
  }

  function renderDistribuicao() {
    const caixa = $('metasDistribuicao'); if (!caixa) return;
    const m = meta();
    if (!st.dist || m.status === 'arquivada') { caixa.innerHTML = ''; return; }   // recurso ainda não existe no banco
    const cfg = cfgAtual();
    if (!cfg) {
      caixa.innerHTML = '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Distribuição automática</h3></div>' +
        '<p class="metas-vazio">Use o que a Bez Clean <b>recebe</b> a cada dia: parte vai para as despesas e parte para esta meta. Só entram pagamentos marcados como pagos.</p>' +
        '<div class="metas-cta"><button type="button" id="distAtivar" class="primary">Ativar distribuição (35% despesas / 65% meta)</button></div></section>';
      $('distAtivar').onclick = () => abrirConfigDist();
      return;
    }
    const hoje = C.hoje(), p = X.configOuPadrao(cfg);
    const r = C.resumo(m, st.movs), din = D.dinheiro;
    const d = X.resumoDia(cfg, st.dist.fechamentos, st.dist.abertos, st.movs, hoje);
    const pendAnt = X.pendenteAnterior(cfg, st.dist.fechamentos, st.dist.abertos, st.movs, hoje);
    const saldoDesp = X.saldoDespesas(st.dist.reserva);
    const anteriores = X.diasEmAberto(st.dist.abertos, hoje, st.movs);
    const per = X.periodos(hoje)[st.periodoResumo];
    const rp = X.resumoPeriodo(cfg, st.dist.fechamentos, st.dist.abertos, st.movs, per[0], per[1]);
    const previs = X.previsoes(m, st.movs, hoje);
    const nomeCurto = m.nome.replace(/^Projeto\s+/i, '');
    const rotPeriodo = { dia: 'Hoje', semana: 'Semana', mes: 'Mês' };

    const previsLinhas = previs.map(x => {
      const txt = x.concluida ? 'Meta atingida 🎉' : x.previsao ? C.mostrarData(x.previsao) : (x.media > 0 ? 'após o prazo' : 'sem média');
      const sit = x.concluida || !x.previsao ? '' : (x.atraso > 0 ? '<small class="ruim">+' + x.atraso + ' dia(s) após o prazo</small>' : '<small class="bom">dentro do prazo</small>');
      return '<div class="dist-prev"><span>Últimos ' + x.janela + ' dias</span><b>' + txt + '</b><small>média ' + din(x.media) + '/dia' + (x.diasUsados < x.janela ? ' · só ' + x.diasUsados + ' dia(s) de histórico' : '') + '</small>' + sit + '</div>';
    }).join('');

    const fech = st.dist.fechamentos.slice(0, 12).map(f => {
      const pend = X.pendenteDoFechamento(f, st.movs), dia = X.resumoDia(cfg, st.dist.fechamentos, [], st.movs, f.data);
      const aberto = pend > 0 && dia.pendente > 0, pulado = !!dia.pulado && pend > 0;
      return '<li class="metas-linha"><div><strong>' + C.mostrarData(f.data) + ' · ' + din(C.centavos(f.total_recebido)) + '</strong>' +
        '<small>Despesas ' + Number(f.pct_despesas) + '%: ' + din(C.centavos(f.valor_despesas)) + ' · Meta ' + Number(f.pct_meta) + '%: ' + din(C.centavos(f.valor_meta)) + ' · ' + f.qtd_recebimentos + ' recebimento(s)</small>' +
        '<small>' + (aberto ? '<span class="ruim">Falta transferir ' + din(Math.min(pend, dia.pendente)) + '</span>' : pulado ? '<span>Caixinha pulada · ' + esc(dia.pulado.observacao || '') + '</span>' : '<span class="bom">Transferido</span>') + '</small></div>' +
        (aberto ? '<button type="button" class="primary metas-mini" data-transf="' + f.data + '">Transferir</button>' : '') +
        '<button type="button" class="secondary metas-mini" data-ver="' + f.id + '">Detalhes</button>' +
        '<button type="button" class="secondary metas-mini" data-desfaz="' + f.id + '" aria-label="Desfazer fechamento de ' + C.mostrarData(f.data) + '">Desfazer</button></li>';
    }).join('');

    const resv = st.dist.reserva.slice(0, 8).map(x => {
      const cred = x.tipo === 'credito';
      return '<li class="metas-linha"><div><strong>' + (x.origem === 'fechamento' ? 'Fechamento' : (cred ? 'Depósito manual' : 'Despesa paga')) + ' · ' + C.mostrarData(x.data) + '</strong>' + (x.observacao ? '<small>' + esc(x.observacao) + '</small>' : '') + '</div>' +
        '<span class="metas-valor' + (cred ? '' : ' neg') + '">' + (cred ? '+' : '−') + din(C.centavos(x.valor)) + '</span>' +
        (x.origem === 'manual' ? '<button type="button" class="secondary metas-mini" data-res-edit="' + x.id + '">Editar</button>' : '') + '</li>';
    }).join('');

    caixa.innerHTML =
      '<section class="metas-bloco dist-bloco" aria-label="Fechamento financeiro">' +
        '<div class="metas-bloco-top"><h3>Fechamento financeiro de hoje</h3><small id="metasAtualizadoEm" class="metas-hora">' + textoHora() + '</small><button type="button" class="secondary metas-mini" id="distConfig">Configurar ' + p.pct_despesas + '% / ' + p.pct_meta + '%</button></div>' +
        (cfg.ativa ? '' : '<p class="metas-aviso">A distribuição está desativada: novos recebimentos não são contabilizados.</p>') +
        '<div class="dist-grade">' +
          celulaDist('Recebido hoje', din(d.recebido), d.qtdAbertos ? d.qtdAbertos + ' ainda sem fechar' : (d.fechado ? 'dia fechado ✓' : 'nenhum recebimento')) +
          celulaDist('Despesas (' + p.pct_despesas + '%)', din(d.despesas)) +
          celulaDist(esc(nomeCurto) + ' (' + p.pct_meta + '%)', din(d.meta)) +
          celulaDist('Guardado hoje', din(d.guardado)) +
          celulaDist('Pendente de transferência', din(d.pendente), [d.pulado ? 'caixinha de hoje pulada' : '', pendAnt > 0 ? '+ ' + din(pendAnt) + ' de dias anteriores' : ''].filter(Boolean).join(' · '), d.pendente > 0 || pendAnt > 0 ? 'atencao' : '') +
          celulaDist('Meta de ' + din(r.valorTotal), din(r.acumulado), Math.floor(r.percentual) + '% concluído') +
        '</div>' +
        '<div class="metas-cta"><button type="button" id="distFechar" class="primary metas-guardar"' + (cfg.ativa ? '' : ' disabled') + '>Realizar fechamento do dia</button></div>' +
        (anteriores.length ? '<p class="metas-aviso atencao-txt">' + anteriores.length + ' dia(s) anterior(es) com recebimento sem fechar: ' + anteriores.slice(0, 5).map(x => '<button type="button" class="linkbtn" data-dia-ab="' + x.dia + '">' + C.mostrarCurta(x.dia) + ' (' + din(x.total) + ')</button>').join(' ') + '</p>' : '') +
        '<p class="metas-aviso">Só pagamentos <b>marcados como pagos</b> contam; orçamentos, agendamentos pendentes e pagamentos parciais ficam de fora. Cada pagamento é contado uma única vez.</p>' +
      '</section>' +

      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Reservas</h3><button type="button" class="secondary metas-mini" id="resAjuste">Ajustar despesas</button></div>' +
        '<div class="dist-grade dist-duas">' +
          celulaDist('Reserva da ' + esc(nomeCurto), din(r.acumulado), 'acumulado da meta · ' + Math.floor(r.percentual) + '%') +
          celulaDist('Reserva de despesas', din(saldoDesp), 'fechamentos + ajustes manuais') +
        '</div>' + (resv ? '<ul class="metas-lista" style="margin-top:8px">' + resv + '</ul>' : '') + '</section>' +

      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Resumo financeiro</h3><div class="metas-tabs dist-abas" role="group" aria-label="Período">' +
        Object.keys(rotPeriodo).map(k => '<button type="button" data-per="' + k + '" aria-pressed="' + (k === st.periodoResumo) + '">' + rotPeriodo[k] + '</button>').join('') + '</div></div>' +
        '<div class="dist-grade">' +
          celulaDist('Recebido', din(rp.recebido), rp.naoFechado ? din(rp.naoFechado) + ' ainda sem fechar' : '') +
          celulaDist('Despesas', din(rp.despesas)) + celulaDist('Meta', din(rp.meta)) +
          celulaDist('Guardado', din(rp.guardado)) + celulaDist('Pendente', din(rp.pendente), '', rp.pendente > 0 ? 'atencao' : '') +
          celulaDist('Dias com recebimento', String(rp.diasComRecebimento), C.mostrarCurta(per[0]) + (per[0] === per[1] ? '' : ' a ' + C.mostrarCurta(per[1]))) +
        '</div></section>' +

      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Previsão de conclusão</h3></div>' +
        '<div class="dist-prev dist-plano"><span>Data planejada</span><b>' + C.mostrarData(m.data_fim) + '</b><small>mantida · meta média de ' + din(C.centavos(m.meta_diaria)) + '/dia, compensando dias fracos com dias fortes</small></div>' +
        '<div class="dist-prevs">' + previsLinhas + '</div>' +
        '<p class="metas-aviso">Baseada na média do que foi <b>efetivamente guardado</b> nos últimos 7, 15 e 30 dias, a partir de amanhã.</p></section>' +

      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Fechamentos</h3></div>' +
        (fech ? '<ul class="metas-lista">' + fech + '</ul>' : '<p class="metas-vazio">Nenhum fechamento ainda. Quando houver pagamentos recebidos, toque em “Realizar fechamento do dia”.</p>') + '</section>';

    $('distConfig').onclick = () => abrirConfigDist();
    $('distFechar').onclick = () => abrirFechamento(null);
    $('resAjuste').onclick = () => abrirReserva(null);
    caixa.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { st.periodoResumo = b.dataset.per; renderDistribuicao(); });
    caixa.querySelectorAll('[data-dia-ab]').forEach(b => b.onclick = () => abrirFechamento(b.dataset.diaAb));
    caixa.querySelectorAll('[data-res-edit]').forEach(b => b.onclick = () => abrirReserva(st.dist.reserva.find(x => x.id === b.dataset.resEdit)));
    caixa.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => verFechamento(b.dataset.ver));
    caixa.querySelectorAll('[data-desfaz]').forEach(b => b.onclick = () => desfazerFechamento(b.dataset.desfaz));
    caixa.querySelectorAll('[data-transf]').forEach(b => b.onclick = () => transferirDia(b.dataset.transf));
  }

  function abrirFechamento(dia, pular = false) {
    window.MetasFechamento.abrir({
      meta: meta(), config: cfgAtual(), fechamentos: st.dist.fechamentos, abertos: st.dist.abertos, movs: st.movs, dia, pular,
      aoConcluir: async mensagem => { await atualizar(true); toast(mensagem); }
    });
  }

  async function transferirDia(dia) {
    try {
      const feito = await window.MetasFechamento.transferirPendenteDoDia({ config: cfgAtual(), fechamentos: st.dist.fechamentos, movs: st.movs }, dia);
      toast('Transferência registrada: ' + C.moeda(C.reais(feito)) + '.');
      await atualizar(true);
    } catch (e) { toast(e.message); }
  }

  async function desfazerFechamento(id) {
    const f = st.dist.fechamentos.find(x => x.id === id); if (!f) return;
    const ok = await Manage.confirm({
      title: 'Desfazer este fechamento?',
      message: 'O fechamento de ' + C.mostrarData(f.data) + ' (' + C.moeda(Number(f.total_recebido)) + ') será desfeito: os recebimentos voltam para a fila e o crédito de despesas é removido. Se houve transferência para a meta, exclua primeiro o depósito no histórico.',
      confirmLabel: 'Desfazer', danger: true
    });
    if (!ok) return;
    try { await D.desfazerFechamento(id); toast('Fechamento desfeito.'); await atualizar(); } catch (e) { toast(e.message); }
  }

  async function verFechamento(id) {
    const f = st.dist.fechamentos.find(x => x.id === id); if (!f) return;
    try {
      const itens = await D.carregarRecebimentos(id);
      const din = D.dinheiro;
      await Manage.confirm({
        title: 'Fechamento de ' + C.mostrarData(f.data),
        message: itens.map(i => (i.nome || 'Cliente') + (i.descricao ? ' · ' + i.descricao : '') + ' — ' + din(C.centavos(i.valor))).join('\n') +
          '\n\nTotal ' + din(C.centavos(f.total_recebido)) + ' · despesas ' + din(C.centavos(f.valor_despesas)) + ' · meta ' + din(C.centavos(f.valor_meta)),
        confirmLabel: 'Fechar'
      });
    } catch (e) { toast(e.message); }
  }

  /* --- Configuração dos percentuais --- */

  function abrirConfigDist() {
    const cfg = cfgAtual(), p = X.configOuPadrao(cfg), m = meta();
    $('dcPct').value = String(p.pct_despesas).replace('.', ',');
    $('dcInicio').value = cfg?.inicio || m.data_inicio;
    $('dcAtiva').checked = cfg ? !!cfg.ativa : true;
    $('dcErro').textContent = '';
    atualizarDcMeta();
    $('distDialog').showModal();
  }
  function atualizarDcMeta() {
    const v = X.validarConfig({ pct_despesas: $('dcPct').value, inicio: $('dcInicio').value || C.hoje() });
    $('dcMeta').value = Number.isFinite(v.pct_meta) ? String(v.pct_meta).replace('.', ',') + '%' : '—';
  }
  $('dcPct').addEventListener('input', atualizarDcMeta);
  $('distForm').onsubmit = async e => {
    e.preventDefault();
    const v = X.validarConfig({ pct_despesas: $('dcPct').value, inicio: $('dcInicio').value });
    if (v.erros.length) { $('dcErro').textContent = v.erros[0]; return; }
    $('dcSalvar').disabled = true;
    try {
      await D.salvarDistribuicao(st.metaId, { pct_despesas: v.pct_despesas, pct_meta: v.pct_meta, inicio: v.inicio, ativa: $('dcAtiva').checked });
      $('distDialog').close(); toast('Distribuição salva.'); await atualizar();
    } catch (err) { $('dcErro').textContent = err.message; } finally { $('dcSalvar').disabled = false; }
  };

  /* --- Ajuste manual da reserva de despesas --- */

  function abrirReserva(item) {
    st.editandoReserva = item;
    $('rsTitulo').textContent = item ? 'Editar ajuste' : 'Ajustar reserva de despesas';
    $('rsTipo').value = item?.tipo || 'debito';
    $('rsValor').value = item ? String(item.valor).replace('.', ',') : '';
    $('rsData').value = item?.data || C.hoje(); $('rsData').max = C.hoje();
    $('rsObs').value = item?.observacao || '';
    $('rsErro').textContent = '';
    mostrar($('rsExcluir'), !!item);
    st.chaveReserva = D.novoId();
    $('resDialog').showModal();
  }
  $('resForm').onsubmit = async e => {
    e.preventDefault();
    const valor = C.lerValor($('rsValor').value);
    if (!(valor > 0)) { $('rsErro').textContent = 'Informe um valor maior que zero.'; return; }
    if (!C.dataValida($('rsData').value) || $('rsData').value > C.hoje()) { $('rsErro').textContent = 'Escolha uma data válida (hoje ou antes).'; return; }
    $('rsSalvar').disabled = true;
    try {
      const campos = { tipo: $('rsTipo').value, valor, data: $('rsData').value, observacao: $('rsObs').value.trim().slice(0, 300) || null };
      if (st.editandoReserva) await D.atualizarReserva(st.editandoReserva.id, campos);
      else await D.registrarReserva({ meta_id: st.metaId, ...campos, chave: st.chaveReserva });
      $('resDialog').close(); toast('Ajuste salvo.'); await atualizar();
    } catch (err) { $('rsErro').textContent = err.message; } finally { $('rsSalvar').disabled = false; }
  };
  $('rsExcluir').onclick = async () => {
    const x = st.editandoReserva; if (!x) return;
    const ok = await Manage.confirm({ title: 'Excluir este ajuste?', message: C.moeda(Number(x.valor)) + ' em ' + C.mostrarData(x.data), confirmLabel: 'Excluir', danger: true });
    if (!ok) return;
    try { await D.excluirReserva(x.id); $('resDialog').close(); toast('Ajuste excluído.'); await atualizar(); } catch (err) { $('rsErro').textContent = err.message; }
  };

  /* ---------- Gráfico ---------- */

  function renderGrafico() {
    const m = meta(), serie = C.serieGrafico(m, st.movs);
    const W = Math.max(300, Math.round($('metasGrafico').clientWidth || 640)), H = W < 480 ? 230 : 280, L = W < 480 ? 60 : 64, R = 12, T = 12, B = 28;
    const maxReal = Math.max(...serie.map(p => p.real || 0));
    const topo = Math.max(C.centavos(m.valor_total), maxReal, ...serie.map(p => p.planejado)) || 1;
    const x = i => L + (serie.length > 1 ? (i / (serie.length - 1)) * (W - L - R) : 0);
    const y = v => T + (1 - Math.max(0, v) / topo) * (H - T - B);
    const linha = chave => serie.map((p, i) => p[chave] == null ? null : (x(i).toFixed(1) + ',' + y(p[chave]).toFixed(1))).filter(Boolean).join(' ');
    const oculto = D.privacidade.oculto();
    const grade = [0, .25, .5, .75, 1].map(f => {
      const yy = y(topo * f).toFixed(1);
      const rotulo = oculto ? Math.round(f * 100) + '%' : C.moeda(C.reais(topo * f)).replace(/,00$/, '');
      return '<line class="eixo" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '"/><text x="' + (L - 6) + '" y="' + (Number(yy) + 4) + '" text-anchor="end">' + rotulo + '</text>';
    }).join('');
    const meio = Math.floor((serie.length - 1) / 2);
    const rotX = [[0, 'start'], [meio, 'middle'], [serie.length - 1, 'end']].map(([i, a]) =>
      '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + a + '">' + C.mostrarCurta(serie[i].dia) + '</text>').join('');
    $('metasGrafico').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Gráfico da evolução planejada e real">' + grade + rotX +
      '<polyline class="linha-plano" points="' + linha('planejado') + '"/><polyline class="linha-real" points="' + linha('real') + '"/>' +
      '<line class="cursor hidden" id="gCursor" y1="' + T + '" y2="' + (H - B) + '"/><circle class="ponto hidden" id="gPonto" r="5"/></svg>';
    const svg = $('metasGrafico').querySelector('svg');
    const mover = ev => {
      const caixa = svg.getBoundingClientRect();
      const px = ((ev.clientX - caixa.left) / caixa.width) * W;
      const i = Math.max(0, Math.min(serie.length - 1, Math.round(((px - L) / (W - L - R)) * (serie.length - 1))));
      const p = serie[i], cur = $('gCursor'), pt = $('gPonto');
      cur.classList.remove('hidden'); cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i));
      if (p.real != null) { pt.classList.remove('hidden'); pt.setAttribute('cx', x(i)); pt.setAttribute('cy', y(p.real)); } else pt.classList.add('hidden');
      $('metasLeitura').textContent = C.mostrarData(p.dia) + ' · Planejado ' + dinheiro(p.planejado) + (p.real != null ? ' · Realizado ' + dinheiro(p.real) : '');
    };
    svg.addEventListener('pointermove', mover);
    svg.addEventListener('pointerdown', mover);
    $('metasLeitura').textContent = '';
  }

  /* ---------- Calendário ---------- */

  function renderCalendario() {
    const m = meta(), hoje = C.hoje();
    $('metasMes').textContent = C.nomeMes(st.mes);
    const semanas = C.mesCalendario(m, st.movs, st.mes);
    const cab = C.NOMES_DIAS.map(d => '<div class="cab">' + d.slice(0, 3) + '</div>').join('');
    const celulas = semanas.flat().map(c => {
      const valor = c.liquido ? (D.privacidade.oculto() ? '•' : String(Math.round(c.liquido / 100))) : '';
      return '<button type="button" class="metas-dia ' + c.chave + (c.noMes ? '' : ' fora-mes') + (c.dia === hoje ? ' hoje' : '') + '" data-dia="' + c.dia + '" aria-pressed="' + (c.dia === st.diaSel) +
        '" aria-label="' + C.mostrarData(c.dia) + ', ' + (C.ROTULOS_SITUACAO[c.chave] || '') + '"><b>' + c.numero + '</b><small>' + valor + '</small></button>';
    }).join('');
    $('metasCal').innerHTML = cab + celulas;
    $('metasCal').querySelectorAll('[data-dia]').forEach(b => b.onclick = () => { st.diaSel = b.dataset.dia; renderCalendario(); });
    renderDetalheDia();
  }

  function renderDetalheDia() {
    const m = meta(), caixa = $('metasDetalhe'), dia = st.diaSel;
    if (!dia) { caixa.innerHTML = '<p class="metas-vazio">Toque em um dia para ver os depósitos e ajustar.</p>'; return; }
    const hoje = C.hoje(), sit = C.situacaoDia(m, st.movs, dia);
    const doDia = st.movs.filter(x => x.data === dia).slice().reverse();
    const acumulado = C.acumuladoAte(m, st.movs, dia), plano = C.planejadoAte(m, dia), dif = acumulado - plano;
    const nomeDia = DIAS_COMPLETOS[C.diaSemana(dia)];
    caixa.innerHTML = '<h4>' + nomeDia + ', ' + C.mostrarData(dia) + ' · ' + (C.ROTULOS_SITUACAO[sit.chave] || '') + '</h4>' +
      (sit.chave === 'pulado' ? '<p class="mfe-pulado"><b>Caixinha pulada.</b> Motivo: ' + esc(sit.motivo || '—') + '</p>' : '') +
      '<p>Guardado no dia: <b>' + dinheiro(sit.liquido) + '</b>' + (C.contaDia(m, dia) ? ' de ' + dinheiro(C.centavos(m.meta_diaria)) : ' (dia fora da meta)') + '</p>' +
      '<p>Acumulado até este dia: <b>' + dinheiro(acumulado) + '</b> · Planejado: ' + dinheiro(plano) + ' · ' + (dif === 0 ? 'em dia' : (dif > 0 ? 'adiantado ' : 'atrasado ') + dinheiro(Math.abs(dif))) + '</p>' +
      (doDia.length ? '<ul class="metas-lista">' + doDia.map(linhaMov).join('') + '</ul>' : '<p class="metas-vazio">Nenhum registro neste dia.</p>') +
      (dia <= hoje && m.status !== 'arquivada' ? '<div class="metas-cta" style="margin-top:10px"><button type="button" class="primary metas-mini" data-add="deposito">Guardar neste dia</button><button type="button" class="secondary metas-mini" data-add="retirada">Retirar</button>' +
        (podePular(dia) ? '<button type="button" class="secondary metas-mini" data-pular>Pular caixinha</button>' : '') + '</div>' : '');
    caixa.querySelectorAll('[data-add]').forEach(b => b.onclick = () => abrirDeposito(b.dataset.add, dia));
    const pular = caixa.querySelector('[data-pular]');
    if (pular) pular.onclick = () => abrirFechamento(dia, true);
    ligarLinhasMov(caixa);
  }

  /* ---------- Histórico ---------- */

  /** Pular caixinha faz parte do fechamento: só com a distribuição ativa, dentro do prazo e sem pulo no dia. */
  const podePular = dia => !!cfgAtual()?.ativa && dia >= meta().data_inicio && dia <= meta().data_fim && !C.puloDoDia(st.movs, dia);

  function linhaPulo(x) {
    return '<li class="metas-linha pulo"><div><strong>Caixinha pulada · ' + C.mostrarData(x.data) + '</strong><small>Motivo: ' + esc(x.observacao || '—') + '</small></div>' +
      '<span class="metas-valor zero">' + dinheiro(0) + '</span>' +
      '<button type="button" class="secondary metas-mini" data-pulo-del="' + x.id + '" aria-label="Excluir o pulo de ' + C.mostrarData(x.data) + '">Excluir</button></li>';
  }

  function linhaMov(x) {
    if (x.tipo === 'pulo') return linhaPulo(x);
    const neg = x.tipo === 'retirada';
    return '<li class="metas-linha"><div><strong>' + (neg ? 'Retirada' : x.extra ? 'Dinheiro extra' : 'Depósito') + ' · ' + C.mostrarData(x.data) + '</strong>' + (x.observacao ? '<small>' + esc(x.observacao) + '</small>' : '') + '</div>' +
      '<span class="metas-valor' + (neg ? ' neg' : '') + '">' + (neg ? '−' : '+') + dinheiro(C.centavos(x.valor)) + '</span>' +
      '<button type="button" class="secondary metas-mini" data-edit="' + x.id + '" aria-label="Editar registro">Editar</button></li>';
  }

  function ligarLinhasMov(raiz) {
    raiz.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => abrirMov(st.movs.find(x => x.id === b.dataset.edit)));
    raiz.querySelectorAll('[data-pulo-del]').forEach(b => b.onclick = () => excluirPulo(st.movs.find(x => x.id === b.dataset.puloDel)));
  }

  async function excluirPulo(mov) {
    if (!mov) return;
    const ok = await Manage.confirm({ title: 'Excluir este pulo?', message: 'O registro de caixinha pulada em ' + C.mostrarData(mov.data) + ' (motivo: ' + (mov.observacao || '—') + ') será apagado. O dia volta a contar como sem depósito.', confirmLabel: 'Excluir', danger: true });
    if (!ok) return;
    try { await D.excluirMovimento(mov.id); toast('Pulo excluído.'); await atualizar(); } catch (e) { toast(e.message); }
  }

  function renderHistorico() {
    const caixa = $('metasHistorico');
    if (!st.movs.length) { caixa.innerHTML = '<p class="metas-vazio">Nenhum depósito ainda. Toque em “Guardar dinheiro” para começar.</p>'; return; }
    // Dias pulados (valor 0, com motivo) ficam num bloco próprio, todos listados; o resto segue a lista normal.
    const pulados = st.movs.filter(x => x.tipo === 'pulo');
    const valores = st.movs.filter(x => x.tipo !== 'pulo'), lista = valores.slice(0, 60);
    caixa.innerHTML = (pulados.length
      ? '<div class="metas-pulados"><h4>Dias pulados (' + pulados.length + ')</h4><ul class="metas-lista">' + pulados.map(linhaPulo).join('') + '</ul></div>' +
        (lista.length ? '<h4>Depósitos e retiradas</h4>' : '')
      : '') + (lista.length ? '<ul class="metas-lista">' + lista.map(linhaMov).join('') + '</ul>' : '') +
      (valores.length > lista.length ? '<p class="metas-aviso">Mostrando os 60 mais recentes de ' + valores.length + '. Os demais continuam somando no total e aparecem no calendário.</p>' : '');
    ligarLinhasMov(caixa);
  }

  function abrirMov(mov) {
    if (!mov) return;
    st.editandoMov = mov;
    $('mvTipo').value = mov.tipo; $('mvValor').value = String(mov.valor).replace('.', ','); $('mvData').value = mov.data; $('mvObs').value = mov.observacao || '';
    $('mvData').max = C.hoje(); $('mvErro').textContent = '';
    if (!$('mvExcluir')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'mvExcluir'; b.className = 'danger'; b.textContent = 'Excluir';
      $('movForm').querySelector('.actions').prepend(b);
      b.onclick = excluirMov;
    }
    $('movDialog').showModal();
  }

  async function excluirMov() {
    const mov = st.editandoMov; if (!mov) return;
    const ok = await Manage.confirm({ title: 'Excluir este registro?', message: (mov.tipo === 'retirada' ? 'Retirada' : 'Depósito') + ' de ' + C.moeda(Number(mov.valor)) + ' em ' + C.mostrarData(mov.data) + '. O total da meta será recalculado.', confirmLabel: 'Excluir', danger: true });
    if (!ok) return;
    try { await D.excluirMovimento(mov.id); $('movDialog').close(); toast('Registro excluído.'); await atualizar(); } catch (e) { $('mvErro').textContent = e.message; }
  }

  $('movForm').onsubmit = async e => {
    e.preventDefault();
    const mov = st.editandoMov; if (!mov) return;
    const lido = C.validarMovimento({ valor: $('mvValor').value, data: $('mvData').value, observacao: $('mvObs').value });
    if (lido.erro) { $('mvErro').textContent = lido.erro; return; }
    $('mvSalvar').disabled = true;
    try {
      const campos = { tipo: $('mvTipo').value, valor: lido.valor, data: lido.data, observacao: lido.observacao };
      if (mov.extra && campos.tipo !== 'deposito') campos.extra = false; // retirada nunca é "dinheiro extra"
      await D.atualizarMovimento(mov.id, campos);
      $('movDialog').close(); toast('Registro atualizado.'); await atualizar(true);
    } catch (err) { $('mvErro').textContent = err.message; } finally { $('mvSalvar').disabled = false; }
  };

  /* ---------- Equipamentos ---------- */

  const ESTADO_ITEM = { pendente: 'A comprar', comprado: 'Comprado', cancelado: 'Descartado' };

  function renderItens() {
    const caixa = $('metasItens');
    if (!st.itens.length) { caixa.innerHTML = '<p class="metas-vazio">Nenhum equipamento cadastrado. Adicione o que pretende comprar com esta meta.</p>'; return; }
    const total = C.resumoItens(st.itens);
    caixa.innerHTML = '<ul class="metas-lista">' + st.itens.map(i => {
      const efetivo = i.preco_efetivo != null;
      const preco = efetivo ? dinheiro(C.centavos(i.preco_efetivo)) : (Number(i.preco_estimado) > 0 ? dinheiro(C.centavos(i.preco_estimado)) : 'sem preço');
      return '<li class="metas-linha"><div><strong>' + esc(i.nome) + '</strong><small>' + (efetivo ? 'preço pago/efetivo' : 'preço estimado') +
        (efetivo && Number(i.preco_estimado) > 0 ? ' · estimado ' + dinheiro(C.centavos(i.preco_estimado)) : '') + '</small>' +
        (i.link ? '<small><a href="' + esc(i.link) + '" target="_blank" rel="noopener noreferrer">Abrir link</a></small>' : '') + '</div>' +
        '<span class="metas-tag ' + i.status + '">' + ESTADO_ITEM[i.status] + '</span><span class="metas-valor">' + preco + '</span>' +
        '<button type="button" class="secondary metas-mini" data-item="' + i.id + '" aria-label="Editar ' + esc(i.nome) + '">Editar</button></li>';
    }).join('') + '</ul>' +
      '<p class="metas-total-itens">Estimado: <b>' + dinheiro(total.estimado) + '</b> · Previsto (preço efetivo quando houver): <b>' + dinheiro(total.previsto) + '</b> · Comprado: <b>' + dinheiro(total.comprado) + '</b> (' + total.compradas + ' de ' + total.quantidade + ')</p>';
    caixa.querySelectorAll('[data-item]').forEach(b => b.onclick = () => abrirItem(st.itens.find(i => i.id === b.dataset.item)));
  }

  function abrirItem(item) {
    st.editandoItem = item;
    $('itTitulo').textContent = item ? 'Editar item' : 'Novo item';
    $('itNome').value = item?.nome || '';
    $('itEstimado').value = item && Number(item.preco_estimado) ? String(item.preco_estimado).replace('.', ',') : '';
    $('itEfetivo').value = item?.preco_efetivo != null ? String(item.preco_efetivo).replace('.', ',') : '';
    $('itLink').value = item?.link || '';
    $('itStatus').value = item?.status || 'pendente';
    $('itErro').textContent = '';
    mostrar($('itExcluir'), !!item);
    $('itemDialog').showModal();
  }

  $('itemForm').onsubmit = async e => {
    e.preventDefault();
    const nome = $('itNome').value.trim();
    const estimado = $('itEstimado').value.trim() === '' ? 0 : C.lerValor($('itEstimado').value);
    const efetivo = $('itEfetivo').value.trim() === '' ? null : C.lerValor($('itEfetivo').value);
    const link = $('itLink').value.trim();
    if (!nome) { $('itErro').textContent = 'Dê um nome ao item.'; return; }
    if (Number.isNaN(estimado) || (efetivo !== null && Number.isNaN(efetivo))) { $('itErro').textContent = 'Confira os valores.'; return; }
    if (link && !/^https?:\/\//i.test(link)) { $('itErro').textContent = 'O link precisa começar com http:// ou https://.'; return; }
    try {
      await D.salvarItem({ id: st.editandoItem?.id, meta_id: st.metaId, nome, preco_estimado: estimado, preco_efetivo: efetivo, link, status: $('itStatus').value, ordem: st.itens.length });
      $('itemDialog').close(); toast('Item salvo.');
      st.itens = await D.carregarItens(st.metaId); renderItens();
    } catch (err) { $('itErro').textContent = err.message; }
  };
  $('itExcluir').onclick = async () => {
    const item = st.editandoItem; if (!item) return;
    const ok = await Manage.confirm({ title: 'Excluir item?', message: item.nome, confirmLabel: 'Excluir', danger: true });
    if (!ok) return;
    try { await D.excluirItem(item.id); $('itemDialog').close(); st.itens = await D.carregarItens(st.metaId); renderItens(); toast('Item excluído.'); } catch (err) { $('itErro').textContent = err.message; }
  };

  /* ---------- Lembretes ---------- */

  function renderLembretes() {
    const caixa = $('metasLembretes'), ordem = ['manha', 'noite', 'resumo_semanal'];
    const lista = ordem.map(t => st.lembretes.find(l => l.tipo === t)).filter(Boolean);
    const permissao = D.permissaoNotificacao();
    caixa.innerHTML = lista.map(l => '<div class="metas-lembrete"><label><input type="checkbox" data-lem="' + l.id + '"' + (l.ativo ? ' checked' : '') + '> <span>' + C.ROTULOS_LEMBRETE[l.tipo] + (l.tipo === 'resumo_semanal' ? ' (domingo)' : '') + '</span></label>' +
      '<input type="time" data-hora="' + l.id + '" value="' + String(l.hora).slice(0, 5) + '" aria-label="Horário: ' + C.ROTULOS_LEMBRETE[l.tipo] + '"></div>').join('') +
      (permissao === 'default' ? '<div class="metas-cta" style="margin-top:10px"><button type="button" id="lemPermitir" class="secondary metas-mini">Ativar avisos neste aparelho</button></div>' : '') +
      '<p class="metas-aviso">' + (permissao === 'granted' ? 'Avisos ativados neste aparelho. ' : permissao === 'denied' ? 'Os avisos estão bloqueados neste aparelho; o lembrete aparece aqui no painel. ' : '') +
      'Os lembretes aparecem quando o painel está aberto (ou instalado no celular). Não enviamos cobrança se a meta do dia já foi atingida.</p>';
    caixa.querySelectorAll('[data-lem]').forEach(i => i.onchange = () => salvarLembrete(i.dataset.lem, { ativo: i.checked }));
    caixa.querySelectorAll('[data-hora]').forEach(i => i.onchange = () => i.value && salvarLembrete(i.dataset.hora, { hora: i.value }));
    const p = $('lemPermitir');
    if (p) p.onclick = async () => { await D.pedirNotificacao(); renderLembretes(); };
  }

  async function salvarLembrete(id, campos) {
    try {
      await D.salvarLembrete(id, campos);
      st.lembretes = await D.carregarLembretes(st.metaId);
      toast('Lembrete salvo.'); renderBanners();
    } catch (e) { toast(e.message); renderLembretes(); }
  }

  /* ---------- Formulário da meta ---------- */

  function abrirFormMeta(m) {
    st.editandoMeta = m;
    $('metaFormTitulo').textContent = m ? 'Editar meta' : 'Nova meta';
    const val = n => (n == null ? '' : String(n).replace('.', ','));
    $('mfNome').value = m?.nome || ''; $('mfDescricao').value = m?.descricao || '';
    $('mfTotal').value = val(m?.valor_total); $('mfDiaria').value = val(m?.meta_diaria); $('mfSaldo').value = m ? val(m.saldo_inicial) : '';
    $('mfInicio').value = m?.data_inicio || C.hoje(); $('mfFim').value = m?.data_fim || '';
    const dias = m ? C.normalizarDias(m.dias_semana) : C.TODOS_OS_DIAS;
    $('mfDias').innerHTML = C.NOMES_DIAS.map((n, i) => '<label><input type="checkbox" value="' + i + '"' + (dias.includes(i) ? ' checked' : '') + '>' + n + '</label>').join('');
    $('mfDias').onchange = sugerir;
    $('mfErro').textContent = '';
    sugerir();
    $('metaDialog').showModal();
  }

  const diasMarcados = () => [...$('mfDias').querySelectorAll('input:checked')].map(i => Number(i.value));

  function sugerir() {
    const total = C.lerValor($('mfTotal').value), saldo = $('mfSaldo').value.trim() ? C.lerValor($('mfSaldo').value) : 0;
    const ini = $('mfInicio').value, fim = $('mfFim').value;
    const texto = $('mfSugestao');
    if (!(total > 0) || !C.dataValida(ini) || !C.dataValida(fim) || fim < ini || Number.isNaN(saldo)) { texto.textContent = ''; return; }
    const dias = C.diasContados({ data_inicio: ini, data_fim: fim, dias_semana: diasMarcados() }, ini, fim);
    const sugerida = C.metaDiariaSugerida(total, saldo, ini, fim, diasMarcados());
    texto.textContent = dias + ' dias contados. Para fechar no prazo: ' + C.moeda(sugerida) + ' por dia.';
  }
  for (const id of ['mfTotal', 'mfSaldo', 'mfInicio', 'mfFim']) $(id).addEventListener('input', sugerir);
  $('mfTotal').addEventListener('change', () => { if (!$('mfDiaria').value.trim()) preencherDiaria(); });
  $('mfFim').addEventListener('change', () => { if (!$('mfDiaria').value.trim()) preencherDiaria(); });
  function preencherDiaria() {
    const total = C.lerValor($('mfTotal').value), saldo = $('mfSaldo').value.trim() ? C.lerValor($('mfSaldo').value) : 0;
    if (!(total > 0) || !C.dataValida($('mfInicio').value) || !C.dataValida($('mfFim').value)) return;
    const s = C.metaDiariaSugerida(total, Number.isNaN(saldo) ? 0 : saldo, $('mfInicio').value, $('mfFim').value, diasMarcados());
    if (s > 0) $('mfDiaria').value = String(s).replace('.', ',');
  }

  $('metaForm').onsubmit = async e => {
    e.preventDefault();
    const form = {
      nome: $('mfNome').value, valor_total: $('mfTotal').value, meta_diaria: $('mfDiaria').value, saldo_inicial: $('mfSaldo').value,
      data_inicio: $('mfInicio').value, data_fim: $('mfFim').value, dias_semana: diasMarcados()
    };
    if (!form.dias_semana.length) { $('mfErro').textContent = 'Escolha ao menos um dia da semana.'; return; }
    const { erros, valores } = C.validarMeta(form);
    if (erros.length) { $('mfErro').textContent = erros[0]; return; }
    const campos = {
      nome: form.nome.trim(), descricao: $('mfDescricao').value.trim() || null, valor_total: valores.total, meta_diaria: valores.diaria,
      saldo_inicial: valores.saldo, data_inicio: form.data_inicio, data_fim: form.data_fim, dias_semana: form.dias_semana
    };
    $('mfSalvar').disabled = true;
    try {
      if (st.editandoMeta) await D.atualizarMeta(st.editandoMeta.id, campos);
      else st.metaId = await D.criarMeta(campos, []);
      $('metaDialog').close(); toast('Meta salva.');
      await atualizar();
    } catch (err) { $('mfErro').textContent = err.message; } finally { $('mfSalvar').disabled = false; }
  };

  let larguraGrafico = 0;
  window.addEventListener('resize', () => { const g = $('metasGrafico'); if (g && meta() && Math.abs(g.clientWidth - larguraGrafico) > 24) { larguraGrafico = g.clientWidth; renderGrafico(); } });
  document.addEventListener('click', e => { const id = e.target.dataset?.close; if (id) $(id).close(); });
  window.addEventListener('metas:atualizar', () => atualizar(true));
  $('metasAtualizar').onclick = async () => {
    const b = $('metasAtualizar'); b.disabled = true; b.classList.add('girando');
    const mudou = await atualizarSilencioso(true);
    b.disabled = false; b.classList.remove('girando');
    toast(mudou ? 'Dados atualizados.' : 'Já está tudo atualizado.');
  };
  $('metasNova').onclick = () => abrirFormMeta(null);
  $('metasOlho').onclick = () => D.privacidade.alternar();
  D.privacidade.aoMudar(() => { if (meta()) renderMeta(); else renderOlho(); });

  /* ---------- Lembretes do dia (avisos do sistema, com o painel aberto) ---------- */

  async function verificarLembretes() {
    const m = meta(); if (!m) return;
    const vistos = D.lembretesVistos();
    for (const l of C.lembretesPendentes(m, st.movs, st.lembretes, vistos)) {
      if (await D.notificar(l.titulo, l.texto, 'metas-' + l.tipo)) D.marcarLembreteVisto(l.tipo);
    }
    renderBanners();
  }

  /* ---------- Início ---------- */

  async function iniciar() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) { location.href = './?v=20261213b'; return; }
    try {
      await carregarTudo(false);
      render();
      if (meta()) comemorarSeHouver(meta());
      verificarLembretes();
      setInterval(() => { verificarLembretes(); atualizarSilencioso(); }, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizarSilencioso(true); });   // voltou para a aba: sempre relê
      window.addEventListener('focus', () => atualizarSilencioso());
      window.addEventListener('pageshow', e => { if (e.persisted) atualizarSilencioso(true); });
      window.addEventListener('online', () => atualizarSilencioso(true));
    } catch (e) {
      mostrar($('metasCarregando'), false);
      erroGeral(e.message);
    }
  }
  iniciar();
})();

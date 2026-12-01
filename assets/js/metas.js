// Metas Financeiras — controlador da página completa.
(function () {
  'use strict';
  const C = window.MetasCore, D = window.MetasDados, db = panelSupabase;
  const $ = id => document.getElementById(id);
  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };
  const dinheiro = D.dinheiro;
  const mostrar = (el, sim) => el.classList.toggle('hidden', !sim);
  const toast = t => { $('toast').textContent = t; $('toast').classList.add('show'); setTimeout(() => $('toast').classList.remove('show'), 2800); };

  const ESTADOS = { ativa: 'Ativa', pausada: 'Pausada', concluida: 'Concluída', arquivada: 'Arquivada' };
  const DIAS_COMPLETOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  const st = {
    metas: [], metaId: null, movs: [], itens: [], lembretes: [], mes: C.hoje().slice(0, 7), diaSel: C.hoje(),
    mostrarArquivadas: false, carregando: false, editandoMeta: null, editandoMov: null, editandoItem: null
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
  }

  async function carregarMeta() {
    const m = meta();
    if (!m) { st.movs = []; st.itens = []; st.lembretes = []; return; }
    const [movs, itens, lembretes] = await Promise.all([D.carregarMovimentos(m.id), D.carregarItens(m.id), D.carregarLembretes(m.id)]);
    if (m.id !== st.metaId) return;
    st.movs = movs; st.itens = itens; st.lembretes = lembretes;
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
        '<div class="metas-cta"><button type="button" id="metasGuardar" class="primary metas-guardar"' + (arquivada ? ' disabled' : '') + '>＋ Guardar dinheiro</button><button type="button" id="metasRetirar" class="secondary metas-retirar"' + (arquivada ? ' disabled' : '') + '>Retirar</button></div>' +
        '<div class="metas-cta" style="margin-top:10px">' + gerir + '</div>' +
      '</section>' +
      '<section class="metas-stats" aria-label="Indicadores">' + info + '</section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Planejado × realizado</h3></div><div id="metasGrafico" class="metas-grafico"></div>' +
        '<p id="metasLeitura" class="metas-leitura" aria-live="polite"></p>' +
        '<div class="metas-legenda"><span><i class="plano"></i>Planejado</span><span><i></i>Realizado</span></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Calendário</h3><div class="metas-cal-nav"><button type="button" class="secondary" data-mes="-1" aria-label="Mês anterior">‹</button><strong id="metasMes"></strong><button type="button" class="secondary" data-mes="1" aria-label="Próximo mês">›</button></div></div>' +
        '<div id="metasCal" class="metas-cal"></div>' +
        '<div class="metas-chaves"><span style="--c:var(--mt-ok-bg)">Meta atingida</span><span style="--c:var(--mt-warn-bg)">Parcial</span><span style="--c:var(--mt-bad-bg)">Sem depósito</span><span style="--c:var(--mt-up-bg)">Acima da meta</span><span style="--c:var(--mt-idle-bg)">Futuro / não conta</span></div>' +
        '<div id="metasDetalhe" class="metas-detalhe"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Histórico de movimentações</h3></div><div id="metasHistorico"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Equipamentos</h3><button type="button" id="itemNovo" class="secondary metas-mini">+ Adicionar</button></div><div id="metasItens"></div></section>' +
      '<section class="metas-bloco"><div class="metas-bloco-top"><h3>Lembretes</h3></div><div id="metasLembretes"></div></section>';

    requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('metasBarra'); if (b) b.style.width = r.percentual.toFixed(2) + '%'; }));

    $('metasGuardar').onclick = () => abrirDeposito('deposito');
    $('metasRetirar').onclick = () => abrirDeposito('retirada');
    $('metasConteudo').querySelectorAll('[data-ger]').forEach(b => b.onclick = () => gerenciar(b.dataset.ger));
    $('itemNovo').onclick = () => abrirItem(null);
    $('metasConteudo').querySelectorAll('[data-mes]').forEach(b => b.onclick = () => { st.mes = C.somarMeses(st.mes, Number(b.dataset.mes)); st.diaSel = null; renderCalendario(); });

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

  function abrirDeposito(tipo, data) {
    window.MetasDeposito.abrir({
      metas: st.metas, metaId: st.metaId, tipo, data,
      aoSalvar: async (_m, mov) => {
        toast(mov.repetido ? 'Esse registro já estava salvo.' : (tipo === 'retirada' ? 'Retirada registrada.' : 'Guardado! 💪'));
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
      '<p>Guardado no dia: <b>' + dinheiro(sit.liquido) + '</b>' + (C.contaDia(m, dia) ? ' de ' + dinheiro(C.centavos(m.meta_diaria)) : ' (dia fora da meta)') + '</p>' +
      '<p>Acumulado até este dia: <b>' + dinheiro(acumulado) + '</b> · Planejado: ' + dinheiro(plano) + ' · ' + (dif === 0 ? 'em dia' : (dif > 0 ? 'adiantado ' : 'atrasado ') + dinheiro(Math.abs(dif))) + '</p>' +
      (doDia.length ? '<ul class="metas-lista">' + doDia.map(linhaMov).join('') + '</ul>' : '<p class="metas-vazio">Nenhum registro neste dia.</p>') +
      (dia <= hoje && m.status !== 'arquivada' ? '<div class="metas-cta" style="margin-top:10px"><button type="button" class="primary metas-mini" data-add="deposito">Guardar neste dia</button><button type="button" class="secondary metas-mini" data-add="retirada">Retirar</button></div>' : '');
    caixa.querySelectorAll('[data-add]').forEach(b => b.onclick = () => abrirDeposito(b.dataset.add, dia));
    ligarLinhasMov(caixa);
  }

  /* ---------- Histórico ---------- */

  function linhaMov(x) {
    const neg = x.tipo === 'retirada';
    return '<li class="metas-linha"><div><strong>' + (neg ? 'Retirada' : 'Depósito') + ' · ' + C.mostrarData(x.data) + '</strong>' + (x.observacao ? '<small>' + esc(x.observacao) + '</small>' : '') + '</div>' +
      '<span class="metas-valor' + (neg ? ' neg' : '') + '">' + (neg ? '−' : '+') + dinheiro(C.centavos(x.valor)) + '</span>' +
      '<button type="button" class="secondary metas-mini" data-edit="' + x.id + '" aria-label="Editar registro">Editar</button></li>';
  }

  function ligarLinhasMov(raiz) {
    raiz.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => abrirMov(st.movs.find(x => x.id === b.dataset.edit)));
  }

  function renderHistorico() {
    const caixa = $('metasHistorico');
    if (!st.movs.length) { caixa.innerHTML = '<p class="metas-vazio">Nenhum depósito ainda. Toque em “Guardar dinheiro” para começar.</p>'; return; }
    const lista = st.movs.slice(0, 60);
    caixa.innerHTML = '<ul class="metas-lista">' + lista.map(linhaMov).join('') + '</ul>' +
      (st.movs.length > lista.length ? '<p class="metas-aviso">Mostrando os 60 mais recentes de ' + st.movs.length + '. Os demais continuam somando no total e aparecem no calendário.</p>' : '');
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
      await D.atualizarMovimento(mov.id, { tipo: $('mvTipo').value, valor: lido.valor, data: lido.data, observacao: lido.observacao });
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
    if (!session) { location.href = './?v=20261201a'; return; }
    try {
      await carregarTudo(false);
      render();
      if (meta()) comemorarSeHouver(meta());
      verificarLembretes();
      setInterval(verificarLembretes, 60000);
    } catch (e) {
      mostrar($('metasCarregando'), false);
      erroGeral(e.message);
    }
  }
  iniciar();
})();

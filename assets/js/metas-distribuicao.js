// Distribuição financeira das metas — regras de cálculo (puras, sem DOM nem rede).
// Parte do que foi RECEBIDO (pagamentos confirmados), divide entre despesas e meta e acompanha o que já foi
// transferido. Usa o MetasCore para datas, dinheiro e calendário. Dinheiro em centavos inteiros.
(function (root) {
  'use strict';
  const C = root.MetasCore || (typeof require !== 'undefined' ? require('./metas-core.js') : null);

  const PADRAO = { pct_despesas: 35, pct_meta: 65 };
  const JANELAS = [7, 15, 30];

  const cent = v => C.centavos(v);
  const soma = (lista, f) => lista.reduce((s, x) => s + f(x), 0);
  const liquido = m => (m.tipo === 'pulo' ? 0 : (m.tipo === 'retirada' ? -1 : 1) * cent(m.valor));
  /** Referência da caixinha: 50% do valor dos serviços do dia (igual a metas_caixinha_referencia no banco). */
  const PCT_REFERENCIA = 50;
  const referenciaCaixinha = servicosCentavos => Math.floor((servicosCentavos * PCT_REFERENCIA + 50) / 100);

  /** Divide o total entre despesas e meta, igual ao banco: despesas arredondadas, meta = o resto (sem perder centavo). */
  function dividir(totalCentavos, pctDespesas) {
    const p = Math.round(Number(pctDespesas) * 100); // 35 → 3500 (duas casas)
    const despesas = Math.floor((totalCentavos * p + 5000) / 10000);
    return { despesas, meta: totalCentavos - despesas };
  }

  /** Configuração válida a partir do texto do formulário. */
  function validarConfig(f) {
    const erros = [];
    const bruto = String(f.pct_despesas == null ? '' : f.pct_despesas).replace('%', '').replace(',', '.').trim();
    const pct = bruto === '' ? NaN : Number(bruto);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) erros.push('Informe a porcentagem das despesas entre 0 e 100.');
    else if (Math.abs(pct * 100 - Math.round(pct * 100)) > 1e-6) erros.push('Use no máximo duas casas decimais.');
    if (!C.dataValida(f.inicio)) erros.push('Escolha a data em que a distribuição começa a valer.');
    const despesas = Math.round(pct * 100) / 100;
    return { erros, pct_despesas: despesas, pct_meta: Math.round((100 - despesas) * 100) / 100, inicio: f.inicio };
  }

  const configOuPadrao = cfg => ({ pct_despesas: Number(cfg?.pct_despesas ?? PADRAO.pct_despesas), pct_meta: Number(cfg?.pct_meta ?? PADRAO.pct_meta) });

  /** Transferido de um fechamento = depósitos ligados a ele, em centavos. */
  const transferido = (f, movs) => soma((movs || []).filter(m => m.fechamento_id === f.id), liquido);
  const pendenteDoFechamento = (f, movs) => Math.max(0, cent(f.valor_meta) - transferido(f, movs));

  /**
   * Dinheiro guardado que pertence a um dia: depósitos soltos (manuais) naquela data + os ligados a fechamentos dela.
   * "Dinheiro extra" (ex.: prêmio de uma corrida) soma no total da meta, mas não é caixinha: fica de fora daqui.
   */
  function guardadoAtribuido(fechamentos, movs, dia) {
    const idsDoDia = new Set((fechamentos || []).filter(f => f.data === dia).map(f => f.id));
    return soma((movs || []).filter(m => !m.extra && (m.fechamento_id ? idsDoDia.has(m.fechamento_id) : m.data === dia)), liquido);
  }

  /** Visão de um dia: recebido, divisão, guardado e pendente (fechado + ainda não fechado). */
  function resumoDia(cfg, fechamentos, abertos, movs, dia) {
    const p = configOuPadrao(cfg);
    const fd = (fechamentos || []).filter(f => f.data === dia);
    const ab = (abertos || []).filter(a => a.dia === dia);
    const totalAberto = soma(ab, a => cent(a.valor));
    const divAberto = dividir(totalAberto, p.pct_despesas);
    const recebido = soma(fd, f => cent(f.total_recebido)) + totalAberto;
    const despesas = soma(fd, f => cent(f.valor_despesas)) + divAberto.despesas;
    const meta = soma(fd, f => cent(f.valor_meta)) + divAberto.meta;
    const atribuido = guardadoAtribuido(fechamentos, movs, dia);
    // Caixinha pulada: o dia fica registrado com motivo e não cobra transferência.
    const pulado = C.puloDoDia(movs, dia);
    return {
      dia, recebido, despesas, meta, pulado,
      guardado: soma((movs || []).filter(m => m.data === dia), liquido),   // dinheiro que entrou na reserva neste dia
      pendente: pulado ? 0 : Math.max(0, meta - atribuido),
      abertos: ab, fechamentos: fd,
      totalAberto, qtdAbertos: ab.length,
      fechado: fd.length > 0 && ab.length === 0,
      semMovimento: recebido === 0
    };
  }

  /** Total pendente de transferência em todos os dias (para avisar de fechamentos antigos). */
  function pendenteAnterior(cfg, fechamentos, abertos, movs, hoje) {
    const dias = new Set([...(fechamentos || []).map(f => f.data), ...(abertos || []).map(a => a.dia)]);
    let total = 0;
    for (const d of dias) if (d < hoje) total += resumoDia(cfg, fechamentos, abertos, movs, d).pendente;
    return total;
  }

  /** Resumo de um período [de, ate] (datas AAAA-MM-DD). */
  function resumoPeriodo(cfg, fechamentos, abertos, movs, de, ate) {
    const p = configOuPadrao(cfg);
    const fp = (fechamentos || []).filter(f => f.data >= de && f.data <= ate);
    const ap = (abertos || []).filter(a => a.dia >= de && a.dia <= ate);
    const totalAberto = soma(ap, a => cent(a.valor));
    const divAberto = dividir(totalAberto, p.pct_despesas);
    const dias = new Set([...fp.map(f => f.data), ...ap.map(a => a.dia)]);
    let pendente = 0;
    for (const d of dias) pendente += resumoDia(cfg, fechamentos, abertos, movs, d).pendente;
    return {
      de, ate,
      recebido: soma(fp, f => cent(f.total_recebido)) + totalAberto,
      despesas: soma(fp, f => cent(f.valor_despesas)) + divAberto.despesas,
      meta: soma(fp, f => cent(f.valor_meta)) + divAberto.meta,
      guardado: soma((movs || []).filter(m => m.data >= de && m.data <= ate), liquido),
      pendente,
      diasComRecebimento: dias.size,
      naoFechado: totalAberto
    };
  }

  /** Semana (segunda a domingo) e mês que contêm o dia. */
  function periodos(dia) {
    const segunda = C.somarDias(dia, -((C.diaSemana(dia) + 6) % 7));
    const mes = dia.slice(0, 7);
    return {
      dia: [dia, dia],
      semana: [segunda, C.somarDias(segunda, 6)],
      mes: [mes + '-01', C.ultimoDiaDoMes(mes)]
    };
  }

  /**
   * Dias anteriores a hoje que ainda têm recebimento sem fechar.
   * Dia com a caixinha pulada já está resolvido: não entra (passe os movimentos para saber quais foram pulados).
   */
  function diasEmAberto(abertos, hoje, movs) {
    const mapa = new Map();
    for (const a of abertos || []) {
      if (a.dia >= hoje || (movs && C.puloDoDia(movs, a.dia))) continue;
      const x = mapa.get(a.dia) || { dia: a.dia, total: 0, qtd: 0 };
      x.total += cent(a.valor); x.qtd++; mapa.set(a.dia, x);
    }
    return [...mapa.values()].sort((a, b) => (a.dia < b.dia ? -1 : 1));
  }

  /** Saldo da reserva de despesas (créditos − débitos), em centavos. */
  const saldoDespesas = reserva => soma(reserva || [], r => (r.tipo === 'debito' ? -1 : 1) * cent(r.valor));

  /**
   * Previsão de conclusão pela média REAL guardada nos últimos 7, 15 e 30 dias (só dias que contam na meta,
   * dentro do prazo). Se a meta tem menos dias que a janela, usa o que existe.
   */
  function previsoes(meta, movs, hoje, janelas = JANELAS) {
    const r = C.resumo(meta, movs, hoje);
    return janelas.map(n => {
      const de = C.somarDias(hoje, -(n - 1));
      const dias = C.diasContados(meta, de, hoje);
      const guardado = soma((movs || []).filter(m => m.data >= (de < meta.data_inicio ? meta.data_inicio : de) && m.data <= hoje), liquido);
      const media = dias > 0 ? Math.round(guardado / dias) : 0;
      let data = null, atraso = null, diasNecessarios = null;
      if (r.concluida) { data = null; }
      else if (media > 0 && hoje <= meta.data_fim) {
        diasNecessarios = Math.ceil(r.restante / media);
        data = C.dataDoDiaContado(meta, C.somarDias(hoje, 1), diasNecessarios);
        atraso = data ? Math.max(0, C.diferencaDias(meta.data_fim, data)) : null;
      }
      return { janela: n, diasUsados: dias, media, guardado, previsao: data, atraso, diasNecessarios, concluida: r.concluida };
    });
  }

  /** Dias pulados (mais recentes primeiro), com o motivo. */
  const diasPulados = movs => (movs || []).filter(m => m && m.tipo === 'pulo')
    .map(m => ({ id: m.id, dia: m.data, motivo: m.observacao || '' }))
    .sort((a, b) => (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : 0));

  const api = { PADRAO, JANELAS, PCT_REFERENCIA, referenciaCaixinha, diasPulados, dividir, validarConfig, configOuPadrao, transferido, pendenteDoFechamento, guardadoAtribuido,
    resumoDia, resumoPeriodo, pendenteAnterior, periodos, diasEmAberto, saldoDespesas, previsoes };
  root.MetasDistribuicao = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);

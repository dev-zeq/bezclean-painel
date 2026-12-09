// Metas Financeiras — regras de cálculo (puras, sem DOM nem rede).
// Dinheiro é calculado em centavos inteiros para não acumular erro de ponto flutuante.
// Datas são textos AAAA-MM-DD no fuso de São Paulo; o dia da semana vem do calendário, sem fuso do aparelho.
(function (root) {
  'use strict';

  const FUSO = 'America/Sao_Paulo';
  const DIA_MS = 86400000;
  const MARCOS = [25, 50, 75, 100];
  const ATALHOS = [100, 200, 350, 500, 700];
  const NOMES_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  /* ---------- Dinheiro ---------- */

  const centavos = v => Math.round((Number(v) || 0) * 100);
  const reais = c => c / 100;
  const moeda = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

  /** Aceita "350", "350,50", "1.250,00", "R$ 1.250" e devolve número ou NaN. */
  function lerValor(texto) {
    const bruto = String(texto == null ? '' : texto).replace(/R\$/gi, '').replace(/\s/g, '');
    if (!bruto || !/^[\d.,]+$/.test(bruto)) return NaN;
    let n;
    if (bruto.includes(',') && bruto.includes('.')) {
      const sep = Math.max(bruto.lastIndexOf(','), bruto.lastIndexOf('.'));
      n = bruto.slice(0, sep).replace(/[.,]/g, '') + '.' + bruto.slice(sep + 1);
    } else if (bruto.includes(',')) {
      if (bruto.split(',').length > 2) return NaN;
      n = bruto.replace(',', '.');
    } else if ((bruto.match(/\./g) || []).length > 1) {
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(bruto)) return NaN;
      n = bruto.replace(/\./g, '');
    } else if (/^\d{1,3}\.\d{3}$/.test(bruto)) {
      n = bruto.replace('.', '');
    } else n = bruto;
    return /^\d+(?:\.\d{0,2})?$/.test(n) ? Number(n) : NaN;
  }

  /* ---------- Datas (AAAA-MM-DD) ---------- */

  const dataValida = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
  const ms = s => Date.parse(s + 'T00:00:00Z');
  const deMs = n => new Date(n).toISOString().slice(0, 10);
  const somarDias = (s, n) => deMs(ms(s) + n * DIA_MS);
  const diferencaDias = (a, b) => Math.round((ms(b) - ms(a)) / DIA_MS);
  const diaSemana = s => new Date(ms(s)).getUTCDay();
  const formatoHoje = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
  const hoje = (agora = new Date()) => formatoHoje.format(agora);
  const mostrarData = s => s.split('-').reverse().join('/');
  const mostrarCurta = s => s.slice(8) + '/' + s.slice(5, 7);

  /* ---------- Meta e calendário de dias contados ---------- */

  const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];

  /** Dias da semana válidos (0 = domingo … 6 = sábado), sem repetição, em ordem. Vazio vira todos os dias. */
  function normalizarDias(dias) {
    const lista = [...new Set((Array.isArray(dias) ? dias : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    return lista.length ? lista : TODOS_OS_DIAS.slice();
  }

  function contaDia(meta, dia) {
    return dia >= meta.data_inicio && dia <= meta.data_fim && normalizarDias(meta.dias_semana).includes(diaSemana(dia));
  }

  /** Quantos dias contados existem entre a e b (inclusive), limitados ao prazo da meta. */
  function diasContados(meta, a, b) {
    const de = a < meta.data_inicio ? meta.data_inicio : a;
    const ate = b > meta.data_fim ? meta.data_fim : b;
    if (ate < de) return 0;
    const dias = normalizarDias(meta.dias_semana);
    if (dias.length === 7) return diferencaDias(de, ate) + 1;
    let total = 0;
    for (let d = de; d <= ate; d = somarDias(d, 1)) if (dias.includes(diaSemana(d))) total++;
    return total;
  }

  /** Data do n-ésimo dia contado a partir de `desde` (inclusive). Passa do prazo se for preciso. */
  function dataDoDiaContado(meta, desde, n) {
    const dias = normalizarDias(meta.dias_semana);
    let d = desde < meta.data_inicio ? meta.data_inicio : desde, achou = 0;
    for (let guarda = 0; guarda < 5000; guarda++) {
      if (dias.includes(diaSemana(d)) && ++achou === n) return d;
      d = somarDias(d, 1);
    }
    return null;
  }

  /** Meta diária sugerida: valor total (menos o saldo inicial) dividido pelos dias contados do prazo. */
  function metaDiariaSugerida(valorTotal, saldoInicial, dataInicio, dataFim, diasSemana) {
    const base = { data_inicio: dataInicio, data_fim: dataFim, dias_semana: diasSemana };
    const dias = diasContados(base, dataInicio, dataFim);
    if (!dias) return 0;
    return Math.ceil(Math.max(0, centavos(valorTotal) - centavos(saldoInicial)) / dias) / 100;
  }

  /* ---------- Movimentações ---------- */

  const valorMov = m => (m.tipo === 'pulo' ? 0 : (m.tipo === 'retirada' ? -1 : 1) * centavos(m.valor));

  /** Dia em que a caixinha foi pulada (registro tipo 'pulo', valor 0, motivo na observação), ou null. */
  const puloDoDia = (movs, dia) => (movs || []).find(m => m && m.tipo === 'pulo' && m.data === dia) || null;

  /** Soma líquida por dia (depósitos − retiradas), em centavos. */
  function liquidoPorDia(movs) {
    const mapa = new Map();
    for (const m of movs || []) mapa.set(m.data, (mapa.get(m.data) || 0) + valorMov(m));
    return mapa;
  }

  /** Acumulado (saldo inicial + movimentações) até a data, em centavos. */
  function acumuladoAte(meta, movs, dia) {
    let total = centavos(meta.saldo_inicial);
    for (const m of movs || []) if (m.data <= dia) total += valorMov(m);
    return total;
  }

  /** Planejado até a data: saldo inicial + meta diária × dias contados, sem passar do valor total. */
  function planejadoAte(meta, dia) {
    const bruto = centavos(meta.saldo_inicial) + centavos(meta.meta_diaria) * diasContados(meta, meta.data_inicio, dia);
    return Math.min(centavos(meta.valor_total), bruto);
  }

  /* ---------- Painel da meta ---------- */

  function resumo(meta, movs, agora = new Date()) {
    const dia = typeof agora === 'string' ? agora : hoje(agora);
    const total = centavos(meta.valor_total), diaria = centavos(meta.meta_diaria);
    const lista = (movs || []).filter(m => m && dataValida(m.data));
    const acumulado = acumuladoAte(meta, lista, '9999-12-31'); // tudo o que já foi registrado
    const planejado = planejadoAte(meta, dia);
    const liquidoHoje = lista.filter(m => m.data === dia).reduce((s, m) => s + valorMov(m), 0);
    const restante = Math.max(0, total - acumulado);
    const percentual = total > 0 ? Math.max(0, Math.min(100, (acumulado / total) * 100)) : 0;
    const diferenca = acumulado - planejado; // positivo = adiantado

    const iniciada = dia >= meta.data_inicio;
    const decorridos = iniciada ? diasContados(meta, meta.data_inicio, dia) : 0;
    const diasRestantes = dia > meta.data_fim ? 0 : diasContados(meta, dia < meta.data_inicio ? meta.data_inicio : dia, meta.data_fim);
    const guardadoNaMeta = acumulado - centavos(meta.saldo_inicial);
    const media = decorridos > 0 ? Math.round(guardadoNaMeta / decorridos) : 0; // por dia contado
    const concluida = restante === 0 && total > 0;

    // Previsão: mantendo a média real, em quantos dias contados o restante fecha.
    let previsao = null, atrasoPrevisto = null;
    if (concluida) previsao = null;
    else if (media > 0) {
      const dias = Math.ceil(restante / media);
      // Hoje conta como dia ainda aberto: a projeção começa em amanhã se hoje já foi vivido.
      const desde = iniciada ? somarDias(dia, 1) : meta.data_inicio;
      previsao = dataDoDiaContado(meta, desde, dias);
      if (previsao) atrasoPrevisto = Math.max(0, diferencaDias(meta.data_fim, previsao));
    }

    const necessario = concluida ? 0 : diasRestantes > 0 ? Math.ceil(restante / diasRestantes) : restante;
    const diasPorSemana = normalizarDias(meta.dias_semana).length;
    const mesRef = (dia < meta.data_inicio ? meta.data_inicio : dia > meta.data_fim ? meta.data_fim : dia).slice(0, 7);
    const diasDoMes = diasContados(meta, mesRef + '-01', ultimoDiaDoMes(mesRef));

    const emDia = acumulado >= planejado;
    const puladoHoje = !!puloDoDia(lista, dia);
    const metaDeHojeAtingida = liquidoHoje >= diaria || (emDia && contaDia(meta, dia));
    return {
      hoje: dia,
      valorTotal: total, acumulado, restante, percentual,
      planejado, diferenca, emDia,
      metaDiaria: diaria, metaSemanal: diaria * diasPorSemana, metaMensal: diaria * diasDoMes,
      guardadoHoje: liquidoHoje,
      puladoHoje,
      faltaHoje: Math.max(0, diaria - liquidoHoje),
      metaDeHojeAtingida,
      decorridos, diasRestantes,
      mediaDiaria: media,
      necessarioPorDia: necessario,
      previsaoConclusao: previsao, atrasoPrevisto,
      prazoEncerrado: dia > meta.data_fim && !concluida,
      concluida,
      guardadoNaSemana: guardadoNaSemana(lista, dia)
    };
  }

  function ultimoDiaDoMes(anoMes) {
    const [a, m] = anoMes.split('-').map(Number);
    return anoMes + '-' + String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0');
  }

  /** Semana de segunda a domingo que contém o dia (líquido, em centavos). */
  function guardadoNaSemana(movs, dia) {
    const segunda = somarDias(dia, -((diaSemana(dia) + 6) % 7));
    const domingo = somarDias(segunda, 6);
    return (movs || []).filter(m => m.data >= segunda && m.data <= domingo).reduce((s, m) => s + valorMov(m), 0);
  }

  /* ---------- Calendário de acompanhamento ---------- */

  /**
   * Situação de um dia: futuro, fora (não contado), hoje (aberto, sem depósito), vermelho, amarelo, verde ou azul.
   * Dia com depósito em dia não contado (ex.: domingo desligado) aparece como "extra".
   */
  function situacaoDia(meta, movs, dia, agora = new Date()) {
    const atual = typeof agora === 'string' ? agora : hoje(agora);
    const liquido = liquidoPorDia(movs).get(dia) || 0;
    const diaria = centavos(meta.meta_diaria);
    if (!contaDia(meta, dia)) return { chave: liquido > 0 ? 'extra' : 'fora', liquido };
    if (dia > atual) return { chave: 'futuro', liquido };
    // Caixinha pulada de propósito (com motivo): não é "sem depósito", desde que nada tenha sido guardado no dia.
    if (liquido <= 0 && puloDoDia(movs, dia)) return { chave: 'pulado', liquido, motivo: puloDoDia(movs, dia).observacao || '' };
    if (liquido > diaria) return { chave: 'acima', liquido };
    if (liquido === diaria && diaria > 0) return { chave: 'atingida', liquido };
    if (liquido > 0) return { chave: 'parcial', liquido };
    return { chave: dia === atual ? 'aberto' : 'sem', liquido };
  }

  const ROTULOS_SITUACAO = {
    atingida: 'Meta atingida', acima: 'Acima da meta', parcial: 'Parcial', sem: 'Sem depósito',
    aberto: 'Hoje', futuro: 'Futuro', fora: 'Não contado', extra: 'Depósito extra', pulado: 'Caixinha pulada'
  };

  /** Semanas (linhas de 7 células) de um mês, começando no domingo. */
  function mesCalendario(meta, movs, anoMes, agora = new Date()) {
    const primeiro = anoMes + '-01';
    const ultimo = ultimoDiaDoMes(anoMes);
    const inicio = somarDias(primeiro, -diaSemana(primeiro));
    const fimGrade = somarDias(ultimo, 6 - diaSemana(ultimo));
    const semanas = [];
    for (let d = inicio; d <= fimGrade; d = somarDias(d, 7)) {
      const linha = [];
      for (let i = 0; i < 7; i++) {
        const dia = somarDias(d, i);
        const noMes = dia.slice(0, 7) === anoMes;
        const sit = situacaoDia(meta, movs, dia, agora);
        linha.push({
          dia, noMes, numero: Number(dia.slice(8)), ...sit,
          planejado: planejadoAte(meta, dia), acumulado: acumuladoAte(meta, movs, dia)
        });
      }
      semanas.push(linha);
    }
    return semanas;
  }

  const nomeMes = anoMes => MESES[Number(anoMes.slice(5, 7)) - 1] + ' de ' + anoMes.slice(0, 4);
  const somarMeses = (anoMes, n) => {
    const [a, m] = anoMes.split('-').map(Number), t = a * 12 + (m - 1) + n;
    return Math.floor(t / 12) + '-' + String((t % 12) + 1).padStart(2, '0');
  };

  /* ---------- Série do gráfico (planejado × real) ---------- */

  /** Um ponto por dia do prazo (até hoje para o real; o planejado vai até o fim). */
  function serieGrafico(meta, movs, agora = new Date()) {
    const atual = typeof agora === 'string' ? agora : hoje(agora);
    const pontos = [];
    for (let d = meta.data_inicio; d <= meta.data_fim; d = somarDias(d, 1)) {
      pontos.push({ dia: d, planejado: planejadoAte(meta, d), real: d <= atual ? acumuladoAte(meta, movs, d) : null });
    }
    return pontos;
  }

  /* ---------- Marcos de celebração ---------- */

  /** Marcos (25/50/75/100) atingidos por um percentual. */
  const marcosAtingidos = percentual => MARCOS.filter(m => percentual + 1e-9 >= m);
  /** Marcos novos em relação ao que já foi comemorado. */
  const marcosNovos = (percentual, jaVistos) => marcosAtingidos(percentual).filter(m => !(jaVistos || []).includes(m));

  /* ---------- Equipamentos ---------- */

  function resumoItens(itens) {
    const lista = (itens || []).filter(i => i && i.status !== 'cancelado');
    const valor = i => (i.preco_efetivo != null && i.preco_efetivo !== '' ? centavos(i.preco_efetivo) : centavos(i.preco_estimado));
    return {
      estimado: lista.reduce((s, i) => s + centavos(i.preco_estimado), 0),
      previsto: lista.reduce((s, i) => s + valor(i), 0),
      comprado: lista.filter(i => i.status === 'comprado').reduce((s, i) => s + valor(i), 0),
      quantidade: lista.length,
      compradas: lista.filter(i => i.status === 'comprado').length
    };
  }

  /* ---------- Lembretes ---------- */

  const LEMBRETES_PADRAO = [
    { tipo: 'manha', hora: '07:00', dia_semana: null, ativo: true },
    { tipo: 'noite', hora: '19:00', dia_semana: null, ativo: true },
    { tipo: 'resumo_semanal', hora: '19:30', dia_semana: 0, ativo: true }
  ];
  const ROTULOS_LEMBRETE = { manha: 'Meta do dia', noite: 'Conferir a meta diária', resumo_semanal: 'Resumo da semana' };

  /**
   * Lembretes que já estão no horário e ainda não foram mostrados hoje.
   * Cobrança (noite) não aparece se a meta do dia já foi atingida, se a meta não está ativa ou se o dia não conta.
   * `vistos` é um objeto { "tipo|AAAA-MM-DD": true }.
   */
  function lembretesPendentes(meta, movs, lembretes, vistos, agora = new Date()) {
    if (!meta || meta.status !== 'ativa') return [];
    const dia = hoje(agora);
    const hora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora);
    const r = resumo(meta, movs, dia);
    if (r.concluida || dia < meta.data_inicio || dia > meta.data_fim) return [];
    const saida = [];
    for (const l of lembretes || []) {
      if (!l.ativo || String(l.hora).slice(0, 5) > hora || (vistos || {})[l.tipo + '|' + dia]) continue;
      if (l.tipo === 'resumo_semanal') {
        if (diaSemana(dia) !== (l.dia_semana == null ? 0 : Number(l.dia_semana))) continue;
        saida.push({ tipo: l.tipo, titulo: 'Resumo da semana', texto: 'Esta semana: ' + moeda(reais(r.guardadoNaSemana)) + ' guardados. Total: ' + moeda(reais(r.acumulado)) + ' de ' + moeda(reais(r.valorTotal)) + ' (' + Math.floor(r.percentual) + '%).' });
      } else if (l.tipo === 'manha') {
        if (!contaDia(meta, dia)) continue;
        saida.push({ tipo: l.tipo, titulo: meta.nome, texto: 'Meta de hoje: ' + moeda(reais(r.metaDiaria)) + '. ' + (r.emDia ? 'Você está em dia.' : 'Faltam ' + moeda(reais(-r.diferenca)) + ' para o plano.') });
      } else if (l.tipo === 'noite') {
        if (!contaDia(meta, dia) || r.metaDeHojeAtingida || r.puladoHoje) continue;
        saida.push({ tipo: l.tipo, titulo: meta.nome, texto: 'Ainda faltam ' + moeda(reais(r.faltaHoje)) + ' para a meta de hoje.' });
      }
    }
    return saida;
  }

  /* ---------- Validações do formulário ---------- */

  function validarMeta(f) {
    const erros = [];
    const total = lerValor(f.valor_total), diaria = lerValor(f.meta_diaria);
    const saldo = f.saldo_inicial === '' || f.saldo_inicial == null ? 0 : lerValor(f.saldo_inicial);
    if (!String(f.nome || '').trim()) erros.push('Dê um nome à meta.');
    if (!(total > 0)) erros.push('Informe o valor total da meta.');
    if (!(diaria > 0)) erros.push('Informe a meta diária.');
    if (Number.isNaN(saldo) || saldo < 0) erros.push('O saldo inicial precisa ser zero ou mais.');
    if (!dataValida(f.data_inicio)) erros.push('Escolha a data de início.');
    if (!dataValida(f.data_fim)) erros.push('Escolha a data prevista de conclusão.');
    else if (dataValida(f.data_inicio) && f.data_fim < f.data_inicio) erros.push('A conclusão não pode vir antes do início.');
    if (!normalizarDias(f.dias_semana).length) erros.push('Escolha ao menos um dia da semana.');
    return { erros, valores: { total, diaria, saldo: saldo || 0 } };
  }

  function validarMovimento(f, agora = new Date()) {
    const valor = lerValor(f.valor);
    if (!(valor > 0)) return { erro: 'Informe um valor maior que zero.' };
    if (valor > 9999999.99) return { erro: 'Valor alto demais.' };
    if (!dataValida(f.data)) return { erro: 'Escolha a data.' };
    if (f.data > (typeof agora === 'string' ? agora : hoje(agora))) return { erro: 'Não dá para registrar em data futura.' };
    return { valor, data: f.data, observacao: String(f.observacao || '').trim().slice(0, 300) || null };
  }

  const api = {
    FUSO, MARCOS, ATALHOS, NOMES_DIAS, MESES, TODOS_OS_DIAS, ROTULOS_SITUACAO, LEMBRETES_PADRAO, ROTULOS_LEMBRETE,
    centavos, reais, moeda, lerValor,
    dataValida, somarDias, diferencaDias, diaSemana, hoje, mostrarData, mostrarCurta, ultimoDiaDoMes, nomeMes, somarMeses,
    normalizarDias, contaDia, diasContados, dataDoDiaContado, metaDiariaSugerida,
    valorMov, puloDoDia, liquidoPorDia, acumuladoAte, planejadoAte, resumo, guardadoNaSemana,
    situacaoDia, mesCalendario, serieGrafico, marcosAtingidos, marcosNovos, resumoItens, lembretesPendentes,
    validarMeta, validarMovimento
  };
  root.MetasCore = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);

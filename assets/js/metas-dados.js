// Metas Financeiras — acesso ao Supabase, privacidade, celebração e lembretes.
// Tudo passa pelo RLS da conta logada; nada aqui calcula valores (isso é do MetasCore).
(function () {
  'use strict';
  const C = window.MetasCore;
  const db = () => panelSupabase;

  const guardar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch {} };
  const ler = (chave, padrao) => { try { const v = JSON.parse(localStorage.getItem(chave)); return v ?? padrao; } catch { return padrao; } };

  const novoId = () => (typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ (Math.random() * 16) >> (c / 4)).toString(16)));

  /* ---------- Privacidade ---------- */

  const CHAVE_OCULTAR = 'bez-metas-ocultar';
  const ouvintes = new Set();
  const privacidade = {
    oculto: () => ler(CHAVE_OCULTAR, false) === true,
    definir(valor) { guardar(CHAVE_OCULTAR, !!valor); ouvintes.forEach(fn => fn(!!valor)); },
    alternar() { this.definir(!this.oculto()); },
    aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
  };
  /** Dinheiro em centavos → texto, ou máscara quando a privacidade está ligada. */
  const dinheiro = centavos => (privacidade.oculto() ? 'R$ ••••' : C.moeda(C.reais(centavos)));
  window.addEventListener('storage', e => { if (e.key === CHAVE_OCULTAR) ouvintes.forEach(fn => fn(privacidade.oculto())); });

  /* ---------- Leitura ---------- */

  const mensagemErro = (erro, padrao) => {
    const texto = String(erro?.message || '');
    // Funções do banco (fechamento, transferência…) já devolvem a frase pronta, em português.
    if (['P0001', 'P0002', '22023'].includes(erro?.code) || (erro?.code === '42501' && /fechamento/i.test(texto))) return texto;
    if (erro?.code === '42P01' || /does not exist|schema cache/i.test(texto)) return 'As Metas Financeiras ainda não foram ativadas no banco de dados.';
    if (erro?.code === '42501' || /row-level security|permission denied/i.test(texto)) return 'Sem permissão. Saia e entre novamente.';
    if (/network|failed to fetch|load failed/i.test(texto)) return 'Sem conexão com o servidor. Tente de novo.';
    return texto ? padrao + ' (' + texto + ')' : padrao;
  };

  async function carregarMetas() {
    const { data, error } = await db().from('metas_financeiras').select('*').order('created_at');
    if (error) throw Object.assign(new Error(mensagemErro(error, 'Não foi possível carregar as metas.')), { codigo: error.code });
    return data || [];
  }

  // O PostgREST devolve no máximo 1.000 linhas por pedido: busca em páginas.
  async function carregarMovimentos(metaId) {
    const todos = [];
    for (let pagina = 0; pagina < 20; pagina++) {
      const { data, error } = await db().from('metas_financeiras_movimentacoes')
        .select('id,meta_id,tipo,valor,data,observacao,created_at,fechamento_id,extra')
        .eq('meta_id', metaId).order('data', { ascending: false }).order('created_at', { ascending: false })
        .range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(mensagemErro(error, 'Não foi possível carregar o histórico.'));
      todos.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return todos;
  }

  async function carregarItens(metaId) {
    const { data, error } = await db().from('metas_financeiras_itens').select('*').eq('meta_id', metaId).order('ordem').order('created_at');
    if (error) throw new Error(mensagemErro(error, 'Não foi possível carregar os equipamentos.'));
    return data || [];
  }

  async function carregarLembretes(metaId) {
    const { data, error } = await db().from('metas_financeiras_lembretes').select('*').eq('meta_id', metaId);
    if (error) throw new Error(mensagemErro(error, 'Não foi possível carregar os lembretes.'));
    return data || [];
  }

  /* ---------- Gravação ---------- */

  const UNICO = '23505';

  /**
   * Registra um depósito ou retirada. A chave de idempotência evita duplicar se o toque for repetido:
   * se o banco já tem aquela chave, o registro anterior vale e não é erro.
   */
  async function registrar({ meta_id, tipo, valor, data, observacao, chave, extra }) {
    const linha = { meta_id, tipo, valor, data, observacao: observacao || null, chave_idempotencia: chave || novoId() };
    if (extra) linha.extra = true; // "Dinheiro extra": soma no total, mas não conta como caixinha do dia
    const { error } = await db().from('metas_financeiras_movimentacoes').insert(linha);
    if (error && error.code !== UNICO) throw new Error(mensagemErro(error, 'Não foi possível registrar.'));
    return { repetido: !!error };
  }

  async function atualizarMovimento(id, campos) {
    const { data, error } = await db().from('metas_financeiras_movimentacoes').update(campos).eq('id', id).select('id').maybeSingle();
    if (error) throw new Error(mensagemErro(error, 'Não foi possível salvar.'));
    if (!data) throw new Error('Registro não encontrado. Atualize a página.');
  }

  async function excluirMovimento(id) {
    const { data, error } = await db().from('metas_financeiras_movimentacoes').delete().eq('id', id).select('id');
    if (error) throw new Error(mensagemErro(error, 'Não foi possível excluir.'));
    if (!data?.length) throw new Error('Registro não encontrado. Atualize a página.');
  }

  async function criarMeta(dados, itens = []) {
    const { data, error } = await db().rpc('metas_financeiras_criar', { p_dados: dados, p_itens: itens });
    if (error) {
      if (error.code === UNICO) throw new Error('Já existe uma meta ativa com esse nome.');
      throw new Error(mensagemErro(error, 'Não foi possível criar a meta.'));
    }
    return data;
  }

  async function atualizarMeta(id, campos) {
    const { data, error } = await db().from('metas_financeiras').update(campos).eq('id', id).select('id').maybeSingle();
    if (error) {
      if (error.code === UNICO) throw new Error('Já existe uma meta ativa com esse nome.');
      throw new Error(mensagemErro(error, 'Não foi possível salvar a meta.'));
    }
    if (!data) throw new Error('Meta não encontrada. Atualize a página.');
  }

  async function salvarItem(item) {
    const campos = {
      nome: item.nome, preco_estimado: item.preco_estimado, preco_efetivo: item.preco_efetivo,
      link: item.link || null, status: item.status
    };
    const consulta = item.id
      ? db().from('metas_financeiras_itens').update(campos).eq('id', item.id)
      : db().from('metas_financeiras_itens').insert({ ...campos, meta_id: item.meta_id, ordem: item.ordem ?? 0 });
    const { error } = await consulta;
    if (error) throw new Error(mensagemErro(error, 'Não foi possível salvar o item.'));
  }

  async function excluirItem(id) {
    const { error } = await db().from('metas_financeiras_itens').delete().eq('id', id);
    if (error) throw new Error(mensagemErro(error, 'Não foi possível excluir o item.'));
  }

  async function salvarLembrete(id, campos) {
    const { error } = await db().from('metas_financeiras_lembretes').update(campos).eq('id', id);
    if (error) throw new Error(mensagemErro(error, 'Não foi possível salvar o lembrete.'));
  }


  /* ---------- Distribuição financeira (recebimentos → despesas / meta) ---------- */

  // Se o recurso ainda não existe no banco (migração não aplicada), devolve null e a página segue sem ele.
  const semRecurso = erro => erro && (erro.code === '42P01' || erro.code === 'PGRST202' || erro.code === 'PGRST205' || /does not exist|schema cache|Could not find/i.test(String(erro.message)));

  async function carregarDistribuicao(metaId) {
    const cli = db();
    const [cfg, fech, res] = await Promise.all([
      cli.from('metas_financeiras_distribuicao').select('*').eq('meta_id', metaId).maybeSingle(),
      cli.from('metas_financeiras_fechamentos').select('*').eq('meta_id', metaId).order('data', { ascending: false }).order('created_at', { ascending: false }).limit(500),
      cli.from('metas_financeiras_reserva').select('*').eq('meta_id', metaId).order('data', { ascending: false }).order('created_at', { ascending: false }).limit(1000)
    ]);
    for (const r of [cfg, fech, res]) {
      if (semRecurso(r.error)) return null;
      if (r.error) throw new Error(mensagemErro(r.error, 'Não foi possível carregar a distribuição.'));
    }
    if (!cfg.data) return { config: null, fechamentos: [], reserva: [], abertos: [] };
    let abertos = [];
    if (cfg.data.ativa) {
      const r = await cli.rpc('metas_recebimentos_abertos', { p_meta_id: metaId });
      if (r.error) throw new Error(mensagemErro(r.error, 'Não foi possível consultar os recebimentos.'));
      abertos = (r.data || []).map(a => ({ ...a, valor: Number(a.valor) }));
    }
    return { config: cfg.data, fechamentos: fech.data || [], reserva: res.data || [], abertos };
  }

  async function salvarDistribuicao(metaId, campos) {
    const { error } = await db().from('metas_financeiras_distribuicao')
      .upsert({ meta_id: metaId, ...campos }, { onConflict: 'meta_id' });
    if (error) throw new Error(mensagemErro(error, 'Não foi possível salvar a distribuição.'));
  }

  async function chamarFuncao(nome, args, padrao) {
    const { data, error } = await db().rpc(nome, args);
    if (error) throw Object.assign(new Error(mensagemErro(error, padrao)), { codigo: error.code });
    return data;
  }
  const fecharDia = (metaId, data, transferir, chave) =>
    chamarFuncao('metas_fechar_dia', { p_meta_id: metaId, p_data: data, p_transferir: !!transferir, p_chave: chave || null }, 'Não foi possível fechar o dia.');
  const confirmarTransferencia = (fechamentoId, valor, chave) =>
    chamarFuncao('metas_confirmar_transferencia', { p_fechamento_id: fechamentoId, p_valor: valor ?? null, p_chave: chave || null }, 'Não foi possível confirmar a transferência.');
  const desfazerFechamento = fechamentoId =>
    chamarFuncao('metas_desfazer_fechamento', { p_fechamento_id: fechamentoId }, 'Não foi possível desfazer o fechamento.');

  /** Pula a caixinha de um dia: grava tipo 'pulo', valor 0, motivo na observação. Toque repetido não duplica. */
  async function pularCaixinha(metaId, data, motivo, chave) {
    try {
      return await chamarFuncao('metas_pular_caixinha', { p_meta_id: metaId, p_data: data, p_motivo: motivo, p_chave: chave || null }, 'Não foi possível pular a caixinha.');
    } catch (e) {
      if (e.codigo === UNICO) return { repetido: true };
      throw e;
    }
  }

  /** O que seria depositado no dia: 50% dos serviços da agenda (só referência). Valores em reais. */
  async function referenciaCaixinha(data) {
    const r = await chamarFuncao('metas_caixinha_referencia', { p_data: data }, 'Não foi possível calcular a referência do dia.');
    return { servicos: Number(r?.servicos || 0), qtd: Number(r?.qtd || 0), referencia: Number(r?.referencia || 0) };
  }

  async function carregarRecebimentos(fechamentoId) {
    const { data, error } = await db().from('metas_financeiras_recebimentos').select('valor,dia,descricao,nome').eq('fechamento_id', fechamentoId).order('recebido_em');
    if (error) throw new Error(mensagemErro(error, 'Não foi possível carregar os recebimentos.'));
    return data || [];
  }

  async function registrarReserva({ meta_id, tipo, valor, data, observacao, chave }) {
    const { error } = await db().from('metas_financeiras_reserva').insert({
      meta_id, tipo, origem: 'manual', valor, data, observacao: observacao || null, chave_idempotencia: chave || novoId()
    });
    if (error && error.code !== UNICO) throw new Error(mensagemErro(error, 'Não foi possível registrar o ajuste.'));
  }
  async function atualizarReserva(id, campos) {
    const { data, error } = await db().from('metas_financeiras_reserva').update(campos).eq('id', id).select('id').maybeSingle();
    if (error) throw new Error(mensagemErro(error, 'Não foi possível salvar o ajuste.'));
    if (!data) throw new Error('Registro não encontrado. Atualize a página.');
  }
  async function excluirReserva(id) {
    const { data, error } = await db().from('metas_financeiras_reserva').delete().eq('id', id).select('id');
    if (error) throw new Error(mensagemErro(error, 'Não foi possível excluir o ajuste.'));
    if (!data?.length) throw new Error('Registro não encontrado. Atualize a página.');
  }

  /* ---------- Celebração (25 / 50 / 75 / 100%) ---------- */

  const chaveMarcos = id => 'bez-metas-marcos-' + id;
  /** Marcos ainda não comemorados. Sem registro anterior, só registra (não comemora o que já existia). */
  function marcosParaComemorar(meta, percentual) {
    const chave = chaveMarcos(meta.id), vistos = ler(chave, null);
    const atingidos = C.marcosAtingidos(percentual);
    if (vistos === null) { guardar(chave, atingidos); return []; }
    const novos = C.marcosNovos(percentual, vistos);
    if (novos.length) guardar(chave, [...new Set([...vistos, ...atingidos])]);
    return novos;
  }

  function comemorar(marco, nomeMeta) {
    const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const caixa = document.createElement('div');
    caixa.className = 'metas-celebra' + (reduzido ? ' sem-movimento' : '');
    caixa.setAttribute('role', 'status');
    const brilhos = reduzido ? '' : Array.from({ length: 14 }, (_, i) =>
      '<i style="--x:' + (Math.round(Math.cos(i * 0.45) * 90)) + 'px;--y:' + (-40 - (i % 5) * 18) + 'px;--d:' + (i * 40) + 'ms"></i>').join('');
    caixa.innerHTML = brilhos + '<strong>' + (marco === 100 ? '🎉 Meta atingida!' : marco + '% da meta') + '</strong><span></span>';
    caixa.querySelector('span').textContent = nomeMeta;
    document.body.append(caixa);
    setTimeout(() => caixa.classList.add('saindo'), 3600);
    setTimeout(() => caixa.remove(), 4200);
  }

  /* ---------- Lembretes dentro do painel ---------- */

  const CHAVE_VISTOS = 'bez-metas-lembretes-vistos';
  function lembretesVistos() {
    const hoje = C.hoje(), todos = ler(CHAVE_VISTOS, {});
    // Só guarda o dia de hoje: o resto é descartado.
    return Object.fromEntries(Object.entries(todos).filter(([k]) => k.endsWith('|' + hoje)));
  }
  function marcarLembreteVisto(tipo) {
    const vistos = lembretesVistos(); vistos[tipo + '|' + C.hoje()] = true; guardar(CHAVE_VISTOS, vistos);
  }

  function permissaoNotificacao() { return 'Notification' in window ? Notification.permission : 'unsupported'; }
  async function pedirNotificacao() { return 'Notification' in window ? Notification.requestPermission() : 'unsupported'; }
  async function notificar(titulo, texto, tag) {
    if (permissaoNotificacao() !== 'granted') return false;
    try {
      const registro = await navigator.serviceWorker?.getRegistration?.();
      if (registro?.showNotification) { await registro.showNotification(titulo, { body: texto, tag, icon: 'https://bezclean.com.br/imagens/LOGO.png' }); return true; }
      new Notification(titulo, { body: texto, tag });
      return true;
    } catch { return false; }
  }

  window.MetasDados = {
    novoId, privacidade, dinheiro, mensagemErro,
    carregarMetas, carregarMovimentos, carregarItens, carregarLembretes,
    registrar, atualizarMovimento, excluirMovimento, criarMeta, atualizarMeta, salvarItem, excluirItem, salvarLembrete,
    carregarDistribuicao, salvarDistribuicao, fecharDia, confirmarTransferencia, desfazerFechamento, carregarRecebimentos,
    pularCaixinha, referenciaCaixinha,
    registrarReserva, atualizarReserva, excluirReserva,
    marcosParaComemorar, comemorar, lembretesVistos, marcarLembreteVisto, permissaoNotificacao, pedirNotificacao, notificar
  };
})();

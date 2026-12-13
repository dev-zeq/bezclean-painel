// Metas Financeiras — "Realizar fechamento do dia": mostra o que foi recebido, a divisão e confirma a transferência.
// Usado na página Metas e no cartão da página inicial.
(function () {
  'use strict';
  const C = window.MetasCore, X = window.MetasDistribuicao, D = window.MetasDados;
  let dialogo = null, st = null;

  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };
  const din = D.dinheiro;
  const reaisTexto = c => { const v = c / 100; return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ','); };

  function montar() {
    if (dialogo) return dialogo;
    dialogo = document.createElement('dialog');
    dialogo.id = 'metasFechamentoDialog';
    dialogo.className = 'metas-dialog';
    dialogo.innerHTML =
      '<form class="modal" novalidate>' +
        '<div class="modal-head"><div><p class="eyebrow" id="mfeMeta">FECHAMENTO</p><h2 id="mfeTitulo">Fechamento do dia</h2></div>' +
        '<button type="button" class="close" data-mfe-fechar aria-label="Fechar">×</button></div>' +
        '<label id="mfeDiaLinha" class="hidden">Dia<select id="mfeDia"></select></label>' +
        '<div id="mfeCorpo"></div>' +
        '<p id="mfeErro" class="msg" role="alert"></p>' +
        '<div class="actions"><button type="button" class="secondary mfe-pular" id="mfePular">Pular caixinha</button>' +
        '<button type="button" class="secondary" data-mfe-fechar>Cancelar</button>' +
        '<button type="submit" class="primary md-confirmar" id="mfeConfirmar">Confirmar</button></div>' +
      '</form>';
    document.body.append(dialogo);
    dialogo.addEventListener('click', e => { if (e.target === dialogo || e.target.closest('[data-mfe-fechar]')) dialogo.close(); });
    dialogo.querySelector('form').addEventListener('submit', enviar);
    dialogo.querySelector('#mfeDia').addEventListener('change', e => { st.dia = e.target.value; desenhar(); });
    dialogo.querySelector('#mfePular').addEventListener('click', () => {
      st.pulando = !st.pulando;
      if (st.pulando) { st.puloDia = diaPermitido(st.dia); st.chavePulo = D.novoId(); }
      desenhar();
    });
    return dialogo;
  }

  const dadosDoDia = () => X.resumoDia(st.config, st.fechamentos, st.abertos, st.movs, st.dia);

  /** Valor sugerido para transferir: a parte da meta, menos o que já foi guardado à mão naquele dia. */
  function sugerido(r) {
    const novoMeta = X.dividir(r.totalAberto, st.config.pct_despesas).meta;
    return Math.max(0, Math.min(novoMeta, r.pendente));
  }

  /** Último dia que pode ser pulado: hoje, ou o fim da meta se já passou. */
  const limitePulo = () => (C.hoje() > st.meta.data_fim ? st.meta.data_fim : C.hoje());
  const diaPermitido = dia => (dia < st.meta.data_inicio ? st.meta.data_inicio : dia > limitePulo() ? limitePulo() : dia);
  const avisoPulado = p => '<p class="mfe-pulado"><b>Caixinha pulada neste dia.</b> Motivo: ' + esc(p.observacao || '—') + '</p>';

  function desenhar() {
    dialogo.querySelector('#mfePular').textContent = st.pulando ? '‹ Voltar' : 'Pular caixinha';
    if (st.pulando) return desenharPulo();
    const r = dadosDoDia(), cfg = X.configOuPadrao(st.config);
    const hoje = C.hoje();
    const dias = [...new Set([hoje, ...X.diasEmAberto(st.abertos, hoje, st.movs).map(d => d.dia)])].sort().reverse();
    const sel = dialogo.querySelector('#mfeDia');
    sel.innerHTML = dias.map(d => '<option value="' + d + '"' + (d === st.dia ? ' selected' : '') + '>' + (d === hoje ? 'Hoje · ' : '') + C.mostrarData(d) + '</option>').join('');
    dialogo.querySelector('#mfeDiaLinha').classList.toggle('hidden', dias.length < 2);
    dialogo.querySelector('#mfeMeta').textContent = st.meta.nome.toUpperCase();
    dialogo.querySelector('#mfeTitulo').textContent = 'Fechamento de ' + (st.dia === hoje ? 'hoje' : C.mostrarData(st.dia));
    const corpo = dialogo.querySelector('#mfeCorpo'), botao = dialogo.querySelector('#mfeConfirmar');
    const erro = dialogo.querySelector('#mfeErro'); erro.textContent = '';

    if (!r.qtdAbertos) {
      const pend = r.pendente;
      corpo.innerHTML = (r.pulado ? avisoPulado(r.pulado) : '') + '<p class="mfe-vazio">' + (r.fechamentos.length
        ? 'Os recebimentos deste dia já foram fechados.' + (pend > 0 ? ' Falta confirmar a transferência de <b>' + din(pend) + '</b> para a reserva.' : ' Tudo transferido.')
        : 'Nenhum pagamento recebido neste dia ainda. Só entram pagamentos marcados como <b>pagos</b> no painel; orçamentos, agendamentos e pagamentos pendentes ou parciais não contam.') + '</p>';
      st.modo = pend > 0 ? 'transferir' : 'nada';
      st.valor = pend;
      botao.textContent = pend > 0 ? 'Confirmar transferência de ' + C.moeda(C.reais(pend)) : 'Nada a fazer';
      botao.disabled = st.modo === 'nada';
      return;
    }

    st.modo = 'fechar';
    const sug = st.valorEditado != null && st.diaEditado === st.dia ? st.valorEditado : sugerido(r);
    st.valor = sug;
    const manual = r.guardado;
    corpo.innerHTML = (r.pulado ? avisoPulado(r.pulado) : '') +
      '<ul class="mfe-lista">' + r.abertos.map(a => {
        const pagoDia = a.recebido_em ? C.hoje(new Date(a.recebido_em)) : a.dia;
        const tardio = pagoDia !== a.dia;   // marcado como pago depois do serviço: entra no dia do serviço
        return '<li><span>' + esc(a.nome || 'Cliente') + '<small>' + esc(a.descricao || '') + '</small>' +
          (tardio ? '<small class="mfe-tardio">Marcado como pago em ' + C.mostrarCurta(pagoDia) + '</small>' : '') + '</span><b>' + din(C.centavos(a.valor)) + '</b></li>';
      }).join('') + '</ul>' +
      (r.abertos.some(a => a.recebido_em && C.hoje(new Date(a.recebido_em)) !== a.dia)
        ? '<p class="md-aviso">Pagamentos marcados até 7 dias depois do serviço entram no dia do serviço.</p>' : '') +
      '<div class="mfe-divisao">' +
        '<div><span>Recebido</span><b>' + din(r.totalAberto) + '</b></div>' +
        '<div><span>Despesas (' + cfg.pct_despesas + '%)</span><b>' + din(X.dividir(r.totalAberto, cfg.pct_despesas).despesas) + '</b></div>' +
        '<div><span>Meta (' + cfg.pct_meta + '%)</span><b>' + din(X.dividir(r.totalAberto, cfg.pct_despesas).meta) + '</b></div>' +
      '</div>' +
      '<label>Transferir agora para a reserva da meta (R$)<input id="mfeValor" inputmode="decimal" value="' + reaisTexto(sug) + '"></label>' +
      '<p class="md-aviso">' + (manual > 0 ? 'Você já guardou ' + din(manual) + ' hoje à mão; o valor acima já desconta isso. ' : '') +
      'Deixe em 0 para só registrar o fechamento e transferir depois.</p>';
    corpo.querySelector('#mfeValor').addEventListener('input', e => {
      const v = C.lerValor(e.target.value);
      st.valorEditado = Number.isFinite(v) ? C.centavos(v) : NaN; st.diaEditado = st.dia;
      st.valor = st.valorEditado; rotular();
    });
    rotular();
  }

  /* ---------- Pular caixinha ---------- */

  function desenharPulo() {
    st.modo = 'pular';
    const dia = st.puloDia, hoje = C.hoje();
    dialogo.querySelector('#mfeDiaLinha').classList.add('hidden');
    dialogo.querySelector('#mfeTitulo').textContent = 'Pular caixinha' + (dia === hoje ? ' de hoje' : ' de ' + C.mostrarData(dia));
    dialogo.querySelector('#mfeErro').textContent = '';
    const ja = C.puloDoDia(st.movs, dia);
    const guardado = X.guardadoAtribuido(st.fechamentos, st.movs, dia);
    const corpo = dialogo.querySelector('#mfeCorpo');
    corpo.innerHTML =
      '<label>Dia<input type="date" id="mfePuloDia" value="' + dia + '" min="' + st.meta.data_inicio + '" max="' + limitePulo() + '"></label>' +
      '<div class="mfe-ref" aria-live="polite"><span>Seria depositado neste dia</span><b id="mfeRefValor">…</b><small id="mfeRefTexto">Calculando pela agenda…</small></div>' +
      (ja
        ? avisoPulado(ja) + '<p class="md-aviso">Para mudar, exclua o registro no histórico da meta e pule de novo.</p>'
        : '<label>Motivo (obrigatório)<textarea id="mfeMotivo" rows="3" maxlength="300" required placeholder="Ex.: dinheiro usado para pagar o conserto da máquina">' + esc(st.motivo || '') + '</textarea></label>' +
          (guardado > 0 ? '<p class="md-aviso">Já há ' + din(guardado) + ' guardado neste dia. Pular não apaga esse valor; só registra o motivo e tira a cobrança de transferência do dia.</p>' : '') +
          '<p class="md-aviso">Fica no histórico da meta com valor R$ 0,00 e o motivo. <b>Nada é somado ao guardado.</b> O valor acima é só referência.</p>');
    const botao = dialogo.querySelector('#mfeConfirmar');
    botao.disabled = !!ja;
    botao.textContent = ja ? 'Já pulado' : 'Pular caixinha de ' + (dia === hoje ? 'hoje' : C.mostrarCurta(dia));
    corpo.querySelector('#mfePuloDia').addEventListener('change', e => {
      if (!C.dataValida(e.target.value)) return;
      st.puloDia = diaPermitido(e.target.value); st.chavePulo = D.novoId(); desenhar();
    });
    const motivo = corpo.querySelector('#mfeMotivo');
    if (motivo) motivo.addEventListener('input', e => { st.motivo = e.target.value; });
    mostrarReferencia(dia);
  }

  /** Busca (uma vez por dia) quanto seria depositado: 50% dos serviços do dia na agenda. */
  async function mostrarReferencia(dia) {
    const pintar = ref => {
      if (!st.pulando || st.puloDia !== dia) return;   // o usuário já trocou de dia
      const valor = dialogo.querySelector('#mfeRefValor'), texto = dialogo.querySelector('#mfeRefTexto');
      if (!ref) { valor.textContent = '—'; texto.textContent = 'Não foi possível consultar a agenda agora.'; return; }
      valor.textContent = din(C.centavos(ref.referencia));
      texto.textContent = ref.qtd
        ? X.PCT_REFERENCIA + '% de ' + din(C.centavos(ref.servicos)) + ' em ' + ref.qtd + ' serviço(s) da agenda neste dia'
        : 'Nenhum serviço na agenda neste dia';
    };
    if (st.refs.has(dia)) return pintar(st.refs.get(dia));
    try { const ref = await D.referenciaCaixinha(dia); st.refs.set(dia, ref); pintar(ref); }
    catch { pintar(null); }
  }

  function rotular() {
    const botao = dialogo.querySelector('#mfeConfirmar');
    botao.disabled = false;
    botao.textContent = st.valor > 0 ? 'Fechar o dia e transferir ' + C.moeda(C.reais(st.valor)) : 'Fechar o dia sem transferir';
  }

  async function enviar(e) {
    e.preventDefault();
    if (st.salvando || st.modo === 'nada') return;
    const erro = dialogo.querySelector('#mfeErro'), botao = dialogo.querySelector('#mfeConfirmar');
    erro.textContent = '';
    st.salvando = true; botao.disabled = true;
    const rotulo = botao.textContent; botao.textContent = 'Salvando…';
    try {
      let resposta = '';
      if (st.modo === 'pular') {
        const motivo = String(st.motivo || '').trim();
        if (motivo.length < 3) throw new Error('Escreva o motivo para pular a caixinha.');
        const r = await D.pularCaixinha(st.meta.id, st.puloDia, motivo, st.chavePulo);
        resposta = r?.repetido ? 'Esse pulo já estava registrado.' : 'Caixinha de ' + C.mostrarCurta(st.puloDia) + ' pulada. Nada foi somado ao guardado.';
      } else if (st.modo === 'transferir') {
        const feito = await transferirPendenteDoDia(st, st.dia);
        resposta = 'Transferência registrada: ' + C.moeda(C.reais(feito)) + '.';
      } else {
        const r = dadosDoDia(), metaNova = X.dividir(r.totalAberto, st.config.pct_despesas).meta;
        const valor = st.valor;
        if (!Number.isFinite(valor) || valor < 0) throw new Error('Confira o valor a transferir.');
        if (valor > metaNova) throw new Error('O valor passa do que foi destinado à meta neste fechamento (' + C.moeda(C.reais(metaNova)) + ').');
        // Transferência integral: uma chamada só, atômica. Parcial: fecha e depois confirma a parte.
        const total = valor === metaNova && metaNova > 0;
        const f = await D.fecharDia(st.meta.id, st.dia, total, st.chave);
        let guardado = total ? metaNova : 0;
        if (!total && valor > 0) {
          await D.confirmarTransferencia(f.fechamento_id, C.reais(valor), st.chave);
          guardado = valor;
        }
        resposta = 'Dia fechado' + (guardado > 0 ? ' e ' + C.moeda(C.reais(guardado)) + ' transferidos para a reserva.' : '.');
      }
      dialogo.close();
      st.aoConcluir?.(resposta);
    } catch (falha) {
      // Fechar duas vezes não conta em dobro: o banco avisa e a tela só recarrega.
      if (st.modo !== 'pular' && (falha.codigo === 'P0002' || /já foi confirmada/.test(falha.message))) { dialogo.close(); st.aoConcluir?.('Este dia já estava fechado.'); }
      else { erro.textContent = falha.message; botao.textContent = rotulo; botao.disabled = false; }
    } finally { st.salvando = false; }
  }

  /** Confirma a transferência pendente de um dia (usa a conta do dia, já descontados os depósitos manuais). */
  async function transferirPendenteDoDia(estado, dia) {
    const r = X.resumoDia(estado.config, estado.fechamentos, [], estado.movs, dia);
    let restante = r.pendente, feito = 0;
    for (const f of [...r.fechamentos].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))) {
      if (restante <= 0) break;
      const quanto = Math.min(restante, X.pendenteDoFechamento(f, estado.movs));
      if (quanto <= 0) continue;
      await D.confirmarTransferencia(f.id, C.reais(quanto), D.novoId());
      restante -= quanto; feito += quanto;
    }
    if (feito <= 0) throw new Error('Não há transferência pendente neste dia.');
    return feito;
  }

  /**
   * abrir({ meta, config, fechamentos, abertos, movs, dia, aoConcluir(mensagem) })
   * Os dados vêm de quem chama (já carregados); depois de concluir, quem chama recarrega.
   */
  async function abrir(op) {
    montar();
    // Antes de mostrar valores, relê o banco: o total do diálogo nunca fica com a "foto" antiga da tela.
    try {
      const [dist, movs] = await Promise.all([D.carregarDistribuicao(op.meta.id), D.carregarMovimentos(op.meta.id)]);
      if (dist?.config) op = { ...op, config: dist.config, fechamentos: dist.fechamentos, abertos: dist.abertos, movs };
    } catch { /* sem conexão: usa o que a tela já tinha */ }
    const hoje = C.hoje();
    const dias = X.diasEmAberto(op.abertos, hoje, op.movs).map(d => d.dia);
    st = {
      meta: op.meta, config: op.config, fechamentos: op.fechamentos || [], abertos: op.abertos || [], movs: op.movs || [],
      dia: op.dia || ((op.abertos || []).some(a => a.dia === hoje) || !dias.length ? hoje : dias[0]),
      chave: D.novoId(), aoConcluir: op.aoConcluir, salvando: false, valorEditado: null, diaEditado: null,
      pulando: !!op.pular, puloDia: null, chavePulo: D.novoId(), motivo: '', refs: new Map()
    };
    if (st.pulando) st.puloDia = diaPermitido(st.dia);
    desenhar();
    dialogo.showModal();
  }

  window.MetasFechamento = { abrir, transferirPendenteDoDia };
})();

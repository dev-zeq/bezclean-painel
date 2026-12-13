// Metas Financeiras — diálogo "Guardar dinheiro" (depósito), "Retirar" (retirada) e "Dinheiro extra"
// (depósito que soma no total, mas não conta como caixinha do dia), usado na página e na página inicial.
(function () {
  'use strict';
  const C = window.MetasCore, D = window.MetasDados;
  let dialogo = null, estado = null;

  const esc = v => { const n = document.createElement('i'); n.textContent = v == null ? '' : String(v); return n.innerHTML; };

  function montar() {
    if (dialogo) return dialogo;
    dialogo = document.createElement('dialog');
    dialogo.id = 'metasDepositoDialog';
    dialogo.className = 'metas-dialog';
    dialogo.innerHTML =
      '<form class="modal" novalidate>' +
        '<div class="modal-head"><div><p class="eyebrow" id="mdEyebrow">META</p><h2 id="mdTitulo">Guardar dinheiro</h2></div>' +
        '<button type="button" class="close" data-md-fechar aria-label="Fechar">×</button></div>' +
        '<label id="mdMetaLinha">Meta<select id="mdMeta"></select></label>' +
        '<div class="md-atalhos" id="mdAtalhos" role="group" aria-label="Valores rápidos"></div>' +
        '<label id="mdOutroLinha" class="hidden"><span id="mdValorRotulo">Outro valor (R$)</span><input id="mdValor" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>' +
        '<div class="grid"><label>Data<input id="mdData" type="date" required></label>' +
        '<label><span id="mdObsRotulo">Observação <small>(opcional)</small></span><input id="mdObs" maxlength="300" placeholder="Ex.: sobra do serviço de hoje"></label></div>' +
        '<p class="md-aviso" id="mdAviso">Registre só o dinheiro que você realmente separou para a meta.</p>' +
        '<p id="mdErro" class="msg" role="alert"></p>' +
        '<div class="actions"><button type="button" class="secondary" data-md-fechar>Cancelar</button>' +
        '<button type="submit" class="primary md-confirmar" id="mdConfirmar">Guardar</button></div>' +
      '</form>';
    document.body.append(dialogo);
    dialogo.addEventListener('click', e => { if (e.target === dialogo || e.target.closest('[data-md-fechar]')) dialogo.close(); });
    dialogo.querySelector('form').addEventListener('submit', enviar);
    dialogo.querySelector('#mdMeta').addEventListener('change', () => { estado.metaId = dialogo.querySelector('#mdMeta').value; desenhar(); });
    for (const id of ['mdValor', 'mdData', 'mdObs']) dialogo.querySelector('#' + id).addEventListener('input', () => { sincronizar(); desenhar(false); });
    return dialogo;
  }

  const valorAtual = () => estado.atalho === 'outro' ? C.lerValor(dialogo.querySelector('#mdValor').value) : estado.atalho;

  function sincronizar() {
    estado.data = dialogo.querySelector('#mdData').value;
    estado.obs = dialogo.querySelector('#mdObs').value;
  }

  function desenhar(refazerAtalhos = true) {
    const retirada = estado.tipo === 'retirada', extra = estado.extra;
    dialogo.querySelector('#mdTitulo').textContent = retirada ? 'Retirar dinheiro' : extra ? 'Dinheiro extra' : 'Guardar dinheiro';
    // Dinheiro extra: valor livre (sem atalhos da caixinha) e "de onde veio" no lugar da observação.
    dialogo.querySelector('#mdAtalhos').classList.toggle('hidden', extra);
    dialogo.querySelector('#mdValorRotulo').textContent = extra ? 'Valor (R$)' : 'Outro valor (R$)';
    dialogo.querySelector('#mdObsRotulo').innerHTML = extra ? 'De onde veio? <small>(opcional)</small>' : 'Observação <small>(opcional)</small>';
    dialogo.querySelector('#mdObs').placeholder = extra ? 'Ex.: prêmio da corrida da Bruna' : 'Ex.: sobra do serviço de hoje';
    dialogo.querySelector('#mdAviso').innerHTML = extra
      ? 'Soma no total guardado da meta, mas <b>não conta como caixinha do dia</b>: o fechamento de hoje continua igual.'
      : 'Registre só o dinheiro que você realmente separou para a meta.';
    const meta = estado.metas.find(m => m.id === estado.metaId);
    dialogo.querySelector('#mdEyebrow').textContent = meta ? meta.nome.toUpperCase() : 'META';
    dialogo.querySelector('#mdMetaLinha').classList.toggle('hidden', estado.metas.length < 2);
    const seletor = dialogo.querySelector('#mdMeta');
    if (refazerAtalhos) {
      seletor.innerHTML = estado.metas.map(m => '<option value="' + m.id + '"' + (m.id === estado.metaId ? ' selected' : '') + '>' + esc(m.nome) + '</option>').join('');
      const caixa = dialogo.querySelector('#mdAtalhos');
      caixa.innerHTML = C.ATALHOS.map(v => '<button type="button" class="md-chip" data-v="' + v + '" aria-pressed="' + (estado.atalho === v) + '">' + esc(C.moeda(v).replace(',00', '')) + '</button>').join('') +
        '<button type="button" class="md-chip" data-v="outro" aria-pressed="' + (estado.atalho === 'outro') + '">Outro valor</button>';
      caixa.querySelectorAll('.md-chip').forEach(b => b.onclick = () => {
        sincronizar();
        estado.atalho = b.dataset.v === 'outro' ? 'outro' : Number(b.dataset.v);
        desenhar();
        if (estado.atalho === 'outro') dialogo.querySelector('#mdValor').focus();
      });
    }
    dialogo.querySelector('#mdOutroLinha').classList.toggle('hidden', estado.atalho !== 'outro');
    const botao = dialogo.querySelector('#mdConfirmar');
    const v = valorAtual();
    botao.textContent = (retirada ? 'Retirar' : extra ? 'Adicionar' : 'Guardar') + (v > 0 ? ' ' + C.moeda(v) : '');
    botao.classList.toggle('perigo', retirada);
    dialogo.querySelector('#mdData').max = C.hoje();
  }

  async function enviar(e) {
    e.preventDefault();
    if (estado.salvando) return;
    sincronizar();
    const erro = dialogo.querySelector('#mdErro'), botao = dialogo.querySelector('#mdConfirmar');
    erro.textContent = '';
    const meta = estado.metas.find(m => m.id === estado.metaId);
    if (!meta) { erro.textContent = 'Escolha a meta.'; return; }
    const obs = estado.extra && !estado.obs.trim() ? 'Dinheiro extra' : estado.obs;
    const lido = C.validarMovimento({ valor: valorAtual(), data: estado.data, observacao: obs });
    if (lido.erro) { erro.textContent = lido.erro; return; }
    // Mesma operação repetida reaproveita a chave (não duplica); mudou algo, nova chave.
    const assinatura = [meta.id, estado.tipo, estado.extra, lido.valor, lido.data, lido.observacao].join('|');
    if (assinatura !== estado.assinatura) { estado.assinatura = assinatura; estado.chave = D.novoId(); }
    estado.salvando = true; botao.disabled = true;
    const rotulo = botao.textContent; botao.textContent = 'Salvando…';
    try {
      const r = await D.registrar({ meta_id: meta.id, tipo: estado.tipo, valor: lido.valor, data: lido.data, observacao: lido.observacao, chave: estado.chave, extra: estado.extra });
      dialogo.close();
      estado.aoSalvar?.(meta, { tipo: estado.tipo, extra: estado.extra, valor: lido.valor, data: lido.data, repetido: r.repetido });
    } catch (falha) {
      erro.textContent = falha.message;
      botao.textContent = rotulo;
    } finally {
      estado.salvando = false; botao.disabled = false;
    }
  }

  /** abrir({ metas, metaId, tipo: 'deposito'|'retirada', extra, valor, data, aoSalvar(meta, mov) }) — extra: só depósito. */
  function abrir(opcoes) {
    const ativas = (opcoes.metas || []).filter(m => m.status === 'ativa' || m.status === 'pausada' || m.status === 'concluida');
    if (!ativas.length) return;
    montar();
    const valorInicial = opcoes.valor != null && C.ATALHOS.includes(opcoes.valor) ? opcoes.valor : null;
    estado = {
      metas: ativas, metaId: opcoes.metaId && ativas.some(m => m.id === opcoes.metaId) ? opcoes.metaId : ativas[0].id,
      tipo: opcoes.tipo === 'retirada' && !opcoes.extra ? 'retirada' : 'deposito', extra: !!opcoes.extra,
      atalho: valorInicial ?? (opcoes.valor != null ? 'outro' : (opcoes.tipo === 'retirada' ? 'outro' : Math.min(...C.ATALHOS.filter(v => v >= 350)))),
      data: opcoes.data || C.hoje(), obs: '', aoSalvar: opcoes.aoSalvar, salvando: false, chave: D.novoId(), assinatura: ''
    };
    // Atalho padrão: o valor da meta diária, quando estiver entre os atalhos.
    const meta = ativas.find(m => m.id === estado.metaId);
    if (estado.extra) estado.atalho = 'outro';
    else if (opcoes.valor == null && opcoes.tipo !== 'retirada' && meta && C.ATALHOS.includes(Number(meta.meta_diaria))) estado.atalho = Number(meta.meta_diaria);
    dialogo.querySelector('#mdData').value = estado.data;
    dialogo.querySelector('#mdObs').value = '';
    dialogo.querySelector('#mdValor').value = opcoes.valor != null && valorInicial == null ? String(opcoes.valor).replace('.', ',') : '';
    dialogo.querySelector('#mdErro').textContent = '';
    desenhar();
    dialogo.showModal();
    if (estado.extra) dialogo.querySelector('#mdValor').focus();
  }

  window.MetasDeposito = { abrir };
})();

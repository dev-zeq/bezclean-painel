const assert = require('node:assert/strict');
const { test } = require('node:test');
const M = require('../assets/js/metas-core.js');

// Projeto Câmera 2027: 01/12/2026 a 10/03/2027 = 100 dias corridos, R$ 350 por dia.
const camera = {
  nome: 'Projeto Câmera 2027', valor_total: 35000, meta_diaria: 350, saldo_inicial: 0,
  data_inicio: '2026-12-01', data_fim: '2027-03-10', dias_semana: [0, 1, 2, 3, 4, 5, 6], status: 'ativa'
};
const dep = (data, valor, extra = {}) => ({ tipo: 'deposito', data, valor, ...extra });
const ret = (data, valor) => ({ tipo: 'retirada', data, valor });
const R = c => c / 100;

test('o prazo da câmera tem 100 dias e 350 por dia fecha 35.000', () => {
  assert.equal(M.diasContados(camera, camera.data_inicio, camera.data_fim), 100);
  assert.equal(M.planejadoAte(camera, '2027-03-10'), 3500000);
  assert.equal(M.metaDiariaSugerida(35000, 0, camera.data_inicio, camera.data_fim, camera.dias_semana), 350);
});

test('dia da semana vem do calendário, sem depender do fuso do aparelho', () => {
  assert.equal(M.diaSemana('2026-12-01'), 2); // terça
  assert.equal(M.diaSemana('2026-12-06'), 0); // domingo
});

test('lerValor entende formatos brasileiros e recusa lixo', () => {
  assert.equal(M.lerValor('350'), 350);
  assert.equal(M.lerValor('350,50'), 350.5);
  assert.equal(M.lerValor('R$ 1.250,00'), 1250);
  assert.equal(M.lerValor('1.250'), 1250);
  assert.ok(Number.isNaN(M.lerValor('abc')));
  assert.ok(Number.isNaN(M.lerValor('')));
  assert.ok(Number.isNaN(M.lerValor('1,2,3')));
});

test('sem depósitos: nada guardado, dia 1 aberto e atraso cresce', () => {
  const r = M.resumo(camera, [], '2026-12-03');
  assert.equal(r.acumulado, 0);
  assert.equal(r.planejado, 3 * 35000);
  assert.equal(r.diferenca, -105000);
  assert.equal(r.emDia, false);
  assert.equal(r.mediaDiaria, 0);
  assert.equal(r.previsaoConclusao, null);
  assert.equal(r.diasRestantes, 98); // hoje (dia 3) até 10/03 inclusive
  assert.equal(R(r.necessarioPorDia), 357.15); // 35.000 / 98, arredondado para cima
});

test('depósito parcial: amarelo, falta o resto da meta diária', () => {
  const movs = [dep('2026-12-01', 200)];
  const r = M.resumo(camera, movs, '2026-12-01');
  assert.equal(R(r.guardadoHoje), 200);
  assert.equal(R(r.faltaHoje), 150);
  assert.equal(r.metaDeHojeAtingida, false);
  assert.equal(M.situacaoDia(camera, movs, '2026-12-01', '2026-12-02').chave, 'parcial');
});

test('vários depósitos no mesmo dia somam e atingem a meta', () => {
  const movs = [dep('2026-12-01', 100), dep('2026-12-01', 250)];
  const r = M.resumo(camera, movs, '2026-12-01');
  assert.equal(R(r.guardadoHoje), 350);
  assert.equal(r.faltaHoje, 0);
  assert.equal(r.metaDeHojeAtingida, true);
  assert.equal(M.situacaoDia(camera, movs, '2026-12-01', '2026-12-02').chave, 'atingida');
});

test('depósito acima da meta é azul e compensa os dias seguintes', () => {
  const movs = [dep('2026-12-01', 700)];
  assert.equal(M.situacaoDia(camera, movs, '2026-12-01', '2026-12-02').chave, 'acima');
  const r = M.resumo(camera, movs, '2026-12-02'); // dia 2 ainda sem nada
  assert.equal(R(r.acumulado), 700);
  assert.equal(R(r.planejado), 700);
  assert.equal(r.diferenca, 0);
  assert.equal(r.emDia, true);
  assert.equal(r.metaDeHojeAtingida, true); // adiantado cobre o dia
  assert.equal(M.situacaoDia(camera, movs, '2026-12-02', '2026-12-02').chave, 'aberto');
});

test('dia encerrado sem depósito é vermelho e o prazo original não muda', () => {
  const movs = [dep('2026-12-01', 350)];
  assert.equal(M.situacaoDia(camera, movs, '2026-12-02', '2026-12-03').chave, 'sem');
  const r = M.resumo(camera, movs, '2026-12-03');
  assert.equal(camera.data_fim, '2027-03-10');
  assert.equal(r.diasRestantes, 98);
  assert.equal(R(r.necessarioPorDia), Math.ceil(34650 / 98 * 100) / 100); // recalcula só o valor diário
  assert.ok(r.necessarioPorDia > r.metaDiaria);
});

test('retirada reduz o acumulado e o dia', () => {
  const movs = [dep('2026-12-01', 500), ret('2026-12-01', 100)];
  const r = M.resumo(camera, movs, '2026-12-01');
  assert.equal(R(r.acumulado), 400);
  assert.equal(R(r.guardadoHoje), 400);
  assert.equal(M.situacaoDia(camera, movs, '2026-12-01', '2026-12-02').chave, 'acima');
  assert.equal(M.situacaoDia(camera, [ret('2026-12-01', 50)], '2026-12-01', '2026-12-02').chave, 'sem');
});

test('centavos não acumulam erro de ponto flutuante', () => {
  const movs = [dep('2026-12-01', 0.1), dep('2026-12-01', 0.2), dep('2026-12-01', 0.3)];
  assert.equal(M.resumo(camera, movs, '2026-12-01').acumulado, 60);
});

test('editar e excluir movimentação reflete nos totais (cálculo é sempre do zero)', () => {
  let movs = [dep('2026-12-01', 350, { id: 'a' }), dep('2026-12-02', 350, { id: 'b' })];
  assert.equal(M.resumo(camera, movs, '2026-12-02').acumulado, 70000);
  movs = movs.map(m => (m.id === 'b' ? { ...m, valor: 150 } : m));
  assert.equal(M.resumo(camera, movs, '2026-12-02').acumulado, 50000);
  movs = movs.filter(m => m.id !== 'a');
  assert.equal(M.resumo(camera, movs, '2026-12-02').acumulado, 15000);
});

test('saldo inicial entra no acumulado e no planejado, sem criar adiantamento falso', () => {
  const meta = { ...camera, saldo_inicial: 1000 };
  const r = M.resumo(meta, [], '2026-12-01');
  assert.equal(R(r.acumulado), 1000);
  assert.equal(r.diferenca, -35000); // ainda falta o dia 1
  assert.equal(M.resumo(meta, [dep('2026-12-01', 350)], '2026-12-01').diferenca, 0);
});

test('média diária e previsão de conclusão', () => {
  // 10 dias, R$ 500 por dia: 5.000 guardados, falta 30.000, a 500/dia = 60 dias a partir de 11/12.
  const movs = [];
  for (let i = 1; i <= 10; i++) movs.push(dep('2026-12-' + String(i).padStart(2, '0'), 500));
  const r = M.resumo(camera, movs, '2026-12-10');
  assert.equal(R(r.mediaDiaria), 500);
  assert.equal(r.restante, 3000000);
  assert.equal(r.previsaoConclusao, '2027-02-08'); // 11/12 + 59 dias
  assert.equal(r.atrasoPrevisto, 0);
  assert.equal(r.emDia, true);
});

test('ritmo abaixo do plano prevê conclusão depois do prazo', () => {
  const movs = [];
  for (let i = 1; i <= 10; i++) movs.push(dep('2026-12-' + String(i).padStart(2, '0'), 175));
  const r = M.resumo(camera, movs, '2026-12-10');
  assert.equal(R(r.mediaDiaria), 175);
  assert.ok(r.previsaoConclusao > camera.data_fim);
  assert.ok(r.atrasoPrevisto > 0);
});

test('percentual, restante e conclusão', () => {
  const r = M.resumo(camera, [dep('2026-12-01', 17500)], '2026-12-01');
  assert.equal(r.percentual, 50);
  assert.equal(R(r.restante), 17500);
  const feito = M.resumo(camera, [dep('2026-12-01', 40000)], '2026-12-01');
  assert.equal(feito.percentual, 100);
  assert.equal(feito.restante, 0);
  assert.equal(feito.concluida, true);
  assert.equal(feito.necessarioPorDia, 0);
});

test('dias da semana escolhidos: domingos fora do plano', () => {
  const meta = { ...camera, dias_semana: [1, 2, 3, 4, 5, 6], valor_total: 6000, meta_diaria: 100 };
  assert.equal(M.contaDia(meta, '2026-12-06'), false); // domingo
  assert.equal(M.situacaoDia(meta, [], '2026-12-06', '2026-12-10').chave, 'fora');
  assert.equal(M.situacaoDia(meta, [dep('2026-12-06', 50)], '2026-12-06', '2026-12-10').chave, 'extra');
  assert.equal(M.diasContados(meta, '2026-12-01', '2026-12-07'), 6);
  assert.equal(M.resumo(meta, [], '2026-12-01').metaSemanal, 60000);
});

test('antes do início e depois do fim', () => {
  const antes = M.resumo(camera, [], '2026-11-20');
  assert.equal(antes.planejado, 0);
  assert.equal(antes.diasRestantes, 100);
  const depois = M.resumo(camera, [dep('2026-12-01', 1000)], '2027-04-01');
  assert.equal(depois.diasRestantes, 0);
  assert.equal(depois.prazoEncerrado, true);
  assert.equal(depois.planejado, 3500000);
});

test('calendário do mês: grade de domingo a sábado com cores certas', () => {
  const movs = [dep('2026-12-01', 350), dep('2026-12-02', 100), dep('2026-12-04', 700)];
  const semanas = M.mesCalendario(camera, movs, '2026-12', '2026-12-05');
  assert.ok(semanas.every(s => s.length === 7));
  const dias = Object.fromEntries(semanas.flat().map(c => [c.dia, c]));
  assert.equal(dias['2026-12-01'].chave, 'atingida');
  assert.equal(dias['2026-12-02'].chave, 'parcial');
  assert.equal(dias['2026-12-03'].chave, 'sem');
  assert.equal(dias['2026-12-04'].chave, 'acima');
  assert.equal(dias['2026-12-05'].chave, 'aberto');
  assert.equal(dias['2026-12-06'].chave, 'futuro');
  assert.equal(dias['2026-11-30'].noMes, false);
  assert.equal(dias['2026-12-04'].acumulado, 35000 + 10000 + 70000);
});

test('marcos de 25, 50, 75 e 100% só celebram uma vez', () => {
  assert.deepEqual(M.marcosAtingidos(24.9), []);
  assert.deepEqual(M.marcosAtingidos(50), [25, 50]);
  assert.deepEqual(M.marcosNovos(76, [25, 50]), [75]);
  assert.deepEqual(M.marcosNovos(76, [25, 50, 75]), []);
  assert.deepEqual(M.marcosNovos(100, [25, 50, 75]), [100]);
});

test('semana de segunda a domingo', () => {
  const movs = [dep('2026-11-29', 999), dep('2026-11-30', 100), dep('2026-12-01', 200), dep('2026-12-06', 50), dep('2026-12-07', 999)];
  assert.equal(M.guardadoNaSemana(movs, '2026-12-03'), 35000); // 30/11 a 06/12
});

test('serie do gráfico: planejado até o fim, real só até hoje', () => {
  const s = M.serieGrafico(camera, [dep('2026-12-01', 350)], '2026-12-02');
  assert.equal(s.length, 100);
  assert.equal(s[0].planejado, 35000);
  assert.equal(s[1].real, 35000);
  assert.equal(s[2].real, null);
  assert.equal(s[99].planejado, 3500000);
});

test('equipamentos: estimado, efetivo e comprado', () => {
  const r = M.resumoItens([
    { preco_estimado: 22000, preco_efetivo: 21000, status: 'comprado' },
    { preco_estimado: 9000, preco_efetivo: null, status: 'pendente' },
    { preco_estimado: 500, preco_efetivo: 100, status: 'cancelado' }
  ]);
  assert.equal(r.estimado, 3100000);
  assert.equal(r.previsto, 3000000);
  assert.equal(r.comprado, 2100000);
  assert.equal(r.compradas, 1);
});

test('lembretes: no horário, sem cobrança quando a meta já foi atingida', () => {
  const lembretes = M.LEMBRETES_PADRAO;
  const as = (h, m = 0) => new Date(Date.UTC(2026, 11, 2, h + 3, m)); // 02/12/2026 no horário de Brasília
  assert.deepEqual(M.lembretesPendentes(camera, [], lembretes, {}, as(6, 59)), []);
  assert.deepEqual(M.lembretesPendentes(camera, [], lembretes, {}, as(7)).map(l => l.tipo), ['manha']);
  assert.deepEqual(M.lembretesPendentes(camera, [], lembretes, {}, as(19, 5)).map(l => l.tipo), ['manha', 'noite']);
  // atingiu a meta de hoje: nada de cobrança
  const feita = [dep('2026-12-01', 350), dep('2026-12-02', 350)];
  assert.deepEqual(M.lembretesPendentes(camera, feita, lembretes, {}, as(19, 5)).map(l => l.tipo), ['manha']);
  // adiantado por depósito grande também dispensa a cobrança
  assert.deepEqual(M.lembretesPendentes(camera, [dep('2026-12-01', 1000)], lembretes, {}, as(19, 5)).map(l => l.tipo), ['manha']);
  // já mostrado hoje
  assert.deepEqual(M.lembretesPendentes(camera, [], lembretes, { 'manha|2026-12-02': true }, as(19, 5)).map(l => l.tipo), ['noite']);
  // pausada não lembra
  assert.deepEqual(M.lembretesPendentes({ ...camera, status: 'pausada' }, [], lembretes, {}, as(19, 5)), []);
  // resumo semanal só no domingo (06/12/2026)
  const dom = new Date(Date.UTC(2026, 11, 6, 19 + 3, 45));
  assert.ok(M.lembretesPendentes(camera, [], lembretes, {}, dom).some(l => l.tipo === 'resumo_semanal'));
  assert.ok(!M.lembretesPendentes(camera, [], lembretes, {}, as(21)).some(l => l.tipo === 'resumo_semanal'));
});

test('validações do formulário', () => {
  const ok = { nome: 'X', valor_total: '35.000,00', meta_diaria: '350', saldo_inicial: '', data_inicio: '2026-12-01', data_fim: '2027-03-10', dias_semana: [0, 1] };
  assert.deepEqual(M.validarMeta(ok).erros, []);
  assert.ok(M.validarMeta({ ...ok, nome: ' ' }).erros.length);
  assert.ok(M.validarMeta({ ...ok, data_fim: '2026-11-01' }).erros.length);
  assert.ok(M.validarMeta({ ...ok, valor_total: '0' }).erros.length);
  assert.equal(M.validarMovimento({ valor: '350', data: '2026-12-01' }, '2026-12-01').valor, 350);
  assert.ok(M.validarMovimento({ valor: '0', data: '2026-12-01' }, '2026-12-01').erro);
  assert.ok(M.validarMovimento({ valor: '10', data: '2026-12-02' }, '2026-12-01').erro);
});

test('caixinha pulada: não soma, aparece no calendário e silencia a cobrança da noite', () => {
  const C = require('../assets/js/metas-core.js');
  const meta = { id: 'm', nome: 'Câmera', status: 'ativa', valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: '2026-12-01', data_fim: '2027-03-10', dias_semana: [0, 1, 2, 3, 4, 5, 6] };
  const movs = [{ tipo: 'deposito', data: '2026-12-02', valor: 350 }, { tipo: 'pulo', data: '2026-12-03', valor: 0, observacao: 'Feriado' }, { tipo: 'pulo', data: '2026-12-09', valor: 0, observacao: 'Aluguel' }];
  const r = C.resumo(meta, movs, '2026-12-09');
  assert.equal(r.acumulado, 35000);
  assert.equal(r.guardadoHoje, 0);
  assert.equal(r.puladoHoje, true);
  assert.equal(r.metaDeHojeAtingida, false);
  const s = C.situacaoDia(meta, movs, '2026-12-03', '2026-12-09');
  assert.equal(s.chave, 'pulado'); assert.equal(s.motivo, 'Feriado');
  assert.equal(C.situacaoDia(meta, movs, '2026-12-04', '2026-12-09').chave, 'sem');
  assert.equal(C.ROTULOS_SITUACAO.pulado, 'Caixinha pulada');
  // dia pulado mas com depósito: vale o depósito
  assert.equal(C.situacaoDia(meta, [...movs, { tipo: 'deposito', data: '2026-12-03', valor: 100 }], '2026-12-03', '2026-12-09').chave, 'parcial');
  const lembretes = [{ tipo: 'noite', hora: '19:00', ativo: true }];
  const noite = new Date('2026-12-09T22:30:00Z'); // 19:30 em São Paulo
  assert.equal(C.lembretesPendentes(meta, movs, lembretes, {}, noite).length, 0);
  assert.equal(C.lembretesPendentes(meta, movs.slice(0, 2), lembretes, {}, noite).length, 1);
});

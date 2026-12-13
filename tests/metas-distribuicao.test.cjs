const assert = require('node:assert/strict');
const { test } = require('node:test');
globalThis.MetasCore = require('../assets/js/metas-core.js');
const D = require('../assets/js/metas-distribuicao.js');
const C = globalThis.MetasCore;

const camera = { id: 'm1', nome: 'Projeto Câmera 2027', valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: '2026-12-01', data_fim: '2027-03-10', dias_semana: [0, 1, 2, 3, 4, 5, 6], status: 'ativa' };
const cfg = { pct_despesas: 35, pct_meta: 65 };
const ab = (dia, valor, id = dia + valor) => ({ agendamento_id: id, valor, dia, recebido_em: dia + 'T15:00:00Z', descricao: 'Serviço', nome: 'Cliente' });
const fech = (id, data, total, desp = null) => { const d = desp ?? Math.round(total * 0.35 * 100) / 100; return { id, data, total_recebido: total, pct_despesas: 35, pct_meta: 65, valor_despesas: d, valor_meta: Math.round((total - d) * 100) / 100 }; };
const dep = (data, valor, fechamento_id = null, tipo = 'deposito') => ({ tipo, data, valor, fechamento_id });

test('divisão 35/65 igual ao banco: despesas arredondadas, meta = o resto', () => {
  assert.deepEqual(D.dividir(100000, 35), { despesas: 35000, meta: 65000 });
  assert.deepEqual(D.dividir(133333, 35), { despesas: 46667, meta: 86666 });   // 466,6655 -> 466,67
  assert.deepEqual(D.dividir(10, 35), { despesas: 4, meta: 6 });                // 3,5 centavos sobe
  assert.deepEqual(D.dividir(0, 35), { despesas: 0, meta: 0 });
  assert.deepEqual(D.dividir(100001, 33.33), { despesas: 33330, meta: 66671 });   // 333,3033 -> 333,30
  for (const t of [1, 99, 1234, 98765, 1000001]) for (const p of [0, 35, 50, 99.99, 100]) {
    const r = D.dividir(t, p); assert.equal(r.despesas + r.meta, t);
  }
});

test('configuração: porcentagem 0-100, duas casas, meta = 100 − despesas', () => {
  assert.deepEqual(D.validarConfig({ pct_despesas: '35', inicio: '2026-12-01' }), { erros: [], pct_despesas: 35, pct_meta: 65, inicio: '2026-12-01' });
  assert.equal(D.validarConfig({ pct_despesas: '37,5%', inicio: '2026-12-01' }).pct_meta, 62.5);
  assert.ok(D.validarConfig({ pct_despesas: '101', inicio: '2026-12-01' }).erros.length);
  assert.ok(D.validarConfig({ pct_despesas: '-1', inicio: '2026-12-01' }).erros.length);
  assert.ok(D.validarConfig({ pct_despesas: '', inicio: '2026-12-01' }).erros.length);
  assert.ok(D.validarConfig({ pct_despesas: '33,333', inicio: '2026-12-01' }).erros.length);
  assert.ok(D.validarConfig({ pct_despesas: '35', inicio: 'x' }).erros.length);
});

test('dia ainda não fechado: calcula pelo que foi recebido e mostra tudo pendente', () => {
  const r = D.resumoDia(cfg, [], [ab('2026-12-02', 1000), ab('2026-12-02', 500)], [], '2026-12-02');
  assert.equal(r.recebido, 150000);
  assert.equal(r.despesas, 52500);
  assert.equal(r.meta, 97500);
  assert.equal(r.guardado, 0);
  assert.equal(r.pendente, 97500);
  assert.equal(r.fechado, false);
  assert.equal(r.qtdAbertos, 2);
});

test('sem recebimento: tudo zero e nada pendente', () => {
  const r = D.resumoDia(cfg, [], [], [], '2026-12-02');
  assert.deepEqual([r.recebido, r.despesas, r.meta, r.pendente, r.semMovimento], [0, 0, 0, 0, true]);
});

test('fechado e transferido: nada pendente e o guardado aparece', () => {
  const f = fech('f1', '2026-12-02', 1000);
  const r = D.resumoDia(cfg, [f], [], [dep('2026-12-02', 650, 'f1')], '2026-12-02');
  assert.equal(r.recebido, 100000); assert.equal(r.despesas, 35000); assert.equal(r.meta, 65000);
  assert.equal(r.guardado, 65000); assert.equal(r.pendente, 0); assert.equal(r.fechado, true);
});

test('fechado e transferência parcial: o resto fica pendente', () => {
  const f = fech('f1', '2026-12-02', 1000);
  const r = D.resumoDia(cfg, [f], [], [dep('2026-12-02', 200, 'f1')], '2026-12-02');
  assert.equal(r.pendente, 45000);
  assert.equal(D.pendenteDoFechamento(f, [dep('2026-12-02', 200, 'f1')]), 45000);
});

test('recebimento novo depois do fechamento: soma o fechado com o aberto', () => {
  const f = fech('f1', '2026-12-02', 1000);
  const r = D.resumoDia(cfg, [f], [ab('2026-12-02', 200)], [dep('2026-12-02', 650, 'f1')], '2026-12-02');
  assert.equal(r.recebido, 120000); assert.equal(r.meta, 78000); assert.equal(r.pendente, 13000); assert.equal(r.fechado, false);
});

test('depósito manual do dia abate o pendente; ajuste de despesas não mexe na meta', () => {
  const r = D.resumoDia(cfg, [], [ab('2026-12-02', 1000)], [dep('2026-12-02', 350)], '2026-12-02');
  assert.equal(r.pendente, 30000);            // 650 − 350 já guardados à mão
  assert.equal(r.guardado, 35000);
  const retirada = D.resumoDia(cfg, [], [ab('2026-12-02', 1000)], [dep('2026-12-02', 350), dep('2026-12-02', 50, null, 'retirada')], '2026-12-02');
  assert.equal(retirada.guardado, 30000);
});

test('transferência de dia anterior feita hoje vale para o dia dela, não para hoje', () => {
  const f = fech('f1', '2026-12-01', 1000);
  const movs = [dep('2026-12-02', 650, 'f1')];                       // depositou hoje o fechamento de ontem
  const ontem = D.resumoDia(cfg, [f], [], movs, '2026-12-01');
  const hoje = D.resumoDia(cfg, [f], [ab('2026-12-02', 400)], movs, '2026-12-02');
  assert.equal(ontem.pendente, 0);
  assert.equal(hoje.guardado, 65000);                                // dinheiro que entrou hoje
  assert.equal(hoje.pendente, 26000);                                // mas hoje ainda deve 65% de 400
});

test('pendente de dias anteriores e dias em aberto', () => {
  const f = fech('f1', '2026-12-01', 1000);
  const abertos = [ab('2026-12-02', 200), ab('2026-12-03', 800), ab('2026-12-03', 100)];
  assert.equal(D.pendenteAnterior(cfg, [f], abertos, [], '2026-12-04'), 65000 + 13000 + 58500);
  assert.deepEqual(D.diasEmAberto(abertos, '2026-12-03'), [{ dia: '2026-12-02', total: 20000, qtd: 1 }]);
  assert.deepEqual(D.diasEmAberto(abertos, '2026-12-04').map(x => x.dia), ['2026-12-02', '2026-12-03']);
});

test('resumo semanal e mensal', () => {
  const fs = [fech('a', '2026-12-01', 1000), fech('b', '2026-12-03', 2000), fech('c', '2026-12-10', 500)];
  const movs = [dep('2026-12-01', 650, 'a'), dep('2026-12-03', 1300, 'b'), dep('2026-12-10', 100)];
  const p = D.periodos('2026-12-03');                                  // quinta
  assert.deepEqual(p.semana, ['2026-11-30', '2026-12-06']);
  assert.deepEqual(p.mes, ['2026-12-01', '2026-12-31']);
  const sem = D.resumoPeriodo(cfg, fs, [ab('2026-12-04', 400)], movs, ...p.semana);
  assert.equal(sem.recebido, 100000 + 200000 + 40000);
  assert.equal(sem.despesas, 35000 + 70000 + 14000);
  assert.equal(sem.meta, 65000 + 130000 + 26000);
  assert.equal(sem.guardado, 65000 + 130000);
  assert.equal(sem.pendente, 26000);
  assert.equal(sem.naoFechado, 40000);
  const mes = D.resumoPeriodo(cfg, fs, [], movs, ...p.mes);
  assert.equal(mes.recebido, 350000); assert.equal(mes.meta, 227500); assert.equal(mes.guardado, 65000 + 130000 + 10000);
  assert.equal(mes.pendente, 22500);                                   // dia 10: R$ 325 destinados − R$ 100 guardados à mão
});

test('saldo da reserva de despesas', () => {
  assert.equal(D.saldoDespesas([{ tipo: 'credito', valor: 350 }, { tipo: 'credito', valor: 100.5 }, { tipo: 'debito', valor: 80.25 }]), 37025);
  assert.equal(D.saldoDespesas([]), 0);
});

test('previsão pela média real de 7, 15 e 30 dias', () => {
  // 10 dias (01 a 10/12): R$ 500 por dia guardados
  const movs = [];
  for (let i = 1; i <= 10; i++) movs.push(dep('2026-12-' + String(i).padStart(2, '0'), 500));
  const [p7, p15, p30] = D.previsoes(camera, movs, '2026-12-10');
  assert.equal(p7.media, 50000); assert.equal(p7.diasUsados, 7);
  assert.equal(p15.diasUsados, 10); assert.equal(p30.diasUsados, 10);   // a meta só tem 10 dias de vida
  assert.equal(p15.media, 50000);
  assert.equal(p7.previsao, '2027-02-08');                              // 30.000 faltando a 500/dia = 60 dias a partir de 11/12
  assert.equal(p7.atraso, 0);
});

test('previsão reage à fase recente: semana boa x mês fraco', () => {
  const movs = [];
  for (let i = 1; i <= 30; i++) movs.push(dep(C.somarDias('2026-12-01', i - 1), i <= 23 ? 100 : 700));  // 23 dias fracos, 7 fortes
  const [p7, p15, p30] = D.previsoes(camera, movs, '2026-12-30');
  assert.equal(p7.media, 70000);
  assert.ok(p7.media > p15.media && p15.media > p30.media);
  assert.ok(p7.previsao < p30.previsao);                                // média recente maior conclui antes
});

test('previsão sem média, meta concluída e depois do prazo', () => {
  const sem = D.previsoes(camera, [], '2026-12-10');
  assert.ok(sem.every(p => p.previsao === null && p.media === 0));
  const feita = D.previsoes(camera, [dep('2026-12-01', 40000)], '2026-12-02');
  assert.ok(feita.every(p => p.concluida && p.previsao === null));
  assert.ok(D.previsoes(camera, [dep('2026-12-01', 100)], '2027-04-01').every(p => p.previsao === null));
});

test('a meta de R$ 350 por dia não muda: compensação por dias fortes continua no acumulado', () => {
  const movs = [dep('2026-12-01', 100), dep('2026-12-02', 1000)];     // dia fraco + dia forte
  const r = C.resumo(camera, movs, '2026-12-02');
  assert.equal(r.metaDiaria, 35000);
  assert.equal(r.diferenca, 110000 - 70000);                          // adiantado
  assert.equal(r.emDia, true);
});

test('pular caixinha: valor 0 não soma, zera o pendente do dia e lista os dias pulados', () => {
  const pulo = (data, motivo, id = 'p' + data) => ({ id, tipo: 'pulo', data, valor: 0, observacao: motivo, fechamento_id: null });
  const fechamentos = [fech('f1', '2026-12-05', 1000)];
  const movs = [dep('2026-12-04', 350), pulo('2026-12-05', 'Conserto da máquina'), pulo('2026-12-03', 'Feriado')];
  const r = D.resumoDia(cfg, fechamentos, [], movs, '2026-12-05');
  assert.equal(r.meta, 65000);
  assert.equal(r.pendente, 0);
  assert.equal(r.pulado.observacao, 'Conserto da máquina');
  assert.equal(r.guardado, 0);
  // sem o pulo, o mesmo dia cobraria a transferência
  assert.equal(D.resumoDia(cfg, fechamentos, [], movs.slice(0, 1), '2026-12-05').pendente, 65000);
  assert.equal(D.pendenteAnterior(cfg, fechamentos, [], movs, '2026-12-09'), 0);
  assert.equal(D.resumoPeriodo(cfg, fechamentos, [], movs, '2026-12-01', '2026-12-07').guardado, 35000);
  assert.deepEqual(D.diasPulados(movs).map(x => [x.dia, x.motivo]), [['2026-12-05', 'Conserto da máquina'], ['2026-12-03', 'Feriado']]);
  // referência: 50% dos serviços do dia, arredondada ao centavo como no banco
  assert.equal(D.referenciaCaixinha(98901), 49451);
  assert.equal(D.referenciaCaixinha(100000), 50000);
  assert.equal(D.referenciaCaixinha(0), 0);
});

test('dinheiro extra soma no guardado e no total, mas não abate o pendente da caixinha', () => {
  const extra = { ...dep('2026-12-13', 200), extra: true, observacao: 'Prêmio da corrida' };
  const r = D.resumoDia(cfg, [], [ab('2026-12-13', 1000)], [extra], '2026-12-13');
  assert.equal(r.pendente, 65000);            // 65% de 1.000 continua inteiro para transferir
  assert.equal(r.guardado, 20000);            // mas os 200 entraram na meta hoje
  assert.equal(D.guardadoAtribuido([], [extra, dep('2026-12-13', 100)], '2026-12-13'), 10000);
  assert.equal(C.resumo(camera, [extra], '2026-12-13').acumulado, 20000);
  // dia anterior com extra continua cobrando o pendente
  const ant = D.pendenteAnterior(cfg, [], [ab('2026-12-12', 1000)], [{ ...dep('2026-12-12', 650), extra: true }], '2026-12-13');
  assert.equal(ant, 65000);
});

test('dia anterior com a caixinha pulada sai da lista de dias para fechar', () => {
  const abertos = [ab('2026-12-10', 300), ab('2026-12-11', 200)];
  const pulo = { tipo: 'pulo', valor: 0, data: '2026-12-10', observacao: 'Dinheiro usado para o aluguel', fechamento_id: null };
  assert.deepEqual(D.diasEmAberto(abertos, '2026-12-13', [pulo]).map(x => x.dia), ['2026-12-11']);
  assert.deepEqual(D.diasEmAberto(abertos, '2026-12-13').map(x => x.dia), ['2026-12-10', '2026-12-11']); // sem movimentos, como antes
  assert.equal(D.pendenteAnterior(cfg, [], abertos, [pulo], '2026-12-13'), 13000); // só o 11/12 (65% de 200) continua pendente
});

// Testes das funções puras da interface (ui/calculos.js).
// Sem dependências: basta `node tests/calculos.test.js`.
const assert = require('assert');
const Calculos = require('../ui/calculos.js');

let passou = 0;
const falhas = [];

function teste(nome, fn) {
    try {
        fn();
        passou++;
        console.log('  ok   ' + nome);
    } catch (erro) {
        falhas.push({ nome: nome, erro: erro });
        console.log('  FALHA ' + nome + '\n        ' + erro.message.split('\n')[0]);
    }
}

const t = (tipo, valor, data, extra) => Object.assign({ tipo: tipo, valor: valor, data: data }, extra || {});

console.log('\nformatacao');

teste('formatarMoeda usa o padrao BRL', () => {
    const texto = Calculos.formatarMoeda(1234.56);
    assert.ok(texto.includes('1.234,56'), texto);
});

teste('formatarMoeda trata nulo como zero', () => {
    assert.ok(Calculos.formatarMoeda(null).includes('0,00'));
});

teste('formatarData converte AAAA-MM-DD em DD/MM/AAAA', () => {
    assert.strictEqual(Calculos.formatarData('2026-12-02'), '02/12/2026');
    assert.strictEqual(Calculos.formatarData(''), '');
});

teste('escaparHtml neutraliza tags e aspas', () => {
    assert.strictEqual(Calculos.escaparHtml('<img src="x" onerror=\'y\'>'),
        '&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;');
    assert.strictEqual(Calculos.escaparHtml(null), '');
});

teste('dataParaTexto respeita o fuso local', () => {
    assert.strictEqual(Calculos.dataParaTexto(new Date(2026, 11, 2)), '2026-12-02');
    assert.strictEqual(Calculos.dataParaTexto(new Date(2026, 0, 9)), '2026-01-09');
});

console.log('\nfiltros');

teste('mesDe e doMes isolam o mes', () => {
    assert.strictEqual(Calculos.mesDe('2026-12-02'), '2026-12');
    const lista = [t('receita', 10, '2026-12-01'), t('receita', 10, '2026-11-30'), t('receita', 10, null)];
    assert.strictEqual(Calculos.doMes(lista, '2026-12').length, 1);
});

teste('ehPagamentoDeFatura reconhece a descricao gerada pelo backend', () => {
    assert.strictEqual(Calculos.ehPagamentoDeFatura({ descricao: 'Pagamento de Fatura 2/3' }), true);
    assert.strictEqual(Calculos.ehPagamentoDeFatura({ descricao: 'Mercado' }), false);
    assert.strictEqual(Calculos.ehPagamentoDeFatura(null), false);
});

console.log('\ntotais');

teste('resumoTransacoes soma receitas e despesas sem duplicar fatura', () => {
    const lista = [
        t('receita', 1000, '2026-12-01'),
        t('despesa', 200, '2026-12-02'),
        t('despesa', 300, '2026-12-03', { descricao: 'Pagamento de Fatura 1/1' }),
        t('cartao', 500, '2026-12-04'),
    ];
    const r = Calculos.resumoTransacoes(lista);
    assert.strictEqual(r.receitas, 1000);
    assert.strictEqual(r.despesas, 200);
    assert.strictEqual(r.saldo, 800);
});

teste('saldoTotalContas soma todas as contas e ignora nulos', () => {
    assert.strictEqual(Calculos.saldoTotalContas([{ saldo: 100 }, { saldo: -30 }, null, {}]), 70);
});

teste('impactoPeriodo considera conta e intervalo de datas', () => {
    const lista = [
        t('receita', 500, '2026-12-01', { conta_id: 1 }),
        t('despesa', 100, '2026-12-10', { conta_id: 1 }),
        t('despesa', 999, '2026-11-30', { conta_id: 1 }),
        t('receita', 999, '2026-12-05', { conta_id: 2 }),
    ];
    assert.strictEqual(Calculos.impactoPeriodo(lista, 1, '2026-12-01', '2026-12-31'), 400);
    assert.strictEqual(Calculos.impactoPeriodo(lista, 1, '2026-12-01', '2026-12-05'), 500);
});

teste('saldoInicialDoMes devolve o saldo de antes do mes', () => {
    const contas = [{ id: 1, saldo: 1400 }];
    const lista = [t('receita', 500, '2026-12-01', { conta_id: 1 }), t('despesa', 100, '2026-12-10', { conta_id: 1 })];
    assert.strictEqual(Calculos.saldoInicialDoMes(contas, lista, '2026-12-01', '2026-12-31'), 1000);
});

teste('totaisPorCategoria agrupa, ordena e nomeia sem categoria', () => {
    const categorias = [{ id: 1, nome: 'Mercado' }];
    const lista = [
        t('despesa', 50, '2026-12-01', { categoria_id: 1 }),
        t('despesa', 150, '2026-12-02', { categoria_id: 2 }),
        t('receita', 900, '2026-12-02', { categoria_id: 1 }),
    ];
    const totais = Calculos.totaisPorCategoria(lista, categorias);
    assert.deepStrictEqual(totais.map((c) => c.nome), ['Sem categoria', 'Mercado']);
    assert.deepStrictEqual(totais.map((c) => c.total), [150, 50]);
});

teste('faturasDoMes filtra por mes e por status', () => {
    const faturas = [
        { mes_ref: '2026-12', valor_total: 100, status: 'aberta' },
        { mes_ref: '2026-12', valor_total: 200, status: 'paga' },
        { mes_ref: '2026-11', valor_total: 300, status: 'paga' },
    ];
    assert.deepStrictEqual(Calculos.faturasDoMes(faturas, '2026-12'), { quantidade: 2, total: 300 });
    assert.deepStrictEqual(Calculos.faturasDoMes(faturas, '2026-12', 'paga'), { quantidade: 1, total: 200 });
    assert.deepStrictEqual(Calculos.faturasDoMes([], '2026-12'), { quantidade: 0, total: 0 });
});

teste('mesesComDados devolve meses unicos e ordenados', () => {
    const lista = [t('receita', 1, '2026-12-01'), t('receita', 1, '2026-01-05'), t('receita', 1, '2026-12-09')];
    assert.deepStrictEqual(Calculos.mesesComDados(lista), ['2026-01', '2026-12']);
});

console.log('\nrelatorio anual');

teste('resumoAnual devolve 12 meses com saldo calculado', () => {
    const transacoes = [
        t('receita', 1000, '2026-01-05'),
        t('despesa', 200, '2026-01-20'),
        t('despesa', 400, '2026-02-10', { descricao: 'Pagamento de Fatura 1/1' }),
        t('receita', 999, '2025-01-05'),
    ];
    const faturas = [
        { mes_ref: '2026-02', valor_total: 400, status: 'paga' },
        { mes_ref: '2026-03', valor_total: 700, status: 'aberta' },
    ];
    const resumo = Calculos.resumoAnual(transacoes, faturas, 2026);

    assert.strictEqual(resumo.length, 12);
    assert.deepStrictEqual(resumo[0], { mes: '01', receitas: 1000, despesas: 200, saldo: 800 });
    // A fatura paga entra uma unica vez; a transacao de pagamento nao duplica.
    assert.deepStrictEqual(resumo[1], { mes: '02', receitas: 0, despesas: 400, saldo: -400 });
    // Fatura em aberto nao e despesa realizada.
    assert.deepStrictEqual(resumo[2], { mes: '03', receitas: 0, despesas: 0, saldo: 0 });
});

console.log('\n' + passou + ' testes passaram, ' + falhas.length + ' falharam');
if (falhas.length) {
    falhas.forEach((f) => console.log('\n' + f.nome + '\n' + f.erro.stack));
    process.exit(1);
}

// ==================== CÁLCULOS E FORMATAÇÃO (PUROS) ====================
// Funções sem DOM, sem estado global e sem chamadas ao backend. É por isso que
// podem ser testadas diretamente no Node (`tests/calculos.test.js`).
//
// O arquivo é um script clássico no navegador (expõe `globalThis.Calculos`) e
// também exporta via `module.exports` quando carregado pelo Node.
(function (raiz) {
    'use strict';

    var DESCRICAO_PAGAMENTO_FATURA = 'Pagamento de Fatura';

    function formatarMoeda(valor) {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
    }

    // 'AAAA-MM-DD' -> 'DD/MM/AAAA' (sem depender do fuso do navegador).
    function formatarData(data) {
        if (!data) return '';
        var partes = String(data).split('-');
        if (partes.length !== 3) return String(data);
        return partes[2] + '/' + partes[1] + '/' + partes[0];
    }

    function escaparHtml(valor) {
        return String(valor === null || valor === undefined ? '' : valor).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // Data local no formato 'AAAA-MM-DD' (evita o deslocamento de dia do
    // toISOString em fusos negativos como UTC-3).
    function dataParaTexto(data) {
        var d = data || new Date();
        return d.getFullYear() + '-' +
            String(d.getMonth() + 1).padStart(2, '0') + '-' +
            String(d.getDate()).padStart(2, '0');
    }

    // 'AAAA-MM-DD...' -> 'AAAA-MM'
    function mesDe(data) {
        if (!data) return '';
        return String(data).substring(0, 7);
    }

    function doMes(lista, anoMes) {
        return (lista || []).filter(function (item) {
            return item && item.data && item.data.indexOf(anoMes) === 0;
        });
    }

    function ehPagamentoDeFatura(transacao) {
        var descricao = transacao && transacao.descricao ? String(transacao.descricao) : '';
        return descricao.indexOf(DESCRICAO_PAGAMENTO_FATURA) !== -1;
    }

    function somar(lista, seletor) {
        return (lista || []).reduce(function (total, item) {
            var valor = seletor ? seletor(item) : item.valor;
            return total + (Number(valor) || 0);
        }, 0);
    }

    // Totais de receitas/despesas de uma lista de transações. Pagamentos de
    // fatura são excluídos das despesas: a fatura já entra pelo seu próprio
    // valor, então contá-los aqui duplicaria o gasto.
    function resumoTransacoes(lista) {
        var receitas = 0;
        var despesas = 0;
        (lista || []).forEach(function (t) {
            if (!t) return;
            if (t.tipo === 'receita') receitas += Number(t.valor) || 0;
            else if (t.tipo === 'despesa' && !ehPagamentoDeFatura(t)) despesas += Math.abs(Number(t.valor) || 0);
        });
        return { receitas: receitas, despesas: despesas, saldo: receitas - despesas };
    }

    function saldoTotalContas(contas) {
        return somar(contas, function (c) { return c && c.saldo; });
    }

    // Variação de saldo causada por transações de uma conta no período
    // [inicio, fim] (datas 'AAAA-MM-DD', inclusivas).
    function impactoPeriodo(transacoes, contaId, inicio, fim) {
        return somar(
            (transacoes || []).filter(function (t) {
                return t && t.conta_id === contaId && t.data && t.data >= inicio && t.data <= fim;
            }),
            function (t) {
                if (t.tipo === 'receita') return Number(t.valor) || 0;
                if (t.tipo === 'despesa') return -(Math.abs(Number(t.valor) || 0));
                return 0;
            }
        );
    }

    // Saldo somado das contas no início do mês: saldo atual de cada conta menos
    // o que já aconteceu dentro do mês até a data de referência.
    function saldoInicialDoMes(contas, transacoes, inicio, fim) {
        return somar(contas, function (conta) {
            if (!conta) return 0;
            return (Number(conta.saldo) || 0) - impactoPeriodo(transacoes, conta.id, inicio, fim);
        });
    }

    // Gastos por categoria (maior primeiro). Categorias sem transação no
    // período não aparecem no resultado.
    function totaisPorCategoria(transacoes, categorias) {
        var porNome = {};
        (transacoes || []).forEach(function (t) {
            if (!t || t.tipo !== 'despesa') return;
            var categoria = (categorias || []).find(function (c) { return c.id === t.categoria_id; });
            var nome = categoria && categoria.nome ? categoria.nome : 'Sem categoria';
            porNome[nome] = (porNome[nome] || 0) + Math.abs(Number(t.valor) || 0);
        });
        return Object.keys(porNome)
            .map(function (nome) { return { nome: nome, total: porNome[nome] }; })
            .sort(function (a, b) { return b.total - a.total; });
    }

    // Soma e contagem de faturas de um mês de referência ('AAAA-MM').
    function faturasDoMes(faturas, anoMes, status) {
        var selecionadas = (faturas || []).filter(function (f) {
            return f && f.mes_ref && f.mes_ref.indexOf(anoMes) === 0 && (!status || f.status === status);
        });
        return {
            quantidade: selecionadas.length,
            total: somar(selecionadas, function (f) { return Math.abs(Number(f.valor_total) || 0); })
        };
    }

    function mesesComDados(transacoes) {
        var meses = [];
        (transacoes || []).forEach(function (t) {
            var mes = mesDe(t && t.data);
            if (mes && meses.indexOf(mes) === -1) meses.push(mes);
        });
        return meses.sort();
    }

    // Resumo de 12 meses de um ano. `despesas` inclui as faturas pagas no mês
    // de referência e exclui as transações de pagamento (que já viram fatura).
    function resumoAnual(transacoes, faturas, ano) {
        var anoTexto = String(ano);
        var meses = [];
        var i;

        for (i = 0; i < 12; i++) {
            meses.push({ mes: String(i + 1).padStart(2, '0'), receitas: 0, despesas: 0, saldo: 0 });
        }

        (transacoes || []).forEach(function (t) {
            if (!t || !t.data || t.data.indexOf(anoTexto) !== 0) return;
            var indice = Number(t.data.substring(5, 7)) - 1;
            if (!meses[indice]) return;
            if (t.tipo === 'receita') meses[indice].receitas += Number(t.valor) || 0;
            else if (t.tipo === 'despesa' && !ehPagamentoDeFatura(t)) meses[indice].despesas += Math.abs(Number(t.valor) || 0);
        });

        (faturas || []).forEach(function (f) {
            if (!f || !f.mes_ref || f.mes_ref.indexOf(anoTexto) !== 0 || f.status !== 'paga') return;
            var indice = Number(f.mes_ref.substring(5, 7)) - 1;
            if (!meses[indice]) return;
            meses[indice].despesas += Math.abs(Number(f.valor_total) || 0);
        });

        meses.forEach(function (m) { m.saldo = m.receitas - m.despesas; });
        return meses;
    }

    var api = {
        DESCRICAO_PAGAMENTO_FATURA: DESCRICAO_PAGAMENTO_FATURA,
        formatarMoeda: formatarMoeda,
        formatarData: formatarData,
        escaparHtml: escaparHtml,
        dataParaTexto: dataParaTexto,
        mesDe: mesDe,
        doMes: doMes,
        ehPagamentoDeFatura: ehPagamentoDeFatura,
        somar: somar,
        resumoTransacoes: resumoTransacoes,
        saldoTotalContas: saldoTotalContas,
        impactoPeriodo: impactoPeriodo,
        saldoInicialDoMes: saldoInicialDoMes,
        totaisPorCategoria: totaisPorCategoria,
        faturasDoMes: faturasDoMes,
        mesesComDados: mesesComDados,
        resumoAnual: resumoAnual
    };

    raiz.Calculos = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

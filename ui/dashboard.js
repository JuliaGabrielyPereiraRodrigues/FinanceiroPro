// ==================== DASHBOARD E GRÁFICOS DE CATEGORIA ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
async function atualizarDashboard() {
    log('🔄 Atualizando dashboard...');
    log('📊 Total de transações:', transacoes.length);
    
    var hoje = new Date();
    var hojeStr = hoje.getFullYear() + '-' + String(hoje.getMonth() + 1).padStart(2, '0') + '-' + String(hoje.getDate()).padStart(2, '0');
    var anoMes = hojeStr.substring(0, 7);
    
    log('📅 Data de hoje:', hojeStr);

    var saldoTotal = Calculos.saldoTotalContas(contas);
    document.getElementById('saldoTotal').textContent = formatMoney(saldoTotal);

    // RECEITAS DE HOJE
    var receitasHoje = transacoes.filter(function (t) {
        return t.tipo === 'receita' && t.data === hojeStr;
    });
    log('💰 Receitas de hoje encontradas:', receitasHoje.length, receitasHoje);
    
    var receitasDia = Calculos.somar(receitasHoje, function (t) { return t.valor; });

    // DESPESAS DE HOJE (normais + recorrentes)
    var despesasHoje = transacoes.filter(function (t) {
        return t.tipo === 'despesa' && t.data === hojeStr;
    });
    log('💸 Despesas de hoje encontradas:', despesasHoje.length, despesasHoje);
    
    var despesasDia = Calculos.somar(despesasHoje, function (t) { return Math.abs(t.valor); });

    log('📈 Receitas dia:', receitasDia);
    log('📉 Despesas dia:', despesasDia);

    document.getElementById('receitasHoje').textContent = formatMoney(receitasDia);
    document.getElementById('despesasHoje').textContent = formatMoney(despesasDia);

    var resultadoDia = receitasDia - despesasDia;
    document.getElementById('resultado').textContent = formatMoney(resultadoDia);
    document.getElementById('resultado').style.color = resultadoDia >= 0 ? '#10b981' : '#ef4444';

    gerarGraficoCategorias(hojeStr, anoMes);
    gerarGraficoComparativo(receitasDia, despesasDia);
}

function gerarGraficoCategorias(dataReferencia, anoMes) {
    var canvas = document.getElementById('chartCategorias');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');

    var dataRef = dataReferencia || hojeLocal();
    
    log('📊 Gerando gráfico de categorias para:', dataRef);
    log('📊 Total de transações disponíveis:', transacoes.length);

    // PEGAR DESPESAS DE HOJE
    var despesasHoje = transacoes.filter(function (t) {
        var match = t.tipo === 'despesa' && t.data === dataRef;
        if (match) {
            log('✅ Despesa encontrada:', t.descricao, t.valor, t.data);
        }
        return match;
    });

    log('📊 Despesas de hoje filtradas:', despesasHoje.length);

    var porCategoria = Calculos.totaisPorCategoria(despesasHoje, categorias);

    log('📊 Gastos por categoria:', porCategoria);

    var labels = porCategoria.map(function (c) { return c.nome; });
    var data = porCategoria.map(function (c) { return c.total; });

    if (chartCategorias) chartCategorias.destroy();

    chartCategorias = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: labels.length ? labels : ['Sem dados'],
            datasets: [{
                data: data.length ? data : [1],
                backgroundColor: [
                    '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6',
                    '#ec4899', '#06b6d4', '#f97316', '#14b8a6', '#a855f7'
                ]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: { position: 'bottom' },
                tooltip: { enabled: true }
            },
            animation: { duration: 300 }
        }
    });
}

function gerarGraficoComparativo(receitas, despesas) {
    var canvas = document.getElementById('chartComparativo');
    if (!canvas) return;
    if (chartComparativo) chartComparativo.destroy();

    log('📊 Gráfico comparativo - Receitas:', receitas, 'Despesas:', despesas);

    chartComparativo = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: ['Receitas', 'Despesas'],
            datasets: [{
                label: 'Valores de Hoje',
                data: [Math.round(receitas * 100) / 100, Math.round(despesas * 100) / 100],
                backgroundColor: ['#10b981', '#ef4444']
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: { beginAtZero: true }
            },
            animation: { duration: 300 }
        }
    });
}

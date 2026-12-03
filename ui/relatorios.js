// ==================== RELATÓRIOS E GRÁFICOS ANUAIS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function gerarRelatorioMensal() {
    var resumoEl = document.getElementById('resumoMensal');
    if (!resumoEl) return;

    var hoje = new Date();
    var ano = hoje.getFullYear();
    var mesIndex = hoje.getMonth();
    var mesStr = String(mesIndex + 1).padStart(2, '0');
    var mesAtual = ano + '-' + mesStr;

    // 1. BUSCAR CATEGORIA DE SALÁRIO
    var salarioCategoriaId = null;
    categorias.forEach(function (c) {
        if (c.tipo === 'receita' && c.nome && c.nome.toLowerCase().indexOf('sal') !== -1 && salarioCategoriaId === null) {
            salarioCategoriaId = c.id;
        }
    });

    // 2. RECEITAS DO MÊS (SEM SALÁRIO)
    var receitasMes = Calculos.somar(transacoes.filter(function (t) {
        return t.tipo === 'receita'
            && t.data && t.data.indexOf(mesAtual) === 0
            && t.categoria_id !== salarioCategoriaId;
    }), function (t) { return t.valor; });

    // 3. SALÁRIO PREVISTO
    var salarioPrevisto = 0;
    var salarioJaCaiuNoMes = transacoes.some(function (t) {
        return t.tipo === 'receita' 
            && t.categoria_id === salarioCategoriaId 
            && t.data && t.data.indexOf(mesAtual) === 0;
    });

    if (!salarioJaCaiuNoMes && salarioCategoriaId !== null) {
        var proximoAno = ano;
        var proximoMesIndex = mesIndex + 1;
        if (proximoMesIndex > 11) {
            proximoMesIndex = 0;
            proximoAno++;
        }
        var proximoMesStr = String(proximoMesIndex + 1).padStart(2, '0');
        var dataSalario = proximoAno + '-' + proximoMesStr + '-01';
        
        var salarioTx = transacoes.find(function (t) {
            return t.tipo === 'receita' 
                && t.categoria_id === salarioCategoriaId 
                && t.data === dataSalario;
        });
        
        if (salarioTx) {
            salarioPrevisto = salarioTx.valor;
        }
    }

    // 4. SALDO INICIAL DO MÊS
    var primeiroDia = ano + '-' + mesStr + '-01';
    var hojeStr = Calculos.dataParaTexto(hoje);

    var saldoInicialMes = Calculos.saldoInicialDoMes(contas, transacoes, primeiroDia, hojeStr);

    // 5. DESPESAS DO MÊS
    var despesasMes = Calculos.somar(transacoes.filter(function (t) {
        return t.tipo === 'despesa'
            && t.data && t.data.indexOf(mesAtual) === 0
            && !Calculos.ehPagamentoDeFatura(t)
            && !t.recorrente;
    }), function (t) { return Math.abs(t.valor); });

    // 6. DESPESAS RECORRENTES
    // 6. DESPESAS RECORRENTES - INCLUIR ATÉ ANTES DO PRÓXIMO SALÁRIO
var recorrentesMes = 0;

if (salarioCategoriaId !== null) {
    // Data do próximo salário
    var proximoAno = ano;
    var proximoMesIndex = mesIndex + 1;
    if (proximoMesIndex > 11) {
        proximoMesIndex = 0;
        proximoAno++;
    }
    var proximoMesStr = String(proximoMesIndex + 1).padStart(2, '0');
    var dataSalario = proximoAno + '-' + proximoMesStr + '-01';

    // Recorrentes do mês atual do dia 15 ao final do mês
    var primeiroDia15 = ano + '-' + mesStr + '-15';
    var ultimoDiaMes = new Date(ano, mesIndex + 1, 0).getDate();
    var ultimoDiaStr = ano + '-' + mesStr + '-' + String(ultimoDiaMes).padStart(2, '0');
    var recorrentesMeioFinal = transacoes.filter(function (t) {
        return t.tipo === 'despesa'
            && t.recorrente
            && t.data && t.data >= primeiroDia15 && t.data <= ultimoDiaStr;
    }).reduce(function (sum, t) { return sum + Math.abs(t.valor); }, 0);

    // Recorrentes do próximo mês entre 01/12 e antes do próximo salário (01/01)
    var proxAno = proximoAno;
    var proxMesIndex = proximoMesIndex;
    var proxMesStr = proximoMesStr;
    var dataInicioProxMes = proxAno + '-' + proxMesStr + '-01';
    var dataProxSalario = (proxMesIndex + 1 > 11 ? proxAno + 1 : proxAno) + '-' + (proxMesIndex + 1 > 11 ? '01' : String(proxMesIndex + 2).padStart(2, '0')) + '-01';
    var recorrentesProxAteProxSalario = transacoes.filter(function (t) {
        return t.tipo === 'despesa'
            && t.recorrente
            && t.data && t.data >= dataInicioProxMes && t.data < dataProxSalario;
    }).reduce(function (sum, t) { return sum + Math.abs(t.valor); }, 0);

    recorrentesMes = recorrentesMeioFinal + recorrentesProxAteProxSalario;
} else {
    // Se não tem categoria de salário, pega só do mês atual do dia 15 ao final
    var primeiroDia15 = ano + '-' + mesStr + '-15';
    var ultimoDiaMes = new Date(ano, mesIndex + 1, 0).getDate();
    var ultimoDiaStr = ano + '-' + mesStr + '-' + String(ultimoDiaMes).padStart(2, '0');
    recorrentesMes = transacoes.filter(function (t) {
        return t.tipo === 'despesa'
            && t.recorrente
            && t.data && t.data >= primeiroDia15 && t.data <= ultimoDiaStr;
    }).reduce(function (sum, t) { return sum + Math.abs(t.valor); }, 0);
}

    // 7. FATURAS - Incluir faturas que vencem no próximo mês (das compras deste mês)
    var proximoMesIndex = mesIndex + 1;
    var proximoAno = ano;
    if (proximoMesIndex > 11) {
        proximoMesIndex = 0;
        proximoAno++;
    }
    var proximoMesStr = String(proximoMesIndex + 1).padStart(2, '0');
    var proximoMes = proximoAno + '-' + proximoMesStr;

    // Pegar faturas que vencem no próximo mês (ex: vencem em dezembro, compras de novembro)
    var todasFaturas = faturas.filter(function (f) {
        return f.status !== 'paga' && f.mes_ref && f.mes_ref.indexOf(proximoMes) === 0;
    });

    var totalFaturas = Calculos.somar(todasFaturas, function (f) { return f.valor_total || 0; });
    
    log('💳 Faturas para o próximo mês (' + proximoMes + '):', todasFaturas.length, 'Total:', totalFaturas);

    // 8. SALDO DO MÊS
    var saldoMes = saldoInicialMes + receitasMes + salarioPrevisto - despesasMes - recorrentesMes - totalFaturas;
    var saldoColor = saldoMes >= 0 ? '#16a34a' : '#dc2626';
    var saldoBg = saldoMes >= 0 ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)';
    var saldoBorder = saldoMes >= 0 ? '#dcfce7' : '#fee2e2';

    // 9. MONTAR HTML COM FORMATO ORIGINAL
    var html = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-bottom:20px;">';
    html += '  <div class="card teal" style="background:rgba(20,184,166,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(20,184,166,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Saldo Inicial do Mês</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#2dd4bf;letter-spacing:-0.4px;">' + formatMoney(saldoInicialMes) + '</div>';
    html += '  </div>';
    html += '  <div class="card blue" style="background:rgba(34,197,94,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(34,197,94,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Receitas do Mês</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#16a34a;letter-spacing:-0.4px;">' + formatMoney(receitasMes) + '</div>';
    html += '  </div>';
    
    if (salarioPrevisto > 0) {
        html += '  <div class="card blue" style="background:rgba(59,130,246,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(59,130,246,0.35);">';
        html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Salário Previsto</div>';
        html += '    <div style="font-size:24px;font-weight:700;color:#6366f1;letter-spacing:-0.4px;">' + formatMoney(salarioPrevisto) + '</div>';
        html += '  </div>';
    }
    
    html += '  <div class="card red" style="background:rgba(239,68,68,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(239,68,68,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Despesas Pagas</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#dc2626;letter-spacing:-0.4px;">' + formatMoney(despesasMes) + '</div>';
    html += '  </div>';
    
    html += '  <div class="card purple" style="background:rgba(168,85,247,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(168,85,247,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Recorrentes (para pagar)</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#9333ea;letter-spacing:-0.4px;">' + formatMoney(recorrentesMes) + '</div>';
    html += '  </div>';
    
    if (totalFaturas > 0) {
        html += '  <div class="card orange" style="background:rgba(245,158,11,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(245,158,11,0.35);">';
        html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Faturas a Pagar (' + todasFaturas.length + ')</div>';
        html += '    <div style="font-size:24px;font-weight:700;color:#ea580c;letter-spacing:-0.4px;">' + formatMoney(totalFaturas) + '</div>';
        html += '    <div style="font-size:10px;color:var(--text-dim);margin-top:6px;">Vencimento: ' + proximoMes + '</div>';
        html += '  </div>';
    }
    
    html += '  <div class="card" style="background:' + saldoBg + ';padding:20px;border-radius:12px;box-shadow:none;border:1px solid ' + saldoBorder + ';grid-column:auto/span 1;">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Saldo do Mês</div>';
    html += '    <div style="font-size:26px;font-weight:700;color:' + saldoColor + ';letter-spacing:-0.4px;">' + formatMoney(saldoMes) + '</div>';
    html += '  </div>';
    html += '</div>';

    resumoEl.innerHTML = html;
}
function gerarRelatorioAnual() {
    var resumoEl = document.getElementById('resumoAnual');
    if (!resumoEl) return;

    var hoje = new Date();
    var anoAtual = hoje.getFullYear();
    var anoStr = String(anoAtual);

    var transacoesAno = transacoes.filter(function (t) { return t.data && t.data.indexOf(anoStr) === 0; });
    var resumoTransacoes = Calculos.resumoTransacoes(transacoesAno);

    var receitas = resumoTransacoes.receitas;
    var despesas = resumoTransacoes.despesas;

    var faturasPagas = Calculos.faturasDoMes(faturas, anoStr, 'paga').total;
    var faturasAnoPrevistas = Calculos.faturasDoMes(faturas, anoStr).total - faturasPagas;

    var despesasRealizadas = despesas + faturasPagas;

    var totalMeses = Calculos.mesesComDados(transacoesAno).length || 1;
    var mediaMensal = totalMeses > 0 ? despesasRealizadas / totalMeses : 0;

    var html = '';
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;">';

    html += '  <div style="background:rgba(34,197,94,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(34,197,94,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Total Receitas</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#16a34a;letter-spacing:-0.4px;">' + formatMoney(receitas) + '</div>';
    html += '  </div>';

    html += '  <div style="background:rgba(239,68,68,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(239,68,68,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Despesas Pagas</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#dc2626;letter-spacing:-0.4px;">' + formatMoney(despesas) + '</div>';
    html += '  </div>';

    if (faturasPagas > 0) {
        html += '  <div style="background:rgba(236,72,153,0.12);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(236,72,153,0.35);">';
        html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Faturas Pagas</div>';
        html += '    <div style="font-size:24px;font-weight:700;color:#be185d;letter-spacing:-0.4px;">' + formatMoney(faturasPagas) + '</div>';
        html += '  </div>';
    }

    if (faturasAnoPrevistas > 0) {
        html += '  <div style="background:rgba(245,158,11,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(245,158,11,0.35);">';
        html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Faturas Pendentes</div>';
        html += '    <div style="font-size:24px;font-weight:700;color:#ea580c;letter-spacing:-0.4px;">' + formatMoney(faturasAnoPrevistas) + '</div>';
        html += '  </div>';
    }

    html += '  <div style="background:rgba(59,130,246,0.08);padding:20px;border-radius:12px;box-shadow:none;border:1px solid rgba(59,130,246,0.35);">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Média Mensal</div>';
    html += '    <div style="font-size:24px;font-weight:700;color:#6366f1;letter-spacing:-0.4px;">' + formatMoney(mediaMensal) + '</div>';
    html += '    <div style="font-size:9px;color:var(--text-dim);margin-top:6px;">(' + totalMeses + ' mês(es))</div>';
    html += '  </div>';

    var saldoAnual = receitas - despesasRealizadas;
    var saldoColor = saldoAnual >= 0 ? '#16a34a' : '#dc2626';
    var saldoBg = saldoAnual >= 0 ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)';
    var saldoBorder = saldoAnual >= 0 ? '#dcfce7' : '#fee2e2';
    html += '  <div style="background:' + saldoBg + ';padding:20px;border-radius:12px;box-shadow:none;border:1px solid ' + saldoBorder + ';">';
    html += '    <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Saldo Anual</div>';
    html += '    <div style="font-size:26px;font-weight:700;color:' + saldoColor + ';letter-spacing:-0.4px;">' + formatMoney(saldoAnual) + '</div>';
    html += '  </div>';

    html += '</div>';

    resumoEl.innerHTML = html;
}

// ==================== GRÁFICOS DOS RELATÓRIOS ====================
var chartMensalInstance = null;
var chartAnualInstance = null;

function gerarGraficoMensal() {
    var canvas = document.getElementById('chartMensal');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');

    var hoje = new Date();
    var ano = hoje.getFullYear();
    var mesIndex = hoje.getMonth();
    var mesStr = String(mesIndex + 1).padStart(2, '0');
    var mesAtual = ano + '-' + mesStr;

    // Considerar somente o mes atual (o rotulo da aba e "Mes Atual")
    var doMesAtual = transacoes.filter(function (t) {
        return t.tipo !== 'cartao' && t.data && t.data.indexOf(mesAtual) === 0;
    });
    var resumo = Calculos.resumoTransacoes(doMesAtual);
    var faturasTotal = Calculos.faturasDoMes(faturas, mesAtual).total;

    var receitasTotal = resumo.receitas;
    var despesasTotal = resumo.despesas;

    if (chartMensalInstance) {
        chartMensalInstance.destroy();
    }

    chartMensalInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Receitas', 'Despesas', 'Faturas'],
            datasets: [{
                data: [Math.round(receitasTotal), Math.round(despesasTotal), Math.round(faturasTotal)],
                backgroundColor: ['#10b981', '#ef4444', '#f59e0b']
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

function gerarGraficoAnual() {
    var canvas = document.getElementById('chartAnual');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');

    var hoje = new Date();
    var anoAtual = hoje.getFullYear();

    var meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    var saldoPorMes = Calculos.resumoAnual(transacoes, faturas, anoAtual).map(function (m) {
        return Math.round(m.saldo);
    });

    if (chartAnualInstance) {
        chartAnualInstance.destroy();
    }

    chartAnualInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: meses,
            datasets: [{
                data: saldoPorMes,
                backgroundColor: saldoPorMes.map(function (val) { return val >= 0 ? '#10b981' : '#ef4444'; })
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

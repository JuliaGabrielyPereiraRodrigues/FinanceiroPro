// ==================== FATURAS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
async function listarFaturas() {
    if (!invoke) return;

    var lista = document.getElementById('listaFaturas');
    if (!lista) return;

    try {
        faturas = await invoke('listar_faturas');
    } catch (err) {
        showNotif('Erro ao carregar faturas: ' + err, 'error');
        return;
    }

    lista.innerHTML = '';
    if (!faturas.length) {
        lista.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:40px;">Nenhuma fatura encontrada.</p>';
        return;
    }

    // As faturas sao derivadas das compras: nunca montar a lista com innerHTML +=,
    // senao os listeners dos botoes "Pagar" sao perdidos.
    var grupos = [
        { status: 'aberta', titulo: 'Faturas Abertas (Recebendo compras)', cor: '#1e40af', ascendente: true },
        { status: 'fechada', titulo: 'Faturas Fechadas (Aguardando pagamento)', cor: '#92400e', ascendente: true },
        { status: 'paga', titulo: 'Faturas Pagas', cor: '#64748b', ascendente: false }
    ];

    grupos.forEach(function (g) {
        var itens = faturas.filter(function (f) { return f.status === g.status; });
        if (!itens.length) return;

        itens.sort(function (a, b) {
            var diff = new Date(a.data_vencimento) - new Date(b.data_vencimento);
            return g.ascendente ? diff : -diff;
        });

        var titulo = document.createElement('h3');
        titulo.style.cssText = 'margin:20px 0 10px;color:' + g.cor + ';font-weight:600;';
        titulo.textContent = g.titulo;
        lista.appendChild(titulo);

        itens.forEach(function (f) {
            lista.appendChild(montarCardFatura(f, f.status !== 'paga'));
        });
    });
}

function montarCardFatura(f, podePagar) {
    var cartao = cartoes.find(function (c) { return c.id === f.cartao_id; });
    
    // NOVA LÓGICA: Filtrar compras que pertencem a ESTA fatura
    // Baseado na mesma lógica do backend (atualizar_faturas_cartao)
    var comprasFatura = transacoes.filter(function (t) {
        if (t.cartao_id !== f.cartao_id || t.tipo !== 'cartao' || !t.data) return false;
        
        var dataCompra = new Date(t.data + 'T00:00:00');
        var diaCompra = dataCompra.getDate();
        var mesCompra = dataCompra.getMonth() + 1; // JS retorna 0-11
        var anoCompra = dataCompra.getFullYear();
        
        // Determinar qual fatura a compra pertence (mesma lógica do Rust)
        var anoFatura, mesFatura;
        if (diaCompra > cartao.dia_fechamento) {
            // Compra depois do fechamento -> próxima fatura
            if (mesCompra === 12) {
                anoFatura = anoCompra + 1;
                mesFatura = 1;
            } else {
                anoFatura = anoCompra;
                mesFatura = mesCompra + 1;
            }
        } else {
            // Compra antes/no dia do fechamento -> fatura atual
            anoFatura = anoCompra;
            mesFatura = mesCompra;
        }
        
        // Calcular mês de vencimento
        var anoVenc, mesVenc;
        if (cartao.dia_vencimento < cartao.dia_fechamento) {
            if (mesFatura === 12) {
                anoVenc = anoFatura + 1;
                mesVenc = 1;
            } else {
                anoVenc = anoFatura;
                mesVenc = mesFatura + 1;
            }
        } else {
            anoVenc = anoFatura;
            mesVenc = mesFatura;
        }
        
        var mesRefCompra = anoVenc + '-' + String(mesVenc).padStart(2, '0');
        
        // Comparar com o mes_ref da fatura
        return mesRefCompra === f.mes_ref;
    });

    var totalCompras = comprasFatura.reduce(function (sum, t) { return sum + Math.abs(t.valor); }, 0);
    var valorMostrar = 0;
    if (f.status === 'paga') {
        valorMostrar = 0;
    } else if (typeof f.valor_restante !== 'undefined') {
        valorMostrar = f.valor_restante;
    } else {
        valorMostrar = f.valor_total || totalCompras;
    }

    var comprasHtml;
    if (!comprasFatura.length) {
        comprasHtml = '<div style="color:#94a3b8;">Nenhuma compra no cartão neste mês.</div>';
    } else {
        comprasHtml = comprasFatura.map(function (t) {
            return '<div class="compra-item" style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border-soft);">' +
                   '<span>' + formatDate(t.data) + ' • ' + esc(t.descricao) + '</span>' +
                   '<span style="font-weight:700;color:#ef4444;">' + formatMoney(t.valor) + '</span>' +
                   '</div>';
        }).join('');
    }

    var statusColor = '#64748b';
    if (f.status === 'aberta') statusColor = '#1e40af';
    else if (f.status === 'fechada') statusColor = '#92400e';
    else if (f.status === 'paga') statusColor = '#065f46';
    
    var faturaDiv = document.createElement('div');
    faturaDiv.className = 'fatura-card';
    faturaDiv.style.cssText = 'background:linear-gradient(135deg,var(--bg-light) 0%,var(--bg-card) 100%);border-radius:var(--radius-lg);padding:24px 30px;margin-bottom:18px;box-shadow:var(--shadow-sm);border-left:6px solid ' + statusColor + ';';
    
    faturaDiv.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:18px;">
            <div>
                <h3 style="margin:0 0 6px 0;font-size:18px;font-weight:700;color:var(--purple-light);">${esc(cartao && cartao.nome ? cartao.nome : 'Cartão')} - ${esc(f.mes_ref)}</h3>
                <div style="font-size:13px;color:#64748b;margin-top:5px;">Fecha: ${formatDate(f.data_fechamento)} • Vence: ${formatDate(f.data_vencimento)}</div>
            </div>
            <span style="display:inline-block;padding:6px 14px;border-radius:6px;background:${statusColor}20;color:${statusColor};font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;">${f.status.charAt(0).toUpperCase() + f.status.slice(1)}</span>
        </div>
        <div class="total" style="font-size:22px;font-weight:700;color:var(--red);margin:10px 0 8px 0;">${formatMoney(valorMostrar)}</div>
        <div class="compras" style="margin-bottom:8px;">
            <h4 style="margin:10px 0 5px 0;font-size:15px;color:#334155;">Compras do mês:</h4>
            ${comprasHtml}
        </div>
    `;
    
    if (podePagar) {
        var btnPagar = document.createElement('button');
        btnPagar.className = 'btn-success';
        btnPagar.style.cssText = 'margin-top:10px;padding:12px 24px;background:linear-gradient(135deg,var(--purple) 0%,#c084fc 100%);border:none;color:white;border-radius:8px;font-weight:700;cursor:pointer;';
        btnPagar.textContent = 'Pagar Fatura';
        btnPagar.setAttribute('data-fatura-id', f.id);
        btnPagar.setAttribute('data-fatura-valor', valorMostrar);
        btnPagar.addEventListener('click', function() {
            pagarFatura(parseInt(this.getAttribute('data-fatura-id')), parseFloat(this.getAttribute('data-fatura-valor')));
        });
        faturaDiv.appendChild(btnPagar);
    }

    return faturaDiv;
}

async function pagarFatura(faturaId, valorTotal) {
    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    var modalHtml = document.createElement('div');
    modalHtml.className = 'modal show';
    modalHtml.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;z-index:9999;backdrop-filter:blur(12px);';
    
    modalHtml.innerHTML = `
        <div style="background:linear-gradient(135deg,var(--bg-card) 0%,var(--bg-secondary) 100%);padding:30px;border-radius:16px;min-width:400px;max-width:500px;border:1px solid var(--border-glow);box-shadow:var(--shadow-lg);">
            <h3 style="margin-bottom:20px;color:var(--purple-light);font-size:22px;">Pagamento de Fatura</h3>
            
            <div style="background:rgba(168,85,247,0.05);padding:15px;border-radius:8px;margin-bottom:20px;">
                <div style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">Valor Total da Fatura</div>
                <div style="font-size:28px;font-weight:800;color:var(--text-main);">${formatMoney(valorTotal)}</div>
            </div>
            
            <label style="display:block;font-size:13px;font-weight:600;color:var(--text-muted);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Tipo de Pagamento</label>
            <div style="display:flex;gap:10px;margin-bottom:20px;">
                <button id="btnPagamentoTotal" class="tipo-pagamento active" data-tipo="total" style="flex:1;padding:12px;background:linear-gradient(135deg,var(--purple) 0%,var(--purple-dark) 100%);border:none;color:white;border-radius:8px;font-weight:600;cursor:pointer;">Total</button>
                <button id="btnPagamentoParcial" class="tipo-pagamento" data-tipo="parcial" style="flex:1;padding:12px;background:var(--bg-secondary);border:1px solid var(--border-soft);color:var(--text-main);border-radius:8px;font-weight:600;cursor:pointer;">Parcial</button>
            </div>
            
            <div id="campoPagamentoParcial" style="display:none;margin-bottom:20px;">
                <label style="display:block;font-size:13px;font-weight:600;color:var(--text-muted);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Valor a Pagar</label>
                <input type="number" id="valorPagamentoParcial" step="0.01" min="0.01" max="${valorTotal}" placeholder="0.00" style="width:100%;padding:12px;border-radius:8px;border:1px solid var(--border-soft);background:var(--bg-secondary);color:var(--text-main);font-size:16px;">
            </div>
            
            <label style="display:block;font-size:13px;font-weight:600;color:var(--text-muted);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">Conta para Pagamento</label>
            <select id="contaPagamentoFatura" style="width:100%;padding:12px;border-radius:8px;border:1px solid var(--border-soft);background:var(--bg-secondary);color:var(--text-main);margin-bottom:20px;font-size:14px;">
                ${contas.map(function(c) { return '<option value="' + c.id + '">' + c.nome + ' (' + formatMoney(c.saldo) + ')</option>'; }).join('')}
            </select>
            
            <div style="display:flex;gap:12px;padding-top:20px;border-top:1px solid var(--border-soft);">
                <button id="btnCancelarPagamento" style="flex:1;padding:12px 24px;background:transparent;border:1px solid var(--border-soft);color:var(--text-main);border-radius:8px;font-weight:600;cursor:pointer;">Cancelar</button>
                <button id="btnConfirmarPagamento" style="flex:1;padding:12px 24px;background:linear-gradient(135deg,var(--purple) 0%,var(--purple-dark) 100%);border:none;color:white;border-radius:8px;font-weight:700;cursor:pointer;">Confirmar</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modalHtml);
    
    var tipoPagamento = 'total';
    var campoParcial = document.getElementById('campoPagamentoParcial');
    var btnTotal = document.getElementById('btnPagamentoTotal');
    var btnParcial = document.getElementById('btnPagamentoParcial');
    
    btnTotal.addEventListener('click', function() {
        tipoPagamento = 'total';
        btnTotal.style.cssText = 'flex:1;padding:12px;background:linear-gradient(135deg,var(--purple) 0%,var(--purple-dark) 100%);border:none;color:white;border-radius:8px;font-weight:600;cursor:pointer;';
        btnParcial.style.cssText = 'flex:1;padding:12px;background:var(--bg-secondary);border:1px solid var(--border-soft);color:var(--text-main);border-radius:8px;font-weight:600;cursor:pointer;';
        campoParcial.style.display = 'none';
    });
    
    btnParcial.addEventListener('click', function() {
        tipoPagamento = 'parcial';
        btnParcial.style.cssText = 'flex:1;padding:12px;background:linear-gradient(135deg,var(--purple) 0%,var(--purple-dark) 100%);border:none;color:white;border-radius:8px;font-weight:600;cursor:pointer;';
        btnTotal.style.cssText = 'flex:1;padding:12px;background:var(--bg-secondary);border:1px solid var(--border-soft);color:var(--text-main);border-radius:8px;font-weight:600;cursor:pointer;';
        campoParcial.style.display = 'block';
    });
    
    document.getElementById('btnCancelarPagamento').addEventListener('click', function() {
        document.body.removeChild(modalHtml);
    });
    
    document.getElementById('btnConfirmarPagamento').addEventListener('click', async function() {
        var contaId = parseInt(document.getElementById('contaPagamentoFatura').value);
        var valorPagar = tipoPagamento === 'total' ? valorTotal : parseFloat(document.getElementById('valorPagamentoParcial').value);
        
        if (!valorPagar || valorPagar <= 0) {
            showNotif('Informe um valor válido para pagamento!', 'error');
            return;
        }
        
        if (valorPagar > valorTotal) {
            showNotif('O valor não pode ser maior que o total da fatura!', 'error');
            return;
        }
        
        try {
            await invoke('pagar_fatura', {
                faturaId: faturaId,
                contaId: contaId,
                valorPago: valorPagar
            });
            
            showNotif('Pagamento realizado com sucesso!');
            document.body.removeChild(modalHtml);
            await carregarTudo();
            await listarFaturas();
        } catch (err) {
            showNotif('Erro ao pagar fatura: ' + err, 'error');
        }
    });
}

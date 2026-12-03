// ==================== EXTRATO ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function carregarExtrato() {
    var filtroMesEl = document.getElementById('filtroMes');
    var filtroTipoEl = document.getElementById('filtroTipo');
    var filtroMes = filtroMesEl ? filtroMesEl.value : '';
    var filtroTipo = filtroTipoEl ? filtroTipoEl.value : '';

    var transacoesFiltradas = transacoes.slice();
    if (filtroMes) {
        transacoesFiltradas = transacoesFiltradas.filter(function (t) {
            return t.data && t.data.indexOf(filtroMes) === 0;
        });
    }
    if (filtroTipo) {
        transacoesFiltradas = transacoesFiltradas.filter(function (t) {
            return t.tipo === filtroTipo;
        });
    }

    transacoesFiltradas.sort(function (a, b) {
        return new Date(b.data) - new Date(a.data);
    });

    var lista = document.getElementById('listaExtrato');
    if (!lista) return;
    lista.innerHTML = '';

    if (!transacoesFiltradas.length) {
        lista.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:40px;">Nenhuma transação encontrada.</p>';
        return;
    }

    transacoesFiltradas.forEach(function (t) {
        var categoria = categorias.find(function (c) { return c.id === t.categoria_id; });
        var nomeCat = categoria && categoria.nome ? categoria.nome : 'Sem categoria';
        var isPositivo = t.tipo === 'receita';
        var recorrenteLabel = t.recorrente ? ' • Recorrente' : '';
        
        var itemDiv = document.createElement('div');
        itemDiv.className = 'extrato-item';
        itemDiv.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:16px 20px;background:var(--bg-card);border-radius:8px;margin-bottom:8px;border-left:4px solid ' + (isPositivo ? 'var(--green)' : 'var(--red)') + ';';
        
        itemDiv.innerHTML = `
            <div class="info" style="flex:1;">
                <div class="data" style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${formatDate(t.data)}</div>
                <div class="descricao" style="font-size:15px;font-weight:600;color:var(--text-main);margin-bottom:2px;">${esc(t.descricao)}</div>
                <div class="categoria" style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">${esc(nomeCat)}${recorrenteLabel}</div>
            </div>
            <div style="display:flex;align-items:center;gap:12px;">
                <div class="valor ${isPositivo ? 'positivo' : 'negativo'}" style="font-size:18px;font-weight:700;color:${isPositivo ? 'var(--green)' : 'var(--red)'};">
                    ${(isPositivo ? '+' : '-')} ${formatMoney(Math.abs(t.valor))}
                </div>
                <button class="btn-excluir-transacao" data-transacao-id="${t.id}" style="padding:6px 12px;background:rgba(239,68,68,0.1);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;transition:all 0.2s;">Excluir</button>
            </div>
        `;
        
        var btnExcluir = itemDiv.querySelector('.btn-excluir-transacao');
        btnExcluir.addEventListener('click', function() {
            excluirTransacao(parseInt(this.getAttribute('data-transacao-id')));
        });
        
        lista.appendChild(itemDiv);
    });
}

async function excluirTransacao(id) {
    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    var transacao = transacoes.find(function (t) { return t.id === id; });
    
    if (!transacao) {
        showNotif('Transação não encontrada!', 'error');
        return;
    }

    var mensagem = 'Descrição: ' + transacao.descricao + '\nValor: ' + formatMoney(transacao.valor);

    showConfirmModal('Excluir transação', mensagem, async function () {
        try {
            await invoke('excluir_transacao', { id: id });
            showNotif('Transação excluída com sucesso!');
            await carregarTudo();
            carregarExtrato();
        } catch (err) {
            showNotif('Erro ao excluir transação: ' + err, 'error');
        }
    });
}

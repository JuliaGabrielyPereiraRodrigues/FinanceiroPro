// ==================== CARTÕES ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function openCartaoModal() {
    document.getElementById('editCartaoId').value = '';
    document.getElementById('tituloCartao').textContent = 'Novo Cartão';
    document.getElementById('nomeCartao').value = '';
    document.getElementById('limiteCartao').value = '';
    document.getElementById('fechamentoCartao').value = '';
    document.getElementById('vencimentoCartao').value = '';
    openModal('modalCartao');
}

async function salvarCartao(event) {
    event.preventDefault();

    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    var id = document.getElementById('editCartaoId').value;
    var nome = document.getElementById('nomeCartao').value;
    var limite = parseFloat(document.getElementById('limiteCartao').value) || 0;
    var fechamento = parseInt(document.getElementById('fechamentoCartao').value);
    var vencimento = parseInt(document.getElementById('vencimentoCartao').value);
    
    try {
        if (id && id !== '') {
            await invoke('atualizar_cartao', {
                id: parseInt(id),
                nome: nome,
                limite: limite,
                diaFechamento: fechamento,
                diaVencimento: vencimento
            });
            showNotif('Cartão atualizado com sucesso!');
        } else {
            await invoke('criar_cartao', {
                nome: nome,
                limite: limite,
                diaFechamento: fechamento,
                diaVencimento: vencimento
            });
            showNotif('Cartão criado com sucesso!');
        }
        await carregarTudo();
        closeModal('modalCartao');
    } catch (err) {
        showNotif('Erro ao salvar cartão: ' + err, 'error');
    }
}

function listarCartoes() {
    var lista = document.getElementById('listaCartoes');
    if (!lista) return;
    lista.innerHTML = '';
    
    if (!cartoes.length) {
        lista.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:40px;">Nenhum cartão cadastrado.</p>';
        return;
    }
    
    cartoes.forEach(function (c) {
        var faturasAberta = faturas.filter(function (f) { return f.cartao_id === c.id && f.status === 'aberta'; });
        var faturasFechada = faturas.filter(function (f) { return f.cartao_id === c.id && f.status === 'fechada'; });
        var faturasNaoPagas = faturas.filter(function (f) { return f.cartao_id === c.id && f.status !== 'paga'; });
        var limiteUsado = faturasNaoPagas.reduce(function (sum, f) { return sum + f.valor_total; }, 0);
        var limiteTotal = c.limite || 0;
        var limiteDisponivel = limiteTotal > 0 ? Math.max(0, limiteTotal - limiteUsado) : 0;
        var percentual = limiteTotal > 0 ? ((limiteUsado / limiteTotal) * 100).toFixed(1) : 0;
        
        var cartaoDiv = document.createElement('div');
        cartaoDiv.className = 'cartao-card';
        cartaoDiv.setAttribute('data-tipo', 'credito');
        cartaoDiv.style.cssText = 'background:linear-gradient(135deg,var(--bg-card) 0%,var(--bg-secondary) 100%);border-radius:var(--radius-lg);padding:26px 32px;margin-bottom:22px;box-shadow:var(--shadow-sm);display:flex;flex-direction:column;gap:10px;';
        
        cartaoDiv.innerHTML = `
            <div style="display:flex;align-items:center;gap:18px;">
                <div class="card-icon" style="background:rgba(168,85,247,0.12);">
                    <svg width="24" height="24" fill="none" stroke="#a855f7" stroke-width="2.5" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 15h6"/><circle cx="18" cy="15" r="1"/></svg>
                </div>
                <div style="flex:1;">
                    <h3 style="margin:0 0 6px 0;font-size:20px;font-weight:700;color:var(--purple-light);">${esc(c.nome)}</h3>
                    <div class="info" style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">Fecha dia ${c.dia_fechamento} • Vence dia ${c.dia_vencimento}</div>
                </div>
            </div>
            <div style="display:flex;gap:24px;margin-bottom:8px;">
                <div style="font-size:15px;color:var(--blue);font-weight:600;">Limite: ${formatMoney(limiteTotal)}</div>
                <div style="font-size:15px;color:var(--red);font-weight:600;">Usado: ${formatMoney(limiteUsado)} (${percentual}%)</div>
                <div style="font-size:15px;color:var(--green);font-weight:600;">Disponível: ${formatMoney(limiteDisponivel)}</div>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;">
                ${faturasAberta.length > 0 ? `<span style="padding:6px 14px;border-radius:6px;background:#dbeafe;color:#1e40af;font-weight:600;font-size:12px;">${faturasAberta.length} Fatura(s) Aberta</span>` : ''}
                ${faturasFechada.length > 0 ? `<span style="padding:6px 14px;border-radius:6px;background:#fef3c7;color:#92400e;font-weight:600;font-size:12px;">${faturasFechada.length} Fatura(s) Fechada</span>` : ''}
            </div>
        `;
        
        var actionsDiv = document.createElement('div');
        actionsDiv.className = 'actions';
        actionsDiv.style.cssText = 'margin-top:16px;display:flex;gap:12px;';
        
        var btnEditar = document.createElement('button');
        btnEditar.className = 'btn-cartao btn-editar';
        btnEditar.textContent = 'Editar';
        btnEditar.style.cssText = 'padding:8px 18px;border-radius:8px;background:linear-gradient(90deg,#a855f7 0%,#c084fc 100%);color:#fff;font-weight:600;border:none;box-shadow:0 2px 8px rgba(168,85,247,0.08);cursor:pointer;transition:background 0.3s;';
        btnEditar.onclick = (function(cartaoId) {
            return function() {
                editarCartao(cartaoId);
            };
        })(c.id);
        
        var btnExcluir = document.createElement('button');
        btnExcluir.className = 'btn-cartao btn-excluir';
        btnExcluir.textContent = 'Excluir';
        btnExcluir.style.cssText = 'padding:8px 18px;border-radius:8px;background:linear-gradient(90deg,#ef4444 0%,#f87171 100%);color:#fff;font-weight:600;border:none;box-shadow:0 2px 8px rgba(239,68,68,0.08);cursor:pointer;transition:background 0.3s;';
        btnExcluir.onclick = (function(cartaoId, cartaoNome) {
            return function() {
                excluirCartao(cartaoId, cartaoNome);
            };
        })(c.id, c.nome);
        
        actionsDiv.appendChild(btnEditar);
        actionsDiv.appendChild(btnExcluir);
        cartaoDiv.appendChild(actionsDiv);
        
        lista.appendChild(cartaoDiv);
    });
}

function editarCartao(id) {
    var cartao = cartoes.find(function (c) { return c.id === id; });
    
    if (!cartao) {
        showNotif('Cartão não encontrado!', 'error');
        return;
    }
    
    document.getElementById('editCartaoId').value = cartao.id;
    document.getElementById('tituloCartao').textContent = 'Editar Cartão';
    document.getElementById('nomeCartao').value = cartao.nome;
    document.getElementById('limiteCartao').value = cartao.limite || '';
    document.getElementById('fechamentoCartao').value = cartao.dia_fechamento;
    document.getElementById('vencimentoCartao').value = cartao.dia_vencimento;
    
    openModal('modalCartao');
}

async function excluirCartao(id, nome) {
    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    showConfirmModal('Excluir Cartão', 'Deseja realmente excluir o cartão "' + nome + '"?', async function () {
        try {
            await invoke('excluir_cartao', { id: id });
            showNotif('Cartão excluído com sucesso!');
            await carregarTudo();
        } catch (err) {
            showNotif('Erro ao excluir cartão: ' + err, 'error');
        }
    });
}

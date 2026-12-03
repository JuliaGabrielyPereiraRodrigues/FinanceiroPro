// ==================== CONTAS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function openContaModal() {
    openModal('modalConta');
}

async function salvarConta(event) {
    event.preventDefault();

    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    var nome = document.getElementById('nomeConta').value;
    var tipo = document.getElementById('tipoConta').value;
    var saldo = parseFloat(document.getElementById('saldoConta').value) || 0;
    try {
        await invoke('criar_conta', { nome: nome, tipo: tipo, saldo: saldo });
        showNotif('Conta criada com sucesso!');
        await carregarTudo();
        closeModal('modalConta');
    } catch (err) {
        showNotif('Erro ao criar conta: ' + err, 'error');
    }
}

function listarContas() {
    var lista = document.getElementById('listaContas');
    if (!lista) return;
    lista.innerHTML = '';
    if (!contas.length) {
        lista.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:40px;">Nenhuma conta cadastrada.</p>';
        return;
    }
    contas.forEach(function (c) {
        lista.innerHTML += `
            <div class="conta-card" data-tipo="${c.tipo}" style="display:flex;align-items:center;gap:18px;background:linear-gradient(135deg,var(--bg-card) 0%,var(--bg-secondary) 100%);border-radius:var(--radius-lg);padding:22px 28px;margin-bottom:18px;box-shadow:var(--shadow-sm);min-width:220px; border: 1px solid #ccc;">
            <div class="card-icon" style="background:${c.tipo === 'corrente' ? 'rgba(59,130,246,0.12)' : 'rgba(245,158,11,0.14)'};margin-right:18px;">
                ${c.tipo === 'corrente'
                    ? '<svg width="24" height="24" fill="none" stroke="#3b82f6" stroke-width="2.5" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M3 7V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2"/></svg>'
                    : '<svg width="24" height="24" fill="none" stroke="#f59e0b" stroke-width="2.5" viewBox="0 0 24 24"><rect x="6" y="8" width="12" height="8" rx="3"/><path d="M9 12h6"/></svg>'}
            </div>
            <div style="flex:1;display:flex;flex-direction:column;gap:4px;">
                <h3 style="margin:0;font-size:18px;font-weight:700;color:var(--purple-light);">${esc(c.nome)}</h3>
                <div class="label" style="font-size:13px;font-weight:500;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">${c.tipo === 'corrente' ? 'Conta Corrente' : 'Carteira'}</div>
            </div>
            <div class="value" style="font-size:32px;font-weight:800;color:var(--green);letter-spacing:-1px;text-align:right;">${formatMoney(c.saldo)}</div>
        </div>
        `;
    });
}

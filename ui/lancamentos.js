// ==================== LANÇAMENTOS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function openNovoLancamento() {
    openModal('modalLancamento');
}

async function salvarLancamento(event) {
    event.preventDefault();

    if (!invoke) {
        showNotif('Erro: Sistema não inicializado', 'error');
        return;
    }

    var tipo = document.getElementById('tipoLancamento').value;
    var data = document.getElementById('data').value;
    var descricao = document.getElementById('descricao').value;
    var valor = parseFloat(document.getElementById('valor').value);
    var contaSelect = document.getElementById('conta_id');
    var contaId = null;
    if (contaSelect) {
        contaId = contaSelect.options[contaSelect.selectedIndex].value;
    }
    var categoriaId = document.getElementById('categoria_id').value || null;
    var cartaoId = document.getElementById('cartao_id').value || null;
    var parcelas = parseInt(document.getElementById('parcelas').value) || 1;

    try {
        if (tipo === 'cartao') {
            if (contaSelect) {
                contaSelect.removeAttribute('required');
                contaSelect.setAttribute('disabled', 'disabled');
                contaSelect.style.display = 'none';
            }
            if (!cartaoId || !descricao || !valor || !parcelas || !data) {
                showNotif('Preencha todos os campos obrigatórios da compra no cartão!', 'error');
                closeModal('modalLancamento');
                return;
            }
        } else {
            if (contaSelect) {
                contaSelect.setAttribute('required', 'required');
                contaSelect.removeAttribute('disabled');
                contaSelect.style.display = '';
            }
        }

        if (tipo === 'receita' || tipo === 'despesa') {
            if (!contaId || isNaN(parseInt(contaId))) {
                showNotif('Selecione uma conta válida antes de salvar!', 'error');
                return;
            }
        }

        var payload = {
            conta_id: contaId ? parseInt(contaId) : null,
            categoria_id: categoriaId ? parseInt(categoriaId) : null,
            tipo: tipo,
            descricao: descricao,
            valor: valor,
            data: data,
            recorrente: false
        };

        if (tipo === 'receita') {
            await invoke('criar_transacao_payload', { payload: payload });
            showNotif('Receita registrada com sucesso!');
        } else if (tipo === 'despesa') {
            var recorrente = document.getElementById('recorrente').checked;
            payload.recorrente = recorrente ? true : false;

            await invoke('criar_transacao_payload', { payload: payload });

            if (recorrente) {
                var d = new Date(data);
                for (var i = 1; i < 12; i++) {
                    d.setMonth(d.getMonth() + 1);
                    var dataRec = d.toISOString().split('T')[0];
                    var payloadRec = Object.assign({}, payload, { data: dataRec, descricao: descricao + ' (recorrente)', recorrente: true });
                    await invoke('criar_transacao_payload', { payload: payloadRec });
                }
                showNotif('Despesa recorrente criada para 12 meses!');
            } else {
                showNotif('Despesa registrada com sucesso!');
            }
        } else if (tipo === 'cartao') {
            await invoke('criar_compra_cartao', {
                cartaoId: Number(cartaoId),
                categoriaId: categoriaId ? Number(categoriaId) : null,
                descricao: descricao,
                valor: valor,
                parcelas: parcelas,
                dataCompra: data
            });
            showNotif('Compra no cartão registrada (' + parcelas + 'x)!');
        }

        await carregarTudo();
        atualizarDashboard();
        closeModal('modalLancamento');
    } catch (err) {
        showNotif('Erro ao salvar: ' + err, 'error');
        closeModal('modalLancamento');
    }
}

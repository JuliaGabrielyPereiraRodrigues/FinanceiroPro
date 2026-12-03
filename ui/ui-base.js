// ==================== NAVEGAÇÃO, MODAIS E SELECTS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
function showPage(page, event) {
    var pages = document.querySelectorAll('.page');
    var buttons = document.querySelectorAll('.nav-btn');

    pages.forEach(function (p) { p.classList.remove('active'); });
    buttons.forEach(function (b) { b.classList.remove('active'); });

    var el = document.getElementById(page);
    if (el) el.classList.add('active');
    if (event && event.target) event.target.classList.add('active');

    if (page === 'extrato') carregarExtrato();
    if (page === 'faturas') listarFaturas();
    if (page === 'relatorios') {
        gerarRelatorioMensal();
        gerarGraficoMensal();
        gerarRelatorioAnual();
        gerarGraficoAnual();
    }

    // Re-renderiza icones dinamicos apos trocar de pagina
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        setTimeout(function () { window.lucide.createIcons(); }, 50);
    }
}


function showTab(tab, event) {
    var tabs = document.querySelectorAll('.tab');
    var contents = document.querySelectorAll('.tab-content');

    tabs.forEach(function (t) { t.classList.remove('active'); });
    contents.forEach(function (c) { c.classList.remove('active'); });

    if (event && event.target) event.target.classList.add('active');
    var content = document.getElementById('tab' + tab.charAt(0).toUpperCase() + tab.slice(1));
    if (content) content.classList.add('active');

    if (tab === 'mensal') {
        gerarGraficoMensal();
    } else if (tab === 'anual') {
        gerarGraficoAnual();
    }
}

// ==================== MODAL / NOTIFICAÇÃO ====================
function openModal(id) {
    var m = document.getElementById(id);
    if (m) m.classList.add('show');
}

function closeModal(id) {
    var modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('show');

    if (id === 'modalLancamento') {
        var form = document.getElementById('formLancamento');
        if (form) form.reset();
        var hoje = hojeLocal();
        var dataInput = document.getElementById('data');
        if (dataInput) dataInput.value = hoje;
        selecionarTipo('receita');
    }
    if (id === 'modalConta') {
        var nome = document.getElementById('nomeConta');
        var saldo = document.getElementById('saldoConta');
        if (nome) nome.value = '';
        if (saldo) saldo.value = '0';
    }
    if (id === 'modalCartao') {
        document.getElementById('editCartaoId').value = '';
        document.getElementById('tituloCartao').textContent = 'Novo Cartão';
        document.getElementById('nomeCartao').value = '';
        document.getElementById('limiteCartao').value = '';
        document.getElementById('fechamentoCartao').value = '';
        document.getElementById('vencimentoCartao').value = '';
    }
}

function showConfirmModal(title, message, onConfirm) {
    var modalId = 'modalConfirm';
    var modal = document.getElementById(modalId);
    if (!modal) {
        if (confirm(message)) onConfirm();
        return;
    }

    var titleElem = document.getElementById('confirmTitle');
    var msgElem = document.getElementById('confirmMessage');
    var btnOk = document.getElementById('confirmOk');
    var btnCancel = document.getElementById('confirmCancel');

    if (titleElem) titleElem.innerText = title || 'Confirmação';
    if (msgElem) msgElem.innerText = message || '';

    btnOk.replaceWith(btnOk.cloneNode(true));
    btnCancel.replaceWith(btnCancel.cloneNode(true));

    btnOk = document.getElementById('confirmOk');
    btnCancel = document.getElementById('confirmCancel');

    btnCancel.addEventListener('click', function () {
        closeModal(modalId);
    });

    btnOk.addEventListener('click', function () {
        closeModal(modalId);
        if (typeof onConfirm === 'function') onConfirm();
    });

    openModal(modalId);
}

function showNotif(msg, tipo) {
    if (tipo === void 0) tipo = 'success';
    var notif = document.createElement('div');
    notif.className = 'notif ' + tipo;
    notif.textContent = msg;
    document.body.appendChild(notif);
    setTimeout(function () { notif.remove(); }, 3000);
}

// ==================== POPULAR SELECTS ====================
function popularSelects() {
    function preencher(id, itens) {
        var select = document.getElementById(id);
        if (!select) return;
        select.innerHTML = '';
        var vazio = document.createElement('option');
        vazio.value = '';
        vazio.textContent = 'Selecione...';
        select.appendChild(vazio);
        itens.forEach(function (item) {
            var opt = document.createElement('option');
            opt.value = item.id;
            opt.textContent = item.nome;
            select.appendChild(opt);
        });
    }

    preencher('conta_id', contas);
    preencher('categoria_id', categorias);
    preencher('cartao_id', cartoes);
}

function popularFiltroMeses() {
    var select = document.getElementById('filtroMes');
    if (!select) return;

    var hoje = new Date();
    var meses = [];

    // Ultimos 12 meses
    for (var i = 0; i < 12; i++) {
        var ano = hoje.getFullYear();
        var mes = hoje.getMonth() - i;

        if (mes < 0) {
            ano--;
            mes += 12;
        }

        meses.push(ano + '-' + String(mes + 1).padStart(2, '0'));
    }

    // Inclui meses mais antigos que tenham transacoes registradas
    transacoes.forEach(function (t) {
        if (t.data) {
            var m = t.data.substring(0, 7);
            if (meses.indexOf(m) === -1) meses.push(m);
        }
    });

    meses.sort().reverse();

    select.innerHTML = '<option value="">Todos os Meses</option>';
    meses.forEach(function (valor) {
        var partes = valor.split('-');
        var data = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, 1);
        var mesLabel = data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        var opt = document.createElement('option');
        opt.value = valor;
        opt.textContent = mesLabel;
        select.appendChild(opt);
    });
}

// ==================== LANÇAMENTOS ====================
function selecionarTipo(tipo, event) {
    var botoes = document.querySelectorAll('.tipo-btn');
    botoes.forEach(function (b) {
        b.classList.remove('active');
        if (!event && b.getAttribute('data-tipo') === tipo) b.classList.add('active');
    });
    if (event && event.target) event.target.classList.add('active');

    var camposConta = document.getElementById('camposConta');
    var camposCategoria = document.getElementById('camposCategoria');
    var camposCartao = document.getElementById('camposCartao');
    var campoRecorrente = document.getElementById('campoRecorrente');
    var inputTipo = document.getElementById('tipoLancamento');
    if (inputTipo) inputTipo.value = tipo;

    if (tipo === 'receita' || tipo === 'despesa') {
        if (camposConta && !document.getElementById('conta_id')) {
            var contaSelectNovo = document.createElement('select');
            contaSelectNovo.id = 'conta_id';
            contaSelectNovo.name = 'conta_id';
            contaSelectNovo.required = true;
            camposConta.appendChild(contaSelectNovo);
            popularSelects();
        }
        var contaSelect = document.getElementById('conta_id');
        if (contaSelect) {
            contaSelect.removeAttribute('disabled');
            contaSelect.style.display = '';
        }
        if (camposConta) camposConta.style.display = 'block';
        if (camposCategoria) camposCategoria.style.display = 'block';
        if (camposCartao) camposCartao.style.display = 'none';
        if (campoRecorrente) campoRecorrente.style.display = (tipo === 'despesa' ? 'block' : 'none');
    } else if (tipo === 'cartao') {
        var contaSelect = document.getElementById('conta_id');
        if (contaSelect) {
            contaSelect.remove();
        }
        if (camposConta) camposConta.style.display = 'none';
        if (camposCategoria) camposCategoria.style.display = 'block';
        if (camposCartao) camposCartao.style.display = 'block';
        if (campoRecorrente) campoRecorrente.style.display = 'none';
    }
}

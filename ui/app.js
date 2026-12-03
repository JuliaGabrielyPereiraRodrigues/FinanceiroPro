// ==================== BOOTSTRAP (Tauri + carga inicial) ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
async function waitForTauri(maxAttempts = 100, interval = 200) {
    log('🔍 Aguardando Tauri...');
    log('Tentativas:', maxAttempts, 'Intervalo:', interval + 'ms');
    
    for (let i = 0; i < maxAttempts; i++) {
        if (window.__TAURI__?.core?.invoke) {
            log('✅ Tauri encontrado via __TAURI__.core.invoke');
            return window.__TAURI__.core.invoke;
        }
        if (window.__TAURI__?.invoke) {
            log('✅ Tauri encontrado via __TAURI__.invoke');
            return window.__TAURI__.invoke;
        }
        if (window.__TAURI_INVOKE__) {
            log('✅ Tauri encontrado via __TAURI_INVOKE__');
            return window.__TAURI_INVOKE__;
        }
        
        if (i % 10 === 0 && i > 0) {
            log(`⏳ Tentativa ${i}/${maxAttempts}...`);
        }
        
        await new Promise(resolve => setTimeout(resolve, interval));
    }
    
    console.error('❌ Tauri não foi encontrado!');
    throw new Error('Tauri não disponível após ' + maxAttempts + ' tentativas');
}

async function inicializarApp() {
    try {
        invoke = await waitForTauri();
        log('Sistema inicializado!');
        
        await carregarTudo();

        const loadingScreen = document.getElementById('loading-screen');
        if (loadingScreen) {
            loadingScreen.classList.add('hidden');
            setTimeout(() => loadingScreen.remove(), 500);
        }

        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }

        atualizarDashboard();
        gerarGraficoCategorias();
        gerarGraficoComparativo();
        
        // ADICIONAR ESTA LINHA:
        verificarVencimentos();
        
    } catch (erro) {
        log('Erro fatal:', erro);
        showNotif('Erro ao inicializar: ' + erro, 'error');
    }
}

// ==================== INICIALIZAÇÃO DOM ====================

document.addEventListener('DOMContentLoaded', function() {
    // Fecha modais com ESC (acessibilidade basica)
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.modal.show').forEach(function (m) {
            if (m.id) {
                closeModal(m.id);
            } else {
                m.remove();
            }
        });
    });

    var dataInput = document.getElementById('data');
    if (dataInput) dataInput.value = hojeLocal();
    
    inicializarApp();
});

// ==================== CARREGAR DADOS ====================

async function carregarTudo() {
    if (!invoke) {
        log('Invoke não disponível');
        return;
    }

    try {
        log('Carregando dados...');
        
        var resultados = await Promise.all([
            invoke('listar_contas'),
            invoke('listar_cartoes'),
            invoke('listar_categorias'),
            invoke('listar_transacoes'),
            invoke('listar_faturas')
        ]);

        contas = resultados[0] || [];
        cartoes = resultados[1] || [];
        categorias = resultados[2] || [];
        transacoes = resultados[3] || [];
        faturas = resultados[4] || [];

        log('Dados:', { 
            contas: contas.length, 
            cartoes: cartoes.length, 
            transacoes: transacoes.length 
        });

        popularSelects();
        popularFiltroMeses();
        atualizarDashboard();
        listarContas();
        listarCartoes();
        carregarExtrato();
        listarFaturas();
        gerarRelatorioMensal();
        gerarRelatorioAnual();
        
    } catch (err) {
        log('Erro:', err);
        showNotif('Erro ao carregar dados: ' + err, 'error');
    }
}

async function verificarVencimentos() {
    if (!invoke) return;
    try {
        var alertas = await invoke('verificar_vencimentos');
        if (alertas && alertas.length > 0) {
            alertas.forEach(function(alerta) {
                showNotif(alerta, 'warning');
            });
        }
    } catch (err) {
        // Silencioso
    }
}

async function criarBackup() {
    if (!invoke) return;
    try {
        var resultado = await invoke('criar_backup');
        showNotif(resultado, 'success');
    } catch (err) {
        showNotif('Erro ao criar backup: ' + err, 'error');
    }
}

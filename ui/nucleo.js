// ==================== ESTADO GLOBAL, LOG E UTILITÁRIOS ====================
// Script clássico: compartilha o escopo global com os demais arquivos de ui/.
const DEBUG = false;
function log(...args) {
    if (DEBUG) console.log(...args);
}

// ==================== VARIÁVEIS GLOBAIS ====================

let invoke = null;
let contas = [];
let cartoes = [];
let categorias = [];
let transacoes = [];
let faturas = [];
let chartCategorias = null;
let chartComparativo = null;

// ==================== UTILITÁRIOS ====================
// Implementação única em ui/calculos.js (testada em tests/calculos.test.js);
// estes nomes curtos são mantidos para o restante da interface.

function formatMoney(valor) {
    return Calculos.formatarMoeda(valor);
}

function formatDate(data) {
    return Calculos.formatarData(data);
}

// Escapa texto vindo do banco antes de injetar em HTML (evita XSS).
function esc(valor) {
    return Calculos.escaparHtml(valor);
}

// Data de hoje no fuso local (evita o deslocamento de dia do toISOString em UTC-3).
function hojeLocal() {
    return Calculos.dataParaTexto(new Date());
}

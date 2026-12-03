// Teste de integridade do frontend: confere a ordem dos scripts declarada em
// ui/index.html, garante que todos existem e executar tudo em um sandbox
// mínimo detecta declarações duplicadas e referências inexistentes no
// carregamento. Sem dependências: `node tests/integridade.test.js`.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const raiz = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(raiz, 'ui', 'index.html'), 'utf8');

const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((src) => !/^https?:/.test(src) && !src.startsWith('vendor/'));

const vendor = [...html.matchAll(/<script\s+src="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((src) => src.startsWith('vendor/'));

let passou = 0;
const falhas = [];

function teste(nome, fn) {
    try {
        fn();
        passou++;
        console.log('  ok   ' + nome);
    } catch (erro) {
        falhas.push({ nome: nome, erro: erro });
        console.log('  FALHA ' + nome + '\n        ' + erro.message.split('\n')[0]);
    }
}

const ler = (arquivo) => fs.readFileSync(path.join(raiz, 'ui', arquivo), 'utf8');

console.log('\nscripts');

teste('index.html carrega os scripts na ordem esperada', () => {
    assert.deepStrictEqual(scripts, [
        'calculos.js', 'nucleo.js', 'ui-base.js', 'dashboard.js', 'contas.js',
        'cartoes.js', 'lancamentos.js', 'extrato.js', 'faturas.js', 'relatorios.js', 'app.js',
    ]);
});

teste('todos os scripts declarados existem', () => {
    scripts.forEach((arquivo) => {
        assert.ok(fs.existsSync(path.join(raiz, 'ui', arquivo)), 'ausente: ' + arquivo);
    });
});

teste('as dependências de terceiros estão empacotadas localmente', () => {
    assert.deepStrictEqual(vendor, ['vendor/chart.umd.min.js', 'vendor/lucide.min.js']);
    vendor.forEach((arquivo) => {
        const p = path.join(raiz, 'ui', arquivo);
        assert.ok(fs.existsSync(p), 'ausente: ' + arquivo);
        assert.ok(fs.statSync(p).size > 10_000, 'arquivo vazio: ' + arquivo);
    });
    assert.strictEqual(/https?:\/\//.test(html), false, 'index.html não deve depender de CDN');
});

console.log('\ncarregamento');

const fonte = scripts.map(ler).join('\n;\n');

teste('os scripts concatenados formam um único escopo válido', () => {
    new vm.Script(fonte, { filename: 'ui-concatenado.js' });
});

teste('o carregamento não acessa nada além do esperado nem duplica declarações', () => {
    const sandbox = {
        console: console,
        Intl: Intl,
        Date: Date,
        Math: Math,
        setTimeout: setTimeout,
        document: {
            addEventListener: function () {},
            getElementById: function () { return null; },
            querySelector: function () { return null; },
            querySelectorAll: function () { return []; },
            body: { classList: { add() {}, remove() {} } },
        },
    };
    vm.createContext(sandbox);
    new vm.Script(fonte, { filename: 'ui-concatenado.js' }).runInContext(sandbox);

    ['formatMoney', 'formatDate', 'esc', 'hojeLocal', 'showPage', 'pagarFatura',
        'gerarRelatorioMensal', 'gerarGraficoAnual', 'Calculos'].forEach((nome) => {
        assert.notStrictEqual(sandbox[nome], undefined, 'faltando: ' + nome);
    });
});

console.log('\n' + passou + ' testes passaram, ' + falhas.length + ' falharam');
if (falhas.length) {
    falhas.forEach((f) => console.log('\n' + f.nome + '\n' + f.erro.stack));
    process.exit(1);
}

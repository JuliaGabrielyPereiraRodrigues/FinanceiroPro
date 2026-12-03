# FinançasPro

Aplicativo desktop para controle de finanças pessoais: contas, extrato, cartões de
crédito com faturas, relatórios e backup local. Roda 100% na máquina do usuário,
com os dados armazenados em um banco SQLite local.

> Projeto de portfólio. Não é um produto financeiro: não substitui controle
> contábil e não se conecta a bancos.

![Dashboard](docs/dashboard.png)

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Shell desktop | Tauri 1.5 |
| Backend | Rust 2021 (`rusqlite` 0.30, `chrono`, `serde`) |
| Banco de dados | SQLite embarcado |
| Frontend | HTML, CSS e JavaScript puro (sem framework/bundler) |
| Gráficos / ícones | Chart.js 4.4.1 e Lucide 0.462.0 (empacotados em `ui/vendor/`, funcionam offline) |

## Funcionalidades implementadas

- **Dashboard**: saldo total, receitas e despesas do dia, gastos por categoria e
  comparativo receitas × despesas.
- **Contas**: cadastro (corrente ou carteira) e listagem com saldo.
- **Extrato**: listagem de transações, filtro por mês e por tipo e exclusão
  (o saldo se ajusta automaticamente, pois é derivado).
- **Lançamentos**: receita, despesa, despesa recorrente (12 meses) e compra no
  cartão parcelada. Lançamentos com data futura entram no saldo na data certa.
- **Cartões**: cadastro, edição e exclusão; controle de limite usado/disponível
  com base nas faturas em aberto.
- **Faturas**: geradas a partir das compras do cartão, com pagamento total ou
  parcial debitando uma conta.
- **Relatórios**: resumo mensal e anual com gráficos.
- **Backup**: cópia do banco em `data/backups/` (botão na barra lateral).
- **Alertas**: avisos de faturas vencidas ou a vencer em até 3 dias.

## Como as faturas são calculadas

Compras no cartão são agrupadas pelo **mês de vencimento** da fatura:

1. Se o dia da compra for **maior** que o dia de fechamento do cartão, a compra
   entra na fatura do mês seguinte; caso contrário, na fatura do mês corrente.
2. Se o dia de vencimento for **menor** que o dia de fechamento, a fatura vence
   no mês seguinte ao de fechamento.
3. A fatura é **derivada** das compras — ela não é um registro independente.
   Excluir uma compra recalcula/remove a fatura correspondente; por isso não
   existe (e não deve existir) a ação "excluir fatura".

Essas regras ficam em `src-tauri/src/faturas.rs` e são cobertas por testes de
unidade (`cargo test`).

## Modelo de dados e invariantes

- `contas.saldo` guarda o **saldo inicial**; o saldo exibido é sempre
  `saldo inicial + receitas − despesas` das transações com data até hoje. Não
  existe rotina de "processar" lançamentos futuros: eles passam a contar
  sozinhos quando a data chega.
- **Dinheiro é gravado em centavos inteiros** (`i64`): somas, rateio de parcelas
  e comparações de pagamento são exatas. A conversão para reais acontece só na
  borda do backend (`src/dinheiro.rs`), então a interface continua em reais.
- `faturas` é derivada de `transacoes`; não há escrita independente nela.
- Operações que gravam em mais de uma tabela rodam em transação SQL (compra
  parcelada, pagamento de fatura, exclusão de compra).
- Migrações de schema usam `PRAGMA user_version`: a v1 converte o saldo legado
  para o modelo derivado e a v2 reconstrói as tabelas com valores em centavos.

## Estrutura do projeto

```
financeiro-pessoal-desktop/
├─ ui/                     # Frontend (HTML/CSS/JS)
│  ├─ index.html
│  ├─ calculos.js          # Cálculos e formatação puros (testados no Node)
│  ├─ nucleo.js            # Estado global, log e utilitários
│  ├─ ui-base.js           # Navegação, modais e selects
│  ├─ dashboard.js         # Dashboard e gráficos do dia
│  ├─ contas.js            # Contas
│  ├─ cartoes.js           # Cartões
│  ├─ lancamentos.js       # Lançamentos (receita, despesa, parcelamento)
│  ├─ extrato.js           # Extrato
│  ├─ faturas.js           # Faturas
│  ├─ relatorios.js        # Relatórios e gráficos
│  ├─ app.js               # Bootstrap (Tauri + carga inicial)
│  └─ styles.css
├─ tests/                  # Testes do frontend (Node puro, sem dependências)
│  ├─ calculos.test.js
│  └─ integridade.test.js
├─ src-tauri/              # Backend Rust + configuração do Tauri
│  ├─ src/main.rs          # Comandos Tauri (finos) e inicialização
│  ├─ src/dinheiro.rs      # Conversão reais <-> centavos + testes
│  ├─ src/faturas.rs       # Regras puras de cartão/fatura + testes de unidade
│  ├─ src/persistencia.rs  # Schema, recálculo de faturas e operações transacionais
│  ├─ Cargo.toml
│  └─ tauri.conf.json
├─ .github/workflows/ci.yml
├─ data/                   # Banco local (ignorado pelo Git)
└─ package.json
```

Os arquivos de `ui/` são **scripts clássicos** (sem bundler): compartilham o
escopo global e são carregados na ordem definida em `index.html`. Assim o app
roda direto no WebView, sem etapa de build no frontend.

## Pré-requisitos

- [Node.js](https://nodejs.org/) 18+
- [Rust](https://www.rust-lang.org/tools/install) (toolchain estável)
- Dependências de sistema do Tauri para o seu SO:
  <https://tauri.app/v1/guides/getting-started/prerequisites>
  (no Windows: WebView2 + Build Tools do Visual Studio com C++)

## Instalação e execução

```bash
# 1. Dependências do CLI do Tauri
npm install

# 2. Ambiente de desenvolvimento (abre a janela do app)
npm run dev

# 3. Build de release (gera instalador em src-tauri/target/release/bundle)
npm run build

# Testes de unidade do backend (26 testes: fatura, dinheiro, persistência e migrações)
cd src-tauri && cargo test

# Testes do frontend (19 testes: funções puras + integridade dos scripts)
npm run test:ui

# Tudo de uma vez
npm test
```

Na primeira execução, o banco `data/financas.db` é criado automaticamente com as
categorias padrão. Em modo de desenvolvimento, alguns registros de exemplo são
inseridos apenas se as tabelas estiverem vazias.

## Limitações conhecidas

Este projeto foi desenvolvido como estudo e **ainda não está pronto para uso
real**. As limitações abaixo são conscientes:

- **Cobertura de testes parcial**: 26 testes de backend (regras puras de fatura,
  conversão de dinheiro, operações em SQLite e migrações) e 19 testes de
  frontend (funções puras de cálculo e integridade dos scripts). Não existem
  testes de interface (DOM/cliques) nem testes de integração ponta a ponta.
- **Migrações mínimas**: existem as migrações v1 (saldo derivado) e v2
  (centavos), mas o schema ainda é criado com `CREATE TABLE IF NOT EXISTS` e não
  há um histórico de versões separado por arquivo.
- **Ícones de bundle**: existe apenas `icons/icon.ico`; builds para macOS
  precisam gerar `icon.icns` (`npx tauri icon <png>`).
- **Acessibilidade parcial**: modais têm `role="dialog"`, `aria-modal` e fecham
  com `ESC`, mas ainda não possuem *focus trap* nem `aria-labelledby`.

## Roadmap

- [x] Testes de unidade (Rust) para alocação de fatura, persistência e pagamento.
- [x] Saldo derivado com lançamentos futuros contabilizados na data e migração v1.
- [x] Frontend modularizado (`ui/` em arquivos por responsabilidade).
- [x] Testes das funções puras de cálculo da interface (Node, sem dependências).
- [x] Dinheiro em centavos inteiros (`i64`) no banco, com migração v2.
- [x] Empacotar Chart.js e Lucide localmente (funcionar offline).
- [ ] Migrar para Tauri 2.
- [ ] Testes de interface (DOM/cliques) e teste de integração ponta a ponta.

## Capturas de tela

| Extrato | Relatórios |
|---|---|
| ![Extrato](docs/extrato.png) | ![Relatórios](docs/relatorios.png) |

## Licença

MIT — veja [LICENSE](LICENSE).

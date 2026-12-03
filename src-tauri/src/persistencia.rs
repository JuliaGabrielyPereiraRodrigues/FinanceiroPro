//! Persistência: schema, recálculo de faturas e operações que gravam em mais
//! de uma tabela.
//!
//! Tudo aqui recebe uma `Connection` pronta, o que permite testar as regras
//! contra um banco SQLite em memória (`cargo test`), sem abrir a janela do app.

use rusqlite::{params, Connection};
use std::collections::BTreeMap;

use crate::dinheiro;
use crate::faturas::{add_months, agrupar_compras, datas_fatura, valores_parcelas, CartaoParams};

use chrono::NaiveDate;

/// Cria as tabelas, aplica migrações e cria as categorias padrão (idempotente).
///
/// Colunas monetárias são `INTEGER` em **centavos**: somas e rateios são exatos.
/// A conversão para reais acontece na borda (comandos Tauri).
pub fn aplicar_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS contas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            tipo TEXT NOT NULL,
            saldo INTEGER NOT NULL DEFAULT 0
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS categorias (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            tipo TEXT NOT NULL
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS cartoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            limite INTEGER NOT NULL DEFAULT 0,
            dia_fechamento INTEGER NOT NULL,
            dia_vencimento INTEGER NOT NULL
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS transacoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL,
            data TEXT NOT NULL,
            descricao TEXT NOT NULL,
            valor INTEGER NOT NULL,
            conta_id INTEGER,
            categoria_id INTEGER,
            cartao_id INTEGER,
            parcela_numero INTEGER,
            total_parcelas INTEGER,
            recorrente INTEGER DEFAULT 0,
            FOREIGN KEY (conta_id) REFERENCES contas (id),
            FOREIGN KEY (categoria_id) REFERENCES categorias (id),
            FOREIGN KEY (cartao_id) REFERENCES cartoes (id)
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS faturas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cartao_id INTEGER NOT NULL,
            mes_ref TEXT NOT NULL,
            data_fechamento TEXT NOT NULL,
            data_vencimento TEXT NOT NULL,
            valor_total INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'aberta',
            FOREIGN KEY (cartao_id) REFERENCES cartoes (id)
        )",
        [],
    )?;

    // ---- Migrações ----
    // v1: `contas.saldo` passa a significar saldo *inicial*; o saldo efetivo é
    // derivado das transações. Bancos antigos guardavam o saldo já movimentado,
    // então devolvemos o efeito das transações passadas para a coluna.
    let versao: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if versao < 1 {
        conn.execute(
            "UPDATE contas SET saldo = saldo - COALESCE((
                SELECT SUM(CASE WHEN t.tipo = 'receita' THEN t.valor ELSE -t.valor END)
                FROM transacoes t
                WHERE t.conta_id = contas.id AND t.data <= date('now')
            ), 0)",
            [],
        )?;
        conn.pragma_update(None, "user_version", 1)?;
    }

    // v2: dinheiro passa a ser gravado em centavos inteiros.
    if versao < 2 {
        if !coluna_inteira(conn, "contas", "saldo")? {
            migrar_para_centavos(conn)?;
        }
        conn.pragma_update(None, "user_version", 2)?;
    }

    // Índices criados depois das migrações: a v2 reconstrói as tabelas.
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_faturas_status ON faturas(status)",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_faturas_cartao ON faturas(cartao_id)",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_transacoes_data ON transacoes(data)",
        [],
    )?;

    let count: i64 = conn.query_row("SELECT COUNT(*) FROM categorias", [], |row| row.get(0))?;
    if count == 0 {
        let categorias = [
            ("Alimentação", "despesa"),
            ("Transporte", "despesa"),
            ("Saúde", "despesa"),
            ("Educação", "despesa"),
            ("Lazer", "despesa"),
            ("Moradia", "despesa"),
            ("Outros", "despesa"),
            ("Salário", "receita"),
            ("Freelance", "receita"),
            ("Investimentos", "receita"),
        ];
        for (nome, tipo) in categorias {
            conn.execute(
                "INSERT INTO categorias (nome, tipo) VALUES (?1, ?2)",
                params![nome, tipo],
            )?;
        }
    }

    Ok(())
}

/// Verifica se uma coluna foi declarada como `INTEGER` (ou seja, já em centavos).
fn coluna_inteira(conn: &Connection, tabela: &str, coluna: &str) -> rusqlite::Result<bool> {
    let tipo: String = conn.query_row(
        &format!(
            "SELECT type FROM pragma_table_info('{}') WHERE name = ?1",
            tabela
        ),
        params![coluna],
        |row| row.get(0),
    )?;
    Ok(tipo.trim().eq_ignore_ascii_case("INTEGER"))
}

/// Migração v2: reconstrói as tabelas com colunas monetárias `INTEGER` em
/// centavos, convertendo os valores antigos (reais) com `ROUND(x * 100)`.
///
/// SQLite não altera o tipo de uma coluna existente, então cada tabela é
/// recriada. As chaves estrangeiras ficam desligadas durante a troca.
fn migrar_para_centavos(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = OFF;
         BEGIN;
         CREATE TABLE contas_novo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            tipo TEXT NOT NULL,
            saldo INTEGER NOT NULL DEFAULT 0
         );
         INSERT INTO contas_novo (id, nome, tipo, saldo)
            SELECT id, nome, tipo, CAST(ROUND(saldo * 100) AS INTEGER) FROM contas;
         DROP TABLE contas;
         ALTER TABLE contas_novo RENAME TO contas;

         CREATE TABLE cartoes_novo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            limite INTEGER NOT NULL DEFAULT 0,
            dia_fechamento INTEGER NOT NULL,
            dia_vencimento INTEGER NOT NULL
         );
         INSERT INTO cartoes_novo (id, nome, limite, dia_fechamento, dia_vencimento)
            SELECT id, nome, CAST(ROUND(limite * 100) AS INTEGER), dia_fechamento, dia_vencimento FROM cartoes;
         DROP TABLE cartoes;
         ALTER TABLE cartoes_novo RENAME TO cartoes;

         CREATE TABLE transacoes_novo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL,
            data TEXT NOT NULL,
            descricao TEXT NOT NULL,
            valor INTEGER NOT NULL,
            conta_id INTEGER,
            categoria_id INTEGER,
            cartao_id INTEGER,
            parcela_numero INTEGER,
            total_parcelas INTEGER,
            recorrente INTEGER DEFAULT 0,
            FOREIGN KEY (conta_id) REFERENCES contas (id),
            FOREIGN KEY (categoria_id) REFERENCES categorias (id),
            FOREIGN KEY (cartao_id) REFERENCES cartoes (id)
         );
         INSERT INTO transacoes_novo (id, tipo, data, descricao, valor, conta_id, categoria_id,
                                      cartao_id, parcela_numero, total_parcelas, recorrente)
            SELECT id, tipo, data, descricao, CAST(ROUND(valor * 100) AS INTEGER), conta_id,
                   categoria_id, cartao_id, parcela_numero, total_parcelas, recorrente
            FROM transacoes;
         DROP TABLE transacoes;
         ALTER TABLE transacoes_novo RENAME TO transacoes;

         CREATE TABLE faturas_novo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cartao_id INTEGER NOT NULL,
            mes_ref TEXT NOT NULL,
            data_fechamento TEXT NOT NULL,
            data_vencimento TEXT NOT NULL,
            valor_total INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'aberta',
            FOREIGN KEY (cartao_id) REFERENCES cartoes (id)
         );
         INSERT INTO faturas_novo (id, cartao_id, mes_ref, data_fechamento, data_vencimento, valor_total, status)
            SELECT id, cartao_id, mes_ref, data_fechamento, data_vencimento,
                   CAST(ROUND(valor_total * 100) AS INTEGER), status
            FROM faturas;
         DROP TABLE faturas;
         ALTER TABLE faturas_novo RENAME TO faturas;

         COMMIT;
         PRAGMA foreign_keys = ON;",
    )
}

/// Dados de demonstração; usados apenas em modo de desenvolvimento.
pub fn semear_dados_exemplo(conn: &Connection) -> rusqlite::Result<()> {
    let conta_count: i64 = conn.query_row("SELECT COUNT(*) FROM contas", [], |row| row.get(0))?;
    if conta_count == 0 {
        conn.execute(
            "INSERT INTO contas (nome, tipo, saldo) VALUES (?1, ?2, ?3)",
            params!["Conta Exemplo", "corrente", dinheiro::centavos(1000.0)],
        )?;
    }

    let trans_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM transacoes", [], |row| row.get(0))?;
    if trans_count == 0 {
        let cat_id: i64 = conn
            .query_row(
                "SELECT id FROM categorias WHERE tipo = 'receita' LIMIT 1",
                [],
                |row| row.get(0),
            )
            .unwrap_or(8);
        let conta_id: i64 = conn
            .query_row("SELECT id FROM contas LIMIT 1", [], |row| row.get(0))
            .unwrap_or(1);
        conn.execute(
            "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, categoria_id, recorrente) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params!["receita", "2025-11-15", "Salário Exemplo", dinheiro::centavos(1000.0), conta_id, cat_id, 0],
        )?;
    }

    Ok(())
}

/// Total já pago de uma fatura, identificada por cartão + mês de referência.
///
/// O filtro por cartão é essencial: o pagamento de um cartão não pode abater a
/// fatura de outro cartão que tenha o mesmo mês.
pub fn total_pago_fatura(conn: &Connection, cartao_id: i64, mes_ref: &str) -> f64 {
    let pago_centavos: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(valor), 0) FROM transacoes
         WHERE tipo = 'despesa'
           AND cartao_id = ?1
           AND descricao LIKE '%Pagamento de Fatura%'
           AND descricao LIKE ?2",
            params![cartao_id, format!("%{}%", mes_ref)],
            |row| row.get(0),
        )
        .unwrap_or(0);
    dinheiro::reais(pago_centavos)
}

/// Recalcula todas as faturas de um cartão a partir das compras registradas.
///
/// A fatura é derivada: cada mês com compras ganha/atualiza uma linha, e
/// faturas sem compras são removidas.
pub fn atualizar_faturas_cartao(conn: &Connection, cartao_id: i64) -> rusqlite::Result<()> {
    let (dia_fechamento, dia_vencimento): (i64, i64) = conn.query_row(
        "SELECT dia_fechamento, dia_vencimento FROM cartoes WHERE id = ?1",
        params![cartao_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let cartao = CartaoParams {
        dia_fechamento,
        dia_vencimento,
    };

    let mut stmt = conn
        .prepare("SELECT data, valor FROM transacoes WHERE cartao_id = ?1 AND tipo = 'cartao'")?;
    let compras: Vec<(String, i64)> = stmt
        .query_map(params![cartao_id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>, _>>()?;

    // Datas inválidas são ignoradas em vez de derrubar o recálculo.
    let compras_data: Vec<(NaiveDate, i64)> = compras
        .iter()
        .filter_map(|(data_str, valor)| {
            NaiveDate::parse_from_str(data_str, "%Y-%m-%d")
                .ok()
                .map(|d| (d, *valor))
        })
        .collect();

    let por_fatura: BTreeMap<String, i64> = agrupar_compras(&compras_data, &cartao);

    for (mes_ref, valor_total) in por_fatura.iter() {
        let (data_fechamento, data_vencimento) = match datas_fatura(mes_ref, &cartao) {
            Some(datas) => datas,
            None => continue,
        };

        let data_fech_str = data_fechamento.format("%Y-%m-%d").to_string();
        let data_venc_str = data_vencimento.format("%Y-%m-%d").to_string();

        let existe: i64 = conn.query_row(
            "SELECT COUNT(*) FROM faturas WHERE cartao_id = ?1 AND mes_ref = ?2",
            params![cartao_id, mes_ref],
            |row| row.get(0),
        )?;

        if existe > 0 {
            conn.execute(
                "UPDATE faturas SET data_fechamento = ?1, data_vencimento = ?2, valor_total = ?3
                 WHERE cartao_id = ?4 AND mes_ref = ?5",
                params![
                    data_fech_str,
                    data_venc_str,
                    *valor_total,
                    cartao_id,
                    mes_ref
                ],
            )?;
        } else {
            conn.execute(
                "INSERT INTO faturas (cartao_id, mes_ref, data_fechamento, data_vencimento, valor_total, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'aberta')",
                params![cartao_id, mes_ref, data_fech_str, data_venc_str, *valor_total],
            )?;
        }
    }

    // Faturas cujo mês não tem mais compras deixam de existir. As já pagas são
    // preservadas como histórico do pagamento.
    let existentes: Vec<(i64, String, String)> = {
        let mut stmt =
            conn.prepare("SELECT id, mes_ref, status FROM faturas WHERE cartao_id = ?1")?;
        let linhas = stmt
            .query_map(params![cartao_id], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?
            .collect::<rusqlite::Result<Vec<_>, _>>()?;
        linhas
    };

    for (id, mes_ref, status) in existentes {
        if status != "paga" && !por_fatura.contains_key(&mes_ref) {
            conn.execute("DELETE FROM faturas WHERE id = ?1", params![id])?;
        }
    }

    Ok(())
}

/// Registra uma compra no cartão, dividida em parcelas mensais.
///
/// Grava todas as parcelas e recalcula as faturas na mesma transação: se algo
/// falhar, nenhuma parcela fica órfã.
pub fn registrar_compra(
    conn: &mut Connection,
    cartao_id: i64,
    categoria_id: Option<i64>,
    descricao: &str,
    valor: f64,
    parcelas: i64,
    data_compra: &str,
) -> Result<String, String> {
    if parcelas < 1 || parcelas > 48 {
        return Err("Número de parcelas deve estar entre 1 e 48.".to_string());
    }
    if !(valor > 0.0) || !valor.is_finite() || dinheiro::centavos(valor) <= 0 {
        return Err("O valor da compra deve ser maior que zero.".to_string());
    }
    if descricao.trim().is_empty() {
        return Err("A descrição é obrigatória.".to_string());
    }

    let data_base = NaiveDate::parse_from_str(data_compra, "%Y-%m-%d")
        .map_err(|_| "Data de compra inválida".to_string())?;

    let valores = valores_parcelas(dinheiro::centavos(valor), parcelas);

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    for i in 1..=parcelas {
        let data_parcela = add_months(data_base, (i - 1) as u32)
            .ok_or_else(|| "Erro ao calcular data da parcela".to_string())?
            .format("%Y-%m-%d")
            .to_string();

        tx.execute(
            "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, categoria_id, cartao_id, parcela_numero, total_parcelas, recorrente)
             VALUES ('cartao', ?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, 0)",
            params![data_parcela, descricao, valores[(i - 1) as usize], categoria_id, cartao_id, i, parcelas],
        )
        .map_err(|e| e.to_string())?;
    }

    atualizar_faturas_cartao(&tx, cartao_id).map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(format!("Compra registrada em {} parcelas!", parcelas))
}

/// Paga (total ou parcialmente) uma fatura, debitando uma conta.
///
/// Débito, transação e status são gravados atomicamente.
pub fn pagar_fatura(
    conn: &mut Connection,
    fatura_id: i64,
    conta_id: i64,
    valor_pago: f64,
) -> Result<String, String> {
    let (cartao_id, mes_ref, valor_total_centavos, status): (i64, String, i64, String) = conn
        .query_row(
            "SELECT cartao_id, mes_ref, valor_total, status FROM faturas WHERE id = ?1",
            params![fatura_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(|e| format!("Fatura não encontrada: {}", e))?;

    if status == "paga" {
        return Err("Esta fatura já foi paga!".to_string());
    }
    if !(valor_pago > 0.0) || !valor_pago.is_finite() || dinheiro::centavos(valor_pago) <= 0 {
        return Err("O valor do pagamento deve ser maior que zero.".to_string());
    }

    let saldo_centavos = dinheiro::centavos(
        saldo_conta(conn, conta_id).map_err(|e| format!("Conta não encontrada: {}", e))?,
    );

    let valor_pago_centavos = dinheiro::centavos(valor_pago);
    let ja_pago_centavos = dinheiro::centavos(total_pago_fatura(conn, cartao_id, &mes_ref));

    if ja_pago_centavos + valor_pago_centavos > valor_total_centavos {
        return Err(format!(
            "Pagamento excede o restante da fatura (já pago: R$ {:.2}).",
            dinheiro::reais(ja_pago_centavos)
        ));
    }
    if saldo_centavos < valor_pago_centavos {
        return Err("Saldo insuficiente na conta!".to_string());
    }

    let data_hoje: String = conn
        .query_row("SELECT date('now')", [], |row| row.get(0))
        .unwrap_or_else(|_| "2024-01-01".to_string());
    let descricao = format!("Pagamento de Fatura - {}", mes_ref);
    let quita = ja_pago_centavos + valor_pago_centavos == valor_total_centavos;

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, categoria_id, cartao_id, parcela_numero, total_parcelas, recorrente)
         VALUES ('despesa', ?1, ?2, ?3, ?4, NULL, ?5, NULL, NULL, 0)",
        params![data_hoje, descricao, valor_pago_centavos, conta_id, cartao_id],
    )
    .map_err(|e| e.to_string())?;

    if quita {
        tx.execute(
            "UPDATE faturas SET status = 'paga' WHERE id = ?1",
            params![fatura_id],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;

    if quita {
        Ok(format!(
            "Fatura paga integralmente! Valor: R$ {:.2}",
            valor_pago
        ))
    } else {
        Ok(format!(
            "Pagamento parcial realizado! Valor: R$ {:.2}. Fatura continua em aberto.",
            valor_pago
        ))
    }
}

/// Expressão SQL do saldo efetivo de uma conta (coluna `c` = alias de contas).
///
/// `contas.saldo` é o **saldo inicial**; o saldo atual é derivado das
/// transações já ocorridas. Lançamentos com data futura não entram no cálculo
/// até a data chegar, sem precisar de rotina de processamento.
const SQL_SALDO_EFETIVO: &str = "c.saldo + COALESCE((
        SELECT SUM(CASE WHEN t.tipo = 'receita' THEN t.valor ELSE -t.valor END)
        FROM transacoes t
        WHERE t.conta_id = c.id AND t.data <= date('now')
    ), 0)";

/// Saldo efetivo (inicial + transações já ocorridas) de uma conta, em reais.
pub fn saldo_conta(conn: &Connection, conta_id: i64) -> rusqlite::Result<f64> {
    let sql = format!("SELECT {} FROM contas c WHERE c.id = ?1", SQL_SALDO_EFETIVO);
    let centavos: i64 = conn.query_row(&sql, params![conta_id], |row| row.get(0))?;
    Ok(dinheiro::reais(centavos))
}

/// Contas com o saldo efetivo já calculado: `(id, nome, tipo, saldo em reais)`.
pub fn listar_contas_saldos(
    conn: &Connection,
) -> rusqlite::Result<Vec<(i64, String, String, f64)>> {
    let sql = format!(
        "SELECT c.id, c.nome, c.tipo, {} FROM contas c ORDER BY c.id",
        SQL_SALDO_EFETIVO
    );
    let mut stmt = conn.prepare(&sql)?;
    let linhas = stmt
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                dinheiro::reais(row.get::<_, i64>(3)?),
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>, _>>()?;
    Ok(linhas)
}

/// Registra uma receita ou despesa. O saldo não é gravado: ele é derivado.
pub fn registrar_transacao(
    conn: &Connection,
    tipo: &str,
    data: &str,
    descricao: &str,
    valor: f64,
    conta_id: Option<i64>,
    categoria_id: Option<i64>,
    recorrente: bool,
) -> Result<String, String> {
    if tipo != "receita" && tipo != "despesa" {
        return Err("Tipo de transação inválido.".to_string());
    }
    if descricao.trim().is_empty() {
        return Err("A descrição é obrigatória.".to_string());
    }
    if !(valor > 0.0) || !valor.is_finite() || dinheiro::centavos(valor) <= 0 {
        return Err("O valor deve ser um número maior que zero.".to_string());
    }
    if NaiveDate::parse_from_str(data, "%Y-%m-%d").is_err() {
        return Err("Data inválida (use o formato AAAA-MM-DD).".to_string());
    }
    if conta_id.is_none() {
        return Err("Conta é obrigatória para receitas e despesas.".to_string());
    }

    conn.execute(
        "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, categoria_id, cartao_id, parcela_numero, total_parcelas, recorrente)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, NULL, ?7)",
        params![
            tipo,
            data,
            descricao,
            dinheiro::centavos(valor),
            conta_id,
            categoria_id,
            if recorrente { 1 } else { 0 }
        ],
    )
    .map_err(|e| format!("Erro ao inserir transação: {}", e))?;

    Ok("Transação criada com sucesso!".to_string())
}

/// Exclui uma transação. Se for compra de cartão, recalcula as faturas.
///
/// Não há reversão manual de saldo: como o saldo é derivado, remover a
/// transação já corrige o saldo da conta.
pub fn excluir_transacao(conn: &mut Connection, id: i64) -> Result<String, String> {
    let registro: Option<(String, Option<i64>)> = conn
        .query_row(
            "SELECT tipo, cartao_id FROM transacoes WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .ok();

    let (tipo, cartao_id) = match registro {
        Some(r) => r,
        None => return Err("Transação não encontrada.".to_string()),
    };

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute("DELETE FROM transacoes WHERE id = ?1", params![id])
        .map_err(|e| format!("Erro ao excluir transação: {}", e))?;

    let removeu_fatura = if tipo == "cartao" {
        if let Some(cartao) = cartao_id {
            atualizar_faturas_cartao(&tx, cartao)
                .map_err(|e| format!("Erro ao atualizar faturas: {}", e))?;
            true
        } else {
            false
        }
    } else {
        false
    };

    tx.commit().map_err(|e| e.to_string())?;

    if removeu_fatura {
        Ok("Transação excluída e faturas atualizadas!".to_string())
    } else {
        Ok("Transação excluída com sucesso!".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn banco() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        aplicar_schema(&conn).unwrap();
        conn
    }

    fn criar_cartao(conn: &Connection, fechamento: i64, vencimento: i64) -> i64 {
        conn.execute(
            "INSERT INTO cartoes (nome, limite, dia_fechamento, dia_vencimento) VALUES ('Teste', 500000, ?1, ?2)",
            params![fechamento, vencimento],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn criar_conta(conn: &Connection, saldo: f64) -> i64 {
        conn.execute(
            "INSERT INTO contas (nome, tipo, saldo) VALUES ('Corrente', 'corrente', ?1)",
            params![dinheiro::centavos(saldo)],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn fatura(conn: &Connection, cartao_id: i64) -> (i64, i64, String) {
        conn.query_row(
            "SELECT id, valor_total, status FROM faturas WHERE cartao_id = ?1 ORDER BY mes_ref LIMIT 1",
            params![cartao_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap()
    }

    fn saldo(conn: &Connection, conta_id: i64) -> f64 {
        saldo_conta(conn, conta_id).unwrap()
    }

    #[test]
    fn schema_cria_categorias_padrao_uma_vez() {
        let conn = banco();
        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM categorias", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n, 10);
        aplicar_schema(&conn).unwrap();
        let n2: i64 = conn
            .query_row("SELECT COUNT(*) FROM categorias", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n2, 10);
    }

    #[test]
    fn compra_parcelada_soma_o_total_e_cria_uma_fatura_por_mes() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);

        registrar_compra(&mut conn, cartao, None, "Notebook", 1200.0, 3, "2025-11-03").unwrap();

        let soma: i64 = conn
            .query_row(
                "SELECT SUM(valor) FROM transacoes WHERE cartao_id = ?1",
                params![cartao],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(soma, 120_000);

        let faturas: i64 = conn
            .query_row("SELECT COUNT(*) FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(faturas, 3);
    }

    #[test]
    fn compra_depois_do_fechamento_entra_no_mes_seguinte() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);

        registrar_compra(&mut conn, cartao, None, "Compra", 100.0, 1, "2025-11-06").unwrap();

        let mes_ref: String = conn
            .query_row(
                "SELECT mes_ref FROM faturas WHERE cartao_id = ?1",
                params![cartao],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(mes_ref, "2025-12");
    }

    #[test]
    fn pagamento_parcial_nao_quita_e_debita_a_conta() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);
        let conta = criar_conta(&conn, 1000.0);
        registrar_compra(&mut conn, cartao, None, "TV", 500.0, 1, "2025-11-03").unwrap();

        let (id, _, _) = fatura(&conn, cartao);
        pagar_fatura(&mut conn, id, conta, 200.0).unwrap();

        assert!((saldo(&conn, conta) - 800.0).abs() < 1e-9);
        let (_, _, status) = fatura(&conn, cartao);
        assert_eq!(status, "aberta");
        assert!((total_pago_fatura(&conn, cartao, "2025-11") - 200.0).abs() < 1e-9);
    }

    #[test]
    fn pagamentos_parciais_sucessivos_quitam_a_fatura() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);
        let conta = criar_conta(&conn, 1000.0);
        registrar_compra(&mut conn, cartao, None, "TV", 500.0, 1, "2025-11-03").unwrap();

        let (id, _, _) = fatura(&conn, cartao);
        pagar_fatura(&mut conn, id, conta, 200.0).unwrap();
        pagar_fatura(&mut conn, id, conta, 300.0).unwrap();

        let (_, _, status) = fatura(&conn, cartao);
        assert_eq!(status, "paga");
        assert!((saldo(&conn, conta) - 500.0).abs() < 1e-9);
    }

    #[test]
    fn pagamento_maior_que_o_restante_e_rejeitado_sem_efeitos() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);
        let conta = criar_conta(&conn, 1000.0);
        registrar_compra(&mut conn, cartao, None, "TV", 500.0, 1, "2025-11-03").unwrap();

        let (id, _, _) = fatura(&conn, cartao);
        let erro = pagar_fatura(&mut conn, id, conta, 600.0).unwrap_err();
        assert!(erro.contains("excede"));

        // Nada foi debitado nem gravado.
        assert!((saldo(&conn, conta) - 1000.0).abs() < 1e-9);
        assert!((total_pago_fatura(&conn, cartao, "2025-11")).abs() < 1e-9);
    }

    #[test]
    fn saldo_insuficiente_e_rejeitado() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);
        let conta = criar_conta(&conn, 100.0);
        registrar_compra(&mut conn, cartao, None, "TV", 500.0, 1, "2025-11-03").unwrap();

        let (id, _, _) = fatura(&conn, cartao);
        let erro = pagar_fatura(&mut conn, id, conta, 200.0).unwrap_err();
        assert!(erro.contains("Saldo insuficiente"));
        assert!((saldo(&conn, conta) - 100.0).abs() < 1e-9);
    }

    #[test]
    fn pagamento_de_um_cartao_nao_abate_a_fatura_de_outro() {
        let mut conn = banco();
        let cartao_a = criar_cartao(&conn, 5, 10);
        let cartao_b = criar_cartao(&conn, 5, 10);
        let conta = criar_conta(&conn, 2000.0);

        registrar_compra(&mut conn, cartao_a, None, "A", 300.0, 1, "2025-11-03").unwrap();
        registrar_compra(&mut conn, cartao_b, None, "B", 400.0, 1, "2025-11-03").unwrap();

        let (fatura_a, _, _) = fatura(&conn, cartao_a);
        pagar_fatura(&mut conn, fatura_a, conta, 300.0).unwrap();

        assert!((total_pago_fatura(&conn, cartao_a, "2025-11") - 300.0).abs() < 1e-9);
        assert!((total_pago_fatura(&conn, cartao_b, "2025-11")).abs() < 1e-9);

        // A fatura do cartão B continua em aberto e com valor cheio.
        let (_, total_b, status_b) = fatura(&conn, cartao_b);
        assert_eq!(total_b, 40_000);
        assert_eq!(status_b, "aberta");
    }

    #[test]
    fn excluir_compra_recalcula_e_remove_faturas_vazias() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);
        registrar_compra(&mut conn, cartao, None, "Compra", 300.0, 3, "2025-11-03").unwrap();

        let n_antes: i64 = conn
            .query_row("SELECT COUNT(*) FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n_antes, 3);

        // Remove a primeira parcela (mês 2025-11).
        conn.execute(
            "DELETE FROM transacoes WHERE id = (SELECT id FROM transacoes ORDER BY data LIMIT 1)",
            [],
        )
        .unwrap();
        atualizar_faturas_cartao(&conn, cartao).unwrap();

        let n_depois: i64 = conn
            .query_row("SELECT COUNT(*) FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n_depois, 2);

        // Removendo todas as compras, nenhuma fatura em aberto permanece.
        conn.execute("DELETE FROM transacoes", []).unwrap();
        atualizar_faturas_cartao(&conn, cartao).unwrap();
        let n_final: i64 = conn
            .query_row("SELECT COUNT(*) FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n_final, 0);
    }

    #[test]
    fn compra_invalida_nao_grava_nada() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);

        assert!(registrar_compra(&mut conn, cartao, None, "X", 0.0, 1, "2025-11-03").is_err());
        assert!(registrar_compra(&mut conn, cartao, None, "X", 10.0, 0, "2025-11-03").is_err());
        assert!(registrar_compra(&mut conn, cartao, None, "X", 10.0, 1, "03/11/2025").is_err());
        assert!(registrar_compra(&mut conn, cartao, None, "  ", 10.0, 1, "2025-11-03").is_err());

        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM transacoes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    fn datas(conn: &Connection) -> (String, String) {
        let hoje: String = conn
            .query_row("SELECT date('now')", [], |row| row.get(0))
            .unwrap();
        let futuro: String = conn
            .query_row("SELECT date('now', '+10 days')", [], |row| row.get(0))
            .unwrap();
        (hoje, futuro)
    }

    #[test]
    fn saldo_e_derivado_e_ignora_lancamentos_futuros() {
        let conn = banco();
        let conta = criar_conta(&conn, 1000.0);
        let (hoje, futuro) = datas(&conn);

        registrar_transacao(
            &conn,
            "receita",
            &hoje,
            "Salário",
            200.0,
            Some(conta),
            None,
            false,
        )
        .unwrap();
        registrar_transacao(
            &conn,
            "despesa",
            &hoje,
            "Mercado",
            50.0,
            Some(conta),
            None,
            false,
        )
        .unwrap();
        assert!((saldo(&conn, conta) - 1150.0).abs() < 1e-9);

        // Lançamentos futuros existem, mas ainda não afetam o saldo.
        registrar_transacao(
            &conn,
            "despesa",
            &futuro,
            "Conta futura",
            300.0,
            Some(conta),
            None,
            false,
        )
        .unwrap();
        registrar_transacao(
            &conn,
            "receita",
            &futuro,
            "Receita futura",
            400.0,
            Some(conta),
            None,
            false,
        )
        .unwrap();
        assert!((saldo(&conn, conta) - 1150.0).abs() < 1e-9);

        let contas = listar_contas_saldos(&conn).unwrap();
        assert_eq!(contas.len(), 1);
        assert!((contas[0].3 - 1150.0).abs() < 1e-9);
    }

    #[test]
    fn excluir_transacao_recalcula_o_saldo_derivado() {
        let mut conn = banco();
        let conta = criar_conta(&conn, 1000.0);
        let (hoje, _) = datas(&conn);

        registrar_transacao(
            &conn,
            "despesa",
            &hoje,
            "Mercado",
            50.0,
            Some(conta),
            None,
            false,
        )
        .unwrap();
        assert!((saldo(&conn, conta) - 950.0).abs() < 1e-9);

        let id: i64 = conn
            .query_row(
                "SELECT id FROM transacoes ORDER BY id DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        excluir_transacao(&mut conn, id).unwrap();

        assert!((saldo(&conn, conta) - 1000.0).abs() < 1e-9);
        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM transacoes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn registrar_transacao_invalida_nao_grava() {
        let conn = banco();
        let conta = criar_conta(&conn, 0.0);
        let (hoje, _) = datas(&conn);

        assert!(registrar_transacao(
            &conn,
            "transferencia",
            &hoje,
            "X",
            10.0,
            Some(conta),
            None,
            false
        )
        .is_err());
        assert!(registrar_transacao(
            &conn,
            "despesa",
            &hoje,
            "  ",
            10.0,
            Some(conta),
            None,
            false
        )
        .is_err());
        assert!(
            registrar_transacao(&conn, "despesa", &hoje, "X", -1.0, Some(conta), None, false)
                .is_err()
        );
        assert!(registrar_transacao(
            &conn,
            "despesa",
            "ontem",
            "X",
            10.0,
            Some(conta),
            None,
            false
        )
        .is_err());
        assert!(
            registrar_transacao(&conn, "despesa", &hoje, "X", 10.0, None, None, false).is_err()
        );

        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM transacoes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    /// Recria o schema anterior às migrações (colunas monetárias `REAL`).
    fn banco_legado(conn: &Connection) {
        conn.execute_batch(
            "CREATE TABLE contas (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL,
                tipo TEXT NOT NULL,
                saldo REAL NOT NULL DEFAULT 0
             );
             CREATE TABLE categorias (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL,
                tipo TEXT NOT NULL
             );
             CREATE TABLE cartoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL,
                limite REAL NOT NULL DEFAULT 0,
                dia_fechamento INTEGER NOT NULL,
                dia_vencimento INTEGER NOT NULL
             );
             CREATE TABLE transacoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tipo TEXT NOT NULL,
                data TEXT NOT NULL,
                descricao TEXT NOT NULL,
                valor REAL NOT NULL,
                conta_id INTEGER,
                categoria_id INTEGER,
                cartao_id INTEGER,
                parcela_numero INTEGER,
                total_parcelas INTEGER,
                recorrente INTEGER DEFAULT 0
             );
             CREATE TABLE faturas (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                cartao_id INTEGER NOT NULL,
                mes_ref TEXT NOT NULL,
                data_fechamento TEXT NOT NULL,
                data_vencimento TEXT NOT NULL,
                valor_total REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'aberta'
             );",
        )
        .unwrap();
    }

    #[test]
    fn migracoes_convertem_banco_antigo_em_reais_para_centavos() {
        let conn = Connection::open_in_memory().unwrap();
        banco_legado(&conn);
        let (hoje, _) = datas(&conn);

        // Banco antigo: saldo já movimentado, pagamento parcial e fatura em reais.
        conn.execute(
            "INSERT INTO contas (nome, tipo, saldo) VALUES ('Antiga', 'corrente', 1050.0)",
            [],
        )
        .unwrap();
        let conta = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, recorrente) VALUES ('receita', ?1, 'R', 100.0, ?2, 0)",
            params![hoje, conta],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transacoes (tipo, data, descricao, valor, conta_id, recorrente) VALUES ('despesa', ?1, 'D', 50.0, ?2, 0)",
            params![hoje, conta],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cartoes (nome, limite, dia_fechamento, dia_vencimento) VALUES ('Antigo', 5000.0, 5, 10)",
            [],
        )
        .unwrap();
        let cartao = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO transacoes (tipo, data, descricao, valor, cartao_id, recorrente) VALUES ('cartao', ?1, 'Compra', 300.37, ?2, 0)",
            params![hoje, cartao],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO faturas (cartao_id, mes_ref, data_fechamento, data_vencimento, valor_total)
             VALUES (?1, '2025-11', '2025-11-05', '2025-11-10', 300.37)",
            params![cartao],
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 0).unwrap();

        aplicar_schema(&conn).unwrap();

        // v1: saldo volta a ser inicial. v2: tudo passa a centavos.
        let inicial: i64 = conn
            .query_row(
                "SELECT saldo FROM contas WHERE id = ?1",
                params![conta],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(inicial, 100_000);
        assert_eq!(saldo_conta(&conn, conta).unwrap(), 1050.0);

        let limite: i64 = conn
            .query_row(
                "SELECT limite FROM cartoes WHERE id = ?1",
                params![cartao],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(limite, 500_000);

        let compra: i64 = conn
            .query_row(
                "SELECT valor FROM transacoes WHERE tipo = 'cartao'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(compra, 30_037);

        let fatura: i64 = conn
            .query_row("SELECT valor_total FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(fatura, 30_037);

        assert!(coluna_inteira(&conn, "contas", "saldo").unwrap());
        assert!(coluna_inteira(&conn, "transacoes", "valor").unwrap());

        // Idempotente: rodar de novo não altera mais nada.
        aplicar_schema(&conn).unwrap();
        let inicial2: i64 = conn
            .query_row(
                "SELECT saldo FROM contas WHERE id = ?1",
                params![conta],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(inicial2, 100_000);
    }

    #[test]
    fn arredondamento_de_parcelas_nao_perde_centavos() {
        let mut conn = banco();
        let cartao = criar_cartao(&conn, 5, 10);

        // 1000,00 em 3x: 333,33 + 333,33 + 333,34 (soma exata).
        registrar_compra(&mut conn, cartao, None, "Compra", 1000.0, 3, "2025-11-03").unwrap();

        let parcelas: Vec<i64> = {
            let mut stmt = conn
                .prepare("SELECT valor FROM transacoes WHERE cartao_id = ?1 ORDER BY data")
                .unwrap();
            let linhas = stmt
                .query_map(params![cartao], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            linhas
        };
        assert_eq!(parcelas, vec![33_333, 33_333, 33_334]);

        let total: i64 = conn
            .query_row("SELECT SUM(valor_total) FROM faturas", [], |row| row.get(0))
            .unwrap();
        assert_eq!(total, 100_000);
    }
}

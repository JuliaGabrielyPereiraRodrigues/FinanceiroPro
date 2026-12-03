#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use chrono::Datelike;
use chrono::Local;
use chrono::NaiveDate;
use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Mutex;
use tauri::State;

mod dinheiro;
mod faturas;
mod persistencia;

// ==================== ESTRUTURAS ====================

#[derive(Debug, Serialize, Deserialize)]
struct Conta {
    id: i64,
    nome: String,
    tipo: String,
    saldo: f64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Categoria {
    id: i64,
    nome: String,
    tipo: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Transacao {
    id: i64,
    tipo: String,
    data: String,
    descricao: String,
    valor: f64,
    conta_id: Option<i64>,
    categoria_id: Option<i64>,
    cartao_id: Option<i64>,
    parcela_numero: Option<i64>,
    total_parcelas: Option<i64>,
    recorrente: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Cartao {
    id: i64,
    nome: String,
    limite: f64,
    dia_fechamento: i64,
    dia_vencimento: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Fatura {
    id: i64,
    cartao_id: i64,
    mes_ref: String,
    data_fechamento: String,
    data_vencimento: String,
    valor_total: f64,
    status: String,
    valor_pago: f64,
    valor_restante: f64,
}

struct AppState {
    db: Mutex<Connection>,
}

// ==================== INICIALIZAÇÃO ====================

fn init_db() -> Result<Connection> {
    use std::fs;
    use std::path::PathBuf;

    let data_dir = if cfg!(debug_assertions) {
        PathBuf::from("..").join("data")
    } else {
        let mut app_data =
            dirs::data_dir().expect("Não foi possível encontrar o diretório de dados do sistema");
        app_data.push("FinançasPro");
        app_data.push("data");
        app_data
    };

    fs::create_dir_all(&data_dir).map_err(|_e| rusqlite::Error::InvalidPath(data_dir.clone()))?;

    let db_path = data_dir.join("financas.db");

    println!("📂 Banco de dados em: {}", db_path.display());

    let conn = Connection::open(&db_path)?;

    // Schema, índices e categorias padrão (idempotente).
    persistencia::aplicar_schema(&conn)?;

    if cfg!(debug_assertions) {
        persistencia::semear_dados_exemplo(&conn)?;
    }

    Ok(conn)
}

// ==================== COMANDOS TAURI - CONTAS ====================

#[tauri::command]
fn criar_conta(
    state: State<AppState>,
    nome: String,
    tipo: String,
    saldo: f64,
) -> Result<String, String> {
    println!(
        "🔵 CRIAR CONTA: nome={}, tipo={}, saldo={}",
        nome, tipo, saldo
    );

    let db = state.db.lock().unwrap();

    let result = db.execute(
        "INSERT INTO contas (nome, tipo, saldo) VALUES (?1, ?2, ?3)",
        params![nome, tipo, dinheiro::centavos(saldo)],
    );

    match result {
        Ok(_) => {
            println!("✅ Conta criada com sucesso!");
            Ok("Conta criada com sucesso!".to_string())
        }
        Err(e) => {
            println!("❌ ERRO ao criar conta: {}", e);
            Err(format!("Erro ao criar conta: {}", e))
        }
    }
}

#[tauri::command]
fn listar_contas(state: State<AppState>) -> Result<Vec<Conta>, String> {
    let db = state.db.lock().unwrap();

    let linhas = persistencia::listar_contas_saldos(&db).map_err(|e| e.to_string())?;

    Ok(linhas
        .into_iter()
        .map(|(id, nome, tipo, saldo)| Conta {
            id,
            nome,
            tipo,
            saldo,
        })
        .collect())
}

#[tauri::command]
fn editar_conta(
    state: State<AppState>,
    id: i64,
    nome: String,
    tipo: String,
) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    db.execute(
        "UPDATE contas SET nome = ?1, tipo = ?2 WHERE id = ?3",
        params![nome, tipo, id],
    )
    .map_err(|e| e.to_string())?;
    Ok("Conta editada com sucesso!".to_string())
}

#[tauri::command]
fn excluir_conta(state: State<AppState>, id: i64) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    let n: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM transacoes WHERE conta_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if n > 0 {
        return Err(format!(
            "Não é possível excluir: a conta possui {} transação(ões).",
            n
        ));
    }
    db.execute("DELETE FROM contas WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok("Conta excluída com sucesso!".to_string())
}

// ==================== COMANDOS TAURI - CATEGORIAS ====================

#[tauri::command]
fn criar_categoria(state: State<AppState>, nome: String, tipo: String) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    db.execute(
        "INSERT INTO categorias (nome, tipo) VALUES (?1, ?2)",
        params![nome, tipo],
    )
    .map_err(|e| e.to_string())?;
    Ok("Categoria criada com sucesso!".to_string())
}

#[tauri::command]
fn listar_categorias(state: State<AppState>) -> Result<Vec<Categoria>, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT id, nome, tipo FROM categorias")
        .map_err(|e| e.to_string())?;

    let categorias = stmt
        .query_map([], |row| {
            Ok(Categoria {
                id: row.get(0)?,
                nome: row.get(1)?,
                tipo: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(categorias)
}

#[tauri::command]
fn editar_categoria(
    state: State<AppState>,
    id: i64,
    nome: String,
    tipo: String,
) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    db.execute(
        "UPDATE categorias SET nome = ?1, tipo = ?2 WHERE id = ?3",
        params![nome, tipo, id],
    )
    .map_err(|e| e.to_string())?;
    Ok("Categoria editada com sucesso!".to_string())
}

#[tauri::command]
fn excluir_categoria(state: State<AppState>, id: i64) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    let n: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM transacoes WHERE categoria_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if n > 0 {
        return Err(format!(
            "Não é possível excluir: a categoria está em {} transação(ões).",
            n
        ));
    }
    db.execute("DELETE FROM categorias WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok("Categoria excluída com sucesso!".to_string())
}

// ==================== COMANDOS TAURI - TRANSAÇÕES ====================

#[tauri::command]
fn criar_transacao_payload(state: State<AppState>, payload: Value) -> Result<String, String> {
    println!("🔵 PAYLOAD RECEBIDO: {:?}", payload);

    let tipo = payload
        .get("tipo")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let data = payload
        .get("data")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let descricao = payload
        .get("descricao")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let valor = payload.get("valor").and_then(|v| v.as_f64()).unwrap_or(0.0);

    let conta_id_opt = match payload.get("conta_id") {
        Some(v) => {
            if v.is_null() {
                None
            } else if let Some(i) = v.as_i64() {
                Some(i)
            } else if let Some(f) = v.as_f64() {
                Some(f as i64)
            } else {
                None
            }
        }
        None => None,
    };

    let categoria_id_opt = match payload.get("categoria_id") {
        Some(v) => {
            if v.is_null() {
                None
            } else if let Some(i) = v.as_i64() {
                Some(i)
            } else if let Some(f) = v.as_f64() {
                Some(f as i64)
            } else {
                None
            }
        }
        None => None,
    };

    let recorrente = payload
        .get("recorrente")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    println!(
        "🔵 PARSED PAYLOAD: tipo={}, valor={}, conta_id={:?}",
        tipo, valor, conta_id_opt
    );

    let db = state.db.lock().unwrap();

    persistencia::registrar_transacao(
        &db,
        &tipo,
        &data,
        &descricao,
        valor,
        conta_id_opt,
        categoria_id_opt,
        recorrente,
    )
}

#[tauri::command]
fn criar_compra_cartao(
    state: State<AppState>,
    cartao_id: i64,
    categoria_id: Option<i64>,
    descricao: String,
    valor: f64,
    parcelas: i64,
    data_compra: String,
) -> Result<String, String> {
    let mut db = state.db.lock().unwrap();

    persistencia::registrar_compra(
        &mut db,
        cartao_id,
        categoria_id,
        &descricao,
        valor,
        parcelas,
        &data_compra,
    )
}

#[tauri::command]
fn listar_transacoes(state: State<AppState>) -> Result<Vec<Transacao>, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT id, tipo, data, descricao, valor, conta_id, categoria_id, cartao_id, parcela_numero, total_parcelas, recorrente FROM transacoes ORDER BY data DESC")
        .map_err(|e| e.to_string())?;

    let transacoes = stmt
        .query_map([], |row| {
            Ok(Transacao {
                id: row.get(0)?,
                tipo: row.get(1)?,
                data: row.get(2)?,
                descricao: row.get(3)?,
                valor: dinheiro::reais(row.get::<_, i64>(4)?),
                conta_id: row.get(5)?,
                categoria_id: row.get(6)?,
                cartao_id: row.get(7)?,
                parcela_numero: row.get(8)?,
                total_parcelas: row.get(9)?,
                recorrente: row.get(10)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(transacoes)
}

#[tauri::command]
fn excluir_transacao(state: State<AppState>, id: i64) -> Result<String, String> {
    let mut db = state.db.lock().unwrap();

    persistencia::excluir_transacao(&mut db, id)
}

// ==================== COMANDOS TAURI - CARTÕES ====================

#[tauri::command]
fn criar_cartao(
    state: State<AppState>,
    nome: String,
    limite: f64,
    dia_fechamento: i64,
    dia_vencimento: i64,
) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    db.execute(
        "INSERT INTO cartoes (nome, limite, dia_fechamento, dia_vencimento) VALUES (?1, ?2, ?3, ?4)",
        params![
            nome,
            dinheiro::centavos(limite),
            dia_fechamento,
            dia_vencimento
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok("Cartão criado com sucesso!".to_string())
}

#[tauri::command]
fn listar_cartoes(state: State<AppState>) -> Result<Vec<Cartao>, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT id, nome, limite, dia_fechamento, dia_vencimento FROM cartoes")
        .map_err(|e| e.to_string())?;

    let cartoes = stmt
        .query_map([], |row| {
            Ok(Cartao {
                id: row.get(0)?,
                nome: row.get(1)?,
                limite: dinheiro::reais(row.get::<_, i64>(2)?),
                dia_fechamento: row.get(3)?,
                dia_vencimento: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(cartoes)
}

#[tauri::command]
fn atualizar_cartao(
    state: State<AppState>,
    id: i64,
    nome: String,
    limite: f64,
    dia_fechamento: i64,
    dia_vencimento: i64,
) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    db.execute(
        "UPDATE cartoes SET nome = ?1, limite = ?2, dia_fechamento = ?3, dia_vencimento = ?4 WHERE id = ?5",
        params![
            nome,
            dinheiro::centavos(limite),
            dia_fechamento,
            dia_vencimento,
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    persistencia::atualizar_faturas_cartao(&db, id)
        .map_err(|e| format!("Erro ao atualizar faturas: {}", e))?;

    Ok("Cartão atualizado com sucesso!".to_string())
}

#[tauri::command]
fn excluir_cartao(state: State<AppState>, id: i64) -> Result<String, String> {
    let mut db = state.db.lock().unwrap();
    let tx = db.transaction().map_err(|e| e.to_string())?;

    tx.execute("DELETE FROM transacoes WHERE cartao_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM faturas WHERE cartao_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM cartoes WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok("Cartão excluído com sucesso!".to_string())
}

// ==================== COMANDOS TAURI - FATURAS ====================

#[tauri::command]
fn listar_faturas(state: State<AppState>) -> Result<Vec<Fatura>, String> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT id, cartao_id, mes_ref, data_fechamento, data_vencimento, valor_total, status FROM faturas ORDER BY data_vencimento DESC")
        .map_err(|e| e.to_string())?;

    let faturas_raw = stmt
        .query_map([], |row| {
            Ok(Fatura {
                id: row.get(0)?,
                cartao_id: row.get(1)?,
                mes_ref: row.get(2)?,
                data_fechamento: row.get(3)?,
                data_vencimento: row.get(4)?,
                valor_total: dinheiro::reais(row.get::<_, i64>(5)?),
                status: row.get(6)?,
                valor_pago: 0.0,
                valor_restante: 0.0,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut enriched = Vec::new();
    for mut f in faturas_raw {
        let valor_pago = persistencia::total_pago_fatura(&db, f.cartao_id, &f.mes_ref);

        f.valor_pago = valor_pago;
        let restante = f.valor_total - valor_pago;
        f.valor_restante = if restante < 0.0 { 0.0 } else { restante };
        enriched.push(f);
    }

    Ok(enriched)
}

#[tauri::command]
fn pagar_fatura(
    state: State<AppState>,
    fatura_id: i64,
    conta_id: i64,
    valor_pago: f64,
) -> Result<String, String> {
    let mut db = state.db.lock().unwrap();
    persistencia::pagar_fatura(&mut db, fatura_id, conta_id, valor_pago)
}

// ==================== COMANDOS ADICIONAIS ====================

#[tauri::command]
fn criar_backup(_state: State<AppState>) -> Result<String, String> {
    use std::fs;
    use std::path::PathBuf;

    let data_dir = if cfg!(debug_assertions) {
        PathBuf::from("..").join("data")
    } else {
        let mut app_data =
            dirs::data_dir().ok_or("Não foi possível encontrar diretório de dados")?;
        app_data.push("FinançasPro");
        app_data.push("data");
        app_data
    };

    let backup_dir = data_dir.join("backups");
    fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("Erro ao criar pasta de backups: {}", e))?;

    let timestamp = Local::now().format("%Y%m%d_%H%M%S");
    let backup_filename = format!("financas_backup_{}.db", timestamp);
    let backup_path = backup_dir.join(&backup_filename);

    let db_path = data_dir.join("financas.db");
    fs::copy(&db_path, &backup_path).map_err(|e| format!("Erro ao criar backup: {}", e))?;

    Ok(format!("Backup criado: {}", backup_filename))
}

#[tauri::command]
fn verificar_vencimentos(state: State<AppState>) -> Result<Vec<String>, String> {
    let db = state.db.lock().unwrap();
    let hoje = Local::now().date_naive();

    let mut stmt = db
        .prepare(
            "SELECT f.id, f.data_vencimento, f.valor_total, c.nome 
         FROM faturas f 
         JOIN cartoes c ON f.cartao_id = c.id 
         WHERE f.status != 'paga'",
        )
        .map_err(|e| e.to_string())?;

    let faturas = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                dinheiro::reais(row.get::<_, i64>(2)?),
                row.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut alertas = Vec::new();

    for fatura in faturas {
        if let Ok((_id, data_venc, valor, cartao)) = fatura {
            if let Ok(venc) = NaiveDate::parse_from_str(&data_venc, "%Y-%m-%d") {
                let dias = (venc - hoje).num_days();

                if dias < 0 {
                    alertas.push(format!(
                        "ATRASADA: Fatura {} - R$ {:.2} (venceu há {} dias)",
                        cartao,
                        valor,
                        dias.abs()
                    ));
                } else if dias == 0 {
                    alertas.push(format!("VENCE HOJE: Fatura {} - R$ {:.2}", cartao, valor));
                } else if dias <= 3 {
                    alertas.push(format!(
                        "Vence em {} dias: Fatura {} - R$ {:.2}",
                        dias, cartao, valor
                    ));
                }
            }
        }
    }

    Ok(alertas)
}

#[tauri::command]
fn verificar_limite_cartao(
    state: State<AppState>,
    cartao_id: i64,
    valor_compra: f64,
) -> Result<String, String> {
    let db = state.db.lock().unwrap();

    let limite: f64 = dinheiro::reais(
        db.query_row(
            "SELECT limite FROM cartoes WHERE id = ?1",
            params![cartao_id],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|e| format!("Cartão não encontrado: {}", e))?,
    );

    let hoje = Local::now();
    let mes_atual = format!("{}-{:02}", hoje.year(), hoje.month());

    let gasto_mes_centavos: i64 = db
        .query_row(
            "SELECT COALESCE(SUM(valor), 0) 
         FROM transacoes 
         WHERE cartao_id = ?1 
           AND tipo = 'cartao' 
           AND data LIKE ?2",
            params![cartao_id, format!("{}%", mes_atual)],
            |row| row.get(0),
        )
        .unwrap_or(0);
    let gasto_mes = dinheiro::reais(gasto_mes_centavos);

    let disponivel = limite - gasto_mes;

    if valor_compra > disponivel {
        return Err(format!(
            "Limite insuficiente! Disponível: R$ {:.2} | Necessário: R$ {:.2}",
            disponivel, valor_compra
        ));
    }

    Ok(format!(
        "Limite OK! Restante: R$ {:.2}",
        disponivel - valor_compra
    ))
}

// ==================== MAIN ====================

fn main() {
    let db = init_db().expect("Falha ao inicializar banco de dados");

    tauri::Builder::default()
        .manage(AppState { db: Mutex::new(db) })
        .invoke_handler(tauri::generate_handler![
            criar_conta,
            listar_contas,
            editar_conta,
            excluir_conta,
            criar_categoria,
            listar_categorias,
            editar_categoria,
            excluir_categoria,
            criar_transacao_payload,
            criar_compra_cartao,
            listar_transacoes,
            excluir_transacao,
            criar_cartao,
            atualizar_cartao,
            listar_cartoes,
            excluir_cartao,
            listar_faturas,
            pagar_fatura,
            criar_backup,
            verificar_vencimentos,
            verificar_limite_cartao,
        ])
        .run(tauri::generate_context!())
        .expect("Erro ao executar aplicação Tauri");
}

//! Regras puras de cartão de crédito: alocação de compras em faturas,
//! cálculo de datas de fechamento/vencimento e divisão em parcelas.
//!
//! Este módulo concentra a lógica mais delicada do aplicativo e é coberto
//! por testes de unidade (`cargo test`).

use chrono::{Datelike, NaiveDate};
use std::collections::BTreeMap;

/// Parâmetros de configuração de um cartão.
#[derive(Debug, Clone, Copy)]
pub struct CartaoParams {
    pub dia_fechamento: i64,
    pub dia_vencimento: i64,
}

/// Último dia do mês informado.
pub fn ultimo_dia_do_mes(ano: i32, mes: u32) -> u32 {
    let (prox_ano, prox_mes) = if mes == 12 {
        (ano + 1, 1)
    } else {
        (ano, mes + 1)
    };
    NaiveDate::from_ymd_opt(prox_ano, prox_mes, 1)
        .and_then(|d| d.pred_opt())
        .map(|d| d.day())
        .unwrap_or(28)
}

/// Soma `months` meses a uma data, preservando o dia quando possível
/// (ex.: 31/01 + 1 mês -> 28/02 em ano não bissexto).
pub fn add_months(data: NaiveDate, months: u32) -> Option<NaiveDate> {
    let total = data.year() * 12 + data.month0() as i32 + months as i32;
    let ano = total.div_euclid(12);
    let mes = total.rem_euclid(12) as u32 + 1;
    let dia = std::cmp::min(data.day(), ultimo_dia_do_mes(ano, mes));
    NaiveDate::from_ymd_opt(ano, mes, dia)
}

/// Mês de referência (`AAAA-MM`) da fatura em que a compra entra.
///
/// Regra: compra com dia **maior** que o dia de fechamento cai na fatura do mês
/// seguinte; caso contrário, na fatura do mês corrente. Se o vencimento for
/// anterior ao fechamento, a fatura vence no mês seguinte ao de fechamento.
pub fn mes_ref_fatura(data_compra: NaiveDate, cartao: &CartaoParams) -> String {
    let base = data_compra.year() * 12 + data_compra.month0() as i32;
    let idx_fatura = if data_compra.day() as i64 > cartao.dia_fechamento {
        base + 1
    } else {
        base
    };
    let idx_venc = if cartao.dia_vencimento < cartao.dia_fechamento {
        idx_fatura + 1
    } else {
        idx_fatura
    };
    format!(
        "{:04}-{:02}",
        idx_venc.div_euclid(12),
        idx_venc.rem_euclid(12) + 1
    )
}

/// Datas de fechamento e vencimento de uma fatura `AAAA-MM`.
pub fn datas_fatura(mes_ref: &str, cartao: &CartaoParams) -> Option<(NaiveDate, NaiveDate)> {
    let mut partes = mes_ref.split('-');
    let ano: i32 = partes.next()?.parse().ok()?;
    let mes: u32 = partes.next()?.parse().ok()?;
    if !(1..=12).contains(&mes) {
        return None;
    }

    let (ano_fech, mes_fech) = if cartao.dia_vencimento < cartao.dia_fechamento {
        let idx = ano * 12 + (mes as i32 - 1) - 1;
        (idx.div_euclid(12), idx.rem_euclid(12) as u32 + 1)
    } else {
        (ano, mes)
    };

    let dia_fech = std::cmp::min(
        cartao.dia_fechamento.max(1) as u32,
        ultimo_dia_do_mes(ano_fech, mes_fech),
    );
    let dia_venc = std::cmp::min(
        cartao.dia_vencimento.max(1) as u32,
        ultimo_dia_do_mes(ano, mes),
    );

    Some((
        NaiveDate::from_ymd_opt(ano_fech, mes_fech, dia_fech)?,
        NaiveDate::from_ymd_opt(ano, mes, dia_venc)?,
    ))
}

/// Agrupa compras `(data, valor em centavos)` por mês de referência da fatura.
///
/// A soma é feita em centavos inteiros, então não há resíduo de ponto flutuante.
pub fn agrupar_compras(
    compras: &[(NaiveDate, i64)],
    cartao: &CartaoParams,
) -> BTreeMap<String, i64> {
    let mut mapa: BTreeMap<String, i64> = BTreeMap::new();
    for (data, valor) in compras {
        *mapa.entry(mes_ref_fatura(*data, cartao)).or_insert(0) += *valor;
    }
    mapa
}

/// Divide um total (em centavos) em parcelas inteiras. O resto da divisão vai
/// para a última parcela, preservando o total exato.
pub fn valores_parcelas(total_centavos: i64, parcelas: i64) -> Vec<i64> {
    if parcelas < 1 {
        return vec![total_centavos];
    }
    let parcela = total_centavos / parcelas;
    let mut valores = vec![parcela; parcelas as usize];
    if let Some(ultima) = valores.last_mut() {
        *ultima = total_centavos - parcela * (parcelas - 1);
    }
    valores
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data(ano: i32, mes: u32, dia: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(ano, mes, dia).unwrap()
    }

    #[test]
    fn soma_meses_preserva_dia_quando_possivel() {
        assert_eq!(add_months(data(2025, 1, 15), 1), Some(data(2025, 2, 15)));
        assert_eq!(add_months(data(2025, 1, 31), 1), Some(data(2025, 2, 28)));
        assert_eq!(add_months(data(2024, 1, 31), 1), Some(data(2024, 2, 29)));
        assert_eq!(add_months(data(2025, 12, 31), 1), Some(data(2026, 1, 31)));
        assert_eq!(add_months(data(2025, 3, 31), 11), Some(data(2026, 2, 28)));
    }

    #[test]
    fn compra_depois_do_fechamento_vai_para_o_mes_seguinte() {
        let cartao = CartaoParams {
            dia_fechamento: 5,
            dia_vencimento: 10,
        };
        assert_eq!(mes_ref_fatura(data(2025, 11, 6), &cartao), "2025-12");
        assert_eq!(mes_ref_fatura(data(2025, 12, 20), &cartao), "2026-01");
    }

    #[test]
    fn compra_ate_o_fechamento_fica_no_mes_corrente() {
        let cartao = CartaoParams {
            dia_fechamento: 5,
            dia_vencimento: 10,
        };
        assert_eq!(mes_ref_fatura(data(2025, 11, 5), &cartao), "2025-11");
        assert_eq!(mes_ref_fatura(data(2025, 11, 1), &cartao), "2025-11");
    }

    #[test]
    fn vencimento_antes_do_fechamento_empurra_um_mes() {
        let cartao = CartaoParams {
            dia_fechamento: 20,
            dia_vencimento: 5,
        };
        assert_eq!(mes_ref_fatura(data(2025, 11, 3), &cartao), "2025-12");

        let (fechamento, vencimento) = datas_fatura("2025-12", &cartao).unwrap();
        assert_eq!(fechamento, data(2025, 11, 20));
        assert_eq!(vencimento, data(2025, 12, 5));
    }

    #[test]
    fn datas_respeitam_meses_curtos() {
        // Fecha em 31, vence em 30: a fatura de fevereiro fecha em 31/01.
        let cartao = CartaoParams {
            dia_fechamento: 31,
            dia_vencimento: 30,
        };
        let (fechamento, vencimento) = datas_fatura("2025-02", &cartao).unwrap();
        assert_eq!(fechamento, data(2025, 1, 31));
        assert_eq!(vencimento, data(2025, 2, 28));

        // Em marco o fechamento cai em fevereiro: dia 31 nao existe, usa 28.
        let (fechamento, vencimento) = datas_fatura("2025-03", &cartao).unwrap();
        assert_eq!(fechamento, data(2025, 2, 28));
        assert_eq!(vencimento, data(2025, 3, 30));
    }

    #[test]
    fn agrupamento_soma_por_fatura() {
        let cartao = CartaoParams {
            dia_fechamento: 5,
            dia_vencimento: 10,
        };
        let compras = vec![
            (data(2025, 11, 3), 10_000),
            (data(2025, 11, 4), 5_000),
            (data(2025, 11, 6), 3_000),
        ];
        let mapa = agrupar_compras(&compras, &cartao);
        assert_eq!(mapa.get("2025-11").copied(), Some(15_000));
        assert_eq!(mapa.get("2025-12").copied(), Some(3_000));
        assert_eq!(mapa.len(), 2);
    }

    #[test]
    fn parcelas_preservam_o_total_em_centavos() {
        let valores = valores_parcelas(10_000, 3);
        assert_eq!(valores, vec![3_333, 3_333, 3_334]);
        assert_eq!(valores.iter().sum::<i64>(), 10_000);

        // Total que não divide: o resto fica na última parcela, sem resíduo.
        let valores = valores_parcelas(1_000, 3);
        assert_eq!(valores, vec![333, 333, 334]);
        assert_eq!(valores.iter().sum::<i64>(), 1_000);

        assert_eq!(valores_parcelas(1_000, 1), vec![1_000]);
        assert_eq!(valores_parcelas(700, 0), vec![700]);
    }
}

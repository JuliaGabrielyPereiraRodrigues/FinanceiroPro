//! Conversão entre reais (`f64`, o formato usado nos comandos Tauri e na
//! interface) e centavos inteiros (`i64`, o formato gravado no banco).
//!
//! O banco guarda dinheiro em centavos: somas, rateios de parcela e comparações
//! passam a ser exatas. A conversão acontece só na borda do backend, então a
//! interface continua trabalhando com reais.

/// Converte reais em centavos, arredondando para o centavo mais próximo.
pub fn centavos(reais: f64) -> i64 {
    if !reais.is_finite() {
        return 0;
    }
    (reais * 100.0).round() as i64
}

/// Converte centavos em reais.
pub fn reais(centavos: i64) -> f64 {
    centavos as f64 / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converte_valores_tipicos() {
        assert_eq!(centavos(10.0), 1_000);
        assert_eq!(centavos(0.1), 10);
        assert_eq!(
            centavos(33.33),
            3_333,
            "0.33 * 100 pode dar 3332.9999; o arredondamento corrige"
        );
        assert_eq!(centavos(0.0), 0);
        assert_eq!(centavos(-12.34), -1_234);
    }

    #[test]
    fn converte_centavos_em_reais() {
        assert_eq!(reais(1_000), 10.0);
        assert_eq!(reais(-1_234), -12.34);
        assert_eq!(reais(0), 0.0);
    }

    #[test]
    fn ida_e_volta_preserva_o_valor() {
        for valor in [0.01, 1.99, 1234.56, 99_999.99, -7.77] {
            assert!((reais(centavos(valor)) - valor).abs() < 1e-9, "{}", valor);
        }
    }

    #[test]
    fn valores_invalidos_viram_zero() {
        assert_eq!(centavos(f64::NAN), 0);
        assert_eq!(centavos(f64::INFINITY), 0);
    }
}

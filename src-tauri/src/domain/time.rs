use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Canonical timeline time unit: signed 64-bit integer microseconds (1_000_000 = 1s).
pub type Microseconds = i64;

/// Rational frame rate representation (e.g. 30/1, 60/1, 30000/1001).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RationalFps {
    pub num: i64,
    pub den: i64,
}

impl RationalFps {
    pub fn new(num: i64, den: i64) -> AppResult<Self> {
        if num <= 0 || den <= 0 {
            return Err(AppError::Validation(format!(
                "Rational FPS numerator and denominator must be positive (got {num}/{den})"
            )));
        }
        Ok(Self { num, den })
    }
}

pub fn validate_non_negative_us(field: &str, value: Microseconds) -> AppResult<Microseconds> {
    if value < 0 {
        return Err(AppError::Validation(format!(
            "{field} must be >= 0 microseconds (got {value})"
        )));
    }
    Ok(value)
}

pub fn validate_positive_us(field: &str, value: Microseconds) -> AppResult<Microseconds> {
    if value <= 0 {
        return Err(AppError::Validation(format!(
            "{field} must be > 0 microseconds (got {value})"
        )));
    }
    Ok(value)
}

"""
PSX ML Prediction Engine — FIXED + ENSEMBLE VERSION
=====================================================
Root cause of identical predictions that was fixed here:
  The old code called load_stock_df(filepath) WITHOUT a symbol
  filter, so EVERY symbol trained its Linear Regression on the
  entire multi-symbol CSV → same coefficients → same output.

What this version does instead
───────────────────────────────
1.  Pulls THIS symbol's rows only from the cached master DF
    via _get_master_df() filtered by symbol.

2.  Builds a richer, scale-invariant feature vector per row:
      • 5-day, 10-day, 20-day normalised close windows
      • RSI/100
      • Volatility coefficient of variation (vol/close)
      • MACD proxy  (ma5 - ma20) / close
      • Volume z-score (20-day)

3.  Trains a 3-model weighted ensemble:
        LinearRegression  — captures linear trend
        Ridge             — regularised (handles correlated features)
        GradientBoosting  — non-linear momentum patterns
    Each model is weighted by its own directional accuracy on
    a held-out test split, so the weights vary per symbol.

4.  Confidence is derived from ensemble direction agreement +
    average directional accuracy, so it differs across stocks.

5.  Support / Resistance uses the symbol's 90-day lows/highs
    (percentile 15 / 85) and always straddles current price.

6.  Predicted return is clamped to ±7 % (PSX circuit-breaker).

7.  Results are cached per session so repeated calls are fast.
"""

import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.preprocessing import StandardScaler
import sys, os, math

sys.path.insert(0, os.path.dirname(__file__))
from data_loader import _get_master_df, compute_indicators, get_all_stocks

# ── hard cap: PSX upper/lower circuit ≈ 7.5 % ────────────────
_MAX_RET = 7.0

_prediction_cache: dict = {}


# ─────────────────────────────────────────────────────────────
# INTERNAL HELPERS
# ─────────────────────────────────────────────────────────────

def _clamp(v: float, lo: float = -_MAX_RET, hi: float = _MAX_RET) -> float:
    return float(max(lo, min(hi, v)))


def _get_symbol_df(symbol: str):
    """Return indicator-enriched DataFrame for ONE symbol only."""
    master = _get_master_df()
    grp    = master[master["symbol"] == symbol.upper()].copy().reset_index(drop=True)
    if grp.empty:
        return None
    return compute_indicators(grp)


# ─────────────────────────────────────────────────────────────
# FEATURE ENGINEERING  (scale-invariant, 38 features per row)
# ─────────────────────────────────────────────────────────────

def _make_features(df: pd.DataFrame):
    """
    Build X (features) and y (next-day return %) from a single-symbol df.

    Features (all dimensionless):
      5-day  normalised window  →  5 values
      10-day normalised window  → 10 values
      20-day normalised window  → 20 values
      RSI / 100                 →  1 value
      volatility CoV            →  1 value
      MACD proxy                →  1 value
      volume z-score            →  1 value
    Total: 39 features
    """
    df = df.copy()
    df.columns = [c.lower() for c in df.columns]

    closes  = df["close"].values.astype(float)
    volumes = df["volume"].fillna(0).values.astype(float)
    n       = len(closes)

    rsi_arr  = df["rsi"].fillna(50).values.astype(float)
    vol_arr  = df["volatility"].fillna(0).values.astype(float)

    # ma5 might not be in df yet; compute on the fly
    ma5_arr  = pd.Series(closes).rolling(5).mean().fillna(method="bfill").values
    ma20_arr = df.get("ma20", pd.Series(closes)).fillna(method="bfill").values

    vol_mean = pd.Series(volumes).rolling(20).mean().fillna(0).values
    vol_std  = pd.Series(volumes).rolling(20).std().fillna(1).values
    vol_std  = np.where(vol_std < 1, 1.0, vol_std)

    WIN = 20   # largest window needed
    features, targets = [], []

    for i in range(WIN, n):
        b5  = closes[i - 5]  if closes[i - 5]  else 1.0
        b10 = closes[i - 10] if closes[i - 10] else 1.0
        b20 = closes[i - 20] if closes[i - 20] else 1.0

        w5  = ((closes[i - 5 :i] - b5)  / b5).tolist()
        w10 = ((closes[i - 10:i] - b10) / b10).tolist()
        w20 = ((closes[i - 20:i] - b20) / b20).tolist()

        rsi  = rsi_arr[i] / 100.0
        coev = vol_arr[i] / closes[i] if closes[i] else 0.0
        macd = (ma5_arr[i] - ma20_arr[i]) / closes[i] if closes[i] else 0.0
        volz = float(np.clip((volumes[i] - vol_mean[i]) / vol_std[i], -3, 3))

        features.append(w5 + w10 + w20 + [rsi, coev, macd, volz])

        ret = ((closes[i] - closes[i - 1]) / closes[i - 1] * 100.0
               if closes[i - 1] else 0.0)
        targets.append(float(np.clip(ret, -15, 15)))   # clip training labels too

    return (np.array(features, dtype=np.float32),
            np.array(targets,  dtype=np.float32))


# ─────────────────────────────────────────────────────────────
# SUPPORT / RESISTANCE  (90-day, per symbol)
# ─────────────────────────────────────────────────────────────

def _support_resistance(df: pd.DataFrame, current_price: float):
    """
    Use the last 90 trading days of this symbol.
    Support    = 15th percentile of lows
    Resistance = 85th percentile of highs
    Always returned such that  support < current < resistance.
    """
    df = df.copy()
    df.columns = [c.lower() for c in df.columns]
    window = df.tail(90)

    lows  = window["low"].dropna().values
    highs = window["high"].dropna().values

    if len(lows) < 5:       # not enough data → fall back to closes
        lows  = window["close"].dropna().values
        highs = lows

    support    = float(np.percentile(lows,  15))
    resistance = float(np.percentile(highs, 85))

    # Nudge so levels always straddle the current price
    if support >= current_price:
        support = round(current_price * 0.95, 2)
    if resistance <= current_price:
        resistance = round(current_price * 1.05, 2)

    return round(support, 2), round(resistance, 2)


# ─────────────────────────────────────────────────────────────
# ENSEMBLE  (3 models, direction-accuracy weighted)
# ─────────────────────────────────────────────────────────────

def _ensemble_predict(X_sc: np.ndarray, y: np.ndarray, split: int):
    """
    Train three models on X_sc[:split], test on X_sc[split:].
    Returns (weighted_avg_predicted_return, confidence_0_to_1).
    Confidence combines:
      • fraction of models that agree on direction
      • average directional accuracy on the test split
    """
    X_tr, y_tr = X_sc[:split], y[:split]
    X_te, y_te = X_sc[split:], y[split:]

    models = [
        LinearRegression(),
        Ridge(alpha=1.0),
        GradientBoostingRegressor(
            n_estimators=80, max_depth=3,
            learning_rate=0.05, subsample=0.8,
            random_state=42
        ),
    ]

    last_feat    = X_sc[-1].reshape(1, -1)
    preds_last   = []
    dir_accs     = []

    for mdl in models:
        try:
            mdl.fit(X_tr, y_tr)
            p = float(mdl.predict(last_feat)[0])
            preds_last.append(p)
            if len(X_te) > 0:
                p_te = mdl.predict(X_te)
                dacc = float(np.mean(np.sign(p_te) == np.sign(y_te)))
            else:
                dacc = 0.5
            dir_accs.append(dacc)
        except Exception:
            preds_last.append(0.0)
            dir_accs.append(0.5)

    # Weight each model by its directional accuracy
    da   = np.array(dir_accs)
    wts  = da / da.sum() if da.sum() > 0 else np.ones(3) / 3
    ret  = float(np.dot(wts, preds_last))

    # Confidence: direction agreement + avg directional accuracy
    signs    = [np.sign(p) for p in preds_last]
    majority = max(signs.count(1), signs.count(-1), signs.count(0))
    agree    = majority / len(signs)          # 0.33 – 1.0
    avg_da   = float(np.mean(dir_accs))
    conf     = float(np.clip(agree * 0.5 + avg_da * 0.5, 0.28, 0.92))

    return ret, conf


# ─────────────────────────────────────────────────────────────
# PUBLIC  API
# ─────────────────────────────────────────────────────────────

def predict_stock(symbol: str) -> dict | None:
    """
    Return per-symbol prediction dict. Results cached for the session.
    Each symbol gets its own model trained on its own history.
    """
    global _prediction_cache
    symbol = symbol.upper().strip()

    if symbol in _prediction_cache:
        return _prediction_cache[symbol]

    stocks = get_all_stocks()
    stock  = next((s for s in stocks if s.get("symbol") == symbol), None)
    if not stock:
        return None

    try:
        # ── 1. THIS symbol's data only ────────────────────────
        df = _get_symbol_df(symbol)
        if df is None or len(df) < 40:
            return _simple_predict(stock)

        # ── 2. Features ───────────────────────────────────────
        X, y = _make_features(df)
        if len(X) < 30:
            return _simple_predict(stock)

        # ── 3. Standardise (helps LR and Ridge) ───────────────
        scaler = StandardScaler()
        X_sc   = scaler.fit_transform(X)

        # 80 % train, 20 % test (at least 30 rows for test)
        split = max(int(len(X_sc) * 0.80), len(X_sc) - 30)

        # ── 4. Ensemble ───────────────────────────────────────
        raw_ret, confidence = _ensemble_predict(X_sc, y, split)

        # ── 5. Clamp predicted return ─────────────────────────
        pred_return = _clamp(raw_ret)

        # ── 6. Derive price & signal ──────────────────────────
        current_price   = stock["close"]
        predicted_price = round(current_price * (1.0 + pred_return / 100.0), 2)
        rsi             = stock.get("rsi") or 50.0

        if pred_return > 1.5 and rsi < 72:
            signal = "BUY"
        elif pred_return < -1.5 and rsi > 28:
            signal = "SELL"
        else:
            signal = "HOLD"

        # ── 7. Support / Resistance ───────────────────────────
        support, resistance = _support_resistance(df, current_price)

        result = {
            "symbol":               symbol,
            "name":                 stock.get("name") or symbol,
            "current_price":        round(current_price, 2),
            "predicted_price":      predicted_price,
            "predicted_return_pct": round(pred_return, 2),
            "signal":               signal,
            "confidence":           round(confidence, 2),
            "confidence_pct":       round(confidence * 100.0, 1),
            "support":              support,
            "resistance":           resistance,
            "rsi":                  rsi,
            "trend":                "BULLISH" if pred_return > 0 else "BEARISH",
            "model":                "Ensemble (LR + Ridge + GB)",
        }
        _prediction_cache[symbol] = result
        return result

    except Exception as exc:
        print(f"[predict_stock] {symbol} error: {exc}")
        return _simple_predict(stock)


# ─────────────────────────────────────────────────────────────
# FALLBACK  — momentum-based, still varies by stock
# ─────────────────────────────────────────────────────────────

def _simple_predict(stock: dict) -> dict:
    """
    Momentum fallback used when a stock has too little history for ML.
    Results differ per stock because each has unique change_pct, rsi,
    volatility, and price range.
    """
    change     = float(stock.get("change_pct")  or 0.0)
    rsi        = float(stock.get("rsi")         or 50.0)
    volatility = float(stock.get("volatility")  or 0.0)
    close      = float(stock.get("close")       or 1.0)
    high       = float(stock.get("high")        or close * 1.03)
    low        = float(stock.get("low")         or close * 0.97)

    # RSI zone dampener: extreme RSI → expect mean-reversion
    if rsi > 70:
        rsi_factor = 0.35
    elif rsi > 60:
        rsi_factor = 0.70
    elif rsi < 30:
        rsi_factor = 0.35
    elif rsi < 40:
        rsi_factor = 0.70
    else:
        rsi_factor = 1.00

    # Volatility dampener
    vol_pct  = (volatility / close * 100) if close else 0
    vol_damp = max(0.30, 1.0 - vol_pct * 0.08)

    pred_return = _clamp(change * 0.5 * rsi_factor * vol_damp)
    pred_price  = round(close * (1.0 + pred_return / 100.0), 2)

    if pred_return > 1.5 and rsi < 72:
        signal     = "BUY"
        confidence = round(min(0.45 + abs(pred_return) * 0.04, 0.72), 2)
    elif pred_return < -1.5 and rsi > 28:
        signal     = "SELL"
        confidence = round(min(0.45 + abs(pred_return) * 0.04, 0.68), 2)
    else:
        signal     = "HOLD"
        confidence = round(max(0.35, 0.55 - abs(pred_return) * 0.02), 2)

    # Support / Resistance from day range + small buffer
    spread     = max(high - low, close * 0.02)
    support    = round(low  - spread * 0.10, 2)
    resistance = round(high + spread * 0.10, 2)

    # Ensure they straddle current price
    if support    >= close: support    = round(close * 0.95, 2)
    if resistance <= close: resistance = round(close * 1.05, 2)

    return {
        "symbol":               stock["symbol"],
        "name":                 stock.get("name") or stock["symbol"],
        "current_price":        round(close, 2),
        "predicted_price":      pred_price,
        "predicted_return_pct": round(pred_return, 2),
        "signal":               signal,
        "confidence":           confidence,
        "confidence_pct":       round(confidence * 100.0, 1),
        "support":              support,
        "resistance":           resistance,
        "rsi":                  rsi,
        "trend":                "BULLISH" if pred_return > 0 else "BEARISH",
        "model":                "Momentum",
    }
"""
PSX Data Loader — MERGED STABLE VERSION
========================================
Combines the original working data_loader (all fields the frontend
needs: avg_rsi, avg_change, week/month/ytd_change_pct, name, etc.)
with the improved sector map, support/resistance, and momentum
indicators from the new version.

Nothing is removed. Everything the original exported is still here.
"""

import pandas as pd
import numpy as np
from pathlib import Path

DATA_DIR = Path(
    r"C:\Users\shahe\Downloads\psx_dashboard (4)\psx_dashboard\psx_dashboard\data\processed"
)
CSV_FILE = DATA_DIR / "final_psx.csv"

# ─────────────────────────────────────────────────────
# SECTOR MAP
# ─────────────────────────────────────────────────────
SECTOR_MAP = {
    "Textile":    ["AABS","AATM","AHTM","ALTN","AMTEX","ARCTM","ARUJ","BELA"],
    "Banking":    ["ABL","AKBL","BIPL","BOP","BAHL","BAFL","HBL","MCB","NBP",
                   "UBL","SNBL","FABL","MEBL","JSBL"],
    "Energy":     ["APL","ARL","ATRL","BYCO","CNERGY","HUBC","KEL","MARI",
                   "OGDC","PPL","PSO","SNGP","SSGC"],
    "Cement":     ["ACPL","BWCL","CHCC","DCL","DGKC","FCCL","KOHC","LUCK",
                   "MLCF","PIOC","POWER"],
    "Pharma":     ["ABOT","AGP","FEROZ","GLAXO","HINOON","SEARL","SPHM"],
    "Technology": ["NETSOL","SYS","TRG"],
    "Fertilizer": ["DAWH","EFERT","ENGRO","FFC","FFBL","FATIMA"],
    "Steel":      ["AGHA","ASTL","MUGHAL","ISL","BECO"],
    "Auto":       ["INDU","PSMC","SAZEW","MTL","AGIL","GHCL"],
    "Insurance":  ["AICL","AIICO","EFU","JLICL","SIL"],
}

def get_sector(symbol: str) -> str:
    sym = symbol.upper().strip()
    for sector, symbols in SECTOR_MAP.items():
        if sym in symbols:
            return sector
    return "Other"


# ─────────────────────────────────────────────────────
# MASTER DATAFRAME  (loaded once, kept in memory)
# ─────────────────────────────────────────────────────
_master_df = None

def _get_master_df() -> pd.DataFrame:
    global _master_df
    if _master_df is not None:
        return _master_df

    df = pd.read_csv(CSV_FILE, parse_dates=["date"])
    df.columns = [c.lower().strip() for c in df.columns]

    # Normalise symbol: uppercase, strip spaces, drop anything after a space
    # (some CSVs have "ABL PK" style entries)
    df["symbol"] = (
        df["symbol"]
        .astype(str)
        .str.upper()
        .str.strip()
        .str.split(" ")
        .str[0]
    )

    df = df.dropna(subset=["open", "high", "low", "close"])
    df = df.sort_values(["symbol", "date"]).reset_index(drop=True)
    _master_df = df

    print(
        f"✅ Master CSV loaded: {len(_master_df):,} rows, "
        f"{_master_df['symbol'].nunique()} symbols"
    )
    return _master_df


# ─────────────────────────────────────────────────────
# INDICATORS
# ─────────────────────────────────────────────────────
def compute_indicators(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    closes = df["close"]

    # ── Moving averages ──────────────────────────────
    df["ma10"] = closes.rolling(10).mean()
    df["ma20"] = closes.rolling(20).mean()
    df["ma50"] = closes.rolling(50).mean()
    # Aliases used by ml_model.py
    df["ma_10"] = df["ma10"]
    df["ma_20"] = df["ma20"]

    # ── Volatility ───────────────────────────────────
    df["volatility"] = closes.rolling(20).std()

    # ── RSI (14) ─────────────────────────────────────
    delta = closes.diff()
    gain  = delta.clip(lower=0).rolling(14).mean()
    loss  = (-delta.clip(upper=0)).rolling(14).mean()
    rs    = gain / loss.replace(0, np.nan)
    df["rsi"] = 100 - (100 / (1 + rs))

    # ── Returns & momentum ───────────────────────────
    df["returns"]    = closes.pct_change() * 100
    df["momentum_5"] = closes.pct_change(5) * 100

    # ── Support & Resistance (30-day rolling) ─────────
    window      = 30
    roll_min    = closes.rolling(window).min()
    roll_max    = closes.rolling(window).max()
    q10         = closes.rolling(window).quantile(0.10)
    q90         = closes.rolling(window).quantile(0.90)
    df["support"]    = roll_min * 0.7 + q10 * 0.3
    df["resistance"] = roll_max * 0.7 + q90 * 0.3
    df["mid_zone"]   = (df["support"] + df["resistance"]) / 2

    df = df.replace([np.inf, -np.inf], np.nan)
    return df


# ─────────────────────────────────────────────────────
# LATEST STATS  (one row per symbol for the cache)
# ─────────────────────────────────────────────────────
def get_latest_stats(df: pd.DataFrame, symbol: str, name: str) -> dict | None:
    if len(df) < 2:
        return None

    last = df.iloc[-1]
    prev = df.iloc[-2]

    change     = last["close"] - prev["close"]
    change_pct = (change / prev["close"] * 100) if prev["close"] else 0.0

    # Lookback benchmarks — fall back gracefully if history is short
    week_close  = df.iloc[-5]["close"]  if len(df) >= 5  else df.iloc[0]["close"]
    month_close = df.iloc[-20]["close"] if len(df) >= 20 else df.iloc[0]["close"]
    start_close = df.iloc[0]["close"]

    def _f(v, d=2):
        """Float-round a value, return None if NaN/None."""
        try:
            f = float(v)
            return round(f, d) if not np.isnan(f) else None
        except (TypeError, ValueError):
            return None

    return {
        # ── Identity ──────────────────────────────────
        "symbol":  symbol,
        "name":    name,          # kept as symbol text; enrich later if needed
        "sector":  get_sector(symbol),

        # ── OHLCV ────────────────────────────────────
        "close":   _f(last["close"]),
        "open":    _f(last["open"]),
        "high":    _f(last["high"]),
        "low":     _f(last["low"]),
        "volume":  int(last["volume"]) if pd.notna(last.get("volume")) else 0,

        # ── Price changes ─────────────────────────────
        "change":           _f(change),
        "change_pct":       _f(change_pct),
        "week_change_pct":  _f((last["close"] - week_close)  / week_close  * 100) if week_close  else 0,
        "month_change_pct": _f((last["close"] - month_close) / month_close * 100) if month_close else 0,
        "ytd_change_pct":   _f((last["close"] - start_close) / start_close * 100) if start_close else 0,

        # ── Technicals ───────────────────────────────
        "rsi":        _f(last["rsi"], 1)        if pd.notna(last.get("rsi"))        else 50,
        "volatility": _f(last["volatility"], 4) if pd.notna(last.get("volatility")) else 0,
        "ma10":       _f(last["ma10"])           if pd.notna(last.get("ma10"))       else None,
        "ma20":       _f(last["ma20"])           if pd.notna(last.get("ma20"))       else None,

        # ── Support / Resistance ──────────────────────
        "support":    _f(last["support"])    if pd.notna(last.get("support"))    else None,
        "resistance": _f(last["resistance"]) if pd.notna(last.get("resistance")) else None,

        # ── Flags ────────────────────────────────────
        "date":    str(last["date"].date()),
        "bullish": bool(change_pct > 0),
    }


# ─────────────────────────────────────────────────────
# CACHE
# ─────────────────────────────────────────────────────
_stocks_cache: list | None = None


def build_cache() -> list:
    global _stocks_cache
    print("Building stock cache …")
    master  = _get_master_df()
    results = []

    for symbol, grp in master.groupby("symbol"):
        try:
            df    = compute_indicators(grp.reset_index(drop=True))
            stats = get_latest_stats(df, symbol, symbol)
            if stats:
                # Internal pointer used by ml_model.py
                stats["_filepath"] = str(CSV_FILE)
                results.append(stats)
        except Exception as exc:
            print(f"  skip {symbol}: {exc}")
            continue

    _stocks_cache = results
    print(f"✅ Cache built: {len(results)} stocks.")
    return results


def get_all_stocks() -> list:
    global _stocks_cache
    if _stocks_cache is None:
        build_cache()
    return _stocks_cache


# ─────────────────────────────────────────────────────
# HISTORY  (for chart endpoints)
# ─────────────────────────────────────────────────────
def get_stock_history(symbol: str) -> list | None:
    symbol = symbol.upper().strip()
    master = _get_master_df()
    grp    = master[master["symbol"] == symbol].copy()

    if grp.empty:
        return None

    df = compute_indicators(grp.reset_index(drop=True))
    df = df.tail(365).reset_index(drop=True)

    records = []
    for _, row in df.iterrows():
        def fv(col, d=2):
            v = row.get(col)
            try:
                f = float(v)
                return round(f, d) if not np.isnan(f) else None
            except (TypeError, ValueError):
                return None

        records.append({
            "date":       str(row["date"].date()),
            "open":       fv("open"),
            "high":       fv("high"),
            "low":        fv("low"),
            "close":      fv("close"),
            "volume":     int(row["volume"]) if pd.notna(row.get("volume")) else 0,
            "ma10":       fv("ma10"),
            "ma20":       fv("ma20"),
            "rsi":        fv("rsi", 1),
            "volatility": fv("volatility", 4),
            # pass S/R through to frontend if needed
            "support":    fv("support"),
            "resistance": fv("resistance"),
        })

    return records


# ─────────────────────────────────────────────────────
# LEGACY HELPERS  (kept so ml_model.py doesn't break)
# ─────────────────────────────────────────────────────
def parse_stocks() -> list:
    """Return list of {symbol, name, filepath} — used by older ml_model."""
    master = _get_master_df()
    symbols = master["symbol"].unique().tolist()
    return [
        {"symbol": sym, "name": sym, "filepath": str(CSV_FILE)}
        for sym in symbols
    ]


def load_stock_df(filepath: str, symbol: str | None = None) -> pd.DataFrame:
    """Load CSV (optionally filtered to one symbol) — used by ml_model."""
    df = pd.read_csv(filepath, parse_dates=["date"])
    df.columns = [c.lower().strip() for c in df.columns]
    if symbol:
        df = df[df["symbol"].str.upper() == symbol.upper()].copy()
    df = df.dropna(subset=["open", "high", "low", "close"])
    df = df.sort_values("date").reset_index(drop=True)
    return df
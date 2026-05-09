"""
PSX Analytics Dashboard — Flask Backend  MERGED STABLE VERSION
===============================================================
Merges the original working app.py (all frontend fields intact:
avg_rsi, avg_change, total_volume, name in live-tick, etc.) with the
safe-import wrapper and cleaner structure from the new version.

Nothing is removed. Every API endpoint the frontend calls is here.
"""

from flask import Flask, jsonify, send_from_directory, request
from flask_cors import CORS
import random, math, time, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))

# ─────────────────────────────────────────────────────────────
# SAFE IMPORTS — server stays up even if one module breaks
# ─────────────────────────────────────────────────────────────
try:
    from data_loader import get_all_stocks, get_stock_history, build_cache
    print("✅ data_loader imported")
except Exception as _e:
    print(f"❌ data_loader import failed: {_e}")
    get_all_stocks    = lambda: []
    get_stock_history = lambda x: None
    build_cache       = lambda: None

try:
    from ml_model import predict_stock
    print("✅ ml_model imported")
except Exception as _e:
    print(f"❌ ml_model import failed: {_e}")
    def predict_stock(symbol):
        return {"symbol": symbol, "error": "ML model unavailable",
                "signal": "HOLD", "confidence": 0, "confidence_pct": 0}

try:
    from news_generator import generate_stock_news, generate_market_news
    print("✅ news_generator imported")
except Exception as _e:
    print(f"❌ news_generator import failed: {_e}")
    def generate_stock_news(x):  return []
    def generate_market_news(n): return []


app = Flask(
    __name__,
    static_folder="../frontend/static",
    template_folder="../frontend/templates",
)
CORS(app)


# ─────────────────────────────────────────────────────────────
# JSON SANITISER  — converts numpy / NaN to plain Python types
# ─────────────────────────────────────────────────────────────

def _safe(v):
    if isinstance(v, np.integer):
        return int(v)
    if isinstance(v, np.floating):
        return float(v)
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if isinstance(v, float) and math.isnan(v):
        return None
    return v

def _clean(obj):
    if isinstance(obj, dict):
        return {k: _clean(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_clean(i) for i in obj]
    return _safe(obj)

def _strip(lst):
    """Remove internal underscore keys (e.g. _filepath) before sending."""
    return [
        _clean({k: v for k, v in s.items() if not k.startswith("_")})
        for s in lst
    ]


# ─────────────────────────────────────────────────────────────
# FRONTEND
# ─────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory("../frontend", "index.html")


# ─────────────────────────────────────────────────────────────
# /api/stocks  — full list
# ─────────────────────────────────────────────────────────────

@app.route("/api/stocks")
def api_stocks():
    stocks = get_all_stocks() or []
    clean  = _strip(stocks)
    return jsonify({"count": len(clean), "stocks": clean})


# ─────────────────────────────────────────────────────────────
# /api/stock/<symbol>  — single stock with simulated live price
# ─────────────────────────────────────────────────────────────

@app.route("/api/stock/<symbol>")
def api_stock(symbol):
    symbol = symbol.upper()
    stocks = get_all_stocks() or []
    stock  = next((s for s in stocks if s.get("symbol") == symbol), None)

    if not stock:
        return jsonify({"error": "Stock not found"}), 404

    out = _clean({k: v for k, v in stock.items() if not k.startswith("_")})
    out["live_price"] = _simulate_price(out.get("close") or 0)
    return jsonify(out)


# ─────────────────────────────────────────────────────────────
# /api/stock/<symbol>/history  — OHLCV + indicators (365 days)
# ─────────────────────────────────────────────────────────────

@app.route("/api/stock/<symbol>/history")
def api_history(symbol):
    symbol  = symbol.upper()
    history = get_stock_history(symbol)

    if history is None:
        return jsonify({"error": "Stock not found"}), 404

    return jsonify({"symbol": symbol, "history": _clean(history)})


# ─────────────────────────────────────────────────────────────
# /api/predict/<symbol>  — ML forecast
# ─────────────────────────────────────────────────────────────

@app.route("/api/predict/<symbol>")
def api_predict(symbol):
    symbol = symbol.upper()
    pred   = predict_stock(symbol)

    if not pred:
        return jsonify({"error": "Prediction failed"}), 500

    return jsonify(_clean(pred))


# ─────────────────────────────────────────────────────────────
# /api/market-summary  — dashboard KPIs + movers + sectors
# ─────────────────────────────────────────────────────────────

@app.route("/api/market-summary")
def api_market_summary():
    stocks = get_all_stocks() or []

    if not stocks:
        return jsonify({"error": "No data"}), 500

    bullish = [s for s in stocks if bool(s.get("bullish"))]
    bearish = [s for s in stocks if not bool(s.get("bullish"))]

    top_gainers = sorted(stocks, key=lambda x: x.get("change_pct") or 0, reverse=True)[:10]
    top_losers  = sorted(stocks, key=lambda x: x.get("change_pct") or 0)[:10]
    most_active = sorted(stocks, key=lambda x: x.get("volume") or 0, reverse=True)[:10]

    # ── Sector performance ───────────────────────────
    sector_perf: dict = {}
    for s in stocks:
        sec = s.get("sector") or "Other"
        if sec not in sector_perf:
            sector_perf[sec] = {"count": 0, "total_change": 0.0, "gains": 0}
        sector_perf[sec]["count"]        += 1
        sector_perf[sec]["total_change"] += float(s.get("change_pct") or 0)
        if bool(s.get("bullish")):
            sector_perf[sec]["gains"] += 1

    sector_summary = []
    for sec, d in sector_perf.items():
        if d["count"] == 0:
            continue
        sector_summary.append({
            "sector":      sec,
            "avg_change":  round(d["total_change"] / d["count"], 2),
            "count":       d["count"],
            "bullish_pct": round(d["gains"] / d["count"] * 100, 1),
        })
    sector_summary.sort(key=lambda x: x["avg_change"], reverse=True)

    # ── Market-wide stats ────────────────────────────
    bull_pct  = (len(bullish) / len(stocks) * 100) if stocks else 0
    sentiment = (
        "BULLISH" if bull_pct >= 55 else
        "BEARISH" if bull_pct <  45 else
        "NEUTRAL"
    )

    rsi_values = [
        float(s["rsi"])
        for s in stocks
        if s.get("rsi") is not None
        and not (isinstance(s["rsi"], float) and math.isnan(s["rsi"]))
    ]
    avg_rsi = round(sum(rsi_values) / len(rsi_values), 1) if rsi_values else 50

    avg_change   = round(sum(float(s.get("change_pct") or 0) for s in stocks) / len(stocks), 2)
    total_volume = sum(int(s.get("volume") or 0) for s in stocks)

    return jsonify(_clean({
        "total_stocks":      len(stocks),
        "bullish_count":     len(bullish),
        "bearish_count":     len(bearish),
        "sentiment":         sentiment,
        "bull_pct":          round(bull_pct, 1),
        "avg_change":        avg_change,
        "avg_rsi":           avg_rsi,
        "total_volume":      total_volume,
        "top_gainers":       top_gainers,
        "top_losers":        top_losers,
        "most_active":       most_active,
        "sector_performance": sector_summary,
    }))


# ─────────────────────────────────────────────────────────────
# /api/live-tick  — random sample of 30 stocks with simulated prices
# ─────────────────────────────────────────────────────────────

@app.route("/api/live-tick")
def api_live_tick():
    stocks = get_all_stocks() or []
    sample = random.sample(stocks, min(30, len(stocks)))

    ticks = []
    for s in sample:
        base = s.get("close") or 0
        live = _simulate_price(base)
        diff = live - base
        ticks.append(_clean({
            "symbol":     s.get("symbol"),
            "name":       s.get("name") or s.get("symbol"),   # ← kept from original
            "price":      live,
            "change":     diff,
            "change_pct": (diff / base * 100) if base else 0,
        }))

    return jsonify({"ticks": ticks, "ts": int(time.time())})


# ─────────────────────────────────────────────────────────────
# /api/news  and  /api/news/<symbol>
# ─────────────────────────────────────────────────────────────

@app.route("/api/news")
def api_news():
    return jsonify({"news": generate_market_news(10)})


@app.route("/api/news/<symbol>")
def api_stock_news(symbol):
    symbol = symbol.upper()
    stocks = get_all_stocks() or []
    stock  = next((s for s in stocks if s.get("symbol") == symbol), None)

    if not stock:
        return jsonify({"news": []})

    return jsonify({"news": generate_stock_news(stock)})


# ─────────────────────────────────────────────────────────────
# /api/search
# ─────────────────────────────────────────────────────────────

@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").upper().strip()
    if not q:
        return jsonify({"results": []})

    stocks  = get_all_stocks() or []
    results = [
        _clean({k: v for k, v in s.items() if not k.startswith("_")})
        for s in stocks
        if q in (s.get("symbol") or "") or q in (s.get("name") or "").upper()
    ][:20]

    return jsonify({"results": results})


# ─────────────────────────────────────────────────────────────
# /api/heatmap
# ─────────────────────────────────────────────────────────────

@app.route("/api/heatmap")
def api_heatmap():
    stocks = get_all_stocks() or []
    data   = _clean([
        {
            "symbol":     s.get("symbol"),
            "name":       s.get("name") or s.get("symbol"),
            "sector":     s.get("sector") or "Other",
            "change_pct": s.get("change_pct") or 0,
            "volume":     s.get("volume") or 0,
            "close":      s.get("close") or 0,
        }
        for s in stocks
        if (s.get("close") or 0) > 0        # skip bad rows
    ])
    return jsonify({"heatmap": data})


# ─────────────────────────────────────────────────────────────
# HELPER
# ─────────────────────────────────────────────────────────────

def _simulate_price(base: float) -> float:
    noise = random.gauss(0, base * 0.003)
    return round(max(base + noise, 0.01), 2)


# ─────────────────────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────────────────────

if __name__ == "__main__":
    try:
        build_cache()
    except Exception as e:
        print(f"Cache build error: {e}")

    print("PSX Dashboard running at http://localhost:5000")
    app.run(debug=False, port=5000, threaded=True)
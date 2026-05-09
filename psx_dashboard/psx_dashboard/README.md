# PSX Analytics Dashboard
### Pakistan Stock Exchange — Big Data & ML Analytics System

## 🚀 Quick Start

### 1. Clone / Extract Project
```bash
cd psx_dashboard
```

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Place Dataset
Put your PSX CSV files at:
```
data/raw/archive/SYMBOL (Company Name).csv
```
Or update the `DATA_DIR` path in `backend/data_loader.py`.

### 4. Run the Server
```bash
cd backend
python app.py
```

### 5. Open Dashboard
Visit: **http://localhost:5000**

---

## 📁 Folder Structure

```
psx_dashboard/
├── backend/
│   ├── app.py              ← Flask API server
│   ├── data_loader.py      ← CSV loader + technical indicators
│   ├── ml_model.py         ← ML prediction engine (Linear Regression)
│   └── news_generator.py   ← Realistic market news generator
├── frontend/
│   ├── index.html          ← Main dashboard page
│   └── static/
│       ├── css/
│       │   └── dashboard.css
│       └── js/
│           └── app.js
├── requirements.txt
└── README.md
```

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/stocks` | All stocks with latest stats |
| GET | `/api/stock/<SYMBOL>` | Single stock details |
| GET | `/api/stock/<SYMBOL>/history` | OHLCV + indicators (365 days) |
| GET | `/api/predict/<SYMBOL>` | ML price prediction + signal |
| GET | `/api/market-summary` | Overview, gainers, losers, sectors |
| GET | `/api/live-tick` | Simulated live price ticks |
| GET | `/api/news` | Market news headlines |
| GET | `/api/news/<SYMBOL>` | Stock-specific news |
| GET | `/api/search?q=QUERY` | Search stocks |
| GET | `/api/heatmap` | Data for market heatmap |

---

## 🤖 ML Model

- **Algorithm**: Linear Regression (sklearn)
- **Features**: 10-day normalized price window, RSI, volatility ratio, volume ratio
- **Output**: Next-day return prediction (%), Buy/Hold/Sell signal, confidence score
- **Fallback**: Momentum-based prediction for stocks with insufficient history

---

## ✨ Features

- 📈 Live market simulation with auto-refresh
- 🤖 AI-powered price prediction with signals
- 📊 Candlestick/Line/Volume charts with MA & RSI indicators
- 🔥 Market heatmap (color = change, size = volume)
- 🚀 Top gainers & losers dashboard
- 📰 Realistic financial news generator
- ⭐ Persistent watchlist with comparison chart
- 🔔 Real-time price alerts
- 🔍 Live search across 471 stocks
- 💼 Portfolio simulator
- 👤 User profile with risk assessment

---

## 📦 Libraries Used

| Library | Purpose |
|---------|---------|
| Flask | Backend API server |
| Pandas | CSV loading & data processing |
| NumPy | Numerical computations |
| Scikit-learn | Linear Regression ML model |
| Chart.js | Interactive financial charts |
| Flask-CORS | Cross-origin requests |

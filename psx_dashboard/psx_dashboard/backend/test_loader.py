from data_loader import get_all_stocks, get_stock_history

stocks = get_all_stocks()
print("Total stocks:", len(stocks))

print("Sample:", stocks[0])

hist = get_stock_history(stocks[0]["symbol"])
print("History rows:", len(hist))
print("Last row:", hist[-1])
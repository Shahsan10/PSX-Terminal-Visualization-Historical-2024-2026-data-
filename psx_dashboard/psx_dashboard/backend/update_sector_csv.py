# update_sector_csv.py
"""
Fix the 'sector' column in final_psx.csv based on SECTOR_MAP.
Unknown symbols will be printed for manual checking.
"""

import pandas as pd
from pathlib import Path

# -------------------- Paths --------------------
DATA_DIR = Path(r"C:\Users\shahe\Downloads\psx_dashboard (4)\psx_dashboard\psx_dashboard\data\processed")
CSV_FILE = DATA_DIR / "final_psx.csv"

# -------------------- Sector Map --------------------
SECTOR_MAP = {
    "Textile": ["AABS","AATM","AHTM","ALTN","AMTEX","ARCTM","ARUJ","BELA"],
    "Banking": ["ABL","AKBL","BIPL","BOP","BAHL","BAFL","HBL","MCB","NBP","UBL","SNBL","FABL","MEBL","JSBL"],
    "Energy": ["APL","ARL","ATRL","BYCO","CNERGY","HUBC","KEL","MARI","OGDC","PPL","PSO","SNGP","SSGC"],
    "Cement": ["ACPL","BWCL","CHCC","DCL","DGKC","FCCL","KOHC","LUCK","MLCF","PIOC","POWER"],
    "Pharma": ["ABOT","AGP","FEROZ","GLAXO","HINOON","SEARL","SPHM"],
    "Technology": ["NETSOL","SYS","TRG"],
    "Fertilizer": ["DAWH","EFERT","ENGRO","FFC","FFBL","FATIMA"],
    "Steel": ["AGHA","ASTL","MUGHAL","ISL","BECO"],
    "Auto": ["INDU","PSMC","SAZEW","MTL","AGIL","GHCL"],
    "Insurance": ["AICL","AIICO","EFU","JLICL","SIL"],
}

# -------------------- Load CSV --------------------
df = pd.read_csv(CSV_FILE)

# Normalize symbol column
df["symbol"] = df["symbol"].astype(str).str.upper().str.strip()

# -------------------- Map Sectors --------------------
def assign_sector(symbol):
    for sector, symbols in SECTOR_MAP.items():
        if symbol in symbols:
            return sector
    return "Other"

df["sector"] = df["symbol"].apply(assign_sector)

# -------------------- Find unknown symbols --------------------
all_sector_symbols = [s for syms in SECTOR_MAP.values() for s in syms]
unknown_symbols = df.loc[~df["symbol"].isin(all_sector_symbols), "symbol"].unique()

if len(unknown_symbols) > 0:
    print("⚠️ Unknown symbols not in SECTOR_MAP (consider adding them):")
    for sym in unknown_symbols:
        print(sym)

# -------------------- Save fixed CSV --------------------
df.to_csv(CSV_FILE, index=False)
print(f"✅ CSV updated successfully: {CSV_FILE}")
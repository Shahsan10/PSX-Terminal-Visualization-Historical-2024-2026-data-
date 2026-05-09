"""
PSX Fake but Realistic Market News Generator
"""
import random
from datetime import datetime, timedelta

TEMPLATES_BULLISH = [
    "{name} ({symbol}) surges {pct}% as investor confidence grows amid strong quarterly outlook.",
    "Analysts upgrade {name} to 'Outperform' citing robust revenue momentum and sector tailwinds.",
    "{sector} sector rallies — {name} leads gains with strong buying volumes on the PSX.",
    "Foreign institutional investors increase stake in {name} ({symbol}), pushing prices higher.",
    "{name} records highest single-day volume in 3 months as breakout confirmed above resistance.",
    "PSX Insight: {name} shows classic accumulation pattern; technical analysts eye {pct}% upside.",
    "Strong earnings preview boosts {name} shares; {sector} outperforms broader index today.",
    "Market buzz: {name} ({symbol}) enters oversold recovery zone, momentum traders jump in.",
]

TEMPLATES_BEARISH = [
    "{name} ({symbol}) slips {pct}% amid profit-taking and broader market pressure.",
    "Sector rotation hits {sector} stocks — {name} among top losers in today's session.",
    "Analysts flag near-term headwinds for {name} as macroeconomic uncertainty weighs on sentiment.",
    "{name} breaks below key support level; technical sell signals trigger further downside.",
    "Institutional sell-off in {name} ({symbol}) raises concerns over Q2 performance outlook.",
    "Rising inflation fears dampen appeal of {sector} stocks; {name} leads sector decline.",
    "Foreign outflows from {name} continue for third straight session amid PKR volatility.",
    "PSX Alert: {name} volume surges on downside — distribution phase suspected by analysts.",
]

TEMPLATES_NEUTRAL = [
    "PSX holds steady as investors await SBP policy announcement — {name} trades flat.",
    "Mixed signals for {sector} — {name} consolidates near 52-week average amid thin volumes.",
    "Market awaits macroeconomic data; {name} ({symbol}) in range-bound trading.",
    "Corporate governance update: {name} announces board reshuffle ahead of AGM season.",
    "PSX KSE-100 index shows resilience despite global headwinds; {name} tracks sideways.",
    "PSX liquidity improves as SECP introduces new circuit breaker rules for {sector} stocks.",
    "Analysts divided on {name} outlook — consensus target revised amid mixed fundamentals.",
]

MARKET_HEADLINES = [
    "KSE-100 Index eyes fresh all-time high as foreign inflows accelerate into Pakistan equities.",
    "Pakistan Stock Exchange posts third consecutive week of gains; banking sector leads charge.",
    "SBP holds interest rate steady — PSX reacts positively as liquidity conditions ease.",
    "IMF program on track: Pakistan's fiscal deficit narrows, PSX surges 1,200 points.",
    "MSCI frontier market review: PSX stocks under watch for potential reclassification.",
    "Oil price volatility creates mixed signals for PSX energy sector heavyweights.",
    "Remittance inflows hit record high — PKR stabilizes, boosting PSX investor sentiment.",
    "PSX circuit breakers triggered in 3 stocks as volatility index spikes 12%.",
    "SECP cracks down on market manipulation — suspicious trading in 5 PSX scrips investigated.",
    "Pakistan GDP growth revised upward to 3.2% — economists bullish on equity markets.",
    "China-Pakistan CPEC Phase II announcement sparks rally in construction and cement sectors.",
    "Digital banking transformation: Fintech stocks on PSX gain as SBP relaxes regulations.",
    "Earnings season begins — analysts project 15% average earnings growth for KSE-100 companies.",
    "Global commodity rally benefits PSX fertilizer stocks; ENGRO, FFC among top gainers.",
    "PSX trading volumes hit 3-month high as retail investor participation surges.",
]

def generate_stock_news(stock):
    """Generate 2-3 news items for a given stock dict."""
    change_pct = abs(stock.get("change_pct", 0))
    is_bullish = stock.get("bullish", True)
    symbol = stock["symbol"]
    name = stock["name"]
    sector = stock.get("sector", "General")
    pct = round(change_pct, 1)

    news = []
    templates = TEMPLATES_BULLISH if is_bullish else TEMPLATES_BEARISH
    neutral = TEMPLATES_NEUTRAL

    # Primary news
    t = random.choice(templates)
    news.append({
        "headline": t.format(name=name, symbol=symbol, sector=sector, pct=pct),
        "time": _random_time(),
        "type": "bullish" if is_bullish else "bearish",
        "source": random.choice(["PSX Insight", "The News", "Dawn Business", "Business Recorder", "ARY Business"]),
    })

    # Neutral news
    t2 = random.choice(neutral)
    news.append({
        "headline": t2.format(name=name, symbol=symbol, sector=sector, pct=pct),
        "time": _random_time(minutes_ago=random.randint(30, 180)),
        "type": "neutral",
        "source": random.choice(["Bloomberg Pakistan", "Reuters Karachi", "PSX Wire", "Finance.pk"]),
    })

    return news

def generate_market_news(n=8):
    """Generate n general market news headlines."""
    selected = random.sample(MARKET_HEADLINES, min(n, len(MARKET_HEADLINES)))
    result = []
    for i, h in enumerate(selected):
        result.append({
            "headline": h,
            "time": _random_time(minutes_ago=i * 25),
            "type": random.choice(["bullish", "bearish", "neutral"]),
            "source": random.choice(["Dawn Business", "Business Recorder", "The News", "Geo Business", "ARY Business", "Bloomberg Pakistan"]),
        })
    return result

def _random_time(minutes_ago=None):
    if minutes_ago is None:
        minutes_ago = random.randint(1, 60)
    t = datetime.now() - timedelta(minutes=minutes_ago)
    return t.strftime("%H:%M")

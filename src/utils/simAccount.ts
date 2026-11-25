import type { PendingSimOrder, PositionLot, SimAccountState } from '../state/types';

export function createInitialAccount(initialCash = 200000): SimAccountState {
  return {
    initialCash,
    cash: initialCash,
    lots: [],
    realizedPnl: 0,
    pendingOrder: null,
    trades: [],
    lotSize: 100,
  };
}

export interface AccountSummary {
  totalShares: number;
  sellableShares: number;
  lockedShares: number;
  avgCost: number;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPct: number;
  realizedPnl: number;
  totalEquity: number;
  totalReturnPct: number;
}

export function getAccountSummary(
  account: SimAccountState,
  currentPrice: number,
  cursorDate: string
): AccountSummary {
  let totalShares = 0;
  let sellableShares = 0;
  let totalCost = 0;

  for (const lot of account.lots) {
    totalShares += lot.shares;
    totalCost += lot.shares * lot.costPrice;
    // Strict A-share T+1 rule: only shares bought on an earlier trading day can be sold
    if (lot.buyDate < cursorDate) {
      sellableShares += lot.shares;
    }
  }

  const avgCost = totalShares > 0 ? totalCost / totalShares : 0;
  const marketValue = totalShares * currentPrice;
  const unrealizedPnl = totalShares > 0 ? (currentPrice - avgCost) * totalShares : 0;
  const unrealizedPct = avgCost > 0 && totalShares > 0 ? ((currentPrice - avgCost) / avgCost) * 100 : 0;
  const totalEquity = account.cash + marketValue;
  const totalReturnPct =
    account.initialCash > 0 ? ((totalEquity - account.initialCash) / account.initialCash) * 100 : 0;

  return {
    totalShares,
    sellableShares,
    lockedShares: totalShares - sellableShares,
    avgCost,
    marketValue,
    unrealizedPnl,
    unrealizedPct,
    realizedPnl: account.realizedPnl,
    totalEquity,
    totalReturnPct,
  };
}

export interface FillResult {
  account: SimAccountState;
  filled: boolean;
  message?: string;
}

/** Execute a pending order at the next bar's open price under A-share整手 & T+1 rules */
export function fillPendingOrderAtOpen(
  account: SimAccountState,
  order: PendingSimOrder,
  openPrice: number,
  barDate: string,
  barTime: string | undefined,
  barMs: number
): FillResult {
  const shares = Math.max(100, Math.floor(order.shares / 100) * 100);
  if (order.action === 'buy') {
    const cost = shares * openPrice;
    if (cost > account.cash) {
      // Adjust down to affordable整手 if possible
      const affordable = Math.floor(account.cash / (openPrice * 100)) * 100;
      if (affordable < 100) {
        return {
          account: { ...account, pendingOrder: null },
          filled: false,
          message: '可用资金不足 1 手，模拟买入未成交',
        };
      }
      const adjCost = affordable * openPrice;
      const newLot: PositionLot = { shares: affordable, buyDate: barDate, costPrice: openPrice };
      return {
        account: {
          ...account,
          cash: account.cash - adjCost,
          lots: [...account.lots, newLot],
          pendingOrder: null,
          trades: [
            ...account.trades,
            {
              id: `tr-${barMs}-${account.trades.length}`,
              action: 'buy',
              timestamp: barMs,
              date: barDate,
              time: barTime,
              price: openPrice,
              shares: affordable,
            },
          ],
        },
        filled: true,
        message: `已按开盘价 ${openPrice.toFixed(2)} 成交买入 ${affordable} 股`,
      };
    }

    const newLot: PositionLot = { shares, buyDate: barDate, costPrice: openPrice };
    return {
      account: {
        ...account,
        cash: account.cash - cost,
        lots: [...account.lots, newLot],
        pendingOrder: null,
        trades: [
          ...account.trades,
          {
            id: `tr-${barMs}-${account.trades.length}`,
            action: 'buy',
            timestamp: barMs,
            date: barDate,
            time: barTime,
            price: openPrice,
            shares,
          },
        ],
      },
      filled: true,
      message: `已按开盘价 ${openPrice.toFixed(2)} 成交买入 ${shares} 股`,
    };
  }

  // SELL: strictly T+1 sellable lots (FIFO)
  let remainingToSell = shares;
  const nextLots: PositionLot[] = [];
  let soldShares = 0;
  let pnl = 0;

  for (const lot of account.lots) {
    if (remainingToSell > 0 && lot.buyDate < barDate) {
      const take = Math.min(lot.shares, remainingToSell);
      soldShares += take;
      pnl += (openPrice - lot.costPrice) * take;
      remainingToSell -= take;
      if (lot.shares > take) {
        nextLots.push({ ...lot, shares: lot.shares - take });
      }
    } else {
      nextLots.push(lot);
    }
  }

  if (soldShares === 0) {
    return {
      account: { ...account, pendingOrder: null },
      filled: false,
      message: 'A 股 T+1 限制：当前无可卖持仓，模拟卖出未成交',
    };
  }

  return {
    account: {
      ...account,
      cash: account.cash + soldShares * openPrice,
      lots: nextLots,
      realizedPnl: account.realizedPnl + pnl,
      pendingOrder: null,
      trades: [
        ...account.trades,
        {
          id: `tr-${barMs}-${account.trades.length}`,
          action: 'sell',
          timestamp: barMs,
          date: barDate,
          time: barTime,
          price: openPrice,
          shares: soldShares,
        },
      ],
    },
    filled: true,
    message: `已按开盘价 ${openPrice.toFixed(2)} 成交卖出 ${soldShares} 股（盈亏 ${
      pnl >= 0 ? '+' : ''
    }${pnl.toFixed(0)}）`,
  };
}

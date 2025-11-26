export interface FixClientConfig {
  host: string;
  port: number;
  senderCompId: string;
  targetCompId: string;
  heartBtInt: number;
  username?: string;
  password?: string;
  resetSeqNum?: boolean;
  log?: (level: 'debug' | 'info' | 'warn' | 'error', message: string, meta?: unknown) => void;
}

export interface QuoteLevel {
  price: number;
  size: number;
  time?: string;
}

export interface MarketDataSnapshot {
  subscriptionId: string;
  symbol: string;
  bids: QuoteLevel[];
  offers: QuoteLevel[];
  trades: QuoteLevel[];
}

export interface MarketDataIncrementalUpdate {
  subscriptionId: string;
  symbol: string;
  bidsDelta: QuoteLevel[];
  offersDelta: QuoteLevel[];
  tradesDelta: QuoteLevel[];
}

export interface MarketDataSubscriptionParams {
  symbol: string;
  subscriptionRequestType?: 'snapshot' | 'snapshotAndUpdates';
  marketDepth?: number;
}

export type OrderSide = 'buy' | 'sell';

export type OrderType = 'market' | 'limit';

export type TimeInForce = 'day' | 'gtc' | 'ioc' | 'fok';

export interface PlaceOrderParams {
  symbol: string;
  side: OrderSide;
  quantity: number;
  type: OrderType;
  price?: number;
  timeInForce?: TimeInForce;
  account?: string;
  clientOrderId?: string;
  text?: string;
}

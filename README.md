# FIX 4.4 Market Data Client

A small Node.js library that implements a FIX 4.4 client focused on market data, such as real-time gold price via **XAU/USD**. It is designed to be imported and used from other Node.js services.

> Note: This library focuses on the FIX session and market data flows. It expects a working FIX 4.4 market data server (the user provides host/port and credentials at runtime).

## Features

- Node.js + TypeScript implementation
- TCP-based FIX 4.4 client (plaintext for now, transport is structured so TLS can be added later)
- Basic FIX 4.4 session layer:
  - Logon (A) and Logout (5)
  - Heartbeat (0) and TestRequest (1)
  - Inbound/outbound message sequence numbers
  - Heartbeat interval handling
  - Graceful disconnect helpers
- FIX 4.4 codec:
  - Encode JS objects into FIX strings (header + body + trailer)
  - Decode FIX strings into structured JS objects
  - Validates BodyLength (9) and CheckSum (10)
  - Uses SOH (\x01) as the delimiter
- Market data support for gold price (or any symbol):
  - MarketDataRequest (V)
  - MarketDataSnapshotFullRefresh (W)
  - MarketDataIncrementalRefresh (X)
  - Normalized snapshot and incremental update structures
  - Keeps latest snapshot per symbol in memory
- Simple demo for XAU/USD that reads configuration from environment variables

## Installation

```bash
npm install fix44-marketdata-client
# or
yarn add fix44-marketdata-client
```

> This repository is already configured as an npm library (TypeScript sources in `src/`, compiled output in `dist/`).

## Basic Usage (Library)

### Creating a client and subscribing to XAU/USD

```ts
import { FixClient, type FixClientConfig } from 'fix44-marketdata-client';

const config: FixClientConfig = {
  host: process.env.FIX_HOST!,
  port: Number(process.env.FIX_PORT ?? 0),
  senderCompId: process.env.FIX_SENDER_COMP_ID!,
  targetCompId: process.env.FIX_TARGET_COMP_ID!,
  heartBtInt: Number(process.env.FIX_HEARTBTINT ?? 30),
  username: process.env.FIX_USERNAME,
  password: process.env.FIX_PASSWORD
};

const client = new FixClient(config);

client.on('sessionError', (error) => {
  console.error('FIX session error', error);
});

client.on('logon', () => {
  console.log('FIX logon successful');
});

client.on('marketDataSnapshot', (snapshot) => {
  console.log('Initial snapshot for', snapshot.symbol, snapshot);

  const latest = client.getLatestQuote(snapshot.symbol);
  console.log('Latest quote:', latest);
});

client.on('marketData', (update) => {
  console.log('Incremental update for', update.symbol, update);

  const latest = client.getLatestQuote(update.symbol);
  console.log('Latest quote:', latest);
});

async function run() {
  await client.connectAndLogon();

  const subscriptionId = client.subscribeMarketData({ symbol: 'XAU/USD' });
  console.log('Subscribed to XAU/USD with id', subscriptionId);
}

run().catch((err) => {
  console.error('Error running FIX client', err);
});
```

### Public API

#### `class FixClient`

Constructor:

```ts
new FixClient(config: FixClientConfig);
```

Config:

```ts
export interface FixClientConfig {
  host: string;          // FIX server hostname or IP
  port: number;          // FIX server TCP port
  senderCompId: string;  // Tag 49
  targetCompId: string;  // Tag 56
  heartBtInt: number;    // Heartbeat interval in seconds (tag 108)
  username?: string;     // Optional (tag 553)
  password?: string;     // Optional (tag 554)
  resetSeqNum?: boolean; // Optional, if true sends 141=Y on logon
  log?: (                // Optional logger hook
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    meta?: unknown
  ) => void;
}
```

Methods:

- `connect(): Promise<void>` – Establish a TCP connection to the FIX server.
- `logon(timeoutMs?: number): Promise<void>` – Send a FIX Logon and wait for confirmation.
- `connectAndLogon(timeoutMs?: number): Promise<void>` – Convenience helper to call `connect()` then `logon()`.
- `logout(timeoutMs?: number): Promise<void>` – Send FIX Logout and wait for confirmation.
- `disconnect(): Promise<void>` – Close the TCP connection and clear heartbeat timers.
- `logoutAndDisconnect(): Promise<void>` – Gracefully log out, then close the TCP connection.
- `placeOrder(params: PlaceOrderParams): string` – Send `NewOrderSingle (D)` for a symbol and return the client order ID.
- `subscribeMarketData(params: MarketDataSubscriptionParams): string` – Send `MarketDataRequest (V)` for a symbol and return the generated subscription ID.
- `getLatestQuote(symbol: string): { bid?: QuoteLevel; ask?: QuoteLevel } | undefined` – Return the latest known top-of-book bid/ask for a symbol based on the last snapshot and incremental updates.

Events (via `EventEmitter`):

- `'logon'` – Emitted when a Logon (35=A) response is received.
- `'logout'` – Emitted when a Logout (35=5) is received.
- `'sessionError'` – Emitted when there is a session/codec/network error.
- `'marketDataSnapshot'` – Emitted for `MarketDataSnapshotFullRefresh (35=W)` messages with a normalized snapshot:

  ```ts
  export interface MarketDataSnapshot {
    subscriptionId: string;
    symbol: string;
    bids: QuoteLevel[];
    offers: QuoteLevel[];
    trades: QuoteLevel[];
  }

  export interface QuoteLevel {
    price: number;
    size: number;
    time?: string;
  }
  ```

- `'marketData'` – Emitted for `MarketDataIncrementalRefresh (35=X)` messages with normalized deltas:

  ```ts
  export interface MarketDataIncrementalUpdate {
    subscriptionId: string;
    symbol: string;
    bidsDelta: QuoteLevel[];
    offersDelta: QuoteLevel[];
    tradesDelta: QuoteLevel[];
  }
  ```

### Market Data Subscription Parameters

```ts
export interface MarketDataSubscriptionParams {
  symbol: string; // e.g. 'XAU/USD'
  subscriptionRequestType?: 'snapshot' | 'snapshotAndUpdates'; // default: 'snapshotAndUpdates'
  marketDepth?: number; // default: 1
}
```

### Order Placement

```ts
export type OrderSide = 'buy' | 'sell';

export type OrderType = 'market' | 'limit';

export type TimeInForce = 'day' | 'gtc' | 'ioc' | 'fok';

export interface PlaceOrderParams {
  symbol: string;
  side: OrderSide;
  quantity: number;
  type: OrderType;
  price?: number; // required for limit orders
  timeInForce?: TimeInForce; // default: 'day'
  account?: string;
  clientOrderId?: string;
  text?: string;
}
```

## Demo: Real-time Gold Price (XAU/USD)

A small demo script is provided at `src/demo/goldPrice.ts`.

It expects the following environment variables:

- `FIX_HOST` – FIX server hostname
- `FIX_PORT` – FIX server TCP port
- `FIX_SENDER_COMP_ID` – SenderCompID (tag 49)
- `FIX_TARGET_COMP_ID` – TargetCompID (tag 56)
- `FIX_USERNAME` – Optional username (tag 553)
- `FIX_PASSWORD` – Optional password (tag 554)
- `FIX_HEARTBTINT` – Optional heartbeat interval in seconds (default: 30)

Run it with:

```bash
npm install
npm run build
npm run demo:gold
```

Given a working FIX 4.4 market data endpoint, you should see an initial snapshot and then incremental updates for **XAU/USD**, along with a derived `getLatestQuote()` output.

## FIX Codec

The library exposes the FIX codec so it can be reused directly if needed:

```ts
import {
  encodeFixMessage,
  decodeFixMessage,
  SOH,
  type FixField,
  type ParsedFixMessage
} from 'fix44-marketdata-client';

const fields: FixField[] = [
  { tag: '98', value: '0' },
  { tag: '108', value: '30' }
];

const raw = encodeFixMessage({
  msgType: 'A',
  seqNum: 1,
  senderCompId: 'SENDER',
  targetCompId: 'TARGET',
  fields
});

const parsed: ParsedFixMessage = decodeFixMessage(raw);
console.log(parsed.msgType); // 'A'
console.log(parsed.fieldMap['98']); // '0'
```

The codec:

- Builds a complete FIX 4.4 message including header (8/9/35/49/56/34/52) and trailer (10).
- Validates `BodyLength (9)` and `CheckSum (10)` on decode.
- Uses `SOH (\x01)` as the field delimiter.

## Development

- **Build:** `npm run build`
- **Lint:** `npm run lint`
- **Test:** `npm test`

TypeScript sources live under `src/`. Compiled output goes to `dist/`.

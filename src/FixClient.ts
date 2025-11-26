import { EventEmitter } from 'events';
import net, { Socket } from 'net';
import { decodeFixMessage, encodeFixMessage, FixField, ParsedFixMessage, SOH } from './fixCodec';
import {
  FixClientConfig,
  MarketDataIncrementalUpdate,
  MarketDataSnapshot,
  MarketDataSubscriptionParams,
  QuoteLevel,
  PlaceOrderParams
} from './types';

interface MarketDataSubscriptionState {
  subscriptionId: string;
  symbol: string;
}

export type FixClientEventMap = {
  logon: () => void;
  logout: () => void;
  sessionError: (error: Error) => void;
  marketDataSnapshot: (snapshot: MarketDataSnapshot) => void;
  marketData: (update: MarketDataIncrementalUpdate) => void;
};

export type FixClientEvent = keyof FixClientEventMap;

export interface InternalFixClientConfig extends FixClientConfig {
  socketFactory?: () => Socket;
}

export class FixClient extends EventEmitter {
  private readonly config: InternalFixClientConfig;
  private socket: Socket | null = null;
  private connected = false;
  private loggedOn = false;
  private outboundSeqNum = 1;
  private inboundSeqNum = 1;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private incomingBuffer = '';
  private subscriptionSeq = 0;
  private orderSeq = 0;

  private readonly subscriptionsById = new Map<string, MarketDataSubscriptionState>();
  private readonly latestSnapshotBySymbol = new Map<string, MarketDataSnapshot>();

  constructor(config: InternalFixClientConfig) {
    super();
    this.config = config;
  }

  override on<Event extends FixClientEvent>(event: Event, listener: FixClientEventMap[Event]): this {
    return super.on(event, listener);
  }

  override once<Event extends FixClientEvent>(event: Event, listener: FixClientEventMap[Event]): this {
    return super.once(event, listener);
  }

  override off<Event extends FixClientEvent>(event: Event, listener: FixClientEventMap[Event]): this {
    return super.off(event, listener);
  }

  protected override emit<Event extends FixClientEvent>(
    event: Event,
    ...args: Parameters<FixClientEventMap[Event]>
  ): boolean {
    return super.emit(event, ...args);
  }

  async connect(): Promise<void> {
    if (this.connected && this.socket) {
      return;
    }

    const { host, port } = this.config;

    this.log('info', `Connecting to FIX server ${host}:${port}`);

    this.socket = this.config.socketFactory ? this.config.socketFactory() : new net.Socket();

    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not created'));
        return;
      }

      const onError = (err: Error): void => {
        this.log('error', 'Socket error during connect', err);
        this.socket?.removeListener('connect', onConnect);
        this.socket?.removeListener('error', onError);
        reject(err);
      };

      const onConnect = (): void => {
        this.log('info', 'TCP connection established');
        this.connected = true;
        this.socket?.removeListener('connect', onConnect);
        this.socket?.removeListener('error', onError);
        this.setupSocketHandlers();
        resolve();
      };

      this.socket.once('error', onError);
      this.socket.once('connect', onConnect);
      this.socket.connect(port, host);
    });
  }

  async logon(timeoutMs = 10000): Promise<void> {
    if (!this.connected || !this.socket) {
      throw new Error('Socket is not connected. Call connect() first.');
    }

    if (this.loggedOn) {
      return;
    }

    this.sendLogon();

    await this.waitForEvent('logon', timeoutMs);
  }

  async connectAndLogon(timeoutMs = 10000): Promise<void> {
    await this.connect();
    await this.logon(timeoutMs);
  }

  async logout(timeoutMs = 10000): Promise<void> {
    if (!this.loggedOn) {
      return;
    }

    this.sendLogout();

    try {
      await this.waitForEvent('logout', timeoutMs);
    } catch (err) {
      this.log('warn', 'Timeout waiting for Logout response', err as Error);
    }
  }

  async disconnect(): Promise<void> {
    this.clearHeartbeat();

    if (this.socket && this.connected) {
      this.log('info', 'Closing TCP connection');
      await new Promise<void>((resolve) => {
        this.socket?.once('close', () => resolve());
        this.socket?.end();
      });
    }

    this.connected = false;
    this.loggedOn = false;
    this.socket = null;
  }

  async logoutAndDisconnect(): Promise<void> {
    await this.logout();
    await this.disconnect();
  }

  placeOrder(params: PlaceOrderParams): string {
    if (!this.loggedOn) {
      throw new Error('FIX session is not logged on');
    }

    if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
      throw new Error('Order quantity must be a positive number');
    }

    if (params.type === 'limit') {
      if (params.price === undefined || !Number.isFinite(params.price)) {
        throw new Error('Limit orders require a valid price');
      }
    }

    const clOrdId = params.clientOrderId ?? this.nextClOrdId();

    const side = params.side === 'buy' ? '1' : '2';
    const ordType = params.type === 'market' ? '1' : '2';

    const fields: FixField[] = [
      { tag: '11', value: clOrdId }, // ClOrdID
      { tag: '21', value: '1' }, // HandlInst (Automated execution order, private, no broker intervention)
      { tag: '55', value: params.symbol }, // Symbol
      { tag: '54', value: side }, // Side
      { tag: '38', value: params.quantity.toString() }, // OrderQty
      { tag: '40', value: ordType }, // OrdType
      { tag: '60', value: this.formatUtcTimestamp(new Date()) } // TransactTime
    ];

    if (params.type === 'limit' && params.price !== undefined) {
      fields.push({ tag: '44', value: params.price.toString() }); // Price
    }

    if (params.timeInForce) {
      let tif: string;
      switch (params.timeInForce) {
        case 'gtc':
          tif = '1';
          break;
        case 'ioc':
          tif = '3';
          break;
        case 'fok':
          tif = '4';
          break;
        case 'day':
        default:
          tif = '0';
          break;
      }

      fields.push({ tag: '59', value: tif }); // TimeInForce
    }

    if (params.account) {
      fields.push({ tag: '1', value: params.account }); // Account
    }

    if (params.text) {
      fields.push({ tag: '58', value: params.text }); // Text
    }

    this.sendMessage('D', fields);

    return clOrdId;
  }

  subscribeMarketData(params: MarketDataSubscriptionParams): string {
    if (!this.loggedOn) {
      throw new Error('FIX session is not logged on');
    }

    const symbol = params.symbol;
    const subscriptionRequestType = params.subscriptionRequestType ?? 'snapshotAndUpdates';
    const marketDepth = params.marketDepth ?? 1;

    const subscriptionId = this.nextSubscriptionId();

    this.subscriptionsById.set(subscriptionId, {
      subscriptionId,
      symbol
    });

    const fields: FixField[] = [
      { tag: '262', value: subscriptionId }, // MDReqID
      { tag: '263', value: subscriptionRequestType === 'snapshot' ? '0' : '1' }, // SubscriptionRequestType
      { tag: '264', value: marketDepth.toString() }, // MarketDepth
      { tag: '267', value: '3' }, // NoMDEntryTypes (Bid, Offer, Trade)
      { tag: '269', value: '0' }, // MDEntryType = Bid
      { tag: '269', value: '1' }, // MDEntryType = Offer
      { tag: '269', value: '2' }, // MDEntryType = Trade
      { tag: '55', value: symbol } // Symbol
    ];

    this.sendMessage('V', fields);

    return subscriptionId;
  }

  getLatestQuote(symbol: string): { bid?: QuoteLevel; ask?: QuoteLevel } | undefined {
    const snapshot = this.latestSnapshotBySymbol.get(symbol);
    if (!snapshot) {
      return undefined;
    }

    const bid = snapshot.bids[0];
    const ask = snapshot.offers[0];

    return { bid, ask };
  }

  private setupSocketHandlers(): void {
    if (!this.socket) {
      return;
    }

    this.socket.on('data', (chunk: Buffer) => {
      const data = chunk.toString('utf8');
      this.incomingBuffer += data;
      this.processIncomingBuffer();
    });

    this.socket.on('error', (err: Error) => {
      this.log('error', 'Socket error', err);
      this.emit('sessionError', err);
    });

    this.socket.on('close', () => {
      this.log('info', 'Socket closed');
      this.clearHeartbeat();
      this.connected = false;
      this.loggedOn = false;
    });
  }

  private processIncomingBuffer(): void {
    const messages: string[] = [];

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const startIndex = this.incomingBuffer.indexOf('8=FIX.4.4');
      if (startIndex === -1) {
        break;
      }

      if (startIndex > 0) {
        this.incomingBuffer = this.incomingBuffer.slice(startIndex);
      }

      const firstSohIndex = this.incomingBuffer.indexOf(SOH);
      if (firstSohIndex === -1) {
        break;
      }

      const bodyLengthTagIndex = this.incomingBuffer.indexOf('9=', firstSohIndex + 1);
      if (bodyLengthTagIndex === -1) {
        break;
      }

      const sohAfterBodyLengthIndex = this.incomingBuffer.indexOf(SOH, bodyLengthTagIndex);
      if (sohAfterBodyLengthIndex === -1) {
        break;
      }

      const bodyLengthStr = this.incomingBuffer.substring(
        bodyLengthTagIndex + 2,
        sohAfterBodyLengthIndex
      );
      const bodyLength = Number.parseInt(bodyLengthStr, 10);

      if (!Number.isFinite(bodyLength)) {
        this.log('error', `Invalid BodyLength in incoming message: ${bodyLengthStr}`);
        this.emit(
          'sessionError',
          new Error(`Invalid BodyLength in incoming message: ${bodyLengthStr}`)
        );
        this.incomingBuffer = '';
        break;
      }

      const bodyStartIndex = sohAfterBodyLengthIndex + 1;
      const bodyEndIndex = bodyStartIndex + bodyLength - 1;

      if (this.incomingBuffer.length <= bodyEndIndex) {
        // Incomplete message body, wait for more data
        break;
      }

      const checksumTagIndex = this.incomingBuffer.indexOf('10=', bodyEndIndex + 1);
      if (checksumTagIndex === -1) {
        // Checksum not yet fully received
        break;
      }

      const sohAfterChecksumIndex = this.incomingBuffer.indexOf(SOH, checksumTagIndex);
      if (sohAfterChecksumIndex === -1) {
        // Incomplete checksum field
        break;
      }

      const rawMessage = this.incomingBuffer.slice(0, sohAfterChecksumIndex + 1);
      messages.push(rawMessage);

      this.incomingBuffer = this.incomingBuffer.slice(sohAfterChecksumIndex + 1);
    }

    for (const raw of messages) {
      this.handleRawMessage(raw);
    }
  }

  private handleRawMessage(raw: string): void {
    let parsed: ParsedFixMessage;

    try {
      parsed = decodeFixMessage(raw, {
        validateBodyLength: true,
        validateChecksum: true
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.log('error', 'Failed to decode FIX message', error);
      this.emit('sessionError', error);
      return;
    }

    const msgSeqNumStr = parsed.fieldMap['34'];
    const msgSeqNum = msgSeqNumStr ? Number.parseInt(msgSeqNumStr, 10) : NaN;

    if (Number.isFinite(msgSeqNum)) {
      if (msgSeqNum !== this.inboundSeqNum) {
        this.log(
          'warn',
          `Incoming MsgSeqNum mismatch, expected ${this.inboundSeqNum}, got ${msgSeqNum}`
        );
        this.emit(
          'sessionError',
          new Error(
            `Incoming MsgSeqNum mismatch, expected ${this.inboundSeqNum}, got ${msgSeqNum}`
          )
        );
        this.inboundSeqNum = msgSeqNum + 1;
      } else {
        this.inboundSeqNum += 1;
      }
    }

    this.handleParsedMessage(parsed);
  }

  private handleParsedMessage(msg: ParsedFixMessage): void {
    switch (msg.msgType) {
      case 'A':
        this.onLogon(msg);
        break;
      case '5':
        this.onLogout(msg);
        break;
      case '0':
        // Heartbeat
        break;
      case '1':
        this.onTestRequest(msg);
        break;
      case 'W':
        this.onMarketDataSnapshot(msg);
        break;
      case 'X':
        this.onMarketDataIncremental(msg);
        break;
      default:
        break;
    }
  }

  private onLogon(msg: ParsedFixMessage): void {
    const heartBtIntStr = msg.fieldMap['108'];
    const heartBtInt = heartBtIntStr
      ? Number.parseInt(heartBtIntStr, 10)
      : this.config.heartBtInt;

    this.loggedOn = true;
    this.startHeartbeat(heartBtInt);

    this.log('info', 'FIX Logon confirmed');
    this.emit('logon');
  }

  private onLogout(_: ParsedFixMessage): void {
    this.loggedOn = false;
    this.clearHeartbeat();
    this.log('info', 'FIX Logout received');
    this.emit('logout');
  }

  private onTestRequest(msg: ParsedFixMessage): void {
    const testReqId = msg.fieldMap['112'];

    const fields: FixField[] = [];
    if (testReqId) {
      fields.push({ tag: '112', value: testReqId });
    }

    this.sendMessage('0', fields);
  }

  private onMarketDataSnapshot(msg: ParsedFixMessage): void {
    const snapshot = this.normalizeSnapshot(msg);
    if (!snapshot) {
      return;
    }

    this.latestSnapshotBySymbol.set(snapshot.symbol, snapshot);
    this.emit('marketDataSnapshot', snapshot);
  }

  private onMarketDataIncremental(msg: ParsedFixMessage): void {
    const update = this.normalizeIncremental(msg);
    if (!update) {
      return;
    }

    const current = this.latestSnapshotBySymbol.get(update.symbol);
    if (current) {
      if (update.bidsDelta.length > 0) {
        current.bids = update.bidsDelta;
      }
      if (update.offersDelta.length > 0) {
        current.offers = update.offersDelta;
      }
      if (update.tradesDelta.length > 0) {
        current.trades = update.tradesDelta;
      }

      this.latestSnapshotBySymbol.set(update.symbol, current);
    } else {
      this.latestSnapshotBySymbol.set(update.symbol, {
        subscriptionId: update.subscriptionId,
        symbol: update.symbol,
        bids: update.bidsDelta,
        offers: update.offersDelta,
        trades: update.tradesDelta
      });
    }

    this.emit('marketData', update);
  }

  private normalizeSnapshot(msg: ParsedFixMessage): MarketDataSnapshot | null {
    const mdReqId = msg.fieldMap['262'];
    const noMdEntriesStr = msg.fieldMap['268'];

    if (!mdReqId || !noMdEntriesStr) {
      this.log('warn', 'MarketDataSnapshotFullRefresh missing required fields 262/268');
      return null;
    }

    const noMdEntries = Number.parseInt(noMdEntriesStr, 10);
    if (!Number.isFinite(noMdEntries) || noMdEntries <= 0) {
      this.log('warn', `Invalid NoMDEntries (268): ${noMdEntriesStr}`);
      return null;
    }

    const entries = this.parseMdEntries(msg, noMdEntries);

    const symbolFromMessage = msg.fieldMap['55'];
    const symbolFromEntries = entries[0]?.symbol;
    const symbol = symbolFromMessage ?? symbolFromEntries;

    if (!symbol) {
      this.log('warn', 'MarketDataSnapshotFullRefresh missing symbol (55)');
      return null;
    }

    const snapshot: MarketDataSnapshot = {
      subscriptionId: mdReqId,
      symbol,
      bids: [],
      offers: [],
      trades: []
    };

    for (const entry of entries) {
      const quote: QuoteLevel = {
        price: entry.price ?? 0,
        size: entry.size ?? 0,
        time: entry.time
      };

      switch (entry.type) {
        case '0':
          snapshot.bids.push(quote);
          break;
        case '1':
          snapshot.offers.push(quote);
          break;
        case '2':
          snapshot.trades.push(quote);
          break;
        default:
          break;
      }
    }

    return snapshot;
  }

  private normalizeIncremental(msg: ParsedFixMessage): MarketDataIncrementalUpdate | null {
    const mdReqId = msg.fieldMap['262'];
    const noMdEntriesStr = msg.fieldMap['268'];

    if (!mdReqId || !noMdEntriesStr) {
      this.log('warn', 'MarketDataIncrementalRefresh missing required fields 262/268');
      return null;
    }

    const noMdEntries = Number.parseInt(noMdEntriesStr, 10);

    if (!Number.isFinite(noMdEntries) || noMdEntries <= 0) {
      this.log('warn', `Invalid NoMDEntries (268): ${noMdEntriesStr}`);
      return null;
    }

    const entries = this.parseMdEntries(msg, noMdEntries);

    const symbolFromMessage = msg.fieldMap['55'];
    const symbolFromEntries = entries[0]?.symbol;
    const symbol = symbolFromMessage ?? symbolFromEntries;

    if (!symbol) {
      this.log('warn', 'MarketDataIncrementalRefresh missing symbol (55)');
      return null;
    }

    const update: MarketDataIncrementalUpdate = {
      subscriptionId: mdReqId,
      symbol,
      bidsDelta: [],
      offersDelta: [],
      tradesDelta: []
    };

    for (const entry of entries) {
      const quote: QuoteLevel = {
        price: entry.price ?? 0,
        size: entry.size ?? 0,
        time: entry.time
      };

      switch (entry.type) {
        case '0':
          update.bidsDelta.push(quote);
          break;
        case '1':
          update.offersDelta.push(quote);
          break;
        case '2':
          update.tradesDelta.push(quote);
          break;
        default:
          break;
      }
    }

    return update;
  }

  private parseMdEntries(
    msg: ParsedFixMessage,
    expectedCount: number
  ): Array<{ type: string; price?: number; size?: number; time?: string; symbol?: string }> {
    const entries: Array<{
      type: string;
      price?: number;
      size?: number;
      time?: string;
      symbol?: string;
    }> = [];

    const indexOfNoMdEntries = msg.fields.findIndex((field) => field.tag === '268');
    if (indexOfNoMdEntries === -1) {
      return entries;
    }

    let currentEntry:
      | { type: string; price?: number; size?: number; time?: string; symbol?: string }
      | null = null;
    let remaining = expectedCount;

    for (let i = indexOfNoMdEntries + 1; i < msg.fields.length && remaining > 0; i += 1) {
      const field = msg.fields[i];
      if (field.tag === '269') {
        if (currentEntry) {
          entries.push(currentEntry);
          remaining -= 1;
        }

        currentEntry = {
          type: String(field.value)
        };
      } else if (currentEntry) {
        switch (field.tag) {
          case '55':
            currentEntry.symbol = String(field.value);
            break;
          case '270':
            currentEntry.price = Number.parseFloat(String(field.value));
            break;
          case '271':
            currentEntry.size = Number.parseFloat(String(field.value));
            break;
          case '272':
          case '273':
          case '60':
            if (!currentEntry.time) {
              currentEntry.time = String(field.value);
            }
            break;
          default:
            break;
        }
      }
    }

    if (currentEntry && remaining > 0) {
      entries.push(currentEntry);
    }

    return entries;
  }

  private sendLogon(): void {
    const fields: FixField[] = [
      { tag: '98', value: '0' }, // EncryptMethod = None
      { tag: '108', value: this.config.heartBtInt.toString() } // HeartBtInt
    ];

    if (this.config.resetSeqNum) {
      fields.push({ tag: '141', value: 'Y' });
      this.outboundSeqNum = 1;
      this.inboundSeqNum = 1;
    }

    if (this.config.username) {
      fields.push({ tag: '553', value: this.config.username });
    }
    if (this.config.password) {
      fields.push({ tag: '554', value: this.config.password });
    }

    this.sendMessage('A', fields);
  }

  private sendLogout(): void {
    this.sendMessage('5', []);
  }

  private sendMessage(msgType: string, fields: FixField[]): void {
    if (!this.socket || !this.connected) {
      throw new Error('Cannot send FIX message: socket is not connected');
    }

    const raw = encodeFixMessage({
      msgType,
      seqNum: this.outboundSeqNum,
      senderCompId: this.config.senderCompId,
      targetCompId: this.config.targetCompId,
      fields
    });

    this.outboundSeqNum += 1;

    this.log('debug', `Sending FIX message type ${msgType}`, raw);

    this.socket.write(raw, 'utf8');
  }

  private startHeartbeat(heartBtIntSeconds: number): void {
    this.clearHeartbeat();

    const intervalMs = heartBtIntSeconds * 1000;
    this.log('info', `Starting heartbeat every ${intervalMs} ms`);

    this.heartbeatTimer = setInterval(() => {
      if (!this.loggedOn) {
        return;
      }

      try {
        this.sendMessage('0', []);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.log('error', 'Failed to send heartbeat', error);
        this.emit('sessionError', error);
      }
    }, intervalMs);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private nextSubscriptionId(): string {
    this.subscriptionSeq += 1;
    return `SUB-${Date.now()}-${this.subscriptionSeq}`;
  }

  private nextClOrdId(): string {
    this.orderSeq += 1;
    return `ORD-${Date.now()}-${this.orderSeq}`;
  }

  private async waitForEvent(event: FixClientEvent, timeoutMs: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.off(event, onEvent as never);
        reject(new Error(`Timeout waiting for event: ${event}`));
      }, timeoutMs);

      const onEvent = (): void => {
        clearTimeout(timeout);
        this.off(event, onEvent as never);
        resolve();
      };

      this.on(event, onEvent as never);
    });
  }

  private formatUtcTimestamp(date: Date): string {
    const pad = (n: number, width = 2): string => n.toString().padStart(width, '0');

    const year = date.getUTCFullYear();
    const month = pad(date.getUTCMonth() + 1);
    const day = pad(date.getUTCDate());
    const hours = pad(date.getUTCHours());
    const minutes = pad(date.getUTCMinutes());
    const seconds = pad(date.getUTCSeconds());
    const millis = pad(date.getUTCMilliseconds(), 3);

    return `${year}${month}${day}-${hours}:${minutes}:${seconds}.${millis}`;
  }

  private log(
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    meta?: unknown
  ): void {
    if (this.config.log) {
      this.config.log(level, message, meta);
      return;
    }

    // Fallback to console
    // eslint-disable-next-line no-console
    switch (level) {
      case 'debug':
        // eslint-disable-next-line no-console
        console.debug(`[FIX DEBUG] ${message}`, meta);
        break;
      case 'info':
        // eslint-disable-next-line no-console
        console.info(`[FIX INFO] ${message}`, meta);
        break;
      case 'warn':
        // eslint-disable-next-line no-console
        console.warn(`[FIX WARN] ${message}`, meta);
        break;
      case 'error':
        // eslint-disable-next-line no-console
        console.error(`[FIX ERROR] ${message}`, meta);
        break;
      default:
        break;
    }
  }
}

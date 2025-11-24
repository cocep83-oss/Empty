import { FixClient } from '../FixClient';
import { FixClientConfig } from '../types';

async function main(): Promise<void> {
  const host = process.env.FIX_HOST;
  const portStr = process.env.FIX_PORT;
  const senderCompId = process.env.FIX_SENDER_COMP_ID;
  const targetCompId = process.env.FIX_TARGET_COMP_ID;
  const username = process.env.FIX_USERNAME;
  const password = process.env.FIX_PASSWORD;
  const heartBtIntStr = process.env.FIX_HEARTBTINT ?? '30';

  if (!host || !portStr || !senderCompId || !targetCompId) {
    // eslint-disable-next-line no-console
    console.error(
      'Missing required environment variables FIX_HOST, FIX_PORT, FIX_SENDER_COMP_ID, FIX_TARGET_COMP_ID'
    );
    process.exit(1);
  }

  const port = Number.parseInt(portStr, 10);
  const heartBtInt = Number.parseInt(heartBtIntStr, 10);

  const config: FixClientConfig = {
    host,
    port,
    senderCompId,
    targetCompId,
    heartBtInt,
    username,
    password
  };

  const client = new FixClient(config);

  client.on('sessionError', (err) => {
    // eslint-disable-next-line no-console
    console.error('FIX session error', err);
  });

  client.on('logon', () => {
    // eslint-disable-next-line no-console
    console.log('FIX logon successful');
  });

  client.on('logout', () => {
    // eslint-disable-next-line no-console
    console.log('FIX logout received');
  });

  client.on('marketDataSnapshot', (snapshot) => {
    // eslint-disable-next-line no-console
    console.log('Initial market data snapshot:', JSON.stringify(snapshot, null, 2));

    const latest = client.getLatestQuote(snapshot.symbol);
    // eslint-disable-next-line no-console
    console.log('Latest quote:', latest);
  });

  client.on('marketData', (update) => {
    // eslint-disable-next-line no-console
    console.log('Market data incremental update:', JSON.stringify(update, null, 2));

    const latest = client.getLatestQuote(update.symbol);
    // eslint-disable-next-line no-console
    console.log('Latest quote:', latest);
  });

  await client.connectAndLogon();

  const subscriptionId = client.subscribeMarketData({ symbol: 'XAU/USD' });

  // eslint-disable-next-line no-console
  console.log(`Subscribed to XAU/USD market data. Subscription ID: ${subscriptionId}`);
}

// eslint-disable-next-line no-console
main().catch((err) => {
  console.error('Demo failed', err);
  process.exit(1);
});

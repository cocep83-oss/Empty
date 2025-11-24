import { Buffer } from 'buffer';

export const SOH = '\x01';

export interface FixField {
  tag: string;
  value: string | number;
}

export interface EncodeFixMessageOptions {
  msgType: string;
  seqNum: number;
  senderCompId: string;
  targetCompId: string;
  sendingTime?: Date;
  beginString?: string;
  fields?: FixField[];
}

export interface ParsedFixMessage {
  raw: string;
  msgType: string;
  fields: FixField[];
  fieldMap: Record<string, string>;
}

function formatUtcTimestamp(date: Date): string {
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

export function encodeFixMessage(options: EncodeFixMessageOptions): string {
  const beginString = options.beginString ?? 'FIX.4.4';
  const sendingTime = options.sendingTime ?? new Date();
  const bodyFields: FixField[] = options.fields ?? [];

  const standardHeader: FixField[] = [
    { tag: '35', value: options.msgType },
    { tag: '49', value: options.senderCompId },
    { tag: '56', value: options.targetCompId },
    { tag: '34', value: options.seqNum.toString() },
    { tag: '52', value: formatUtcTimestamp(sendingTime) }
  ];

  const headerWithoutBodyLength = `8=${beginString}${SOH}9=`;

  const bodyAndStandardHeader = [...standardHeader, ...bodyFields]
    .map((field) => `${field.tag}=${field.value}`)
    .join(SOH)
    .concat(SOH);

  const bodyLength = Buffer.byteLength(bodyAndStandardHeader, 'utf8');
  const bodyLengthPadded = bodyLength.toString().padStart(3, '0');

  const messageWithoutChecksum = `${headerWithoutBodyLength}${bodyLengthPadded}${SOH}${bodyAndStandardHeader}`;

  const checksum = calculateChecksum(messageWithoutChecksum);

  return `${messageWithoutChecksum}10=${checksum}${SOH}`;
}

function calculateChecksum(messageWithoutChecksum: string): string {
  const buffer = Buffer.from(messageWithoutChecksum, 'utf8');
  let sum = 0;

  for (const byte of buffer) {
    sum += byte;
  }

  const checksum = sum % 256;
  return checksum.toString().padStart(3, '0');
}

interface ValidationOptions {
  validateBodyLength?: boolean;
  validateChecksum?: boolean;
}

function validateFixMessage(raw: string, options: ValidationOptions): void {
  const { validateBodyLength = true, validateChecksum = true } = options;

  if (!raw.startsWith('8=')) {
    throw new Error('FIX message must start with BeginString (8)');
  }

  const firstSohIndex = raw.indexOf(SOH);
  if (firstSohIndex === -1) {
    throw new Error('FIX message incomplete: missing SOH after BeginString');
  }

  const bodyLengthTagIndex = raw.indexOf('9=', firstSohIndex + 1);
  if (bodyLengthTagIndex === -1) {
    throw new Error('FIX message missing BodyLength (9)');
  }

  const sohAfterBodyLengthIndex = raw.indexOf(SOH, bodyLengthTagIndex);
  if (sohAfterBodyLengthIndex === -1) {
    throw new Error('FIX message incomplete: BodyLength field not terminated with SOH');
  }

  const bodyLengthStr = raw.substring(bodyLengthTagIndex + 2, sohAfterBodyLengthIndex);
  const expectedBodyLength = Number.parseInt(bodyLengthStr, 10);

  if (!Number.isFinite(expectedBodyLength)) {
    throw new Error(`Invalid BodyLength (9): ${bodyLengthStr}`);
  }

  const checksumTagIndex = raw.lastIndexOf('10=');
  if (checksumTagIndex === -1) {
    throw new Error('FIX message missing CheckSum (10)');
  }

  const sohBeforeChecksumIndex = raw.lastIndexOf(SOH, checksumTagIndex);
  if (sohBeforeChecksumIndex === -1) {
    throw new Error('FIX message malformed: expected SOH before CheckSum (10)');
  }

  const sohAfterChecksumIndex = raw.indexOf(SOH, checksumTagIndex);
  if (sohAfterChecksumIndex === -1) {
    throw new Error('FIX message incomplete: CheckSum (10) field not terminated with SOH');
  }

  const checksumStr = raw.substring(checksumTagIndex + 3, sohAfterChecksumIndex);
  const providedChecksum = Number.parseInt(checksumStr, 10);

  if (!Number.isFinite(providedChecksum)) {
    throw new Error(`Invalid CheckSum (10): ${checksumStr}`);
  }

  if (validateBodyLength) {
    const bodyStartIndex = sohAfterBodyLengthIndex + 1;
    const bodyEndIndex = sohBeforeChecksumIndex;
    const body = raw.substring(bodyStartIndex, bodyEndIndex + 1);
    const actualBodyLength = Buffer.byteLength(body, 'utf8');

    if (actualBodyLength !== expectedBodyLength) {
      throw new Error(`BodyLength (9) mismatch: expected ${expectedBodyLength}, got ${actualBodyLength}`);
    }
  }

  if (validateChecksum) {
    const dataToChecksum = raw.substring(0, sohBeforeChecksumIndex + 1);
    const buffer = Buffer.from(dataToChecksum, 'utf8');
    let sum = 0;

    for (const byte of buffer) {
      sum += byte;
    }

    const calculatedChecksum = sum % 256;

    if (calculatedChecksum !== providedChecksum) {
      throw new Error(
        `CheckSum (10) mismatch: expected ${providedChecksum.toString().padStart(3, '0')}, ` +
          `calculated ${calculatedChecksum.toString().padStart(3, '0')}`
      );
    }
  }
}

export function decodeFixMessage(raw: string, options: ValidationOptions = {}): ParsedFixMessage {
  validateFixMessage(raw, options);

  const segments = raw.split(SOH).filter((segment) => segment.length > 0);

  const fields: FixField[] = [];
  const fieldMap: Record<string, string> = {};

  for (const segment of segments) {
    const equalsIndex = segment.indexOf('=');
    if (equalsIndex <= 0) {
      continue;
    }

    const tag = segment.substring(0, equalsIndex);
    const value = segment.substring(equalsIndex + 1);

    fields.push({ tag, value });
    fieldMap[tag] = value;
  }

  const msgType = fieldMap['35'];
  if (!msgType) {
    throw new Error('FIX message missing MsgType (35)');
  }

  return {
    raw,
    msgType,
    fields,
    fieldMap
  };
}

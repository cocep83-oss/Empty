import { decodeFixMessage, encodeFixMessage, SOH, type FixField } from '../src/fixCodec';

describe('FIX codec', () => {
  it('encodes and decodes a simple Logon message with valid BodyLength and CheckSum', () => {
    const fields: FixField[] = [
      { tag: '98', value: '0' },
      { tag: '108', value: '30' }
    ];

    const raw = encodeFixMessage({
      msgType: 'A',
      seqNum: 1,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      sendingTime: new Date('2020-01-01T00:00:00.000Z'),
      fields
    });

    expect(raw.startsWith(`8=FIX.4.4${SOH}9=`)).toBe(true);
    expect(raw.endsWith(`${SOH}`)).toBe(true);

    const parsed = decodeFixMessage(raw);

    expect(parsed.msgType).toBe('A');
    expect(parsed.fieldMap['8']).toBe('FIX.4.4');
    expect(parsed.fieldMap['35']).toBe('A');
    expect(parsed.fieldMap['49']).toBe('SENDER');
    expect(parsed.fieldMap['56']).toBe('TARGET');
    expect(parsed.fieldMap['98']).toBe('0');
    expect(parsed.fieldMap['108']).toBe('30');

    const bodyLengthField = parsed.fieldMap['9'];
    expect(bodyLengthField).toBeDefined();
  });

  it('rejects messages with incorrect BodyLength', () => {
    const raw = encodeFixMessage({
      msgType: 'A',
      seqNum: 1,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      sendingTime: new Date('2020-01-01T00:00:00.000Z'),
      fields: [{ tag: '98', value: '0' }]
    });

    const corrupted = raw.replace(/9=(\d{3})/, (_match, value: string) => {
      const newLength = (Number.parseInt(value, 10) + 1).toString().padStart(3, '0');
      return `9=${newLength}`;
    });

    expect(() => decodeFixMessage(corrupted)).toThrow(/BodyLength \(9\) mismatch/);
  });

  it('rejects messages with incorrect CheckSum', () => {
    const raw = encodeFixMessage({
      msgType: 'A',
      seqNum: 1,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      sendingTime: new Date('2020-01-01T00:00:00.000Z'),
      fields: [{ tag: '98', value: '0' }]
    });

    const corrupted = raw.replace(/10=(\d{3})/, '10=999');

    expect(() => decodeFixMessage(corrupted)).toThrow(/CheckSum \(10\) mismatch/);
  });

  it('encodes and decodes a MarketDataSnapshotFullRefresh with repeating MD entries', () => {
    const fields: FixField[] = [
      { tag: '262', value: 'SUB1' },
      { tag: '55', value: 'XAU/USD' },
      { tag: '268', value: '2' },
      { tag: '269', value: '0' },
      { tag: '270', value: '2000.10' },
      { tag: '271', value: '1.0' },
      { tag: '269', value: '1' },
      { tag: '270', value: '2000.30' },
      { tag: '271', value: '2.0' }
    ];

    const raw = encodeFixMessage({
      msgType: 'W',
      seqNum: 2,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      sendingTime: new Date('2020-01-01T00:00:00.000Z'),
      fields
    });

    const parsed = decodeFixMessage(raw);

    expect(parsed.msgType).toBe('W');
    expect(parsed.fieldMap['262']).toBe('SUB1');
    expect(parsed.fieldMap['55']).toBe('XAU/USD');
    expect(parsed.fieldMap['268']).toBe('2');

    const mdEntryTypes = parsed.fields
      .filter((field) => field.tag === '269')
      .map((field) => field.value);

    expect(mdEntryTypes).toEqual(['0', '1']);
  });
});

import assert from 'node:assert/strict';
import {
  clientAttemptKey,
  clientIdFromHeaders,
  hashPinForStorage,
  isHashedPin,
  isPlaintextPin,
  pinIsSet,
  pinsMatchStored,
  resolvePinWrite,
} from './pinCrypto.ts';

assert.equal(isPlaintextPin('1234'), true);
assert.equal(isPlaintextPin('12'), false);
assert.equal(isPlaintextPin('v1:abc'), false);
assert.equal(isHashedPin('v1:deadbeef'), true);
assert.equal(pinIsSet('1234'), true);
assert.equal(pinIsSet(''), false);

assert.equal(clientAttemptKey('staff', '1.2.3.4'), 'staff:1.2.3.4');
assert.equal(clientAttemptKey('booker', ''), 'booker:unknown');
assert.equal(
  clientIdFromHeaders(new Headers({ 'x-forwarded-for': '9.9.9.9, 1.1.1.1' })),
  '1.1.1.1',
);
assert.equal(
  clientIdFromHeaders(new Headers({
    'x-forwarded-for': 'spoofed',
    'cf-connecting-ip': '8.8.8.8',
  })),
  '8.8.8.8',
);
assert.equal(clientIdFromHeaders(new Headers({ 'cf-connecting-ip': '8.8.8.8' })), '8.8.8.8');
assert.equal(clientIdFromHeaders(new Headers()), 'unknown');

Promise.resolve()
  .then(async () => {
    const hashed = await hashPinForStorage('staff', '1234');
    assert.equal(hashed.startsWith('v1:'), true);
    assert.equal(await pinsMatchStored('staff', '1234', hashed), 'hash');
    assert.equal(await pinsMatchStored('staff', '1234', '1234'), 'plaintext');
    assert.equal(await pinsMatchStored('staff', '9999', hashed), false);
    assert.equal(await pinsMatchStored('booker', '1234', hashed), false);

    assert.equal(await resolvePinWrite('booker', '', 'v1:abc'), undefined);
    assert.equal(await resolvePinWrite('booker', '', null), null);
    assert.equal(await resolvePinWrite('booker', '', '1234', true), null);
    const written = await resolvePinWrite('booker', '5678', 'v1:abc');
    assert.equal(written, await hashPinForStorage('booker', '5678'));
    console.log('pinCrypto.test.ts ok');
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

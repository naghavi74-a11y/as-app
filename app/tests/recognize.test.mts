/**
 * Address recogniser test. Run: npx tsx tests/recognize.test.mts
 * Real addresses (checked on their networks) and addresses generated from known keys.
 */
import { bech32 } from '@scure/base';
import { blake2b } from '@noble/hashes/blake2.js';
import { base58 } from '@scure/base';
import { p2pkh, p2sh, p2wpkh, p2tr, WIF } from '@scure/btc-signer';
import { recognize, recognizeMany, cleanInput } from '../src/lib/crypto/recognize.ts';
import { icpAccountFromPrincipal } from '../src/lib/crypto/codec.ts';

let fail = 0;
const expect = (input: string, kind: string, firstNet?: string, what?: string) => {
  const r = recognize(input);
  const ok = r.kind === kind && (firstNet === undefined || r.nets[0] === firstNet) && (what === undefined || r.what === what);
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${kind.padEnd(8)} ${String(firstNet ?? '').padEnd(9)} ← ${input.slice(0, 60)}${ok ? '' : `   got: ${r.kind} ${r.nets.join(',')} ${r.what}`}`);
};

// Networks from a public key (same key, different coin formats)
const pub = Uint8Array.from(Buffer.from('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798', 'hex'));
const LTC = { bech32: 'ltc', pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0 };
const DOGE = { bech32: 'doge', pubKeyHash: 0x1e, scriptHash: 0x16, wif: 0x9e };
const DASH = { bech32: 'dash', pubKeyHash: 0x4c, scriptHash: 0x10, wif: 0xcc };
const ss58 = (prefix: number, key: Uint8Array) => {
  const body = new Uint8Array([prefix, ...key]);
  const sum = blake2b(new Uint8Array([...new TextEncoder().encode('SS58PRE'), ...body]), { dkLen: 64 }).slice(0, 2);
  return base58.encode(new Uint8Array([...body, ...sum]));
};
const key32 = new Uint8Array(32).map((_, i) => i * 7 + 1);

console.log('— Bitcoin family');
expect('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'address', 'btc', 'btc.legacy');
expect('3FZbgi29cpjq2GjdwV8eyHuJJnkLtktZc5', 'address', 'btc', 'btc.p2sh');
expect('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'address', 'btc', 'btc.nativeSegwit');
expect('BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ', 'address', 'btc');
expect('bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297', 'address', 'btc', 'btc.taproot');
expect('bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq?amount=0.1&label=x', 'address', 'btc');
expect('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdx', 'typo');
expect('zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs', 'xpub', 'btc');
expect('xpub6CZWYMEbqR1sfwmswTBTFbWhi58zG45bQkXNVbixzMupCkcw6KBdWz2tgGqDd7hSYKC4arhUC97AWSC26mZJvuTMkimRet7LugKb5dukrwK', 'xpub', 'btc');
expect('wpkh([d34db33f/84h/0h/0h]zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs/0/*)', 'xpub', 'btc', 'descriptor');
expect('ltc1qr07zu594qf63xm7l7x6pu3a2v39m2z6hh5pp4t', 'address', 'ltc');
expect(p2pkh(pub, LTC).address!, 'address', 'ltc', 'ltc.legacy');
expect(p2sh(p2wpkh(pub, LTC), LTC).address!, 'address', 'ltc');
expect('DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L', 'address', 'doge');
expect(p2pkh(pub, DOGE).address!, 'address', 'doge');
expect(p2pkh(pub, DASH).address!, 'address', 'dash');
expect('qp3wjpa3tjlj042z2wv7hahsldgwhwy0rq9sywjpyy', 'address', 'bch');
expect('bitcoincash:qp3wjpa3tjlj042z2wv7hahsldgwhwy0rq9sywjpyy', 'address', 'bch');
expect('kaspa:qypyrhxkfd055qulcvu6zccq4qe63qajrzgf7t4u4uusveguw6zzc3grrceeuex', 'address', 'kas');
expect('t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs', 'address', 'zec');
expect('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', 'testnet');

console.log('— Smart-contract networks');
expect('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', 'address', 'eth', 'evm');
expect('0xd8da6bf26964af9d7eed9e03e53415d37aa96045', 'address', 'eth');
expect('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96046', 'typo');
expect('ethereum:0x55d398326f99059fF775485246999027B3197955@56/transfer?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&uint256=1e18', 'address', 'bsc');
expect('xdc71C7656EC7ab88b098defB751B7401B5f6d8976F', 'address', 'xdc');
expect('TV6MuMXfmLbBqPZvBHdwFsDnQeVfnmiuSi', 'address', 'tron');
expect('EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N', 'address', 'ton');
expect('UQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqEBI', 'address', 'ton');
expect('ton://transfer/UQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqEBI?amount=1', 'address', 'ton');
expect('0:83dfd552e63729b472fcbcc8c45ebcc6691702558b68ec7527e1ba403a0f31a8', 'address', 'ton');
expect('vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg', 'address', 'sol');
expect('solana:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg?amount=1', 'address', 'sol');
expect('rEb8TK3gBgk5auZkwc6sHnwrGVJH8DuaLh', 'address', 'xrp');
expect('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', 'address', 'xlm');
expect('737777777777777777777777777777777777777777777777777UFEJ2CI', 'address', 'algo');
expect('tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', 'address', 'xtz');
expect('0.0.98', 'address', 'hbar');
expect('0.0.98-hjkls', 'address', 'hbar');
expect('f099', 'address', 'fil');
expect('erd1qqqqqqqqqqqqqpgqhe8t5jewej70zupmh44jurgn29psua5l2jps3ntjj3', 'address', 'egld');
expect('0x1654653399040a61', 'address', 'flow');
expect('0x0000000000000000000000000000000000000000000000000000000000000005', 'address', 'sui');
expect('0x1', 'typo');
expect('SP000000000000000000002Q6VF78', 'address', 'stx');
expect('vh-NTHVvlKZqRxc8LyyTNok65yQ55a_PJ1zWLb9G2JI', 'address', 'ar');
expect('ryjl3-tyaaa-aaaaa-aaaba-cai', 'address', 'icp');
expect(icpAccountFromPrincipal('ryjl3-tyaaa-aaaaa-aaaba-cai')!, 'address', 'icp', 'icpAccount');
expect('aurora', 'address', 'eos');
expect('vitalik.near', 'address', 'near');
expect('binancecold1', 'address', 'eos');
expect('B62qrPN5Y5yq8kGE3FbVKbGTdTAJNdtNtB5sNVpxyRwWGcDEhpMzc8g', 'address', 'mina');
expect('nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3', 'address', 'nano');
expect('hxc4193cda4a75526bf50896ec242d6713bb6b02a3', 'address', 'icx');

console.log('— Polkadot / Cosmos / Cardano');
expect('13UVJyLnbVp9RBZYFwFGyDvVd1y27Tt8tkntv6Q7JVPhFsTB', 'address', 'dot', 'ss58');
expect(ss58(0, key32), 'address', 'dot');
expect(ss58(2, key32), 'address', 'ksm');
expect(ss58(42, key32), 'address', 'dot', 'ss58Generic');
expect(ss58(5, key32), 'manual', 'other');
expect(bech32.encode('cosmos', bech32.toWords(key32.slice(0, 20))), 'address', 'atom');
expect(bech32.encode('osmo', bech32.toWords(key32.slice(0, 20))), 'address', 'osmo');
expect(bech32.encode('inj', bech32.toWords(key32.slice(0, 20))), 'address', 'inj');
expect(bech32.encode('somechain', bech32.toWords(key32.slice(0, 20))), 'manual', 'other');
expect(bech32.encode('one', bech32.toWords(key32.slice(0, 20))), 'address', 'harmony');
expect('addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x', 'address', 'ada');
expect('stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw', 'address', 'ada', 'adaStake');

console.log('— Names');
expect('vitalik.eth', 'name', 'eth');
expect('foundation.ton', 'name', 'ton');
expect('bonfida.sol', 'name', 'sol');
expect('$charles', 'name', 'ada');
expect('brad.crypto', 'manual');

console.log('— Private coins, Lightning, testnet');
expect('44AFFq5kSiGBoZ4NMDwYtN18obc8AemS33DBLWs3H7otXft3XjrpDtQGv7SqSsaBYBb98uNbr2VBBEt7f2wfn3RVGQBEP3A', 'private', 'xmr');
expect('lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpu', 'invoice');

console.log('— Secrets are refused');
expect('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', 'secret');
expect(WIF().encode(new Uint8Array(32).fill(7)), 'secret');
expect(WIF(LTC).encode(new Uint8Array(32).fill(7)), 'secret');
expect('xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi', 'secret');
expect('SCZANGBA5YHTNYVVV4C3U252E2B6P6F5T3U6MM63WBSBZATAQI3EBTQ4', 'secret');
expect('4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318', 'address', 'near');

console.log('— Several at once');
const many = recognizeMany('My SafePal:\nTV6MuMXfmLbBqPZvBHdwFsDnQeVfnmiuSi\n0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045, bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
const ok = many.length === 3 && many.map((m) => m.nets[0]).join() === 'tron,eth,btc';
if (!ok) fail++;
console.log(ok ? 'ok   three addresses from one paste' : `FAIL several: ${many.map((m) => m.nets[0])}`);
console.log(cleanInput('‏ bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq \n').value === 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' ? 'ok   invisible characters removed' : (fail++, 'FAIL clean'));
// Several addresses pasted together
{
  const many = recognizeMany('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045\nbc1qew88w2xu4q8aq4ftcng22c2dpk6yly7lxxnhmh\nvitalik.eth');
  if (many.length !== 3 || many[0].what !== 'evm' || many[1].nets[0] !== 'btc' || many[2].what !== 'ens') throw new Error('multi paste: ' + JSON.stringify(many.map((m) => m.what)));
  const one = recognizeMany('  bc1qew88w2xu4q8aq4ftcng22c2dpk6yly7lxxnhmh \n');
  if (one.length !== 1 || one[0].nets[0] !== 'btc') throw new Error('single with spaces');
  const seed = recognizeMany('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
  if (seed[0].kind !== 'secret') throw new Error('seed in multi');
  console.log('multi-paste passed');
}
void p2tr;
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);

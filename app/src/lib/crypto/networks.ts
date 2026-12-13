/**
 * Every network the app knows. `read: true` means the app reads balances by itself; the others are
 * recognised from their address but their amount is typed by the user (privacy coins, or networks
 * whose public services don't answer from Iran). Coin keys (`coin`) are explained in coins.ts.
 */
export type Family =
  | 'btc' | 'utxo' | 'evm' | 'tron' | 'ton' | 'sol' | 'xrp' | 'ada' | 'cosmos' | 'substrate' | 'near' | 'aptos'
  | 'sui' | 'iota' | 'starknet' | 'xlm' | 'algo' | 'xtz' | 'hbar' | 'fil' | 'kas' | 'egld' | 'antelope' | 'flow'
  | 'icp' | 'stx' | 'ar' | 'hive' | 'mina' | 'nano' | 'neo' | 'zil' | 'waves' | 'cfx' | 'oasis' | 'icx' | 'ont'
  | 'qtum' | 'dcr' | 'sc' | 'vet' | 'hl' | 'cryptoid' | 'manual';

export interface NetDef {
  id: string;
  fa: string;
  en: string;
  family: Family;
  /** Coin key of the network's own coin. */
  coin: string;
  decimals: number;
  /** The app reads this network's balances automatically. */
  read: boolean;
  /** API / RPC base URL (always https). */
  api?: string;
  /** Second service used when the first one fails. */
  api2?: string;
  chainId?: number;
  /** Explorer page for an address ({a} is replaced). */
  explorer?: string;
  /** Why the amount must be typed (for `read: false`). */
  why?: 'private' | 'noService';
}

const evm = (id: string, fa: string, en: string, coin: string, api: string, chainId: number, explorer?: string): NetDef => ({
  id, fa, en, family: 'evm', coin, decimals: 18, read: true, api, chainId, explorer,
});

/** EVM networks: one 0x… address is checked on all of them. Order = how they are listed. */
export const EVM_NETS: NetDef[] = [
  evm('eth', 'اتریوم', 'Ethereum', 'eth', 'https://ethereum-rpc.publicnode.com', 1, 'https://etherscan.io/address/{a}'),
  evm('bsc', 'بی‌ان‌بی چین (BEP20)', 'BNB Smart Chain (BEP20)', 'bnb', 'https://bsc-rpc.publicnode.com', 56, 'https://bscscan.com/address/{a}'),
  evm('polygon', 'پالیگان', 'Polygon', 'pol', 'https://polygon-bor-rpc.publicnode.com', 137, 'https://polygonscan.com/address/{a}'),
  evm('arbitrum', 'آربیتروم', 'Arbitrum One', 'eth', 'https://arbitrum-one-rpc.publicnode.com', 42161, 'https://arbiscan.io/address/{a}'),
  evm('base', 'بیس', 'Base', 'eth', 'https://base-rpc.publicnode.com', 8453, 'https://basescan.org/address/{a}'),
  evm('optimism', 'آپتیمیزم', 'Optimism', 'eth', 'https://optimism-rpc.publicnode.com', 10, 'https://optimistic.etherscan.io/address/{a}'),
  evm('avalanche', 'آوالانچ (C-Chain)', 'Avalanche C-Chain', 'avax', 'https://avalanche-c-chain-rpc.publicnode.com', 43114, 'https://snowtrace.io/address/{a}'),
  evm('opbnb', 'اوپی‌بی‌ان‌بی', 'opBNB', 'bnb', 'https://opbnb-rpc.publicnode.com', 204),
  evm('linea', 'لینیا', 'Linea', 'eth', 'https://linea-rpc.publicnode.com', 59144),
  evm('zksync', 'زی‌کی‌سینک', 'zkSync Era', 'eth', 'https://mainnet.era.zksync.io', 324),
  evm('scroll', 'اسکرول', 'Scroll', 'eth', 'https://scroll-rpc.publicnode.com', 534352),
  evm('sonic', 'سونیک', 'Sonic', 's', 'https://sonic-rpc.publicnode.com', 146),
  evm('mantle', 'منتل', 'Mantle', 'mnt', 'https://mantle-rpc.publicnode.com', 5000),
  evm('gnosis', 'نوسیس', 'Gnosis', 'xdai', 'https://gnosis-rpc.publicnode.com', 100),
  evm('celo', 'سلو', 'Celo', 'celo', 'https://celo-rpc.publicnode.com', 42220),
  evm('cronos', 'کرونوس', 'Cronos', 'cro', 'https://cronos-evm-rpc.publicnode.com', 25),
  evm('kaia', 'کایا', 'Kaia', 'kaia', 'https://public-en.node.kaia.io', 8217),
  evm('hyperevm', 'هایپر ای‌وی‌ام', 'HyperEVM', 'hype', 'https://rpc.hyperliquid.xyz/evm', 999),
  evm('unichain', 'یونی‌چین', 'Unichain', 'eth', 'https://unichain-rpc.publicnode.com', 130),
  evm('berachain', 'براچین', 'Berachain', 'bera', 'https://berachain-rpc.publicnode.com', 80094),
  evm('sei', 'سی (EVM)', 'Sei EVM', 'sei', 'https://sei-evm-rpc.publicnode.com', 1329),
  evm('worldchain', 'ورلدچین', 'World Chain', 'eth', 'https://worldchain-mainnet.g.alchemy.com/public', 480),
  { ...evm('blast', 'بلست', 'Blast', 'eth', 'https://blast.gateway.tenderly.co', 81457), api2: 'https://blastl2-mainnet.public.blastapi.io' },
  evm('zora', 'زورا', 'Zora', 'eth', 'https://rpc.zora.energy', 7777777),
  evm('mode', 'مود', 'Mode', 'eth', 'https://mainnet.mode.network', 34443),
  evm('ink', 'اینک', 'Ink', 'eth', 'https://rpc-gel.inkonchain.com', 57073),
  evm('soneium', 'سونیوم', 'Soneium', 'eth', 'https://rpc.soneium.org', 1868),
  evm('abstract', 'ابسترکت', 'Abstract', 'eth', 'https://api.mainnet.abs.xyz', 2741),
  evm('taiko', 'تایکو', 'Taiko', 'eth', 'https://taiko-rpc.publicnode.com', 167000),
  evm('manta', 'مانتا', 'Manta Pacific', 'eth', 'https://pacific-rpc.manta.network/http', 169),
  evm('bob', 'باب', 'BOB', 'eth', 'https://rpc.gobob.xyz', 60808),
  evm('aurora', 'آرورا', 'Aurora', 'eth', 'https://mainnet.aurora.dev', 1313161554),
  evm('metis', 'متیس', 'Metis', 'metis', 'https://metis-rpc.publicnode.com', 1088),
  evm('fraxtal', 'فرکستال', 'Fraxtal', 'frxeth', 'https://fraxtal-rpc.publicnode.com', 252),
  { ...evm('ronin', 'رونین', 'Ronin', 'ron', 'https://api.roninchain.com/rpc', 2020), api2: 'https://ronin.drpc.org' },
  evm('core', 'کور', 'Core', 'core', 'https://rpc.coredao.org', 1116),
  evm('plasma', 'پلاسما', 'Plasma', 'xpl', 'https://rpc.plasma.to', 9745),
  evm('xlayer', 'ایکس‌لیر', 'X Layer', 'okb', 'https://rpc.xlayer.tech', 196),
  evm('pulsechain', 'پالس‌چین', 'PulseChain', 'pls', 'https://pulsechain-rpc.publicnode.com', 369),
  { ...evm('etc', 'اتریوم کلاسیک', 'Ethereum Classic', 'etc', 'https://geth-at.etc-network.info', 61), api2: 'https://etc.mytokenapi.com' },
  evm('flare', 'فلر', 'Flare', 'flr', 'https://flare-api.flare.network/ext/C/rpc', 14),
  evm('rootstock', 'روت‌استاک', 'Rootstock', 'rbtc', 'https://public-node.rsk.co', 30),
  evm('harmony', 'هارمونی', 'Harmony', 'one', 'https://api.harmony.one', 1666600000),
  evm('kava', 'کاوا (EVM)', 'Kava EVM', 'kava', 'https://evm.kava.io', 2222),
  evm('theta', 'تتا', 'Theta', 'tfuel', 'https://eth-rpc-api.thetatoken.org/rpc', 361),
  evm('bttc', 'بیت‌تورنت چین', 'BitTorrent Chain', 'btt', 'https://rpc.bt.io', 199),
  evm('xdc', 'ایکس‌دی‌سی', 'XDC Network', 'xdc', 'https://erpc.xinfin.network', 50),
  evm('filevm', 'فایل‌کوین (EVM)', 'Filecoin EVM', 'fil', 'https://api.node.glif.io/rpc/v1', 314),
  evm('bitlayer', 'بیت‌لیر', 'Bitlayer', 'btc', 'https://rpc.bitlayer.org', 200901),
  evm('merlin', 'مرلین', 'Merlin', 'btc', 'https://rpc.merlinchain.io', 4200),
  evm('bsquared', 'بی‌اسکوئرد', 'B² Network', 'btc', 'https://rpc.bsquared.network', 223),
  { ...evm('moonbeam', 'مون‌بیم', 'Moonbeam', 'glmr', 'https://rpc.api.moonbeam.network', 1284), api2: 'https://moonbeam.drpc.org' },
];

const n = (d: Partial<NetDef> & Pick<NetDef, 'id' | 'fa' | 'en' | 'family' | 'coin' | 'decimals'>): NetDef => ({ read: true, ...d });

export const OTHER_NETS: NetDef[] = [
  // Bitcoin and its relatives
  n({ id: 'btc', fa: 'بیت‌کوین', en: 'Bitcoin', family: 'btc', coin: 'btc', decimals: 8, api: 'https://mempool.space', api2: 'https://blockstream.info', explorer: 'https://mempool.space/address/{a}' }),
  n({ id: 'ltc', fa: 'لایت‌کوین', en: 'Litecoin', family: 'btc', coin: 'ltc', decimals: 8, api: 'https://litecoinspace.org', explorer: 'https://litecoinspace.org/address/{a}' }),
  n({ id: 'doge', fa: 'دوج‌کوین', en: 'Dogecoin', family: 'utxo', coin: 'doge', decimals: 8, api: 'https://doge1.trezor.io', api2: 'https://api.blockchair.com/dogecoin', explorer: 'https://blockchair.com/dogecoin/address/{a}' }),
  n({ id: 'bch', fa: 'بیت‌کوین کش', en: 'Bitcoin Cash', family: 'utxo', coin: 'bch', decimals: 8, api: 'https://bch1.trezor.io', api2: 'https://api.blockchair.com/bitcoin-cash', explorer: 'https://blockchair.com/bitcoin-cash/address/{a}' }),
  n({ id: 'zec', fa: 'زی‌کش (شفاف)', en: 'Zcash (transparent)', family: 'utxo', coin: 'zec', decimals: 8, api: 'https://zec1.trezor.io', api2: 'https://api.blockchair.com/zcash', explorer: 'https://blockchair.com/zcash/address/{a}' }),
  n({ id: 'bsv', fa: 'بیت‌کوین اس‌وی', en: 'Bitcoin SV', family: 'utxo', coin: 'bsv', decimals: 8, api: 'https://api.whatsonchain.com' }),
  n({ id: 'xec', fa: 'ای‌کش', en: 'eCash', family: 'utxo', coin: 'xec', decimals: 2, api: 'https://api.blockchair.com/ecash' }),
  n({ id: 'dash', fa: 'دش', en: 'Dash', family: 'cryptoid', coin: 'dash', decimals: 8, api: 'https://chainz.cryptoid.info/dash' }),
  n({ id: 'dgb', fa: 'دیجی‌بایت', en: 'DigiByte', family: 'cryptoid', coin: 'dgb', decimals: 8, api: 'https://chainz.cryptoid.info/dgb' }),
  n({ id: 'kas', fa: 'کاسپا', en: 'Kaspa', family: 'kas', coin: 'kas', decimals: 8, api: 'https://api.kaspa.org', explorer: 'https://explorer.kaspa.org/addresses/{a}' }),
  // Big smart-contract networks
  n({ id: 'tron', fa: 'ترون (TRC20)', en: 'TRON (TRC20)', family: 'tron', coin: 'trx', decimals: 6, api: 'https://api.trongrid.io', explorer: 'https://tronscan.org/#/address/{a}' }),
  n({ id: 'ton', fa: 'تون', en: 'TON', family: 'ton', coin: 'ton', decimals: 9, api: 'https://tonapi.io', api2: 'https://toncenter.com', explorer: 'https://tonviewer.com/{a}' }),
  n({ id: 'sol', fa: 'سولانا', en: 'Solana', family: 'sol', coin: 'sol', decimals: 9, api: 'https://solana-rpc.publicnode.com', explorer: 'https://solscan.io/account/{a}' }),
  n({ id: 'xrp', fa: 'ریپل (XRP Ledger)', en: 'XRP Ledger', family: 'xrp', coin: 'xrp', decimals: 6, api: 'https://xrplcluster.com', api2: 'https://s1.ripple.com:51234', explorer: 'https://xrpscan.com/account/{a}' }),
  n({ id: 'ada', fa: 'کاردانو', en: 'Cardano', family: 'ada', coin: 'ada', decimals: 6, api: 'https://api.koios.rest', explorer: 'https://cardanoscan.io/address/{a}' }),
  n({ id: 'xlm', fa: 'استلار', en: 'Stellar', family: 'xlm', coin: 'xlm', decimals: 7, api: 'https://horizon.stellar.org', explorer: 'https://stellar.expert/explorer/public/account/{a}' }),
  n({ id: 'sui', fa: 'سوئی', en: 'Sui', family: 'sui', coin: 'sui', decimals: 9, api: 'https://graphql.mainnet.sui.io', explorer: 'https://suiscan.xyz/mainnet/account/{a}' }),
  n({ id: 'aptos', fa: 'آپتوس', en: 'Aptos', family: 'aptos', coin: 'apt', decimals: 8, api: 'https://api.mainnet.aptoslabs.com', explorer: 'https://explorer.aptoslabs.com/account/{a}' }),
  n({ id: 'iota', fa: 'آیوتا', en: 'IOTA', family: 'iota', coin: 'iota', decimals: 9, api: 'https://api.mainnet.iota.cafe' }),
  n({ id: 'starknet', fa: 'استارک‌نت', en: 'Starknet', family: 'starknet', coin: 'strk', decimals: 18, api: 'https://starknet-rpc.publicnode.com', api2: 'https://starknet.drpc.org', explorer: 'https://voyager.online/contract/{a}' }),
  n({ id: 'near', fa: 'نیر', en: 'NEAR', family: 'near', coin: 'near', decimals: 24, api: 'https://rpc.mainnet.near.org', api2: 'https://free.rpc.fastnear.com', explorer: 'https://nearblocks.io/address/{a}' }),
  n({ id: 'hl', fa: 'هایپرلیکوئید', en: 'Hyperliquid', family: 'hl', coin: 'usdc', decimals: 6, api: 'https://api.hyperliquid.xyz' }),
  n({ id: 'vet', fa: 'وی‌چین', en: 'VeChain', family: 'vet', coin: 'vet', decimals: 18, api: 'https://mainnet.vechain.org' }),
  // Polkadot family (SS58 addresses)
  n({ id: 'dot', fa: 'پولکادات', en: 'Polkadot', family: 'substrate', coin: 'dot', decimals: 10, api: 'https://rpc.polkadot.io', api2: 'https://polkadot-asset-hub-rpc.polkadot.io', explorer: 'https://polkadot.subscan.io/account/{a}' }),
  n({ id: 'ksm', fa: 'کوساما', en: 'Kusama', family: 'substrate', coin: 'ksm', decimals: 12, api: 'https://kusama-rpc.polkadot.io', api2: 'https://kusama-asset-hub-rpc.polkadot.io' }),
  n({ id: 'tao', fa: 'بیت‌تنسور', en: 'Bittensor', family: 'substrate', coin: 'tao', decimals: 9, api: 'https://entrypoint-finney.opentensor.ai', api2: 'https://lite.chain.opentensor.ai' }),
  // Cosmos family (bech32 with a network prefix)
  n({ id: 'atom', fa: 'کازماس', en: 'Cosmos Hub', family: 'cosmos', coin: 'atom', decimals: 6, api: 'https://cosmos-rest.publicnode.com', api2: 'https://rest.cosmos.directory/cosmoshub' }),
  n({ id: 'osmo', fa: 'اسموسیس', en: 'Osmosis', family: 'cosmos', coin: 'osmo', decimals: 6, api: 'https://osmosis-rest.publicnode.com', api2: 'https://rest.cosmos.directory/osmosis' }),
  n({ id: 'inj', fa: 'اینجکتیو', en: 'Injective', family: 'cosmos', coin: 'inj', decimals: 18, api: 'https://injective-rest.publicnode.com', api2: 'https://rest.cosmos.directory/injective' }),
  n({ id: 'tia', fa: 'سلستیا', en: 'Celestia', family: 'cosmos', coin: 'tia', decimals: 6, api: 'https://celestia-rest.publicnode.com', api2: 'https://rest.cosmos.directory/celestia' }),
  n({ id: 'seic', fa: 'سی', en: 'Sei', family: 'cosmos', coin: 'sei', decimals: 6, api: 'https://sei-rest.publicnode.com', api2: 'https://rest.cosmos.directory/sei' }),
  n({ id: 'dydx', fa: 'دی‌وای‌دی‌ایکس', en: 'dYdX Chain', family: 'cosmos', coin: 'dydx', decimals: 18, api: 'https://dydx-rest.publicnode.com', api2: 'https://rest.cosmos.directory/dydx' }),
  n({ id: 'kavac', fa: 'کاوا', en: 'Kava', family: 'cosmos', coin: 'kava', decimals: 6, api: 'https://kava-rest.publicnode.com', api2: 'https://rest.cosmos.directory/kava' }),
  n({ id: 'akt', fa: 'آکاش', en: 'Akash', family: 'cosmos', coin: 'akt', decimals: 6, api: 'https://akash-rest.publicnode.com', api2: 'https://rest.cosmos.directory/akash' }),
  n({ id: 'luna', fa: 'ترا', en: 'Terra', family: 'cosmos', coin: 'luna', decimals: 6, api: 'https://terra-rest.publicnode.com', api2: 'https://rest.cosmos.directory/terra2' }),
  n({ id: 'noble', fa: 'نوبل (USDC)', en: 'Noble (USDC)', family: 'cosmos', coin: 'usdc', decimals: 6, api: 'https://noble-api.polkachu.com', api2: 'https://rest.cosmos.directory/noble' }),
  n({ id: 'cro', fa: 'کرونوس پوس', en: 'Cronos POS', family: 'cosmos', coin: 'cro', decimals: 8, api: 'https://cryptocom-api.polkachu.com', api2: 'https://rest.cosmos.directory/cryptoorgchain' }),
  n({ id: 'axl', fa: 'اکسلار', en: 'Axelar', family: 'cosmos', coin: 'axl', decimals: 6, api: 'https://axelar-rest.publicnode.com', api2: 'https://rest.cosmos.directory/axelar' }),
  n({ id: 'juno', fa: 'جونو', en: 'Juno', family: 'cosmos', coin: 'juno', decimals: 6, api: 'https://juno-rest.publicnode.com', api2: 'https://rest.cosmos.directory/juno' }),
  n({ id: 'stars', fa: 'استارگیز', en: 'Stargaze', family: 'cosmos', coin: 'stars', decimals: 6, api: 'https://stargaze-rest.publicnode.com' }),
  n({ id: 'ntrn', fa: 'نوترون', en: 'Neutron', family: 'cosmos', coin: 'ntrn', decimals: 6, api: 'https://neutron-api.polkachu.com', api2: 'https://rest.cosmos.directory/neutron' }),
  n({ id: 'dym', fa: 'دایمنشن', en: 'Dymension', family: 'cosmos', coin: 'dym', decimals: 18, api: 'https://dymension-api.polkachu.com', api2: 'https://rest.cosmos.directory/dymension' }),
  n({ id: 'bbn', fa: 'بابیلون', en: 'Babylon', family: 'cosmos', coin: 'baby', decimals: 6, api: 'https://babylon-rest.publicnode.com', api2: 'https://rest.cosmos.directory/babylon' }),
  n({ id: 'om', fa: 'مانترا', en: 'MANTRA', family: 'cosmos', coin: 'om', decimals: 6, api: 'https://mantra-api.polkachu.com', api2: 'https://rest.cosmos.directory/mantrachain' }),
  // Others with their own address formats
  n({ id: 'algo', fa: 'الگوراند', en: 'Algorand', family: 'algo', coin: 'algo', decimals: 6, api: 'https://mainnet-api.algonode.cloud', explorer: 'https://allo.info/account/{a}' }),
  n({ id: 'xtz', fa: 'تزوس', en: 'Tezos', family: 'xtz', coin: 'xtz', decimals: 6, api: 'https://api.tzkt.io', explorer: 'https://tzkt.io/{a}' }),
  n({ id: 'hbar', fa: 'هدرا', en: 'Hedera', family: 'hbar', coin: 'hbar', decimals: 8, api: 'https://mainnet-public.mirrornode.hedera.com', api2: 'https://mainnet.hashio.io/api', explorer: 'https://hashscan.io/mainnet/account/{a}' }),
  n({ id: 'fil', fa: 'فایل‌کوین', en: 'Filecoin', family: 'fil', coin: 'fil', decimals: 18, api: 'https://api.node.glif.io/rpc/v1', explorer: 'https://filfox.info/en/address/{a}' }),
  n({ id: 'egld', fa: 'مولتی‌ورس‌ایکس', en: 'MultiversX', family: 'egld', coin: 'egld', decimals: 18, api: 'https://api.multiversx.com', explorer: 'https://explorer.multiversx.com/accounts/{a}' }),
  n({ id: 'icp', fa: 'اینترنت کامپیوتر', en: 'Internet Computer', family: 'icp', coin: 'icp', decimals: 8, api: 'https://ledger-api.internetcomputer.org' }),
  n({ id: 'stx', fa: 'استکس', en: 'Stacks', family: 'stx', coin: 'stx', decimals: 6, api: 'https://api.hiro.so' }),
  n({ id: 'ar', fa: 'آرویو', en: 'Arweave', family: 'ar', coin: 'ar', decimals: 12, api: 'https://arweave.net' }),
  n({ id: 'flow', fa: 'فلو', en: 'Flow', family: 'flow', coin: 'flow', decimals: 8, api: 'https://rest-mainnet.onflow.org' }),
  n({ id: 'eos', fa: 'ای‌اواس (واولتا)', en: 'EOS (Vaulta)', family: 'antelope', coin: 'eos', decimals: 4, api: 'https://eos.greymass.com' }),
  n({ id: 'wax', fa: 'وکس', en: 'WAX', family: 'antelope', coin: 'waxp', decimals: 8, api: 'https://wax.greymass.com' }),
  n({ id: 'tlos', fa: 'تلوس', en: 'Telos', family: 'antelope', coin: 'tlos', decimals: 4, api: 'https://mainnet.telos.net' }),
  n({ id: 'hive', fa: 'هایو', en: 'Hive', family: 'hive', coin: 'hive', decimals: 3, api: 'https://api.hive.blog' }),
  n({ id: 'mina', fa: 'مینا', en: 'Mina', family: 'mina', coin: 'mina', decimals: 9, api: 'https://api.minascan.io/node/mainnet/v1/graphql' }),
  n({ id: 'nano', fa: 'نانو', en: 'Nano', family: 'nano', coin: 'xno', decimals: 30, api: 'https://rpc.nano.to' }),
  n({ id: 'neo', fa: 'نئو', en: 'Neo N3', family: 'neo', coin: 'neo', decimals: 0, api: 'https://mainnet1.neo.coz.io:443' }),
  n({ id: 'zil', fa: 'زیلیکا', en: 'Zilliqa', family: 'zil', coin: 'zil', decimals: 12, api: 'https://api.zilliqa.com' }),
  n({ id: 'waves', fa: 'ویوز', en: 'Waves', family: 'waves', coin: 'waves', decimals: 8, api: 'https://nodes.wavesnodes.com' }),
  n({ id: 'cfx', fa: 'کانفلاکس', en: 'Conflux', family: 'cfx', coin: 'cfx', decimals: 18, api: 'https://main.confluxrpc.com' }),
  n({ id: 'rose', fa: 'اوآسیس', en: 'Oasis', family: 'oasis', coin: 'rose', decimals: 9, api: 'https://nexus.oasis.io' }),
  n({ id: 'icx', fa: 'آیکون', en: 'ICON', family: 'icx', coin: 'icx', decimals: 18, api: 'https://ctz.solidwallet.io' }),
  n({ id: 'ont', fa: 'آنتولوژی', en: 'Ontology', family: 'ont', coin: 'ont', decimals: 0, api: 'https://dappnode1.ont.io:10334' }),
  n({ id: 'qtum', fa: 'کوانتوم', en: 'Qtum', family: 'qtum', coin: 'qtum', decimals: 8, api: 'https://qtum.info' }),
  n({ id: 'dcr', fa: 'دیکرد', en: 'Decred', family: 'dcr', coin: 'dcr', decimals: 8, api: 'https://dcrdata.decred.org' }),
  n({ id: 'sc', fa: 'سیاکوین', en: 'Siacoin', family: 'sc', coin: 'sc', decimals: 24, api: 'https://api.siascan.com' }),
  // Recognised, amount typed by the user
  n({ id: 'xmr', fa: 'مونرو', en: 'Monero', family: 'manual', coin: 'xmr', decimals: 12, read: false, why: 'private' }),
  n({ id: 'zecz', fa: 'زی‌کش (محرمانه)', en: 'Zcash (shielded)', family: 'manual', coin: 'zec', decimals: 8, read: false, why: 'private' }),
  n({ id: 'rvn', fa: 'ریون‌کوین', en: 'Ravencoin', family: 'manual', coin: 'rvn', decimals: 8, read: false, why: 'noService' }),
  n({ id: 'lsk', fa: 'لیسک', en: 'Lisk', family: 'manual', coin: 'lsk', decimals: 8, read: false, why: 'noService' }),
  n({ id: 'kmd', fa: 'کومودو', en: 'Komodo', family: 'manual', coin: 'kmd', decimals: 8, read: false, why: 'noService' }),
  n({ id: 'zen', fa: 'هورایزن', en: 'Horizen', family: 'manual', coin: 'zen', decimals: 8, read: false, why: 'noService' }),
  n({ id: 'btg', fa: 'بیت‌کوین گلد', en: 'Bitcoin Gold', family: 'manual', coin: 'btg', decimals: 8, read: false, why: 'noService' }),
  n({ id: 'xem', fa: 'نم', en: 'NEM', family: 'manual', coin: 'xem', decimals: 6, read: false, why: 'noService' }),
  n({ id: 'steem', fa: 'استیم', en: 'Steem', family: 'manual', coin: 'steem', decimals: 3, read: false, why: 'noService' }),
  n({ id: 'other', fa: 'شبکهٔ دیگر', en: 'Other network', family: 'manual', coin: '', decimals: 0, read: false, why: 'noService' }),
];

export const NETS: NetDef[] = [...OTHER_NETS, ...EVM_NETS];
const BY_ID = new Map(NETS.map((x) => [x.id, x]));
export const netById = (id: string) => BY_ID.get(id);
export const netName = (id: string, lang: 'fa' | 'en') => {
  const d = BY_ID.get(id);
  return d ? (lang === 'fa' ? d.fa : d.en) : id;
};

/** Cosmos bech32 prefix → network id. */
export const COSMOS_PREFIX: Record<string, string> = {
  cosmos: 'atom', osmo: 'osmo', inj: 'inj', celestia: 'tia', sei: 'seic', dydx: 'dydx', kava: 'kavac', akash: 'akt',
  terra: 'luna', noble: 'noble', cro: 'cro', axelar: 'axl', juno: 'juno', stars: 'stars', neutron: 'ntrn', dym: 'dym',
  bbn: 'bbn', mantra: 'om',
};
/** Native denomination of each Cosmos network. */
export const COSMOS_DENOM: Record<string, string> = {
  atom: 'uatom', osmo: 'uosmo', inj: 'inj', tia: 'utia', seic: 'usei', dydx: 'adydx', kavac: 'ukava', akt: 'uakt',
  luna: 'uluna', noble: 'uusdc', cro: 'basecro', axl: 'uaxl', juno: 'ujuno', stars: 'ustars', ntrn: 'untrn', dym: 'adym',
  bbn: 'ubbn', om: 'uom',
};
/** SS58 prefix → network id (42 is the generic prefix used by Polkadot wallets and Bittensor). */
export const SS58_PREFIX: Record<number, string[]> = { 0: ['dot'], 2: ['ksm'], 42: ['dot', 'ksm', 'tao'] };

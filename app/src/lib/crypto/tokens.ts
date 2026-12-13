/**
 * Tokens the app looks for on each network, besides the network's own coin.
 * Every contract below was checked on-chain (symbol and decimals) — see CHANGELOG 0.4.0.
 * Users can add any other token by its contract address in the app.
 */
export interface TokenDef {
  /** Contract / mint / asset id. */
  a: string;
  /** Symbol shown in the app. */
  sym: string;
  /** Coin key it adds up into (coins.ts). */
  coin: string;
  dec: number;
  /** Solana Token-2022 mint. */
  t22?: boolean;
}
const t = (a: string, sym: string, coin: string, dec: number, more: Partial<TokenDef> = {}): TokenDef => ({ a, sym, coin, dec, ...more });

export const EVM_TOKENS: Record<string, TokenDef[]> = {
  eth: [
    t('0xdAC17F958D2ee523a2206206994597C13D831ec7', 'USDT', 'usdt', 6),
    t('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 'USDC', 'usdc', 6),
    t('0x6B175474E89094C44Da98b954EedeAC495271d0F', 'DAI', 'dai', 18),
    t('0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', 'WBTC', 'wbtc', 8),
    t('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 'WETH', 'weth', 18),
    t('0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', 'stETH', 'steth', 18),
    t('0x514910771AF9Ca656af840dff83E8264EcF986CA', 'LINK', 'link', 18),
    t('0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', 'UNI', 'uni', 18),
    t('0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE', 'SHIB', 'shib', 18),
    t('0x6982508145454Ce325dDbE47a25d4ec3d2311933', 'PEPE', 'pepe', 18),
    t('0x455e53CBB86018Ac2B8092FdCd39d8444aFFC3F6', 'POL', 'pol', 18),
    t('0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9', 'AAVE', 'aave', 18),
    t('0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32', 'LDO', 'ldo', 18),
    t('0xfAbA6f8e4a5E8Ab82F62fe7C39859FA577269BE3', 'ONDO', 'ondo', 18),
    t('0x57e114B691Db790C35207b2e685D4A43181e6061', 'ENA', 'ena', 18),
    t('0x4c9EDD5852cd905f086C759E8383e09bff1E68B3', 'USDe', 'usde', 18),
    t('0x45804880De22913dAFE09f4980848ECE6EcbAf78', 'PAXG', 'paxg', 18),
    t('0x68749665FF8D2d112Fa859AA293F07A622782F38', 'XAUt', 'xaut', 6),
    t('0xB50721BCf8d664c30412Cfbc6cf7a15145234ad1', 'ARB', 'arb', 18),
    t('0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', 'FDUSD', 'fdusd', 18),
    t('0x6c3ea9036406852006290770BEdFcAbA0e23A0e8', 'PYUSD', 'pyusd', 6),
    t('0xc944E90C64B2c07662A292be6244BDf05Cda44a7', 'GRT', 'grt', 18),
    t('0x3845badAde8e6dFF049820680d1F14bD3903a5d0', 'SAND', 'sand', 18),
    t('0x0F5D2fB29fb7d3CFeE444a200298f468908cC942', 'MANA', 'mana', 18),
    t('0x4d224452801ACEd8B2F0aebE155379bb5D594381', 'APE', 'ape', 18),
    t('0xF57e7e7C23978C3cAEC3C3548E3D615c346e79fF', 'IMX', 'imx', 18),
    t('0xaea46A60368A7bD060eec7DF8CBa43b7EF41Ad85', 'FET', 'fet', 18),
    t('0xD533a949740bb3306d119CC777fa900bA034cd52', 'CRV', 'crv', 18),
    t('0x111111111117dC0aa78b770fA6A738034120C302', '1INCH', '1inch', 18),
    t('0xC18360217D8F7Ab5e7c516566761Ea12Ce7F9D72', 'ENS', 'ens', 18),
    t('0x4a220E6096B25EADb88358cb44068A3248254675', 'QNT', 'qnt', 18),
    t('0x3506424F91fD33084466F402d5D97f05F8e3b4AF', 'CHZ', 'chz', 18),
    t('0xcf0C122c6b73ff809C693DB761e7BaeBe62b6a2E', 'FLOKI', 'floki', 9),
    t('0x163f8C2467924be0ae7B5347228CABF260318753', 'WLD', 'wld', 18),
    t('0xec53bF9167f50cDEB3Ae105f56099aaaB9061F83', 'EIGEN', 'eigen', 18),
    t('0x808507121B80c02388fAd14726482e061B8da827', 'PENDLE', 'pendle', 18),
    t('0xc00e94Cb662C3520282E6f5717214004A7f26888', 'COMP', 'comp', 18),
    t('0xC011a73ee8576Fb46F5E1c5751cA3B9Fe0af2a6F', 'SNX', 'snx', 18),
    t('0x0D8775F648430679A709E98d2b0Cb6250d2887EF', 'BAT', 'bat', 18),
    t('0x69af81e73A73B40adF4f3d4223Cd9b1ECE623074', 'MASK', 'mask', 18),
    t('0xd1d2Eb1B1e90B638588728b4130137D262C87cae', 'GALA', 'gala', 8),
    t('0xBB0E17EF65F82Ab018d8EDd776e8DD940327B28b', 'AXS', 'axs', 18),
  ],
  bsc: [
    t('0x55d398326f99059fF775485246999027B3197955', 'USDT', 'usdt', 18),
    t('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 'USDC', 'usdc', 18),
    t('0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', 'FDUSD', 'fdusd', 18),
    t('0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', 'BUSD', 'busd', 18),
    t('0x1AF3F329e8BE154074D8769D1FFa4eE058B1DBc3', 'DAI', 'dai', 18),
    t('0x2170Ed0880ac9A755fd29B2688956BD959F933F8', 'ETH', 'eth', 18),
    t('0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', 'BTCB', 'btcb', 18),
    t('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 'WBNB', 'wbnb', 18),
    t('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', 'CAKE', 'cake', 18),
    t('0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE', 'XRP', 'xrp', 18),
    t('0xbA2aE424d960c26247Dd6c32edC70B295c744C43', 'DOGE', 'doge', 8),
    t('0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47', 'ADA', 'ada', 18),
    t('0x7083609fCE4d1d8Dc0C979AAb8c869Ea2C873402', 'DOT', 'dot', 18),
    t('0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD', 'LINK', 'link', 18),
    t('0xCE7de646e7208a4Ef112cb6ed5038FA6cC6b12e3', 'TRX', 'trx', 6),
    t('0x570A5D26f7765Ecb712C0924E4De545B89fD43dF', 'SOL', 'sol', 18),
    t('0x4338665CBB7B2485A8855A139b75D5e34AB0DB94', 'LTC', 'ltc', 18),
    t('0x8fF795a6F4D97E7887C79beA79aba5cc76444aDf', 'BCH', 'bch', 18),
    t('0x1CE0c2827e2eF14D5C4f29a091d735A204794041', 'AVAX', 'avax', 18),
    t('0x0Eb3a705fc54725037CC9e008bDede697f62F335', 'ATOM', 'atom', 18),
    t('0xBf5140A22578168FD562DCcF235E5D43A02ce9B1', 'UNI', 'uni', 18),
    t('0x76A797A59Ba2C17726896976B7B3747BfD1d220f', 'TON', 'ton', 9),
    t('0x2859e4544C4bB03966803b044A93563Bd2D0DD4D', 'SHIB', 'shib', 18),
    t('0xfb5B838b6cfEEdC2873aB27866079AC55363D37E', 'FLOKI', 'floki', 9),
    t('0x4B0F1812e5Df2A09796481Ff14017e6005508003', 'TWT', 'twt', 18),
    t('0xcF6BB5389c92Bdda8a3747Ddb454cB7a64626C63', 'XVS', 'xvs', 18),
  ],
  polygon: [
    t('0xc2132D05D31c914a87C6611C10748AEb04B58e8F', 'USDT0', 'usdt', 6),
    t('0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 'USDC', 'usdc', 6),
    t('0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', 'USDC.e', 'usdc', 6),
    t('0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063', 'DAI', 'dai', 18),
    t('0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', 'WETH', 'weth', 18),
    t('0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6', 'WBTC', 'wbtc', 8),
    t('0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', 'WPOL', 'wpol', 18),
    t('0x53E0bca35eC356BD5ddDFebbD1Fc0fD03FaBad39', 'LINK', 'link', 18),
    t('0xD6DF932A45C0f255f85145f286eA0b292B21C90B', 'AAVE', 'aave', 18),
  ],
  arbitrum: [
    t('0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 'USDT0', 'usdt', 6),
    t('0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 'USDC', 'usdc', 6),
    t('0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', 'USDC.e', 'usdc', 6),
    t('0x912CE59144191C1204E64559FE8253a0e49E6548', 'ARB', 'arb', 18),
    t('0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 'WETH', 'weth', 18),
    t('0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', 'WBTC', 'wbtc', 8),
    t('0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', 'DAI', 'dai', 18),
    t('0xf97f4df75117a78c1A5a0DBb814Af92458539FB4', 'LINK', 'link', 18),
    t('0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a', 'GMX', 'gmx', 18),
    t('0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8', 'PENDLE', 'pendle', 18),
  ],
  base: [
    t('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'USDC', 'usdc', 6),
    t('0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA', 'USDbC', 'usdc', 6),
    t('0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', 'USDT', 'usdt', 6),
    t('0x4200000000000000000000000000000000000006', 'WETH', 'weth', 18),
    t('0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', 'DAI', 'dai', 18),
    t('0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 'cbBTC', 'cbbtc', 8),
    t('0x940181a94A35A4569E4529A3CDfB74e38FD98631', 'AERO', 'aero', 18),
    t('0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', 'VIRTUAL', 'virtual', 18),
    t('0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', 'TOSHI', 'toshi', 18),
    t('0x532f27101965dd16442E59d40670FaF5eBB142E4', 'BRETT', 'brett', 18),
    t('0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', 'DEGEN', 'degen', 18),
  ],
  optimism: [
    t('0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', 'USDT', 'usdt', 6),
    t('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', 'USDC', 'usdc', 6),
    t('0x4200000000000000000000000000000000000042', 'OP', 'op', 18),
    t('0x4200000000000000000000000000000000000006', 'WETH', 'weth', 18),
    t('0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', 'DAI', 'dai', 18),
    t('0x68f180fcCe6836688e9084f035309E29Bf0A2095', 'WBTC', 'wbtc', 8),
  ],
  avalanche: [
    t('0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', 'USDT', 'usdt', 6),
    t('0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 'USDC', 'usdc', 6),
    t('0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7', 'WAVAX', 'wavax', 18),
    t('0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB', 'WETH.e', 'weth', 18),
    t('0x152b9d0FdC40C096757F570A51E494bd4b943E50', 'BTC.b', 'btcb', 8),
    t('0xd586E7F844cEa2F87f50152665BCbc2C279D8d70', 'DAI.e', 'dai', 18),
  ],
  linea: [
    t('0x176211869cA2b568f2A7D4EE941E073a821EE1ff', 'USDC', 'usdc', 6),
    t('0xA219439258ca9da29E9Cc4cE5596924745e12B93', 'USDT', 'usdt', 6),
    t('0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f', 'WETH', 'weth', 18),
  ],
  scroll: [
    t('0x06eFdBFf2a14a7c8E15944D1F4A48F9F95F663A4', 'USDC', 'usdc', 6),
    t('0xf55BEC9cafDbE8730f096Aa55dad6D22d44099Df', 'USDT', 'usdt', 6),
    t('0x5300000000000000000000000000000000000004', 'WETH', 'weth', 18),
  ],
  zksync: [
    t('0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4', 'USDC', 'usdc', 6),
    t('0x493257fD37EDB34451f62EDf8D2a0C418852bA4C', 'USDT', 'usdt', 6),
    t('0x5A7d6b2F92C77FAD6CCaBd7EE0624E64907Eaf3E', 'ZK', 'zk', 18),
  ],
  gnosis: [
    t('0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83', 'USDC', 'usdc', 6),
    t('0x4ECaBa5870353805a9F068101A40E0f32ed605C6', 'USDT', 'usdt', 6),
    t('0x9C58BAcC331c9aa871AFD802DB6379a98e80CEdb', 'GNO', 'gno', 18),
  ],
  celo: [
    t('0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', 'USDT', 'usdt', 6),
    t('0xcebA9300f2b948710d2653dD7B07f33A8B32118C', 'USDC', 'usdc', 6),
    t('0x765DE816845861e75A25fCA122bb6898B8B1282a', 'USDm', 'cusd', 18),
  ],
  mantle: [
    t('0x201EBa5CC46D216Ce6DC03F6a759e8E766e956aE', 'USDT', 'usdt', 6),
    t('0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9', 'USDC', 'usdc', 6),
    t('0xcDA86A272531e8640cD7F1a92c01839911B90bb0', 'mETH', 'meth', 18),
  ],
  sonic: [t('0x29219dd400f2Bf60E5a23d13Be72B486D4038894', 'USDC', 'usdc', 6), t('0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38', 'wS', 'ws', 18)],
  cronos: [
    t('0x66e428c3f67a68878562e79A0234c1F83c208770', 'USDT', 'usdt', 6),
    t('0xc21223249CA28397B4B6541dfFaEcC539BfF0c59', 'USDC', 'usdc', 6),
    t('0x5C7F8A570d578ED84E63fdFA7b1eE72dEae1AE23', 'WCRO', 'wcro', 18),
  ],
  unichain: [t('0x078D782b760474a361dDA0AF3839290b0EF57AD6', 'USDC', 'usdc', 6)],
  berachain: [t('0xFCBD14DC51f0A4d49d5E53C2E0950e0bC26d0Dce', 'BUSD', 'honey', 18), t('0x549943e04f40284185054145c6E4e9568C1D3241', 'USDC.e', 'usdc', 6)],
  sei: [t('0x3894085Ef7Ff0f0aeDf52E2A2704928d1Ec074F1', 'USDC.n', 'usdc', 6)],
  worldchain: [t('0x2cFc85d8E48F8EAB294be644d9E25C3030863003', 'WLD', 'wld', 18), t('0x79A02482A880bCE3F13e09Da970dC34db4CD24d1', 'USDC', 'usdc', 6)],
  hyperevm: [t('0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb', 'USDT0', 'usdt', 6)],
  ronin: [t('0x0B7007c13325C48911F73A2daD5FA5dCBf808aDc', 'USDC', 'usdc', 6), t('0x97a9107C1793BC407d6F527b77e7fff4D812bece', 'AXS', 'axs', 18)],
};

export const TRON_TOKENS: TokenDef[] = [
  t('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 'USDT', 'usdt', 6),
  t('TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8', 'USDC', 'usdc', 6),
  t('TXDk8mbtRbXeYuMNS83CfKPaYYT8XWv9Hz', 'USDD', 'usdd', 18),
  t('TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4', 'TUSD', 'tusd', 18),
  t('TAFjULxiVgT4qWk6UZwjqwZXTSaGaqnVp4', 'BTT', 'btt', 18),
  t('TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9', 'JST', 'jst', 18),
  t('TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S', 'SUN', 'sun', 18),
  t('TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', 'WIN', 'win', 6),
  t('TFczxzPhnThNSqr5by8tvxsdCFRRz6cPNq', 'NFT', 'nft', 6),
  t('TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR', 'WTRX', 'wtrx', 6),
  t('TN3W4H6rK2ce4vX9YnFQHwKENnHjoxb3m9', 'BTC', 'btc', 8),
  t('THb4CqiFdwNHsWsQCs4JhzwjMWys4aqCbF', 'ETH', 'eth', 18),
  t('TUPM7K8REVzD2UdV4R5fe5M8XbnR2DdoJ6', 'HTX', 'htx', 18),
];

export const SOL_TOKENS: TokenDef[] = [
  t('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USDT', 'usdt', 6),
  t('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC', 'usdc', 6),
  t('2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', 'PYUSD', 'pyusd', 6, { t22: true }),
  t('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'JUP', 'jup', 6),
  t('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'BONK', 'bonk', 5),
  t('EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', 'WIF', 'wif', 6),
  t('4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', 'RAY', 'ray', 6),
  t('HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', 'PYTH', 'pyth', 6),
  t('jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', 'JTO', 'jto', 9),
  t('mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', 'mSOL', 'msol', 9),
  t('J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', 'JitoSOL', 'jitosol', 9),
  t('bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', 'bSOL', 'bsol', 9),
  t('rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', 'RENDER', 'render', 8),
  t('hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux', 'HNT', 'hnt', 8),
  t('85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', 'W', 'w', 6),
  t('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP', 'trump', 6),
  t('2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', 'PENGU', 'pengu', 6),
  t('7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'POPCAT', 'popcat', 9),
  t('MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5', 'MEW', 'mew', 5),
  t('orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', 'ORCA', 'orca', 6),
  t('MEFNBXixkEbait3xn9bkm8WsJzXtVsaJEn4c8Sam21u', 'ME', 'me', 6),
  t('KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS', 'KMNO', 'kmno', 6),
  t('DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7', 'DRIFT', 'drift', 6),
  t('TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6', 'TNSR', 'tnsr', 9),
  t('Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs', 'GRASS', 'grass', 9),
  t('9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', 'FARTCOIN', 'fartcoin', 6),
  t('pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', 'PUMP', 'pump', 6, { t22: true }),
  t('3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', 'WBTC', 'wbtc', 8),
  t('7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', 'ETH', 'weth', 8),
  t('cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'cbBTC', 'cbbtc', 8),
];

/** XRP Ledger tokens: currency code (3 letters or 40 hex) + issuer. */
export const XRP_TOKENS: { currency: string; issuer: string; sym: string; coin: string }[] = [
  { currency: '524C555344000000000000000000000000000000', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De', sym: 'RLUSD', coin: 'rlusd' },
];
/** Stellar assets: code + issuer. */
export const XLM_TOKENS: { code: string; issuer: string; coin: string }[] = [
  { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', coin: 'usdc' },
];
/** Algorand standard assets: id → coin. */
export const ALGO_ASSETS: Record<number, { sym: string; coin: string; dec: number }> = {
  31566704: { sym: 'USDC', coin: 'usdc', dec: 6 },
  312769: { sym: 'USDT', coin: 'usdt', dec: 6 },
};
/** Aptos fungible assets (metadata object address). */
export const APTOS_FA: TokenDef[] = [
  t('0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b', 'USDT', 'usdt', 6),
  t('0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b', 'USDC', 'usdc', 6),
];
/** Sui coin types. */
export const SUI_COINS: TokenDef[] = [
  t('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC', 'USDC', 'usdc', 6),
  t('0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::USDT', 'USDT', 'usdt', 6),
];
/** NEAR fungible tokens. */
export const NEAR_FT: TokenDef[] = [
  t('usdt.tether-token.near', 'USDT', 'usdt', 6),
  t('17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1', 'USDC', 'usdc', 6),
  t('wrap.near', 'wNEAR', 'near', 24),
];
/** Hedera tokens. */
export const HBAR_TOKENS: TokenDef[] = [t('0.0.456858', 'USDC', 'usdc', 6)];
/** Polkadot / Kusama Asset Hub assets (id). */
export const DOT_ASSETS: { id: number; sym: string; coin: string; dec: number }[] = [
  { id: 1984, sym: 'USDT', coin: 'usdt', dec: 6 },
  { id: 1337, sym: 'USDC', coin: 'usdc', dec: 6 },
];
/** Starknet ERC-20 contracts. */
export const STARKNET_TOKENS: TokenDef[] = [
  t('0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d', 'STRK', 'strk', 18),
  t('0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7', 'ETH', 'eth', 18),
  t('0x033068F6539f8e6e6b131e6B2B814e6c34A5224bC66947c47DaB9dFeE93b35fb', 'USDC', 'usdc', 6),
  t('0x053c91253bc9682c04929ca02ed00b3e423f6710d2ee7e0d5ebb06f3ecf368a8', 'USDC.e', 'usdc', 6),
  t('0x068f5c6a61780768455de69077e07e89787839bf8166decfbf92b645209c0fb8', 'USDT', 'usdt', 6),
];

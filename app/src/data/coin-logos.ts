/**
 * Coins that have a logo (Shahab, 24 Dec): the file is public/coins/<coin key>.svg or .webp (96px). A coin that is not here
 * gets a badge with its symbol. Each logo was looked at next to its name before it was added; add a new one the same way.
 * The files are plain copies from the npm packages @bitgo-forks/cryptocurrency-icons and cryptocurrency-icons (CC0),
 * @token-icons/core and crypto-icons-plus (MIT). Every logo belongs to its own project.
 */
const SVG = new Set(`
  1inch aave ada akt algo alice ankr ape api3 apt ar arb arkm aster ath atom auction avax axl axs baby bal band bat bch bera bico
  bigtime bnb bonk bsv btc btg busd cake cbbtc cbeth celo celr cetus cfx chr comp cookie core cow cro crv ctsi ctxc cusd cvc cvx
  cyber dai dash data dcr deep degen dent dexe dgb dia dodo doge dogs dot dusk edu egld eigen ena enj eos era etc eth ethfi eurc
  fdusd fet fida fil firo floki flr frax ftt fun fxs gala gas gfi gho glm glmr gno gods grass grt gtc gusd hbar hifi hive hnt honey
  hook hot htx hype icp icx id imx inj iost iota iotx jitosol juno jup kaia kava kernel kmd knc ksm layer ldo lina link lpt lrc lsk
  ltc luna magic mana mask mav mbox metis mina mir mkr mln mobile moodeng morpho move msol near neo nexo nil nkn nmr not nu oax
  ocean om omg omni ondo one ong ont op orbs osmo pax people pepe perp pha pixel polyx pond portal prom pundix pyr pyth pyusd qi
  qtum rad rare rbtc rdnt red ren req rlc ron rose rpl rsr rune rvn s safe sahara sand sc scr sei sfp shib skl snt snx sol spell ssv
  stars steem steth stg storj strk stx sui sun sushi syrup sys tfuel theta tia tlm tlos tnsr trb trump trx tusd twt uma uni usd1
  usdc usde usds usdt utk vana vanry vtho wal wan waves waxp wbtc weth wld woo xaut xec xem xlm xmr xno xpl xrp xtz xvg xvs yfi ygg
  zec zen zeta zil zk zrx
`.trim().split(/\s+/));
const WEBP = new Set(`
  aero ai16z anime audio avail avnt bio bome brett btt cati cfg cgpt chz dar drift dydx ens fartcoin flow flux gmx goat hbd hft high
  home io jasmy joe jst jto kas keep kmno la loka mdt me meme mew mnt mog neiro newt nft ntrn ogn okb orca oxt paxg pendle pengu
  pnut pol ponke popcat powr prime psg pump qnt quick ray render rez rlusd sign slp spk spx super swarms sxp sxt tao ton toshi turbo
  usdd usual velo vet virtual w wct wif win wlfi xai xcn xdai xdc zeus
`.trim().split(/\s+/));

/** Wrapped versions (and an exchange's other code) wear the logo of the coin they stand for. */
const SAME: Record<string, string> = { wbnb: 'bnb', wpol: 'pol', wavax: 'avax', wtrx: 'trx', wcro: 'cro', btcb: 'btc', ws: 's', gram: 'ton' };

/**
 * The logo's file name, or undefined. Only by the app's own coin key, never by a symbol read from a network: anyone can
 * make a token called "USDT", and it must not wear Tether's logo.
 */
export function coinLogo(key: string | undefined): string | undefined {
  if (!key) return undefined;
  const k = SAME[key] ?? key;
  return SVG.has(k) ? `${k}.svg` : WEBP.has(k) ? `${k}.webp` : undefined;
}

// The roster: every coin MagicBlock's pricing oracle serves (Pyth Lazer feeds), minus stablecoins and
// feeds that have stopped. `feed` is the Pyth Lazer id; the oracle account is
// PDA["price_feed", "pyth-lazer", feed] under PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd.
// `tier` stands in for market cap (there's none on-chain): it sizes the animals and ranks blue chips.
// `say` / `tts` are for the commentators (`tts` = how to pronounce it when it isn't obvious).

export type CoinKind = "infra" | "defi" | "meme" | "ai" | "gaming" | "other";
export interface CoinInfo {
  id: string;
  feed: number;
  sym: string;
  name: string;
  tier: 1 | 2 | 3 | 4 | 5;
  kind: CoinKind;
  say?: string;
  tts?: string;
  political?: boolean;
}

const c = (feed: number, sym: string, name: string, tier: CoinInfo["tier"], kind: CoinKind, extra: Partial<CoinInfo> = {}): CoinInfo => ({
  id: sym.toLowerCase(),
  feed,
  sym,
  name,
  tier,
  kind,
  ...extra,
});

export const COINS: CoinInfo[] = [
  c(1, "BTC", "Bitcoin", 1, "infra"),
  c(2, "ETH", "Ethereum", 1, "infra"),
  c(3, "PYTH", "Pyth Network", 3, "infra", { say: "Pyth" }),
  c(4, "PEPE", "Pepe", 2, "meme", { tts: "Peh-peh" }),
  c(5, "NEIRO", "Neiro", 4, "meme", { tts: "Nay-roh" }),
  c(6, "SOL", "Solana", 1, "infra", { say: "Sol" }),
  c(9, "BONK", "Bonk", 3, "meme"),
  c(10, "WIF", "dogwifhat", 3, "meme", { say: "Wif", tts: "Wiff" }),
  c(11, "SUI", "Sui", 1, "infra", { tts: "Swee" }),
  c(12, "TON", "Toncoin", 2, "infra", { say: "Toncoin" }),
  c(13, "DOGE", "Dogecoin", 1, "meme", { tts: "Dohj-coin" }),
  c(14, "XRP", "XRP", 1, "infra", { tts: "X R P" }),
  c(15, "BNB", "BNB", 1, "infra", { tts: "B N B" }),
  c(16, "ADA", "Cardano", 1, "infra"),
  c(17, "TRX", "TRON", 1, "infra", { say: "Tron" }),
  c(18, "AVAX", "Avalanche", 1, "infra"),
  c(19, "LINK", "Chainlink", 1, "infra"),
  c(20, "SHIB", "Shiba Inu", 2, "meme", { tts: "Shee-ba Ee-noo" }),
  c(21, "HBAR", "Hedera", 2, "infra", { tts: "Hed-er-ah" }),
  c(22, "DOT", "Polkadot", 2, "infra"),
  c(23, "XLM", "Stellar", 2, "infra"),
  c(24, "BCH", "Bitcoin Cash", 2, "infra"),
  c(25, "UNI", "Uniswap", 2, "defi"),
  c(26, "LTC", "Litecoin", 2, "infra"),
  c(27, "NEAR", "NEAR Protocol", 2, "infra", { say: "Near" }),
  c(28, "APT", "Aptos", 2, "infra", { tts: "Ap-toss" }),
  c(29, "AAVE", "Aave", 2, "defi", { tts: "Ah-vay" }),
  c(30, "ICP", "Internet Computer", 2, "infra"),
  c(31, "ETC", "Ethereum Classic", 2, "infra"),
  c(32, "POL", "Polygon", 2, "infra"),
  c(33, "VET", "VeChain", 3, "infra", { tts: "Vee-chain" }),
  c(34, "RENDER", "Render", 3, "ai"),
  c(36, "TAO", "Bittensor", 2, "ai", { tts: "Bit-tensor" }),
  c(37, "ARB", "Arbitrum", 3, "infra"),
  c(38, "FET", "Fetch.ai", 3, "ai", { say: "Fetch" }),
  c(39, "ALGO", "Algorand", 3, "infra"),
  c(40, "FIL", "Filecoin", 3, "infra"),
  c(41, "OP", "Optimism", 3, "infra"),
  c(42, "IMX", "Immutable", 3, "gaming"),
  c(43, "THETA", "Theta Network", 3, "infra", { say: "Theta", tts: "Thay-ta" }),
  c(44, "ATOM", "Cosmos", 3, "infra"),
  c(45, "STX", "Stacks", 3, "infra"),
  c(46, "INJ", "Injective", 3, "defi"),
  c(47, "GRT", "The Graph", 3, "infra"),
  c(48, "TIA", "Celestia", 3, "infra", { tts: "Seh-less-tee-ah" }),
  c(49, "FLOKI", "Floki", 3, "meme", { tts: "Flow-kee" }),
  c(50, "LDO", "Lido DAO", 3, "defi", { say: "Lido", tts: "Lee-doh" }),
  c(51, "SEI", "Sei", 3, "infra", { tts: "Say" }),
  c(52, "RUNE", "THORChain", 3, "defi", { say: "Thorchain" }),
  c(53, "SAND", "The Sandbox", 3, "gaming"),
  c(54, "RAY", "Raydium", 3, "defi", { tts: "Ray-dee-um" }),
  c(55, "AR", "Arweave", 3, "infra", { tts: "Ar-weave" }),
  c(56, "QNT", "Quant", 3, "infra"),
  c(57, "KAIA", "Kaia", 3, "infra", { tts: "Kai-ah" }),
  c(58, "STRK", "Starknet", 3, "infra"),
  c(59, "GALA", "Gala", 3, "gaming", { tts: "Gah-la" }),
  c(60, "FLOW", "Flow", 4, "infra"),
  c(61, "XTZ", "Tezos", 3, "infra", { tts: "Tez-oss" }),
  c(64, "PENDLE", "Pendle", 3, "defi"),
  c(65, "AXS", "Axie Infinity", 4, "gaming", { say: "Axie", tts: "Axy" }),
  c(66, "ZEC", "Zcash", 2, "infra", { tts: "Zee-cash" }),
  c(67, "DYDX", "dYdX", 4, "defi", { tts: "D Y D X" }),
  c(68, "CFX", "Conflux", 4, "infra"),
  c(69, "MANA", "Decentraland", 4, "gaming"),
  c(70, "IOTA", "IOTA", 4, "infra", { tts: "Eye-oh-ta" }),
  c(71, "APE", "ApeCoin", 4, "meme"),
  c(72, "CHZ", "Chiliz", 4, "gaming", { tts: "Chilly's" }),
  c(73, "EGLD", "MultiversX", 4, "infra", { tts: "Multiverse X" }),
  c(75, "NOT", "Notcoin", 4, "gaming"),
  c(76, "MINA", "Mina", 4, "infra", { tts: "Mee-na" }),
  c(77, "PNUT", "Peanut the Squirrel", 5, "meme", { say: "Peanut" }),
  c(78, "ACT", "Act I: The AI Prophecy", 5, "meme", { say: "Act" }),
  c(79, "ARKM", "Arkham", 4, "ai"),
  c(80, "BLUR", "Blur", 4, "other"),
  c(81, "BOME", "Book of Meme", 5, "meme", { tts: "Boh-mee" }),
  c(82, "CRV", "Curve DAO", 3, "defi", { say: "Curve" }),
  c(83, "DYM", "Dymension", 5, "infra", { tts: "Dimension" }),
  c(84, "EIGEN", "EigenLayer", 4, "infra", { say: "Eigen", tts: "Eye-gen" }),
  c(85, "ENA", "Ethena", 2, "defi", { tts: "Eth-ee-na" }),
  c(86, "ENS", "Ethereum Name Service", 3, "infra", { say: "E N S" }),
  c(87, "ETHFI", "ether.fi", 3, "defi", { say: "Ether.fi", tts: "Ether-fye" }),
  c(89, "GMX", "GMX", 4, "defi", { tts: "G M X" }),
  c(90, "IO", "io.net", 4, "ai", { tts: "Eye-oh net" }),
  c(91, "JTO", "Jito", 4, "defi", { tts: "Jee-toe" }),
  c(92, "JUP", "Jupiter", 3, "defi", { say: "Jup" }),
  c(93, "ME", "Magic Eden", 5, "other"),
  c(94, "MOVE", "Movement", 4, "infra"),
  c(95, "ORDI", "ORDI", 4, "meme", { say: "Ordi", tts: "Or-dee" }),
  c(96, "OSMO", "Osmosis", 5, "defi"),
  c(97, "PENGU", "Pudgy Penguins", 3, "meme", { say: "Pengu", tts: "Peng-goo" }),
  c(98, "SUSHI", "SushiSwap", 5, "defi", { say: "Sushi" }),
  c(99, "TNSR", "Tensor", 5, "other"),
  c(100, "TURBO", "Turbo", 5, "meme"),
  c(105, "ZRO", "LayerZero", 3, "infra", { tts: "Layer Zero" }),
  c(107, "VIRTUAL", "Virtuals Protocol", 3, "ai", { say: "Virtuals" }),
  c(108, "BRETT", "Brett", 4, "meme"),
  c(110, "HYPE", "Hyperliquid", 1, "defi", { say: "Hype" }),
  c(130, "POPCAT", "Popcat", 5, "meme"),
  c(137, "MEW", "cat in a dogs world", 5, "meme", { say: "Mew" }),
  c(140, "AIXBT", "aixbt", 5, "ai", { tts: "A I X B T" }),
  c(159, "ZK", "ZKsync", 4, "infra", { tts: "Zee-K sync" }),
  c(160, "TOSHI", "Toshi", 5, "meme", { tts: "Toe-shee" }),
  c(177, "BEAM", "Beam", 5, "gaming"),
  c(179, "AERO", "Aerodrome", 4, "defi"),
  c(182, "FARTCOIN", "Fartcoin", 4, "meme"),
  c(201, "ONDO", "Ondo", 3, "defi"),
  c(203, "TRUMP", "Official Trump", 3, "meme", { say: "the Trump coin", political: true }),
  c(239, "LUNA", "Terra", 5, "infra", { say: "Luna" }),
  c(249, "DRIFT", "Drift", 5, "defi"),
  c(253, "WOO", "WOO", 5, "defi", { say: "Woo" }),
  c(306, "KAITO", "Kaito", 4, "ai", { tts: "Kai-toe" }),
  c(308, "BERA", "Berachain", 4, "infra", { say: "Bera", tts: "Bear-ah" }),
  c(309, "IP", "Story", 3, "infra", { say: "Story" }),
];

/** Oracle feeds we leave out: stablecoins (they don't move) and feeds that have stopped. */
export const SKIPPED_FEEDS: Record<number, string> = {
  7: "USDC (stablecoin)",
  8: "USDT (stablecoin)",
  88: "FDUSD (stablecoin)",
  35: "OM (feed stopped)",
  62: "EOS (feed stopped)",
  63: "MKR (feed stopped)",
  171: "AI16Z (feed stopped)",
  218: "DOGINME (no feed account)",
  74: "XEC (price ticks in 0.2% steps: too coarse to pull smoothly)",
  124: "BABYDOGE (price ticks in 0.5% steps)",
  152: "MOG (price ticks in 0.2% steps)",
  305: "SATS (price ticks in 1.8% steps)",
};

/** Stand-in market cap per tier, for the animals' size (game/director scaleForMcap). */
export const TIER_MCAP = { 1: 5e10, 2: 6e9, 3: 1.2e9, 4: 2.5e8, 5: 5e7 } as const;
/** Usual one-minute move per tier until we've recorded enough of a coin's own prices. */
export const TIER_SIGMA = { 1: 0.0009, 2: 0.0012, 3: 0.0015, 4: 0.0019, 5: 0.0024 } as const;

export const COIN_BY_ID = new Map(COINS.map((x) => [x.id, x]));
export const COIN_BY_FEED = new Map(COINS.map((x) => [x.feed, x]));

export type CoinGeckoTier = 'pro' | 'demo' | 'public';

export interface CoinGeckoAttribution {
  text: string;
  url: string;
}

export type FiatCurrency = 'usd' | 'ngn' | 'eur' | 'gbp';

export type SolanaNetwork = 'devnet' | 'mainnet-beta';

export type SweepTargetSymbol = 'SOL' | 'USDC' | 'USDT';

export type AuthorityStatus = 'revoked' | 'active' | 'unknown';

export type HoneypotStatus = 'no' | 'yes' | 'unknown';

export type HolderTrendDirection = 'topped_up' | 'topped_down' | 'flat' | 'unavailable';

export type VerdictSeverity = 'safe' | 'caution' | 'high_risk';

export type HoldingBucket =
  | 'empty_rent'
  | 'dead_or_risky'
  | 'liquid_dust'
  | 'core_holding';

export type TokenProgramKind = 'spl-token' | 'token-2022';

export interface SweepTargetConfig {
  symbol: SweepTargetSymbol;
  name: string;
  coingeckoId: string;
  mint: string;
  decimals: number;
  accentColor: string;
}

export interface FeaturedTokenConfig {
  symbol: string;
  name: string;
  mint: string;
  tagline: string;
  accentColor: string;
}

export interface CoreTokenPrice {
  symbol: SweepTargetSymbol;
  coingeckoId: string;
  usd: number;
  ngn: number;
  eur: number;
  gbp: number;
  usd24hChange: number;
  lastUpdatedAt: number;
}

export interface CorePricesResponse {
  prices: Record<SweepTargetSymbol, CoreTokenPrice>;
  fiatRates: Record<FiatCurrency, number>;
  fetchedAt: number;
  cacheTtlMs: number;
  stale: boolean;
  tier: CoinGeckoTier;
  attribution: CoinGeckoAttribution;
}

export interface HolderDistributionBands {
  top10Pct: number | null;
  band11To20Pct: number | null;
  band21To40Pct: number | null;
  restPct: number | null;
}

export interface HolderSlice {
  rank: number;
  address: string;
  label: string | null;
  amount: number | null;
  percentage: number;
  valueUsd: number | null;
}

export interface HolderTrendPoint {
  date: string;
  timestampMs: number;
  holders: number;
}

export interface OhlcvPoint {
  date: string;
  timestampMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface RecentDexTrade {
  txHash: string;
  blockTimestamp: string;
  kind: 'buy' | 'sell';
  volumeUsd: number;
  walletAddress: string;
  poolDex: string | null;
  isAnomalous: boolean;
}

export interface DexActivitySummary {
  sampleSize: number;
  buysCount: number;
  sellsCount: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  buyVolumeSharePct: number | null;
  largestTradeUsd: number | null;
  recentTrades: RecentDexTrade[];
}

export interface OwnershipVerdict {
  level: VerdictSeverity;
  headline: string;
  summary: string;
  reasons: string[];
  holderTrendDirection: HolderTrendDirection;
  holderTrendSummary: string;
}

export interface TokenXRayReport {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  topPoolAddress: string | null;
  topPoolName: string | null;
  poolCreatedAt: string | null;
  gtScore: number | null;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  isHoneypot: HoneypotStatus;
  developerHoldingPct: number | null;
  holderCount: number | null;
  holdersLastUpdated: string | null;
  distribution: HolderDistributionBands;
  topHolders: HolderSlice[];
  holderHistory: HolderTrendPoint[];
  holderDelta30dCount: number | null;
  holderDelta30dPct: number | null;
  holderPeak30d: number | null;
  holderTrough30d: number | null;
  ohlcv30d: OhlcvPoint[];
  pricePeak30dUsd: number | null;
  priceLow30dUsd: number | null;
  drawdownFrom30dPeakPct: number | null;
  dexActivity: DexActivitySummary;
  verdict: OwnershipVerdict;
  unavailableSections: string[];
  tier: CoinGeckoTier;
  fetchedAt: number;
  cacheTtlMs: number;
  attribution: CoinGeckoAttribution;
}

export interface TokenSearchMatch {
  mint: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  topPoolName: string | null;
  imageUrl: string | null;
}

export interface WalletTokenHolding {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  rawAmount: string;
  uiAmount: number;
  priceUsd: number | null;
  valueUsd: number | null;
  /** Pool-depth adjusted realizable USD exit value (constant-product AMM estimate). */
  realizableValueUsd?: number | null;
  /** Difference between paper spot value and realizable exit value due to thin pool depth. */
  liquidityHaircutUsd?: number;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  rentSol: number;
  bucket: HoldingBucket;
  bucketReason: string;
  isFrozen?: boolean;
  canCloseForRent: boolean;
  canSweep: boolean;
}

export interface WalletScanSummary {
  totalAccounts: number;
  emptyRentCount: number;
  deadOrRiskyCount: number;
  liquidDustCount: number;
  coreHoldingCount: number;
  reclaimableEmptyRentSol: number;
  reclaimableDeadRentSol: number;
  totalReclaimableSol: number;
  totalReclaimableUsd: number;
  sweepableDustUsd: number;
  coreHoldingsUsd: number;
  /** Pool-depth adjusted cashable USD for core holdings. */
  realizableCoreHoldingsUsd?: number;
  /** Pool-depth adjusted cashable USD for sweepable dust. */
  realizableSweepableDustUsd?: number;
  /** SOL + liquidity-adjusted realizable core holdings + realizable sweepable dust. */
  realizablePortfolioUsd?: number;
  /** Paper USD lost to thin-pool slippage / unexitable depth across non-dead buckets. */
  liquidityHaircutUsd?: number;
  trappedPaperUsd?: number;
  totalPortfolioUsd: number;
}

export type ExitRealityStatus = 'executable' | 'no_route' | 'unavailable';

export interface ExitRealityQuote {
  mint: string;
  symbol: string;
  inputUsd: number;
  inputTokenAmountUi: number;
  outputSymbol: 'USDC' | 'SOL';
  executableOutUsd: number | null;
  effectiveGapPct: number | null;
  priceImpactPct: number | null;
  routeLabels: string[];
  status: ExitRealityStatus;
  note: string;
  fetchedAt: number;
}

export interface MetaplexCreatorEntry {
  address: string;
  verified: boolean;
  share: number;
}

export type AuthorityAddressKind =
  | 'wallet'
  | 'pda'
  | 'program'
  | 'program_account'
  | 'unknown';

export type CreatorPrimaryRole = 'verified_creator' | 'listed_creator' | 'update_authority';

export interface TokenCreatorContext {
  mint: string;
  updateAuthority: string | null;
  isMutable: boolean | null;
  creators: MetaplexCreatorEntry[];
  primaryAddress: string | null;
  primaryRole?: CreatorPrimaryRole | null;
  primaryAddressKind?: AuthorityAddressKind;
  unavailableReason?: 'no_metadata' | 'rpc_error';
  source: 'metaplex_pda' | 'unavailable';
  fetchedAt: number;
}

export interface WalletScanResponse {
  address: string;
  network: SolanaNetwork;
  solBalance: number;
  solValueUsd: number;
  solPriceUsd: number;
  fiatRates: Record<FiatCurrency, number>;
  holdings: WalletTokenHolding[];
  summary: WalletScanSummary;
  fetchedAt: number;
  tier: CoinGeckoTier;
  attribution: CoinGeckoAttribution;
}

export interface ReclaimAccountItem {
  tokenAccount: string;
  mint: string;
  rawAmount: string;
  program: TokenProgramKind;
  symbol?: string;
}

export interface BuiltReclaimBatch {
  batchIndex: number;
  accountCount: number;
  burnCount: number;
  estimatedReclaimSol: number;
  transactionBase64: string;
  tokenAccounts: string[];
  blockhash?: string;
  lastValidBlockHeight?: number;
}

export interface BuiltSweepResult {
  transactionBase64: string;
  mode: 'mainnet-jupiter' | 'devnet-memo';
  inputMint: string;
  inputSymbol: string;
  targetSymbol: SweepTargetSymbol;
  targetMint: string;
  quotedOutAmountUi: number | null;
  priceImpactPct: number | null;
  message: string;
}

export type ExitRiskTier = 'clean' | 'thin' | 'trap';

export type MarketPulseFeed = 'trending' | 'new';

export interface SolanaPulseToken {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  poolName: string | null;
  poolCreatedAt: string | null;
  exitRiskTier: ExitRiskTier;
  exitRiskLabel: string;
}

export interface MarketPulseResponse {
  feed: MarketPulseFeed;
  tokens: SolanaPulseToken[];
  fetchedAt: number;
  stale: boolean;
  tier: CoinGeckoTier;
  attribution: CoinGeckoAttribution;
}

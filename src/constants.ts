export const TOKENS = {
  rSEI:  '0x7acD157aA1B7c632741dbF53a3dFB83D77Fb09e4'.toLowerCase(),
  WSEI:  '0xE30feDd158A2e3b13e9badaeABaFc5516e95e8C7'.toLowerCase(),
  USDCn: '0x3894085Ef7Ff0f0aeDf52E2A2704928d1Ec074F1'.toLowerCase(),
  USDC:  '0xe15fC38F6D8c56aF07bbCBe3BAf5708A2Bf42392'.toLowerCase(),
} as const;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

export function isUsdc(addr: string): boolean {
  const a = addr.toLowerCase();
  return a === TOKENS.USDC || a === TOKENS.USDCn;
}

export function isRseiOrWsei(addr: string): boolean {
  const a = addr.toLowerCase();
  return a === TOKENS.rSEI || a === TOKENS.WSEI;
}

export const TAKARA_MARKETS = {
  tSEI:   '0xA26b9BFe606d29F16B5Aecf30F9233934452c4E2'.toLowerCase(),
  tnUSDC: '0xd1E6a6F58A29F64ab2365947ACb53EfEB6Cc05e0'.toLowerCase(),
  trSEI:  ZERO_ADDRESS,
} as const;

export const YEI_ATOKENS = {
  aWSEI:  '0x809FF4801aA5bDb33045d1fEC810D082490D63a4'.toLowerCase(),
  aUSDC:  '0xc1a6F27a4CcbABB1C2b1F8E98478e52d3D3cB935'.toLowerCase(),
} as const;

export const PROTOCOLS = {
  YEI: 'YEI',
  TAKARA: 'Takara',
  DRAGONSWAP: 'DragonSwap',
  CARBON: 'Carbon',
} as const;

export enum PoolType {
  STABLE   = 'STABLE',
  VOLATILE = 'VOLATILE',
  NONE     = 'NONE',
}

/**
 * Takara rSEI market check
 * Returns false if trSEI address is zero (not launched yet)
 */
export function isTakaraRSEIMarket(marketAddress: string): boolean {
  const addr = marketAddress.toLowerCase();
  const trSEIAddr = TAKARA_MARKETS.trSEI.toLowerCase();
  if (trSEIAddr === ZERO_ADDRESS) return false;
  return addr === trSEIAddr;
}

/**
 * Determine LP multiplier for a token pair
 * 2x for rSEI/WSEI (stable), 3x for rSEI + (USDC or USDCn) (volatile)
 */
export function lpMultiplierForPair(a: string, b: string): number {
  const A = a.toLowerCase();
  const B = b.toLowerCase();
  const has = (x: string) => A === x || B === x;

  if ((has(TOKENS.rSEI) || has(TOKENS.WSEI)) && (has(TOKENS.rSEI) || has(TOKENS.WSEI))) {
    // rSEI + WSEI (either side)
    if (has(TOKENS.rSEI) && has(TOKENS.WSEI)) return 2;
  }
  // rSEI/WSEI paired with any USDC flavor -> 3x
  if ((has(TOKENS.rSEI) || has(TOKENS.WSEI)) && (has(TOKENS.USDC) || has(TOKENS.USDCn))) return 3;

  return 0;
}

/**
 * Get pool type from multiplier
 */
export function getPoolType(multiplier: number): PoolType {
  if (multiplier === 2) return PoolType.STABLE;
  if (multiplier === 3) return PoolType.VOLATILE;
  return PoolType.NONE;
}

/**
 * Determine lending multiplier based on asset
 * SEI-side (WSEI/aWSEI/tSEI/trSEI) -> 2x
 * USDC-side (USDC/USDCn/aUSDC/tnUSDC) -> 3x
 */
export function lendingMultiplierForAsset(asset: string): number {
  const x = asset.toLowerCase();

  // SEI-side (stable) 2x
  if (x === TOKENS.WSEI || x === YEI_ATOKENS.aWSEI || x === TAKARA_MARKETS.tSEI || isTakaraRSEIMarket(x)) {
    return 2;
  }

  // USDC-side (volatile) 3x
  if (x === YEI_ATOKENS.aUSDC || x === TAKARA_MARKETS.tnUSDC || isUsdc(x)) {
    return 3;
  }

  return 0;
}

export const STABLE_MULTIPLIER = "2.0";
export const VOLATILE_MULTIPLIER = "3.0";
export const POINTS_CONFIG_ID = "default";
export const GLOBAL_METRICS_ID  = "global";
export const HIGH_VALUE_USD_THRESHOLD = 200;
export const DEFAULT_POINTS_PER_SEI_PER_BLOCK = "0.001";
export const STAKING_MULTIPLIER = "1.0";
export const SNAPSHOT_INTERVAL_BLOCKS = 100n;
export const SYNC_INTERVAL_BLOCKS  = 100n;
export const STALE_THRESHOLD_BLOCKS = 1000n;
export const BATCH_SIZE = 50;

export const TOKEN_DECIMALS: Record<string, number> = {
  [TOKENS.rSEI]: 18,
  [TOKENS.WSEI]: 18,
  [TOKENS.USDC]: 6,
  [TOKENS.USDCn]: 6,
};

export function decimalsOf(addr: string): number {
  return TOKEN_DECIMALS[addr.toLowerCase()] ?? 18;
}

export function normalizeTo18(raw: bigint, fromDecimals: number, toDecimals = 18): bigint {
  if (fromDecimals === toDecimals) return raw;
  if (fromDecimals < toDecimals) return raw * 10n ** BigInt(toDecimals - fromDecimals);
  return raw / 10n ** BigInt(fromDecimals - toDecimals);
}

import { 
  DragonSwap_V3_NonfungiblePositionManager,
  type MappingKV,
} from 'generated';
import { 
  normalizeAddress, 
  lpMultiplierForPair, 
  getPoolType, 
  PROTOCOLS,
  TOKENS, 
} from '../../constants';
import { S, experimental_createEffect } from 'envio';
import { createPublicClient, http } from 'viem';
import { checkUserExists, updateUserAnalytics } from '../../utils/utils';
import { pool } from '../../db/client';

export const getPositionInfo = experimental_createEffect(
  {
    name: "getPositionInfo",
    input: { tokenId: S.bigint, contractAddress: S.string },
    output: { token0: S.string, token1: S.string, success: S.boolean },
  },
  async ({ input }) => {
    try {
      const client = createPublicClient({ 
        transport: http('https://evm-rpc.sei-apis.com') 
      });

      const abi = [{
        inputs: [{ name: 'tokenId', type: 'uint256' }],
        name: 'positions',
        outputs: [
          { name: 'nonce', type: 'uint96' },
          { name: 'operator', type: 'address' },
          { name: 'token0', type: 'address' },
          { name: 'token1', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'tickLower', type: 'int24' },
          { name: 'tickUpper', type: 'int24' },
          { name: 'liquidity', type: 'uint128' },
          { name: 'feeGrowthInside0LastX128', type: 'uint256' },
          { name: 'feeGrowthInside1LastX128', type: 'uint256' },
          { name: 'tokensOwed0', type: 'uint128' },
          { name: 'tokensOwed1', type: 'uint128' },
        ],
        stateMutability: 'view',
        type: 'function',
      }];

      const result = await client.readContract({
        address: input.contractAddress as `0x${string}`,
        abi,
        functionName: 'positions',
        args: [input.tokenId],
      }) as any[];

      return {
        token0: result[2],
        token1: result[3],
        success: true,
      };
    } catch (error) {
      console.error('[getPositionInfo] Error:', error);
      return { token0: '', token1: '', success: false };
    }
  }
);

async function getOwner(tokenId: bigint, context: any): Promise<string | undefined> {
  const mappingId = `dragon:owner:${tokenId.toString()}`;
  const mapping = await context.MappingKV.get(mappingId);
  return mapping ? mapping.value : undefined;
}

async function storePositionTokens(
  tokenId: bigint,
  token0: string,
  token1: string,
  context: any,
  timestamp: bigint
): Promise<void> {
  const mappingId = `dragon:tokens:${tokenId.toString()}`;
  const mapping: MappingKV = {
    id: mappingId,
    key: tokenId.toString(),
    value: JSON.stringify({ token0: normalizeAddress(token0), token1: normalizeAddress(token1) }),
    updatedAt: timestamp,
  };
  context.MappingKV.set(mapping);
}

async function getPositionTokens(
  tokenId: bigint,
  context: any
): Promise<{ token0: string; token1: string } | null> {
  const mappingId = `dragon:tokens:${tokenId.toString()}`;
  const mapping = await context.MappingKV.get(mappingId);
  if (!mapping) return null;
  
  try {
    return JSON.parse(mapping.value);
  } catch {
    return null;
  }
}

async function updateOwner(
  tokenId: bigint,
  owner: string,
  context: any,
  timestamp: bigint
): Promise<void> {
  const mappingId = `dragon:owner:${tokenId.toString()}`;
  const mapping: MappingKV = {
    id: mappingId,
    key: tokenId.toString(),
    value: normalizeAddress(owner),
    updatedAt: timestamp,
  };
  context.MappingKV.set(mapping);
}

DragonSwap_V3_NonfungiblePositionManager.Transfer.handler(async ({ event, context }) => {
  const { from, to, tokenId } = event.params;
  
  // Skip mint/burn events
  if (from === '0x0000000000000000000000000000000000000000' ||
      to === '0x0000000000000000000000000000000000000000') {
    return;
  }

  await updateOwner(tokenId, to, context, BigInt(event.block.timestamp));
  console.log(`[Block ${event.block.number}] DragonSwap.Transfer: tokenId ${tokenId} from ${from} to ${to}`);
});

DragonSwap_V3_NonfungiblePositionManager.IncreaseLiquidity.handler(async ({ event, context }) => {
  const { tokenId, liquidity, amount0, amount1 } = event.params;
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (tokenId === 0n || liquidity === 0n) {
    return;
  }
  
  const owner = await getOwner(tokenId, context);
  if (!owner) {
    console.log(`[Block ${currentBlock}] No owner for tokenId ${tokenId}`);
    return;
  }
  
  const userId = normalizeAddress(owner);
  
  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - must stake rSEI first. Skipping.`
    );
    return;
  }
  
  // Get or fetch token pair
  let tokens = await getPositionTokens(tokenId, context);
  
  if (!tokens) {
    const positionInfo = await context.effect(getPositionInfo, {
      tokenId,
      contractAddress: event.srcAddress,
    });
    
    if (!positionInfo.success) {
      console.log(`[Block ${currentBlock}] Could not fetch position info for tokenId ${tokenId}`);
      return;
    }
    
    await storePositionTokens(tokenId, positionInfo.token0, positionInfo.token1, context, timestamp);
    tokens = { token0: positionInfo.token0, token1: positionInfo.token1 };
  }
  
  const { token0, token1 } = tokens;
  
  const multiplier = lpMultiplierForPair(token0, token1);
  if (multiplier === 0) {
    return;
  }

  const poolType = getPoolType(multiplier);
  const pairedAsset = normalizeAddress(token0) === TOKENS.rSEI 
    ? normalizeAddress(token1) 
    : normalizeAddress(token0);
  const rSeiAmount = normalizeAddress(token0) === TOKENS.rSEI ? amount0 : amount1;
  
  const positionId = `${PROTOCOLS.DRAGONSWAP}:${userId}:${tokenId.toString()}`;
  const sortedTokens = [normalizeAddress(token0), normalizeAddress(token1)].sort();
  const poolKey = `${sortedTokens[0]}-${sortedTokens[1]}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      INSERT INTO market_liquidity_position (
        id, user_address, protocol, pool_key,
        r_sei_amount, paired_asset, pool_type, multiplier,
        lp_token_amount, is_active,
        created_at_block, created_at_timestamp,
        updated_at_block, updated_at_timestamp,
        transaction_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10, $11, $10, $11, $12)
      ON CONFLICT (id) DO UPDATE SET
        r_sei_amount = market_liquidity_position.r_sei_amount + EXCLUDED.r_sei_amount,
        lp_token_amount = market_liquidity_position.lp_token_amount + EXCLUDED.lp_token_amount,
        is_active = true,
        updated_at_block = EXCLUDED.updated_at_block,
        updated_at_timestamp = EXCLUDED.updated_at_timestamp,
        transaction_hash = EXCLUDED.transaction_hash
      WHERE market_liquidity_position.updated_at_block <= EXCLUDED.updated_at_block
    `, [
      positionId, userId, PROTOCOLS.DRAGONSWAP, poolKey,
      rSeiAmount.toString(), pairedAsset, poolType, multiplier.toString(),
      liquidity.toString(),
      currentBlock.toString(), timestamp.toString(), txHash
    ]);
    
    await client.query('COMMIT');
    console.log(
      `[Block ${currentBlock}] DragonSwap.IncreaseLiquidity: ${userId} added ${rSeiAmount} rSEI to tokenId ${tokenId}`
    );
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[DragonSwap.IncreaseLiquidity] DB error:', error);
    throw error;
  } finally {
    client.release();
  }
  
  await updateUserAnalytics(userId, currentBlock, timestamp, null, true);
});

DragonSwap_V3_NonfungiblePositionManager.DecreaseLiquidity.handler(async ({ event, context }) => {
  const { tokenId, liquidity, amount0, amount1 } = event.params;
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (tokenId === 0n || liquidity === 0n) {
    return;
  }

  const owner = await getOwner(tokenId, context);
  if (!owner) {
    console.log(`[Block ${currentBlock}] Owner not found for tokenId ${tokenId}`);
    return;
  }
  
  const tokens = await getPositionTokens(tokenId, context);
  if (!tokens) {
    console.log(`[Block ${currentBlock}] Tokens not found for tokenId ${tokenId}`);
    return;
  }
  
  const { token0, token1 } = tokens;
  const multiplier = lpMultiplierForPair(token0, token1);
  if (multiplier === 0) {
    return;
  }

  const userId = normalizeAddress(owner);
  
  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping DecreaseLiquidity`
    );
    return;
  }
  
  const rSeiAmount = normalizeAddress(token0) === TOKENS.rSEI ? amount0 : amount1;
  const positionId = `${PROTOCOLS.DRAGONSWAP}:${userId}:${tokenId.toString()}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    const current = await client.query(
      'SELECT r_sei_amount, lp_token_amount FROM market_liquidity_position WHERE id = $1',
      [positionId]
    );
    
    if (current.rows.length > 0) {
      const currentRSei = BigInt(current.rows[0].r_sei_amount);
      const currentLp = BigInt(current.rows[0].lp_token_amount);
      
      const newRSei = currentRSei > rSeiAmount ? currentRSei - rSeiAmount : 0n;
      const newLp = currentLp > liquidity ? currentLp - liquidity : 0n;
      
      await client.query(`
        UPDATE market_liquidity_position SET
          r_sei_amount = $1,
          lp_token_amount = $2,
          is_active = $3,
          updated_at_block = $4,
          updated_at_timestamp = $5,
          transaction_hash = $6
        WHERE id = $7 AND updated_at_block <= $4
      `, [
        newRSei.toString(),
        newLp.toString(),
        newLp > 0n,
        currentBlock.toString(),
        timestamp.toString(),
        txHash,
        positionId
      ]);
      
      console.log(
        `[Block ${currentBlock}] DragonSwap.DecreaseLiquidity: ${userId} removed ${rSeiAmount} rSEI, isActive: ${newLp > 0n}`
      );
    }
    
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[DragonSwap.DecreaseLiquidity] DB error:', error);
    throw error;
  } finally {
    client.release();
  }
  
  const hasLiquidity = await client.query(
    'SELECT 1 FROM market_liquidity_position WHERE user_address = $1 AND is_active = true LIMIT 1',
    [userId]
  );
  await updateUserAnalytics(userId, currentBlock, timestamp, null, hasLiquidity.rows.length > 0);
});
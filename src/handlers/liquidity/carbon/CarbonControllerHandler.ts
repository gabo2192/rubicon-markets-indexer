import { Carbon_Controller } from 'generated';
import { 
  getPoolType, 
  lpMultiplierForPair, 
  normalizeAddress, 
  PROTOCOLS, 
  TOKENS 
} from '../../../constants';
import { checkUserExists, updateUserAnalytics, hasActiveLiquidityPositions } from '../../../utils/utils';
import { pool } from '../../../db/client';

async function getStrategyOwner(
  strategyId: bigint, 
  context: any
): Promise<string> {
  const mappingId = `carbon:owner:${strategyId.toString()}`;
  const mapping = await context.MappingKV.get(mappingId);
  return mapping ? mapping.value : '';
}

function estimateRSEIFromOrders(
  token0: string,
  token1: string,
  order0: any,
  order1: any
): bigint {
  const token0Lower = normalizeAddress(token0);
  const token1Lower = normalizeAddress(token1);
  
  if (token0Lower === TOKENS.rSEI) {
    return order0.y + order1.y;
  } else if (token1Lower === TOKENS.rSEI) {
    return order0.y + order1.y;
  }
  return 0n;
}

Carbon_Controller.StrategyCreated.handler(async ({ event, context }) => {
  const { id, owner, token0, token1, order0, order1 } = event.params;
  const userId = normalizeAddress(owner);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - must stake rSEI first. Skipping Carbon StrategyCreated.`
    );
    return;
  }

  const token0Lower = normalizeAddress(token0);
  const token1Lower = normalizeAddress(token1);
  
  const multiplier = lpMultiplierForPair(token0Lower, token1Lower);
  if (multiplier === 0) {
    return;
  }

  const poolType = getPoolType(multiplier);
  const pairedAsset = token0Lower === TOKENS.rSEI ? token1Lower : token0Lower;
  const rSeiAmount = estimateRSEIFromOrders(token0, token1, order0, order1);
  
  const positionId = `${PROTOCOLS.CARBON}:${userId}:${id.toString()}`;
  const sortedTokens = [token0Lower, token1Lower].sort();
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
      ON CONFLICT (id) DO NOTHING
    `, [
      positionId,
      userId,
      PROTOCOLS.CARBON,
      poolKey,
      rSeiAmount.toString(),
      pairedAsset,
      poolType,
      multiplier.toString(),
      id.toString(),
      currentBlock.toString(),
      timestamp.toString(),
      txHash
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Carbon.StrategyCreated: ${userId} created strategy ${id} with ${rSeiAmount} rSEI`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Carbon.StrategyCreated] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, null, true);
});

Carbon_Controller.StrategyUpdated.handler(async ({ event, context }) => {
  const { id, token0, token1, order0, order1 } = event.params;
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  const owner = await getStrategyOwner(id, context);
  if (!owner) {
    console.log(`[Block ${currentBlock}] No owner for strategy ${id}`);
    return;
  }

  const userId = normalizeAddress(owner);
  
  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping Carbon StrategyUpdated`
    );
    return;
  }

  const token0Lower = normalizeAddress(token0);
  const token1Lower = normalizeAddress(token1);
  
  const multiplier = lpMultiplierForPair(token0Lower, token1Lower);
  if (multiplier === 0) {
    return;
  }

  const poolType = getPoolType(multiplier);
  const pairedAsset = token0Lower === TOKENS.rSEI ? token1Lower : token0Lower;
  const rSeiAmount = estimateRSEIFromOrders(token0, token1, order0, order1);
  
  const positionId = `${PROTOCOLS.CARBON}:${userId}:${id.toString()}`;
  const sortedTokens = [token0Lower, token1Lower].sort();
  const poolKey = `${sortedTokens[0]}-${sortedTokens[1]}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      UPDATE market_liquidity_position SET
        pool_key = $1,
        r_sei_amount = $2,
        paired_asset = $3,
        pool_type = $4,
        multiplier = $5,
        is_active = true,
        updated_at_block = $6,
        updated_at_timestamp = $7,
        transaction_hash = $8
      WHERE id = $9 AND updated_at_block <= $6
    `, [
      poolKey,
      rSeiAmount.toString(),
      pairedAsset,
      poolType,
      multiplier.toString(),
      currentBlock.toString(),
      timestamp.toString(),
      txHash,
      positionId
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Carbon.StrategyUpdated: ${userId} updated strategy ${id} with ${rSeiAmount} rSEI`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Carbon.StrategyUpdated] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, null, null);
});

Carbon_Controller.StrategyDeleted.handler(async ({ event, context }) => {
  const { id, owner } = event.params;
  const userId = normalizeAddress(owner);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping Carbon StrategyDeleted`
    );
    return;
  }

  const positionId = `${PROTOCOLS.CARBON}:${userId}:${id.toString()}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      UPDATE market_liquidity_position SET
        r_sei_amount = '0',
        is_active = false,
        updated_at_block = $1,
        updated_at_timestamp = $2,
        transaction_hash = $3
      WHERE id = $4 AND updated_at_block <= $1
    `, [
      currentBlock.toString(),
      timestamp.toString(),
      txHash,
      positionId
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Carbon.StrategyDeleted: ${userId} deleted strategy ${id}`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Carbon.StrategyDeleted] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  const hasLiquidity = await hasActiveLiquidityPositions(userId);
  await updateUserAnalytics(userId, currentBlock, timestamp, null, hasLiquidity);
});
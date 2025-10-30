import { Yei_PoolProxy } from "generated";
import { lendingMultiplierForAsset, normalizeAddress, PROTOCOLS, TOKENS } from "../../constants";
import { checkUserExists, updateUserAnalytics, hasActiveLendingPositions } from "../../utils/utils";
import { pool } from "../../db/client";

/**
 * YEI Supply event handler
 */
Yei_PoolProxy.Supply.handler(async ({ event, context }) => {
  const { reserve, user, amount } = event.params;
  const userId = normalizeAddress(user);
  const asset = normalizeAddress(reserve);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (asset !== TOKENS.rSEI) {
    return;
  }

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - must stake rSEI first. Skipping YEI Supply.`
    );
    return;
  }

  const positionId = `${PROTOCOLS.YEI}:${userId}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      INSERT INTO market_lending_position (
        id, user_address, protocol, collateral_asset,
        r_sei_amount, multiplier, is_active,
        created_at_block, created_at_timestamp,
        updated_at_block, updated_at_timestamp,
        transaction_hash
      ) VALUES ($1, $2, $3, $4, $5, '1.0', true, $6, $7, $6, $7, $8)
      ON CONFLICT (id) DO UPDATE SET
        r_sei_amount = market_lending_position.r_sei_amount + EXCLUDED.r_sei_amount,
        is_active = true,
        updated_at_block = EXCLUDED.updated_at_block,
        updated_at_timestamp = EXCLUDED.updated_at_timestamp,
        transaction_hash = EXCLUDED.transaction_hash
      WHERE market_lending_position.updated_at_block <= EXCLUDED.updated_at_block
    `, [
      positionId,
      userId,
      PROTOCOLS.YEI,
      TOKENS.rSEI,
      amount.toString(),
      currentBlock.toString(),
      timestamp.toString(),
      txHash
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Yei.Supply: ${userId} supplied ${amount} rSEI`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Yei.Supply] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, true, null);
});

/**
 * YEI Withdraw event handler
 */
Yei_PoolProxy.Withdraw.handler(async ({ event, context }) => {
  const { reserve, user, amount } = event.params;
  const userId = normalizeAddress(user);
  const asset = normalizeAddress(reserve);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (asset !== TOKENS.rSEI) {
    return;
  }

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping YEI Withdraw`
    );
    return;
  }

  const positionId = `${PROTOCOLS.YEI}:${userId}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Get current position
    const current = await client.query(
      'SELECT r_sei_amount FROM market_lending_position WHERE id = $1',
      [positionId]
    );
    
    if (current.rows.length > 0) {
      const currentAmount = BigInt(current.rows[0].r_sei_amount);
      const newAmount = currentAmount > amount ? currentAmount - amount : 0n;
      
      await client.query(`
        UPDATE market_lending_position SET
          r_sei_amount = $1,
          is_active = $2,
          updated_at_block = $3,
          updated_at_timestamp = $4,
          transaction_hash = $5
        WHERE id = $6 AND updated_at_block <= $3
      `, [
        newAmount.toString(),
        newAmount > 0n,
        currentBlock.toString(),
        timestamp.toString(),
        txHash,
        positionId
      ]);
      
      console.log(`[Block ${currentBlock}] Yei.Withdraw: ${userId} withdrew ${amount} rSEI, isActive: ${newAmount > 0n}`);
    }
    
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Yei.Withdraw] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  const hasLending = await hasActiveLendingPositions(userId);
  await updateUserAnalytics(userId, currentBlock, timestamp, hasLending, null);
});

/**
 * YEI Borrow event handler
 */
Yei_PoolProxy.Borrow.handler(async ({ event, context }) => {
  const { reserve, user, amount } = event.params;
  const userId = normalizeAddress(user);
  const borrowAsset = normalizeAddress(reserve);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping YEI Borrow`
    );
    return;
  }

  const multiplier = lendingMultiplierForAsset(borrowAsset);
  if (multiplier === 0) {
    return;
  }

  const positionId = `${PROTOCOLS.YEI}:${userId}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      UPDATE market_lending_position SET
        borrowed_asset = $1,
        multiplier = $2,
        updated_at_block = $3,
        updated_at_timestamp = $4,
        transaction_hash = $5
      WHERE id = $6 AND updated_at_block <= $3
    `, [
      borrowAsset,
      multiplier.toString(),
      currentBlock.toString(),
      timestamp.toString(),
      txHash,
      positionId
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Yei.Borrow: ${userId} borrowed ${amount} of ${borrowAsset}, multiplier: ${multiplier}x`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Yei.Borrow] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, null, null);
});

/**
 * YEI Repay event handler
 */
Yei_PoolProxy.Repay.handler(async ({ event, context }) => {
  const { reserve, user } = event.params;
  const userId = normalizeAddress(user);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping YEI Repay`
    );
    return;
  }

  const positionId = `${PROTOCOLS.YEI}:${userId}`;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    await client.query(`
      UPDATE market_lending_position SET
        borrowed_asset = NULL,
        multiplier = '1.0',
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
    console.log(`[Block ${currentBlock}] Yei.Repay: ${userId} repaid loan, multiplier reset to 1.0x`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Yei.Repay] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, null, null);
});
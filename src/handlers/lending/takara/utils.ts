import { isTakaraRSEIMarket, lendingMultiplierForAsset, normalizeAddress, PROTOCOLS, TOKENS } from "../../../constants";
import { checkUserExists, updateUserAnalytics, hasActiveLendingPositions } from "../../../utils/utils";
import { pool } from "../../../db/client";

/**
 * Takara Mint (Supply) handler
 * User supplies rSEI as collateral to Takara
 */
export async function handleTakaraMint(event: any, context: any, marketAddress: string) {
  const { minter, mintAmount } = event.params;
  const userId = normalizeAddress(minter);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (!isTakaraRSEIMarket(marketAddress)) {
    return;
  }

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - must stake rSEI first. Skipping Takara Mint.`
    );
    return;
  }
  const positionId = `${PROTOCOLS.TAKARA}:${userId}`;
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
      PROTOCOLS.TAKARA,
      TOKENS.rSEI,
      mintAmount.toString(),
      currentBlock.toString(),
      timestamp.toString(),
      txHash
    ]);
    
    await client.query('COMMIT');
    console.log(`[Block ${currentBlock}] Takara.Mint (${PROTOCOLS.TAKARA}): ${userId} supplied ${mintAmount} rSEI`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Takara.Mint] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, true, null);
}

/**
 * Takara Redeem (Withdraw) handler
 * User withdraws rSEI collateral from Takara
 */
export async function handleTakaraRedeem(event: any, context: any, marketAddress: string) {
  const { redeemer, redeemAmount } = event.params;
  const userId = normalizeAddress(redeemer);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (!isTakaraRSEIMarket(marketAddress)) {
    return;
  }

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping Takara Redeem`
    );
    return;
  }
  
  const positionId = `${PROTOCOLS.TAKARA}:${userId}`;
  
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
      const newAmount = currentAmount > redeemAmount ? currentAmount - redeemAmount : 0n;
      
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
      
      console.log(`[Block ${currentBlock}] Takara.Redeem (${PROTOCOLS.TAKARA}): ${userId} withdrew ${redeemAmount} rSEI, isActive: ${newAmount > 0n}`);
    }
    
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Takara.Redeem] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  const hasLending = await hasActiveLendingPositions(userId);
  await updateUserAnalytics(userId, currentBlock, timestamp, hasLending, null);
}

/**
 * Takara Borrow handler
 * User borrows assets against rSEI collateral
 */
export async function handleTakaraBorrow(event: any, context: any, marketAddress: string) {
  const { borrower, borrowAmount } = event.params;
  const userId = normalizeAddress(borrower);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (!isTakaraRSEIMarket(marketAddress)) {
    return;
  }

  // ✅ Check if user exists
  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping Takara Borrow`
    );
    return;
  }
  
  const borrowAsset = marketAddress === '0xA26b9BFe606d29F16B5Aecf30F9233934452c4E2'
    ? TOKENS.WSEI
    : '0xe15fc38f6d8c56af07bbcbe3baf5708a2bf42392'; // USDC
  
  const multiplier = lendingMultiplierForAsset(borrowAsset);
  if (multiplier === 0) {
    return;
  }

  const positionId = `${PROTOCOLS.TAKARA}:${userId}`;
  
  // ✅ Write directly to PostgreSQL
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
    console.log(`[Block ${currentBlock}] Takara.Borrow (${PROTOCOLS.TAKARA}): ${userId} borrowed ${borrowAmount}, multiplier: ${multiplier}x`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Takara.Borrow] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  // ✅ Update analytics flags
  await updateUserAnalytics(userId, currentBlock, timestamp, null, null);
}

/**
 * Takara RepayBorrow handler
 * User repays borrowed assets
 */
export async function handleTakaraRepay(event: any, context: any, marketAddress: string) {
  const { borrower } = event.params;
  const userId = normalizeAddress(borrower);
  const currentBlock = BigInt(event.block.number);
  const timestamp = BigInt(event.block.timestamp);
  const txHash = event.transaction.hash;

  if (!isTakaraRSEIMarket(marketAddress)) {
    return;
  }

  const userExists = await checkUserExists(userId);
  if (!userExists) {
    console.warn(
      `[Block ${currentBlock}] User ${userId} not found - skipping Takara Repay`
    );
    return;
  }  
  const positionId = `${PROTOCOLS.TAKARA}:${userId}`;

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
    console.log(`[Block ${currentBlock}] Takara.Repay (${PROTOCOLS.TAKARA}): ${userId} repaid loan, multiplier reset to 1.0x`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Takara.Repay] DB error:', error);
    throw error;
  } finally {
    client.release();
  }

  await updateUserAnalytics(userId, currentBlock, timestamp, null, null);
}
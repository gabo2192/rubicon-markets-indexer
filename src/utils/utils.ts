import { pool } from '../db/client';

/**
 * Check if user exists (created by Core indexer when they staked)
 * READ-ONLY - does NOT create users
 */
export async function checkUserExists(userId: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT 1 FROM core_user_state WHERE address = $1 LIMIT 1',
      [userId]
    );
    return result.rows.length > 0;
  } finally {
    client.release();
  }
}

/**
 * Calculate user's highest multiplier from all positions
 */
export async function calculateUserMultiplier(userId: string): Promise<string> {
  const client = await pool.connect();
  try {
    const result = await client.query(`
      SELECT MAX(CAST(multiplier AS NUMERIC)) as max_multiplier
      FROM (
        SELECT multiplier FROM market_lending_position 
        WHERE user_address = $1 AND is_active = true
        UNION ALL
        SELECT multiplier FROM market_liquidity_position 
        WHERE user_address = $1 AND is_active = true
      ) combined
    `, [userId]);
    
    return result.rows[0]?.max_multiplier?.toString() || '1.0';
  } finally {
    client.release();
  }
}

/**
 * Update user's analytics flags after position changes
 */
export async function updateUserAnalytics(
  userId: string,
  blockNumber: bigint,
  timestamp: bigint,
  hasLending: boolean | null = null,
  hasLiquidity: boolean | null = null
): Promise<void> {
  const client = await pool.connect();
  try {
    const multiplier = await calculateUserMultiplier(userId);
    
    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 1;
    
    if (hasLending !== null) {
      updates.push(`has_lending_position = $${paramCount++}`);
      values.push(hasLending);
    }
    
    if (hasLiquidity !== null) {
      updates.push(`has_liquidity_position = $${paramCount++}`);
      values.push(hasLiquidity);
    }
    
    updates.push(`current_multiplier = $${paramCount++}`);
    values.push(multiplier);
    
    updates.push(`last_points_update_block = $${paramCount++}`);
    values.push(blockNumber.toString());
    
    updates.push(`last_points_update_timestamp = $${paramCount++}`);
    values.push(timestamp.toString());
    
    values.push(userId);
    values.push(blockNumber.toString());
    
    await client.query(`
      UPDATE analytics_user_points 
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE address = $${paramCount++}
        AND last_points_update_block <= $${paramCount}
    `, values);
  } finally {
    client.release();
  }
}

/**
 * Check if user has active lending positions
 */
export async function hasActiveLendingPositions(userId: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT 1 FROM market_lending_position WHERE user_address = $1 AND is_active = true LIMIT 1',
      [userId]
    );
    return result.rows.length > 0;
  } finally {
    client.release();
  }
}

/**
 * Check if user has active liquidity positions
 */
export async function hasActiveLiquidityPositions(userId: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT 1 FROM market_liquidity_position WHERE user_address = $1 AND is_active = true LIMIT 1',
      [userId]
    );
    return result.rows.length > 0;
  } finally {
    client.release();
  }
}
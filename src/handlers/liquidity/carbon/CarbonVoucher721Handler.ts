import { Carbon_Voucher721 } from 'generated';
import { updateStrategyOwner } from './utils';

/**
 * Carbon Voucher Transfer Handler
 * Tracks ownership changes of Carbon strategies
 */
Carbon_Voucher721.Transfer.handler(async ({ event, context }) => {
  const { from, to, tokenId } = event.params;
  const timestamp = BigInt(event.block.timestamp);
  
  // Skip mint/burn events
  if (from === '0x0000000000000000000000000000000000000000' ||
      to === '0x0000000000000000000000000000000000000000') {
    return;
  }

  await updateStrategyOwner(tokenId, to, context, timestamp);
  
  console.log(`[Block ${event.block.number}] Carbon.VoucherTransfer: strategy ${tokenId} from ${from} to ${to}`);
});
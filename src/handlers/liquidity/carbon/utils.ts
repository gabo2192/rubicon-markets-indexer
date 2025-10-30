import { MappingKV } from "generated";
import { normalizeAddress } from "../../../constants";

export async function updateStrategyOwner(
  strategyId: bigint,
  owner: string,
  context: any,
  timestamp: bigint
): Promise<void> {
  const mappingId = `carbon:owner:${strategyId.toString()}`;
  const mapping: MappingKV = {
    id: mappingId,
    key: strategyId.toString(),
    value: normalizeAddress(owner),
    updatedAt: timestamp,
  };
  context.MappingKV.set(mapping);
}

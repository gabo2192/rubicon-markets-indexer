import { Takara_tnUSDC } from "generated";
import { handleTakaraBorrow, handleTakaraMint, handleTakaraRedeem, handleTakaraRepay } from "./utils";

Takara_tnUSDC.Mint.handler(async ({ event, context }) => {
  await handleTakaraMint(event, context, event.srcAddress);
});

Takara_tnUSDC.Redeem.handler(async ({ event, context }) => {
  await handleTakaraRedeem(event, context, event.srcAddress);
});

Takara_tnUSDC.Borrow.handler(async ({ event, context }) => {
  await handleTakaraBorrow(event, context, event.srcAddress);
});

Takara_tnUSDC.RepayBorrow.handler(async ({ event, context }) => {
  await handleTakaraRepay(event, context, event.srcAddress);
});
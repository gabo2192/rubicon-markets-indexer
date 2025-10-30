import { Takara_tSEI } from "generated";
import { handleTakaraBorrow, handleTakaraMint, handleTakaraRedeem, handleTakaraRepay } from "./utils";

Takara_tSEI.Mint.handler(async ({ event, context }) => {
  await handleTakaraMint(event, context, event.srcAddress);
});

Takara_tSEI.Redeem.handler(async ({ event, context }) => {
  await handleTakaraRedeem(event, context, event.srcAddress);
});

Takara_tSEI.Borrow.handler(async ({ event, context }) => {
  await handleTakaraBorrow(event, context, event.srcAddress);
});

Takara_tSEI.RepayBorrow.handler(async ({ event, context }) => {
  await handleTakaraRepay(event, context, event.srcAddress);
});
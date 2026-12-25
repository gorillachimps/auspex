"use client";

// Opens the two account dialogs from anywhere. Both belong to ConnectButton in
// the header, which listens for these events. It asks for a wallet first when
// none is connected, and for a Polymarket account before money can be added.

export const OPEN_DEPOSIT_DIALOG_EVENT = "auspex:open-deposit-dialog";
export const OPEN_FUNDS_DIALOG_EVENT = "auspex:open-funds-dialog";

/** Connect a wallet, or link its Polymarket account. */
export function openDepositDialog() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_DEPOSIT_DIALOG_EVENT));
}

/** Add money to the linked Polymarket account. */
export function openFundsDialog() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_FUNDS_DIALOG_EVENT));
}

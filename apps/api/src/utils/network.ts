import type * as Anchor from "@keetanetwork/anchor";

/**
 * Get balance of a token and cache it for a short period or until the app request to clear it.
 */
const balanceMemCache = new Map<string, { balance: bigint, timestamp: number }>();
const BALANCE_CACHE_TTL = 1000 * 60 * 5; // 5 minutes

export async function getTokenBalance(userClient: InstanceType<typeof Anchor.KeetaNet.UserClient>, publicKey: string, forceRefresh = false) {
	const cached = balanceMemCache.get(publicKey);
	if (cached && (Date.now() - cached.timestamp) < BALANCE_CACHE_TTL && !forceRefresh) {
		return(cached.balance);
	}

	const balance = await userClient.balance(publicKey);
	balanceMemCache.set(publicKey, { balance, timestamp: Date.now() });
	return(balance);
}

export function clearBalanceCache(publicKey?: string) {
	if (publicKey) {
		balanceMemCache.delete(publicKey);
	} else {
		balanceMemCache.clear();
	}
}

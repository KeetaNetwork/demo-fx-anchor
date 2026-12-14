import type * as Anchor from "@keetanetwork/anchor";

export interface TokenInfo {
	/**
	 * Code used to look up the token's rate in the rate table
	 */
	currencyCode: string
	decimalPlaces: number
}

/**
 * Tokens this anchor prices, keyed by token public key.
 *
 * Tokens are matched by address only. A token's on-chain name and metadata
 * are set by whoever created it, so anyone can mint a token called "BTC".
 */
export type SupportedTokens = ReadonlyMap<string, TokenInfo>;

type NetworkAlias = InstanceType<typeof Anchor.KeetaNet.UserClient>['config']['networkAlias'];

const networkTokens: { [network in NetworkAlias]?: { [publicKey: string]: TokenInfo } } = {
	test: {
		// KTA (base token)
		'keeta_anyiff4v34alvumupagmdyosydeq24lc4def5mrpmmyhx3j6vj2uucckeqn52': { currencyCode: 'KTA', decimalPlaces: 18 },
		'keeta_aosjk5tgpgxr3qazd2abxyhj4srqua5c3xgz4lmgxuyrrwzryiqng4vacgwai': { currencyCode: 'USDC', decimalPlaces: 6 }
	}
};

/**
 * The tokens this anchor prices on a network. Throws for a network with no
 * token list, so the anchor never starts without one.
 */
export function getNetworkTokens(network: NetworkAlias): SupportedTokens {
	const tokens = networkTokens[network];
	if (tokens === undefined) {
		throw(new Error(`No supported tokens configured for network "${network}"`));
	}

	return(new Map(Object.entries(tokens)));
}

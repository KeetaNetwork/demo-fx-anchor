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
		'keeta_aosjk5tgpgxr3qazd2abxyhj4srqua5c3xgz4lmgxuyrrwzryiqng4vacgwai': { currencyCode: 'USDC', decimalPlaces: 6 },
		'keeta_ap4724aegrmp42j3awsg4t7wsiyipjvup3unnajbeydu3artnqtjvreazarco': { currencyCode: 'CBBTC', decimalPlaces: 8 },
		// Bivo V1 test fiat tokens
		'keeta_any4zllibya6fum3lsoimxmnmeo57nklxlh4c6d6xosfacarfaa3knkiprkmm': { currencyCode: 'USD', decimalPlaces: 2 },
		'keeta_apiaesq3rpf3ydkpp6ql6dqjd5modzkjysx5usffgqozhz2taqpr24astly4a': { currencyCode: 'CAD', decimalPlaces: 2 },
		'keeta_aopchkaq5kh3kq5frcw2rmqmoyi5e455uzj2jcejc4y2yxzwhgzphuya55kea': { currencyCode: 'GBP', decimalPlaces: 2 },
		'keeta_amynf3coqyd3m6k6rd32hzwtaydnbfjdga2lq6zkmo7xstx7psyvtqrwrkvxk': { currencyCode: 'EUR', decimalPlaces: 2 },
		'keeta_anrzwt4m4plp6t7nlgqe5dj3ngafcme7rvje25n63yrvwtdyfc7tquaujis6y': { currencyCode: 'MXN', decimalPlaces: 2 }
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

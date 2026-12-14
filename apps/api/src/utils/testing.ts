import { KeetaNet } from "@keetanetwork/anchor";
import * as Anchor from "@keetanetwork/anchor";
import type { Logger } from '@keetanetwork/anchor/lib/log';
import { expect } from "vitest";
import type { SupportedTokens } from "./tokens";

export type KeetaNetAccount = InstanceType<typeof KeetaNet.lib.Account>;
export type KeetaNetAccountKeyedAccount = NonNullable<Parameters<typeof KeetaNet.UserClient.fromNetwork>[1]>;
export type KeetaNetAccountTOKEN = InstanceType<typeof KeetaNet.lib.Account<typeof KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN>>;
export type KeetaNetUserClient = InstanceType<typeof KeetaNet.UserClient>;

const logOptions = { currentRequestInfo: { id: "TEST-SETUP" }}

/**
 * Builds the token blocks for a given user client builder.
 */
async function buildTokenBlocks(builder: ReturnType<KeetaNet.UserClient['initBuilder']>, decimalPlaces: number, supply: bigint, currencyCode: string) {
	// Create Token
	const pendingTokenAccount = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN)

	// Compute blocks to create token account
	await builder.computeBlocks()

	// Getting token account
	const tokenAccount = pendingTokenAccount.account

	// Setting token permission as public
	builder.setInfo({
		name: currencyCode,
		description: currencyCode,
		metadata: btoa(JSON.stringify({ decimalPlaces })),
		defaultPermission: new KeetaNet.lib.Permissions(['ACCESS'])
	}, { account: tokenAccount })

	// Adding token supply to user account
	builder.modifyTokenSupply(supply, { account: tokenAccount })

	return(tokenAccount);
}

async function requestTokensFromFaucet(publicKey: string, logger?: Logger) {
	logger?.debug(logOptions, "requestTokensFromFaucet", `Requesting tokens from faucet (publicKey = ${publicKey})`)
	const response = await fetch('https://faucet.test.keeta.com/', {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded'
		},
		body: `address=${publicKey}&amount=10`
	});

	if (!response.ok) {
		throw(new Error(`Error to request tokens from faucet (publicKey = ${publicKey})`));
	}

	const body = await response.text()
	if (!body.includes(`Sent 10.000000000 KTA to ${publicKey}`)) {
		logger?.warn(logOptions, "requestTokensFromFaucet", `Faucet response was successful, but didn't find 'Sent 10.000000000 KTA...' on response body (publicKey = ${publicKey})`)
	} else {
		logger?.debug(logOptions, "requestTokensFromFaucet", `Faucet requested successfully (publicKey = ${publicKey})`)
	}
}

async function waitUntilHaveBaseToken(userClient: InstanceType<typeof Anchor.KeetaNet.UserClient>, logger?: Logger) {
	logger?.debug(logOptions, "waitUntilHaveBaseToken", `Wait for base token (publicKey = ${userClient.account.publicKeyString.get()})`)

	let balance: bigint
	do {
		balance = await userClient.balance(userClient.baseToken)
		await new Promise(r => setTimeout(r, 300))
	} while (balance === 0n);
}

export async function setup(logger?: Logger): Promise<{
	fxAccount: KeetaNetAccountKeyedAccount,
	fxUserClient: KeetaNetUserClient,

	lpAccount: KeetaNetAccountKeyedAccount,
	lpUserClient: KeetaNetUserClient,

	tokens: {
		USD: KeetaNetAccountTOKEN,
		EUR: KeetaNetAccountTOKEN,
		'$KTA': KeetaNetAccountTOKEN,
		'$BTC': KeetaNetAccountTOKEN,
		// Minted under a name the rate table does not list
		JPY: KeetaNetAccountTOKEN,
		// Named "BTC" on chain but not in the anchor's token list
		UNLISTED_BTC: KeetaNetAccountTOKEN
	}
}> {
	/**
	 * Setup FX Provider
	 */
	const fxSeed = KeetaNet.lib.Account.generateRandomSeed({ asString: true });
	const fxAccount = KeetaNet.lib.Account.fromSeed(fxSeed, 0)
	logger?.log(logOptions, "fxAccount", fxAccount.publicKeyString.get());
	const fxUserClient = KeetaNet.UserClient.fromNetwork('test', fxAccount)

	// Request tokens for Fees 10_000000000
	await requestTokensFromFaucet(fxAccount.publicKeyString.get(), logger)
	await waitUntilHaveBaseToken(fxUserClient, logger);

	/**
	 * Setup Liquidity Provider
	 */
	const lpSeed = KeetaNet.lib.Account.generateRandomSeed({ asString: true });
	const lpAccount = KeetaNet.lib.Account.fromSeed(lpSeed, 0)
	logger?.log(logOptions, "lpAccount", lpAccount.publicKeyString.get());
	const lpUserClient = KeetaNet.UserClient.fromNetwork('test', lpAccount);

	// Send a tenth of the faucet KTA for fees, whatever the base token's decimal places
	await fxUserClient.send(lpAccount, await fxUserClient.balance(fxUserClient.baseToken) / 10n, fxUserClient.baseToken);

	// Create tokens
	const createTokensBuilder = lpUserClient.initBuilder();
	const currencyUSD = await buildTokenBlocks(createTokensBuilder, 2, 1_000_000_000_00n, "USD"); // 1,000,000,000.00
	const currencyEUR = await buildTokenBlocks(createTokensBuilder, 2, 1_000_000_000_00n, "EUR"); // 1,000,000,000.00
	const currencyKTA = await buildTokenBlocks(createTokensBuilder, 9, 1_000_000_000_000_000000000n, "KTA"); // 1,000,000,000,000.000000000
	const currencyBTC = await buildTokenBlocks(createTokensBuilder, 8, 1_000_00000000n, "BTC"); // 1,000.00000000
	const currencyJPY = await buildTokenBlocks(createTokensBuilder, 0, 1_000_000_000n, "JPY"); // 1,000,000,000
	const currencyUnlistedBTC = await buildTokenBlocks(createTokensBuilder, 8, 1_000_00000000n, "BTC"); // 1,000.00000000
	await lpUserClient.publishBuilder(createTokensBuilder);

	// Send tokens to FX account
	const distributeTokensBuilder = lpUserClient.initBuilder();
	distributeTokensBuilder.send(fxAccount, 500_000_000_00n, currencyUSD, undefined, { account: currencyUSD });
	distributeTokensBuilder.send(fxAccount, 500_000_000_00n, currencyEUR, undefined, { account: currencyEUR });
	distributeTokensBuilder.send(fxAccount, 500_000_000_000_000000000n, currencyKTA, undefined, { account: currencyKTA });
	distributeTokensBuilder.send(fxAccount, 500_00000000n, currencyBTC, undefined, { account: currencyBTC });
	await lpUserClient.publishBuilder(distributeTokensBuilder);

	return({
		fxAccount,
		fxUserClient,

		lpAccount,
		lpUserClient,

		tokens: {
			USD: currencyUSD,
			EUR: currencyEUR,
			'$KTA': currencyKTA,
			'$BTC': currencyBTC,
			JPY: currencyJPY,
			UNLISTED_BTC: currencyUnlistedBTC
		}
	});
}

/**
 * The anchor's token list for the tokens created by setup(), keyed by address.
 * UNLISTED_BTC is left out on purpose.
 */
export function supportedTestTokens(tokens: Awaited<ReturnType<typeof setup>>['tokens']): SupportedTokens {
	return(new Map([
		[tokens.USD.publicKeyString.get(), { currencyCode: 'USD', decimalPlaces: 2 }],
		[tokens.EUR.publicKeyString.get(), { currencyCode: 'EUR', decimalPlaces: 2 }],
		[tokens.$KTA.publicKeyString.get(), { currencyCode: 'KTA', decimalPlaces: 9 }],
		[tokens.$BTC.publicKeyString.get(), { currencyCode: 'BTC', decimalPlaces: 8 }],
		[tokens.JPY.publicKeyString.get(), { currencyCode: 'JPY', decimalPlaces: 0 }]
	]));
}

export async function setupResolver(baseURL: string, fxUserClient: InstanceType<typeof Anchor.KeetaNet.UserClient>, tokens: Awaited<ReturnType<typeof setup>>['tokens'], logger?: Logger): Promise<{
	resolverAccount: KeetaNetAccountKeyedAccount,
	resolverUserClient: KeetaNetUserClient
}> {
	/**
	 * Setup resolver
	 */
	const resolverSeed = KeetaNet.lib.Account.generateRandomSeed({ asString: true });
	const resolverAccount = KeetaNet.lib.Account.fromSeed(resolverSeed, 0)
	logger?.log(logOptions, "resolverAccount", resolverAccount.publicKeyString.get());
	const resolverUserClient = KeetaNet.UserClient.fromNetwork('test', resolverAccount)

	// Send a tenth of the remaining KTA for fees
	await fxUserClient.send(resolverAccount, await fxUserClient.balance(fxUserClient.baseToken) / 10n, fxUserClient.baseToken);

	await resolverUserClient.setInfo({
		description: 'FX Anchor Test Root',
		name: 'TEST',
		metadata: Anchor.lib.Resolver.Metadata.formatMetadata({
			version: 1,
			currencyMap: {
				USD: tokens.USD.publicKeyString.get(),
				EUR: tokens.EUR.publicKeyString.get(),
				'$KTA': tokens.$KTA.publicKeyString.get(),
				'$BTC': tokens.$BTC.publicKeyString.get()
			},
			services: {
				fx: {
					Test: {
						from: [{
							currencyCodes: [
								tokens.USD.publicKeyString.get(),
								tokens.EUR.publicKeyString.get(),
								tokens.$KTA.publicKeyString.get(),
								tokens.$BTC.publicKeyString.get()
							],
							to: [
								tokens.USD.publicKeyString.get(),
								tokens.EUR.publicKeyString.get(),
								tokens.$KTA.publicKeyString.get(),
								tokens.$BTC.publicKeyString.get()
							]
						}],
						operations: {
							getEstimate: `${baseURL}/api/getEstimate`,
							getQuote: `${baseURL}/api/getQuote`,
							createExchange: `${baseURL}/api/createExchange`,
							getExchangeStatus: `${baseURL}/api/getExchangeStatus/:id`
						}
					}
				}
			}
		})
	});

	return({
		resolverAccount,
		resolverUserClient
	});
}

export function expectNonNullable<T>(value: T): asserts value is NonNullable<T> {
	expect(value).not.toBeNull()
}

/**
 * Check that a response is the anchor's 400 user error, with a message matching the pattern.
 */
export async function expectUserError(response: Response, pattern: RegExp): Promise<void> {
	expect(response.status).toBe(400);
	const body: unknown = await response.json();
	if (typeof body !== 'object' || body === null || !('ok' in body) || !('error' in body) || typeof body.error !== 'string') {
		throw(new Error(`Unexpected error response: ${JSON.stringify(body)}`));
	}

	expect(body.ok).toBe(false);
	expect(body.error).toMatch(pattern);
}

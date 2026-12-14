import * as Anchor from "@keetanetwork/anchor";
import { KeetaAnchorUserError } from "@keetanetwork/anchor/lib/error";
import type { KeetaAnchorFXServerConfig, ValidateQuoteArguments } from "@keetanetwork/anchor/services/fx/server";
import type { SupportedTokens, TokenInfo } from "./utils/tokens";
import { calculateConvertedAmount, getExchangeRate } from "./utils/rates";
import type { ServerConfig } from "./server";

const KeetaNet = Anchor.KeetaNet;

/**
 * Parse a user-provided token public key, throwing a user error for a
 * malformed key or a non-token account.
 */
function parseTokenPublicKey(publicKey: string, field: string) {
	try {
		return(KeetaNet.lib.Account.fromPublicKeyString(publicKey).assertKeyType(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN));
	} catch {
		throw(new KeetaAnchorUserError(`Invalid token public key in "${field}"`));
	}
}

/**
 * Look up a token this anchor prices, by its public key only.
 */
function getSupportedToken(tokens: SupportedTokens, token: ReturnType<typeof parseTokenPublicKey>, field: string): TokenInfo {
	const info = tokens.get(token.publicKeyString.get());
	if (info === undefined) {
		throw(new KeetaAnchorUserError(`Token in "${field}" is not supported by this anchor`));
	}

	return(info);
}

/**
 * How long a quote stays valid, counted from when the anchor signed it.
 */
export const QUOTE_MAX_AGE_MS = 60 * 1000;

/**
 * Accept a quote only while it is younger than QUOTE_MAX_AGE_MS. The SDK
 * itself accepts a signed quote for up to 5 minutes.
 */
function isQuoteFresh(quote: ValidateQuoteArguments): boolean {
	if (quote.signed === undefined) {
		return(false);
	}

	const signedAt = new Date(quote.signed.timestamp).valueOf();
	if (Number.isNaN(signedAt)) {
		return(false);
	}

	return(Date.now() - signedAt <= QUOTE_MAX_AGE_MS);
}

/**
 * Parse a user-provided amount, which must be a positive integer string.
 */
function parseAmount(amount: string) {
	let parsed: bigint;
	try {
		parsed = BigInt(amount);
	} catch {
		throw(new KeetaAnchorUserError("Invalid amount: expected an integer in the token's smallest unit"));
	}

	if (parsed <= 0n) {
		throw(new KeetaAnchorUserError("Invalid amount: must be greater than zero"));
	}

	return(parsed);
}

interface FXHandlerProps extends Pick<ServerConfig, 'userClient' | 'logger' | 'account'> {
	/**
	 * Tokens the anchor prices, keyed by token public key
	 */
	tokens: SupportedTokens
}

export function createFXHandler({ userClient, logger, account, tokens }: FXHandlerProps): KeetaAnchorFXServerConfig['fx'] {
	const tokenPublicKeys = [...tokens.keys()].map(function(publicKey) {
		return(KeetaNet.lib.Account.fromPublicKeyString(publicKey).assertKeyType(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN).publicKeyString.get());
	});

	return({
		// Each token converts to every other listed token, never to itself
		from: tokenPublicKeys.map(function(publicKey) {
			return({
				currencyCodes: [publicKey],
				to: tokenPublicKeys.filter(function(other) { return(other !== publicKey); })
			});
		}),
		validateQuote: isQuoteFresh,
		getConversionRateAndFee: async function(request) {
			logger?.debug("Request received", request);

			const amount = parseAmount(request.amount);
			/**
			 * Look up both tokens by address in the list of supported tokens
			 */
			const fromToken = parseTokenPublicKey(request.from, 'from');
			const toToken = parseTokenPublicKey(request.to, 'to');
			if (fromToken.comparePublicKey(toToken)) {
				throw(new KeetaAnchorUserError('"from" and "to" must be different tokens'));
			}

			const fromTokenInfo = getSupportedToken(tokens, fromToken, 'from');
			const toTokenInfo = getSupportedToken(tokens, toToken, 'to');

			/**
			 * Select which is the "affinity" token and which is the "converted" token.
			 * This is important to use the right decimalPlaces
			 */
			const affinityTokenInfo = request.affinity === 'from' ? fromTokenInfo : toTokenInfo
			const convertedTokenInfo = request.affinity === 'from' ? toTokenInfo : fromTokenInfo

			/**
			 * Calculate converted amount based on affinity
			 */
			logger?.debug(`Calculating exchange rate for ${affinityTokenInfo.currencyCode} -> ${convertedTokenInfo.currencyCode}`);
			const { rate } = await getExchangeRate(affinityTokenInfo.currencyCode, convertedTokenInfo.currencyCode);
			logger?.debug(`Base rate: ${rate}`)

			const convertedAmount = calculateConvertedAmount(amount, rate, affinityTokenInfo.decimalPlaces, convertedTokenInfo.decimalPlaces)
			logger?.debug("Converted:", convertedAmount)

			if (convertedAmount <= 0n) {
				throw(new KeetaAnchorUserError("Requested amount is too small"));
			}

			/**
			 * Calculate cost (network fees, processing fees)
			 * For demo purposes, we set cost to 0
			 */
			const cost = {
				amount: 0n,
				token: userClient.baseToken
			}

			// Return the converted amount and cost
			return({
				account: account,
				convertedAmount: convertedAmount,
				cost
			});
		}
	});
}

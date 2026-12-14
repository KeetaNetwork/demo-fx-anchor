import { describe, expect, afterEach, it } from 'vitest';
import { Log as Logger } from '@keetanetwork/anchor/lib/log';
import { LogTargetConsole } from '@keetanetwork/anchor/lib/log/target_console';
import { expectNonNullable, expectUserError, setup, setupResolver, supportedTestTokens } from './utils/testing';
import { createServer } from './server';
import { createFXHandler, QUOTE_MAX_AGE_MS } from './app';
import * as Anchor from "@keetanetwork/anchor";
import { verifyMetadataSignature } from '@keetanetwork/anchor/lib/anchor-metadata-server';
import { assertSignableServiceMetadataOperations } from '@keetanetwork/anchor/lib/resolver.generated';
import { assertHTTPSignedField } from '@keetanetwork/anchor/lib/http-server/common';

const KeetaNet = Anchor.KeetaNet

const logOptions = { currentRequestInfo: { id: "TEST-RUN" }};

describe('Server', async () => {
	// Setup logger
	const logger = new Logger();

	// Log all setup infos
	const setupTarget = logger.registerTarget(new LogTargetConsole({ logLevel: 'DEBUG' }));
	logger.startAutoSync();

	// Setup test environment
	const { fxAccount, fxUserClient, lpUserClient, tokens } = await setup(logger);
	const supportedTokens = supportedTestTokens(tokens);

	// Setup server
	const server = await createServer({ account: fxAccount, userClient: fxUserClient, logger, tokens: supportedTokens })

	// Server URL
	const baseURL = server.url;
	logger.info(logOptions, "baseURL", baseURL)

	// Setup resolver
	const { resolverAccount } = await setupResolver(baseURL, fxUserClient, tokens, logger)

	// Stop automatic logger after setup.
	logger.unregisterTarget(setupTarget)
	logger.stopAutoSync()

	afterEach(async (context) => {
		// Show all DEBUG logs when test fails
		const targetID = logger.registerTarget(new LogTargetConsole({
			logLevel: context.task.result?.state === 'fail' ? 'DEBUG' : 'WARN'
		}));

		// Emit logs
		await logger.sync()

		// Remove target.
		logger.unregisterTarget(targetID);
	})

	// Tests in a file run one at a time, which the shared head blocks need
	describe("FX Client", () => {

		// Create a dummy user account for testing
		const userAccount = KeetaNet.lib.Account.fromSeed(KeetaNet.lib.Account.generateRandomSeed(), 0);
		const userClient = KeetaNet.UserClient.fromNetwork('test', userAccount);

		// Send funds to user account
		it("Send funds to user account", async () => {
			const ADD_USER_USD = 200_000_00n // 200,000.00
			const ADD_USER_EUR = 200_000_00n // 200,000.00
			const ADD_USER_KTA = 200_000_000000000n // 200,000.000000000
			await lpUserClient.send(userAccount, ADD_USER_USD, tokens.USD, undefined, { account: tokens.USD })
			await lpUserClient.send(userAccount, ADD_USER_EUR, tokens.EUR, undefined, { account: tokens.EUR })
			await lpUserClient.send(userAccount, ADD_USER_KTA, tokens.$KTA, undefined, { account: tokens.$KTA })
			logger.info(logOptions, "FX.Client", "Sent funds to user account")

			expect(await userClient.balance(tokens.USD)).toBe(ADD_USER_USD)
			expect(await userClient.balance(tokens.EUR)).toBe(ADD_USER_EUR)
			expect(await userClient.balance(tokens.$KTA)).toBe(ADD_USER_KTA)
		})

		/**
		 * Tests
		 */
		const tests = [
			// Convert USD to EUR.
			{
				title: "Convert 500.00 USD to EUR (expected = 429.05 EUR)",
				affinity: "from",
				amount: 50000n, // 500.00
				from: tokens.USD,
				to: tokens.EUR,

				expectedConvertedAmount: 42905n
			},

			// Convert EUR to USD.
			{
				title: "Convert EUR to 500.00 USD. (expected = 429.05 EUR)",
				affinity: "to",
				amount: 50000n, // 500.00
				from: tokens.EUR,
				to: tokens.USD,

				expectedConvertedAmount: 42905n
			},

			// Convert USD to BTC
			{
				title: "Convert USD to 1.00000000 BTC (expected = 125,341.56 USD)",
				affinity: "to",
				amount: 1_00000000n, // 1.00000000
				from: tokens.USD,
				to: tokens.$BTC,

				expectedConvertedAmount: 125_341_56n
			},

			// Convert BTC to USD
			{
				title: "Convert 1.00000000 BTC to USD (expected = 125,341.56 USD)",
				affinity: "to",
				amount: 125_341_56n,
				from: tokens.$BTC,
				to: tokens.USD,

				expectedConvertedAmount: 1_00000000n
			},

			// Convert KTA to BTC
			{
				title: "Convert KTA to 1.00000000 BTC (expected = 162,944.027975594 KTA)",
				affinity: "to",
				amount: 1_00000000n, // 1.00000000
				from: tokens.$KTA,
				to: tokens.$BTC,

				expectedConvertedAmount: 162_944_027975594n
			}
		] as const

		for (const test of tests) {
			it(test.title, async () => {
				logger.debug(logOptions, "FX.Client", "test =", test)

				// Create FX Client
				const fxClient = new Anchor.FX.Client(userClient, { root: resolverAccount })

				// Get Estimates
				const estimates = await fxClient.getEstimates({
					affinity: test.affinity,
					amount: test.amount,
					from: test.from,
					to: test.to
				})
				logger.info(logOptions, "FX.Client", "Got estimates")
				logger.debug(logOptions, "FX.Client", "estimates =", estimates)

				expectNonNullable(estimates);
				expect(estimates.length).toBe(1)

				const [selected] = estimates
				expect(selected.estimate.convertedAmount).toBe(test.expectedConvertedAmount)

				const quote = await selected.getQuote()
				expect(quote.quote.convertedAmount).toBe(test.expectedConvertedAmount)
				logger.info(logOptions, "FX.Client", "Got quote")
				logger.debug(logOptions, "FX.Client", "quote.quote =", quote.quote)

				// The wallet must cap the side the anchor sets: what it receives for "from", what it sends for "to"
				const limits = test.affinity === 'from' ? { minReceive: test.expectedConvertedAmount } : { maxSend: test.expectedConvertedAmount }
				const createdExchange = await quote.createExchange(undefined, { limits })
				expect(createdExchange.exchange.exchangeID).toBeDefined()
				logger.info(logOptions, "FX.Client", "Created exchange")
				logger.debug(logOptions, "FX.Client", "createdExchange.exchange =", createdExchange.exchange)

				// const exchangeStatus = await createdExchange.getExchangeStatus()
				// logger.debug(logOptions, "FX.Client", "Exchange status =", exchangeStatus)
			})
		}
	})
	describe("Service metadata", () => {
		it("advertises each listed token against every other listed token, never itself", async () => {
			const metadata = await server.serviceMetadata();
			const listed = [...supportedTokens.keys()].sort();

			expect(metadata.from.map(function(entry) { return(entry.currencyCodes); }).flat().sort()).toEqual(listed);
			for (const entry of metadata.from) {
				expect(entry.currencyCodes.length).toBe(1);
				const [token] = entry.currencyCodes;
				expect([...entry.to].sort()).toEqual(listed.filter(function(other) { return(other !== token); }));
			}
		});
	});

	describe("GET /serviceMetadata", () => {
		it("serves the listed pairs and this server's operation URLs, signed by the anchor account", async () => {
			const response = await fetch(new URL('/serviceMetadata', baseURL));
			expect(response.status).toBe(200);
			const body: unknown = await response.json();
			if (typeof body !== 'object' || body === null || !('from' in body) || !('operations' in body) || !('account' in body) || !('signed' in body)) {
				throw(new Error(`Unexpected service metadata: ${JSON.stringify(body)}`));
			}

			// The pairs match the token list
			const served = await server.serviceMetadata();
			expect(body.from).toEqual(served.from);
			const listed = [...supportedTokens.keys()].sort();
			expect(served.from.map(function(entry) { return(entry.currencyCodes); }).flat().sort()).toEqual(listed);

			// Every operation points at this server
			const operations = assertSignableServiceMetadataOperations(body.operations);
			for (const operation of ['getEstimate', 'getQuote', 'createExchange', 'getExchangeStatus']) {
				const operationURL = operations[operation];
				expect(typeof operationURL === 'string' && operationURL.startsWith(baseURL)).toBe(true);
			}

			// Signed by the anchor account
			expect(body.account).toBe(fxAccount.publicKeyString.get());
			expect(await verifyMetadataSignature(fxAccount, { operations }, assertHTTPSignedField(body.signed))).toBe(true);
		});
	});

	describe("Invalid estimate requests", () => {
		const usd = tokens.USD.publicKeyString.get();
		const eur = tokens.EUR.publicKeyString.get();
		const badChecksum = `${usd.slice(0, -1)}${usd.endsWith('a') ? 'b' : 'a'}`;

		const cases = [
			{ title: "non-integer amount", request: { from: usd, to: eur, amount: "0.1", affinity: "from" }, error: /Invalid amount/ },
			{ title: "zero amount", request: { from: usd, to: eur, amount: "0", affinity: "from" }, error: /greater than zero/ },
			{ title: "negative amount", request: { from: usd, to: eur, amount: "-100", affinity: "from" }, error: /greater than zero/ },
			{ title: "malformed from key", request: { from: badChecksum, to: eur, amount: "100", affinity: "from" }, error: /"from"/ },
			{ title: "malformed to key", request: { from: eur, to: badChecksum, amount: "100", affinity: "from" }, error: /"to"/ },
			// Rejected by the SDK's type check before the handler runs
			{ title: "truncated from key", request: { from: "keeta_a", to: eur, amount: "1", affinity: "from" }, error: /Validation error on fields from/ },
			{ title: "non-token from key", request: { from: KeetaNet.lib.Account.fromSeed(KeetaNet.lib.Account.generateRandomSeed(), 0).publicKeyString.get(), to: eur, amount: "1", affinity: "from" }, error: /Validation error on fields from/ },
			{ title: "same token on both sides", request: { from: usd, to: usd, amount: "100", affinity: "from" }, error: /must be different tokens/ },
			{ title: "currency missing from the rate table", request: { from: tokens.JPY.publicKeyString.get(), to: eur, amount: "100", affinity: "from" }, error: /Currency not supported: JPY/ },
			// Named "BTC" on chain, but only listed addresses are priced
			{ title: "unlisted token named after a listed currency (from)", request: { from: tokens.UNLISTED_BTC.publicKeyString.get(), to: usd, amount: "100000000", affinity: "from" }, error: /Token in "from" is not supported/ },
			{ title: "unlisted token named after a listed currency (to)", request: { from: usd, to: tokens.UNLISTED_BTC.publicKeyString.get(), amount: "100000000", affinity: "to" }, error: /Token in "to" is not supported/ }
		] as const;

		// The SDK's type check stops non-token keys before the handler, so check the handler's own guard directly.
		it("rejects a non-token account key", async () => {
			const handler = createFXHandler({ userClient: fxUserClient, logger, account: fxAccount, tokens: supportedTokens });
			if (!('getConversionRateAndFee' in handler)) {
				throw(new Error('handler is missing getConversionRateAndFee'));
			}

			const nonToken = KeetaNet.lib.Account.fromSeed(KeetaNet.lib.Account.generateRandomSeed(), 0).publicKeyString.get();
			// The request type only admits token keys, so pass it the way untyped JSON would arrive
			const request = { from: nonToken, to: eur, amount: "100", affinity: "from" };
			await expect(Reflect.apply(handler.getConversionRateAndFee, handler, [request, { purpose: 'estimate' }])).rejects.toThrow(/"from"/);
		});

		for (const test of cases) {
			it(`returns 400 for ${test.title}`, async () => {
				const response = await fetch(new URL('/api/getEstimate', baseURL), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
					body: JSON.stringify({ request: test.request })
				});
				await expectUserError(response, test.error);
			});
		}

		it("refuses to quote an unlisted token named after a listed currency", async () => {
			const response = await fetch(new URL('/api/getQuote', baseURL), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
				body: JSON.stringify({ request: { from: tokens.UNLISTED_BTC.publicKeyString.get(), to: usd, amount: "100000000", affinity: "from" }})
			});
			await expectUserError(response, /Token in "from" is not supported/);
		});
	});

	describe("Quote expiry", () => {
		const userAccount = KeetaNet.lib.Account.fromSeed(KeetaNet.lib.Account.generateRandomSeed(), 0);
		const userClient = KeetaNet.UserClient.fromNetwork('test', userAccount);
		const USER_USD = 1_000_00n; // 1,000.00

		it("Send funds to user account", async () => {
			await lpUserClient.send(userAccount, USER_USD, tokens.USD, undefined, { account: tokens.USD });
			expect(await userClient.balance(tokens.USD)).toBe(USER_USD);
		});

		it(`refuses an exchange for a quote older than ${QUOTE_MAX_AGE_MS / 1000} seconds`, async () => {
			const fxClient = new Anchor.FX.Client(userClient, { root: resolverAccount });
			const quotes = await fxClient.getQuotes({ affinity: 'from', amount: 500_00n, from: tokens.USD, to: tokens.EUR });
			expectNonNullable(quotes);
			expect(quotes.length).toBe(1);
			const [quote] = quotes;

			const fxEURBefore = await fxUserClient.balance(tokens.EUR);

			// Let the quote age past the limit in real time
			await new Promise(function(resolve) { setTimeout(resolve, QUOTE_MAX_AGE_MS + 2_000); });

			await expect(quote.createExchange(undefined, { limits: { minReceive: quote.quote.convertedAmount }})).rejects.toThrow(/Quote validation failed/);

			// Nothing moved on chain
			expect(await userClient.balance(tokens.USD)).toBe(USER_USD);
			expect(await userClient.balance(tokens.EUR)).toBe(0n);
			expect(await fxUserClient.balance(tokens.EUR)).toBe(fxEURBefore);
		}, QUOTE_MAX_AGE_MS + 60_000);
	});
})


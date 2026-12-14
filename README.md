# @keetanetwork/demo-fx-anchor

[![npm version](https://img.shields.io/npm/v/@keetanetwork/demo-fx-anchor.svg)](https://www.npmjs.com/package/@keetanetwork/demo-fx-anchor)

A demo FX (foreign exchange) Anchor for Keeta Network: a small, complete
example of a service that quotes and performs token and currency conversions
on the Keeta ledger. It is built on the
[`@keetanetwork/anchor`](https://www.npmjs.com/package/@keetanetwork/anchor)
server SDK and is the starting point for writing your own FX Anchor.

FX Anchors let any Keeta Network wallet or application convert between
assets (for example KTA to USD) by asking every available provider for a
quote and taking the best one. Read the
[Anchors overview](https://docs.keeta.com/anchors/overview) and
[FX Anchors](https://docs.keeta.com/anchors/anchor-types/fx-foreign-exchange) for the concepts.

## Features

- **FX Anchor HTTP server** using `KeetaNetFXAnchorHTTPServer` from
  `@keetanetwork/anchor`: signed quotes, request validation and resolver
  metadata come from the SDK.
- **Conversion logic in one file** (`apps/api/src/app.ts`): replace the
  example rate table with your own pricing source.
- **Both affinities**: the amount can be what the user sends (`from`) or what
  they receive (`to`).
- **Precision handling** between tokens with different decimal places.
- **Signed service metadata** at `GET /serviceMetadata`, which a resolver
  can link to instead of copying the anchor's entry.
- **Zero fees** for demonstration.
- **Deployable** to Google Cloud Run with Pulumi, through
  [`@keetanetwork/pulumi-components`](https://www.npmjs.com/package/@keetanetwork/pulumi-components).

## Quick start

Requires Node.js 24.22.2 (see `.nvmrc`).

```bash
git clone https://github.com/KeetaNetwork/demo-fx-anchor.git
cd demo-fx-anchor
export APP_SEED="<seed of a Keeta test network account>"
make do-dev-server
```

The server connects to the Keeta test network and listens on port 8080.

## Configuration

| Variable        | Description                               | Required | Default |
| --------------- | ----------------------------------------- | -------- | ------- |
| `APP_SEED`      | Seed of the Keeta Network account that signs quotes and holds the liquidity | Yes | - |
| `PORT`          | HTTP server port                          | No       | `8080`  |
| `APP_URL`       | Public base URL of the server, used for the operation URLs in its service metadata | No | the local listening address |
| `APP_LOG_LEVEL` | Logging level (`DEBUG`, `INFO`, `WARN`, `ERROR`) | No | `WARN` |

## Using it from an application

Applications reach FX Anchors through the FX client in
`@keetanetwork/anchor`, which finds providers through the Keeta Network
resolver:

```ts
import * as KeetaAnchor from '@keetanetwork/anchor';

const fxClient = new KeetaAnchor.FX.Client(userClient);
const quotes = await fxClient.getQuotes({
	from: userClient.baseToken.publicKeyString.get(), // KTA
	to: 'USD',
	amount: 1_000_000n, // in the smallest unit of the `from` token
	affinity: 'from'
});
await quotes?.[0]?.createExchange();
```

A runnable client for this anchor on the test network is in
[keetanet-examples](https://github.com/KeetaNetwork/keetanet-examples/blob/main/src/anchor/fx-client.ts).

## Architecture

- **`apps/api`**: the FX Anchor server (exchange rate logic, token information
  from the Keeta Network, HTTP server).
- **`apps/cloud`**: infrastructure as code with Pulumi (Cloud Run service,
  image build and registry, load balancer and certificate).
- **`deployment`**: Pulumi stack configuration.

The published npm package contains the built `api` and `cloud` apps, so a
Pulumi program can deploy the anchor without building it.

## Development

```bash
make            # build into dist/
make test       # run the tests
make do-npm-pack
```

### Project structure

```
demo-fx-anchor/
├── apps/
│   ├── api/                    # FX Anchor server
│   │   └── src/
│   │       ├── app.ts          # FX handler implementation
│   │       ├── server.ts       # Server configuration
│   │       ├── main.ts         # Entry point
│   │       ├── Dockerfile      # Container configuration
│   │       └── utils/          # Utility functions
│   │           ├── config.ts   # Environment configuration
│   │           ├── rates.ts    # Exchange rate logic
│   │           └── tokens.ts   # Supported tokens, by address
│   └── cloud/                  # Pulumi infrastructure
│       └── index.ts            # GCP deployment config
├── deployment/                 # Deployment configuration
│   └── index.ts                # Pulumi stack setup
├── utils/                      # Build and dev scripts
├── Makefile                    # Build automation
└── package.json                # Project metadata
```

### How the rates work

The anchor uses an example USD-based rate table for all conversions.

Tokens are matched by address, never by their on-chain name: anyone can
create a token and call it "BTC". `apps/api/src/utils/tokens.ts` lists the
token addresses the anchor prices on each network, with the rate table code
and decimal places of each. A request for any other token is refused, and the
service metadata advertises only the listed tokens. Add a token there to
price it. The handler also refuses a request whose amount is not a positive
integer or whose `from` and `to` are the same token, since the SDK does not
check these.

Quotes are valid for 60 seconds from when the anchor signs them;
`createExchange` refuses an older quote.

When converting between two non-USD currencies:

1. Converts the source currency to USD
2. Converts from USD to the destination currency
3. Applies proper precision between different tokens for the conversions

See `apps/api/src/utils/rates.ts` for the implementation.  For real-time rates, an integration with an external source would be required.

#### Affinity modes

-   **From affinity**: The `amount` represents the source currency, and the server calculates the destination amount
-   **To affinity**: The `amount` represents the destination currency, and the server calculates the source amount

## Related packages

- [`@keetanetwork/anchor`](https://www.npmjs.com/package/@keetanetwork/anchor): the Keeta Network Anchor SDK (clients and servers)
- [`@keetanetwork/keetanet-client`](https://www.npmjs.com/package/@keetanetwork/keetanet-client): the KeetaNet SDK for accounts and the ledger
- [`@keetanetwork/pulumi-components`](https://www.npmjs.com/package/@keetanetwork/pulumi-components): Pulumi components used to deploy it

## Support

Open an issue at [github.com/KeetaNetwork/demo-fx-anchor](https://github.com/KeetaNetwork/demo-fx-anchor/issues), or read the [Keeta Network docs](https://docs.keeta.com).

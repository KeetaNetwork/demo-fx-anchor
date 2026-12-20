import * as pulumi from '@pulumi/pulumi';
import * as gcp from '@pulumi/gcp';

import { KeetaNetDemoFXProvider } from '../dist/cloud/index.js';

const deploymentName = pulumi.getStack();

/**
 * Get the GitHub SHA from the environment variables.
 */
let githubSha: string | undefined;
if (process.env.GITHUB_SHA) {
	githubSha = `git_${process.env.GITHUB_SHA}`;
}

const ip = new gcp.compute.GlobalAddress(`demo-fx-provider-${deploymentName}-ip`, {}, {
	protect: true
});

const stackConfig = new pulumi.Config();
const appSeed = stackConfig.requireSecret('DEMO_ANCHOR_SEED');

new KeetaNetDemoFXProvider(`demo-fx-provider-${deploymentName}`, {
	domain: 'demo-fx-provider.dev.keeta.com',
	project: 'mimetic-algebra-344104',
	mainRegion: 'us-central1',
	deploymentName,
	image: {
		registryUrl: `us-central1-docker.pkg.dev/mimetic-algebra-344104/keeta/${deploymentName}-demo-fx-provider`,
		remote: {
			bindPermissions: true
		},
		build: {
			// The nodejs-base-24 image for Node.js 24.24.0
			nodeImage: 'us-central1-docker.pkg.dev/mimetic-algebra-344104/keeta/nodejs-base-24@sha256:3b4921948d43022cf07aff34e1b4b40a4654fb1ab76b4ac96828b5b8287d2795',
			githubSha
		}
	},
	app: {
		seed: appSeed
	},
	ipAddress: ip.address
});

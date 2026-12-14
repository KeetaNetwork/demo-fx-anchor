import keetanetworkConfig from '@keetanetwork/eslint-config-typescript';

export default [
	{
		ignores: ['**/*', '!apps/', '!apps/api/', '!apps/api/src/**', '!apps/cloud/', '!apps/cloud/**', '!utils/', '!utils/**', '**/node_modules/**', '**/dist/**']
	},
	...keetanetworkConfig
];

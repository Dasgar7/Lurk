import type {
  AuthProviderDefinition,
  AuthProviderStatus,
  AuthProviderView,
  GenexProviderId,
  GenexProviderInfo,
} from './types';

/** Canonical Genex sign-in methods, in display order. */
export const AUTH_PROVIDER_ORDER: GenexProviderId[] = ['google', 'github', 'facebook', 'telegram', 'worter'];

export const AUTH_PROVIDER_CATALOG: AuthProviderDefinition[] = [
  {
    id: 'google',
    label: 'Google',
    kind: 'google-id-token',
    unconfiguredLabel: 'Needs setup',
    unconfiguredReason: 'Google sign-in is not switched on yet.',
  },
  {
    id: 'github',
    label: 'GitHub',
    kind: 'redirect',
    unconfiguredLabel: 'Needs setup',
    unconfiguredReason: 'GitHub sign-in is not switched on yet.',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    kind: 'redirect',
    unconfiguredLabel: 'Coming soon',
    unconfiguredReason: 'Facebook sign-in will be available once the app is connected.',
  },
  {
    id: 'telegram',
    label: 'Telegram',
    kind: 'telegram-widget',
    unconfiguredLabel: 'Needs setup',
    unconfiguredReason: 'Telegram needs the site domain in BotFather.',
  },
  {
    id: 'worter',
    label: 'Worter',
    kind: 'oidc',
    unconfiguredLabel: 'Coming soon',
    unconfiguredReason: 'Worter sign-in opens when the app details are added.',
  },
];

export function providerDefinition(id: GenexProviderId): AuthProviderDefinition {
  const match = AUTH_PROVIDER_CATALOG.find((provider) => provider.id === id);
  if (!match) throw new Error(`Unknown auth provider: ${id}`);
  return match;
}

export function providerStatus(enabled: boolean, definition: AuthProviderDefinition, loading = false): AuthProviderStatus {
  if (loading) return 'loading';
  if (enabled) return 'ready';
  return definition.unconfiguredLabel === 'Coming soon' ? 'coming-soon' : 'needs-setup';
}

/**
 * Merge the live backend provider list with the local catalog so every method
 * still appears if the API is slow, empty, or missing a provider.
 */
export function mergeAuthProviders(serverProviders: GenexProviderInfo[] | null | undefined, loading = false): AuthProviderView[] {
  const live = Array.isArray(serverProviders) ? serverProviders : [];
  return AUTH_PROVIDER_CATALOG.map((definition) => {
    const remote = live.find((provider) => provider.id === definition.id);
    const enabled = Boolean(remote?.enabled);
    return {
      ...definition,
      label: remote?.label || definition.label,
      kind: remote?.kind || definition.kind,
      enabled,
      status: providerStatus(enabled, definition, loading && !remote),
      reason: enabled ? undefined : remote?.reason || definition.unconfiguredReason,
      clientId: remote?.clientId,
      botUsername: remote?.botUsername,
    };
  });
}

export function providerActionLabel(provider: AuthProviderView): string {
  if (provider.status === 'coming-soon') return 'Coming soon';
  if (provider.status === 'needs-setup') return 'Needs setup';
  return '';
}

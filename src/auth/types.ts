export type GenexProviderId = 'google' | 'github' | 'facebook' | 'telegram' | 'worter';

export type GenexProviderKind = 'redirect' | 'google-id-token' | 'telegram-widget' | 'oidc';

export interface GenexProviderInfo {
  id: GenexProviderId;
  label: string;
  kind: GenexProviderKind;
  enabled: boolean;
  reason?: string;
  clientId?: string;
  botUsername?: string;
}

export type AuthProviderStatus = 'ready' | 'coming-soon' | 'needs-setup' | 'loading';

export interface AuthProviderDefinition {
  id: GenexProviderId;
  label: string;
  kind: GenexProviderKind;
  /** Shown when the backend has not enabled this method yet. */
  unconfiguredLabel: 'Coming soon' | 'Needs setup';
  unconfiguredReason: string;
}

export interface AuthProviderView extends AuthProviderDefinition {
  enabled: boolean;
  status: AuthProviderStatus;
  reason?: string;
  clientId?: string;
  botUsername?: string;
}

export interface AuthPageBranding {
  appName: string;
  logoSrc: string;
  logoAlt: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  footnote: string;
  homeHref: string;
  homeLabel: string;
  signedInTitle: string;
  signedInSubtitle: string;
}

// Apple Wallet passes must be signed with a Pass Type ID certificate from an
// Apple Developer account. The feature exists only when the secrets do; pages
// import this tiny check without pulling in the pass-signing machinery.
export function isWalletConfigured(): boolean {
  const env = import.meta.env as Record<string, string | undefined>;
  return Boolean(
    env.WALLET_SIGNER_CERT_PEM &&
      env.WALLET_SIGNER_KEY_PEM &&
      env.WALLET_WWDR_PEM &&
      env.WALLET_PASS_TYPE_ID &&
      env.WALLET_TEAM_ID,
  );
}

// Google Wallet passes are signed as RS256 JWTs with a GCP service account
// added to the Google Pay & Wallet Console issuer account.
export function isGoogleWalletConfigured(): boolean {
  const env = import.meta.env as Record<string, string | undefined>;
  return Boolean(
    env.GOOGLE_WALLET_ISSUER_ID &&
      env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL &&
      env.GOOGLE_WALLET_PRIVATE_KEY,
  );
}

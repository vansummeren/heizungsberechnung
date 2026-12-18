interface ImportMetaEnv {
  /** Set at build time from the release tag or commit (D-31); unset in local development. */
  readonly VITE_APP_VERSION?: string;
}

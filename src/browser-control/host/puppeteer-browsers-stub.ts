const unsupported = (): never => {
  throw new Error('@puppeteer/browsers is not available in the extension');
};

export const Browser = {};
export const ChromeReleaseChannel = {};
export const detectBrowserPlatform = unsupported;
export const resolveDefaultUserDataDir = unsupported;

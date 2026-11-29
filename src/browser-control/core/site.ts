export function siteOf(address: string): string {
  try {
    const url = new URL(address);
    if (!url.hostname) return '';
    let host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (host.startsWith('www.')) host = host.slice(4);
    return url.port ? `${host}:${url.port}` : host;
  } catch {
    return '';
  }
}

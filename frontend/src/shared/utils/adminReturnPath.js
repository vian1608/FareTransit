// Allow only same-origin admin paths; never retain credentials or customer data.
export function safeAdminReturnPath(value) {
  if (typeof value !== 'string' || !/^\/admin(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(value)) return '/admin';
  const parts = value.split('/');
  if (parts.some(part => part === '.' || part === '..') || /^\/admin\/login\/?$/i.test(value)) return '/admin';
  return value;
}
export function adminLoginUrl(pathname) {
  return '/admin/login?returnTo=' + encodeURIComponent(safeAdminReturnPath(pathname));
}
